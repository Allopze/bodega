"use server"

import { redirect } from "next/navigation"
import { db, type Tx } from "@/db"
import { dteDocuments, fuelLoads, fuelVehicles } from "@/db/schema"
import { and, eq, inArray, isNull } from "drizzle-orm"
import { requirePermission } from "@/lib/auth/can"
import { canAccessWorksite } from "@/lib/auth/scope"
import { assertFuelCostAccess } from "@/lib/operational-control/capabilities"
import { nanoid } from "@/lib/id"
import {
  createFuelLoadSchema,
  updateFuelLoadSchema,
} from "@/lib/combustibles/validation"
import { calculateFuelAmounts } from "@/lib/combustibles/calculations"
import { getFuelIecRates } from "@/lib/services/system-settings"
import { recordAudit } from "@/lib/audit"
import {
  DELETABLE_FUEL_LOAD_STATUSES,
  EDITABLE_FUEL_LOAD_STATUSES,
  METER_CORRECTABLE_FUEL_LOAD_STATUSES,
  fuelLoadStatusBlockMessage,
} from "@/lib/combustibles/load-status"
import { logger } from "@/lib/logger"
import { isNetworkError } from "@/lib/network-error"
import { safeActionMessage } from "@/lib/action-error"
import { USE_TRANSFER_MESSAGE, isFleetStayInvariantError } from "@/lib/services/fleet-transfers"
import type { ActionState } from "@/lib/validation/masters"
import { optionalNumber } from "./export"
import { fuelProductIdForLegacy } from "@/lib/combustibles/fuel-products"
import { lockVehicleSeries, lockVehiclesSeries } from "@/lib/combustibles/control/projection-series"
import { reevaluateFuelLoadAnomalies, resolveCorrectedMeterCases } from "@/lib/combustibles/fuel-load-anomaly-reevaluation"
import { meterReadingFieldErrors, meterReplacementDeclarationError, readMeterReplacementDeclaration } from "@/lib/combustibles/meter-readings"
import { notifyAfterCommit } from "@/lib/services/notifications"
import { FUEL_PATHS } from "@/lib/combustibles/routes"
import { revalidateFuel } from "@/lib/combustibles/revalidate"


/**
 * Destino tras crear una carga: su pantalla natural es «Pagos › Facturas», no
 * «Consumo y rendimiento». Desde que alta y edición exigen `view_costs`
 * (`requireFuelLoadSession`), el usuario que llega aquí siempre puede ver esa
 * lista; antes caía en `/combustibles`, que ni siquiera lista cargas
 * facturadas. El cliente (`[id]/edit-fuel-load-form.tsx`) navega a la misma ruta.
 */
const AFTER_SAVE = FUEL_PATHS.pagos

const CONN_MSG = "Sin conexión al servidor. Verifica tu conexión a internet e inténtalo nuevamente."

/** Campos editables de una carga que deben quedar en el diff de auditoría. */
const AUDITED_LOAD_FIELDS = [
  "loadDate", "month", "serviceType", "vehicleId", "fuelSupplierId", "worksiteId",
  "product", "receiptNumber", "odometerReading", "hourMeterReading", "liters",
  "iecFixed", "iecVariable", "baseAmount", "iecTotal", "ivaAmount", "totalAmount", "notes",
  // COM-002: desactivar el control de regresión del medidor es un cambio de
  // dato como cualquier otro, y el historial tiene que mostrarlo a ambos lados.
  "meterReplaced", "meterReplacementReason",
] as const

function pickAuditedLoadFields(source: Record<string, unknown>): Record<string, unknown> {
  const picked: Record<string, unknown> = {}
  for (const key of AUDITED_LOAD_FIELDS) {
    if (source[key] !== undefined) picked[key] = source[key]
  }
  return picked
}

/**
 * DTE del portal vinculado a esta carga, si lo hay. El vínculo lo escribe la
 * conciliación (`matchToFuelLoads`) sobre `dte_documents` y NO deja rastro en
 * `fuel_loads`: sin consultarlo, ni el borrado ni la edición saben que están
 * tocando la contraparte de un documento tributario.
 */
async function linkedDteDocument(loadId: string) {
  return db.query.dteDocuments.findFirst({
    where: eq(dteDocuments.fuelLoadId, loadId),
    columns: { id: true, tipoDte: true, folio: true },
  })
}

function dteReference(doc: { tipoDte: string; folio: number }): string {
  return `el DTE tipo ${doc.tipoDte} folio ${doc.folio}`
}

/**
 * Autoriza una mutación de una carga facturada: el permiso propio de la acción
 * MÁS el contrato monetario de combustible (`assertFuelCostAccess`: `view` +
 * `view_costs`).
 *
 * Crear, editar, registrar y eliminar una carga leen, reciben o regeneran sus
 * montos (boleta, IEC, IVA, total), y la pantalla que las dispara
 * (`/combustibles/pagos/nueva` y la ficha de la carga) los muestra. Con sólo
 * `create` o `delete`, un rol sin acceso a costos podía grabar y borrar cifras
 * que la propia plataforma le oculta en «Pagos». Las páginas aplican el
 * mismo gate, pero ocultar una pantalla no es autorización: la frontera es ésta.
 *
 * `correctFuelLoadMeterAction` queda fuera a propósito: sólo toca el odómetro y
 * el horómetro, no recibe ni devuelve montos, y la ficha de la carga la ofrece
 * también a quien no ve costos.
 */
async function requireFuelLoadSession(permission: "combustibles:create" | "combustibles:delete") {
  const session = await requirePermission(permission, FUEL_PATHS.pagos)
  assertFuelCostAccess(session)
  return session
}

/**
 * Mensaje único cuando el equipo no existe o no está en una faena del alcance de
 * la sesión (CMB-4): no distingue una cosa de la otra ni nombra patente, faena ni
 * lectura ajenas.
 */
const VEHICLE_NOT_IN_SCOPE_MESSAGE = "El equipo no pertenece a esta faena"

/**
 * Valida el equipo de una carga DENTRO de la transacción, ya bajo el candado de
 * su serie: que exista y esté en una faena del alcance de la sesión (mensaje
 * genérico si no, CMB-4) y que coincida con la faena de la carga. Devuelve el
 * error listo para el formulario, o `null` si todo calza.
 */
async function vehicleBlockForLoad(
  tx: Tx,
  session: Parameters<typeof canAccessWorksite>[0],
  vehicleId: string,
  worksiteId: string,
): Promise<ActionState | null> {
  const vehicle = await tx.query.fuelVehicles.findFirst({
    where: eq(fuelVehicles.id, vehicleId),
    with: { worksite: true },
  })
  if (!vehicle || !canAccessWorksite(session, vehicle.worksiteId)) {
    return { ok: false, message: VEHICLE_NOT_IN_SCOPE_MESSAGE }
  }
  if (vehicle.worksite && vehicle.worksiteId !== worksiteId) {
    return {
      ok: false,
      message: `La faena de la carga no coincide con la faena del vehículo. El vehículo ${vehicle.plate} pertenece a "${vehicle.worksite.name}", pero seleccionaste otra faena. Verifica los datos.`,
    }
  }
  return null
}

export async function dbErrMsg(e: unknown, fallback: string): Promise<string> {
  if (!(e instanceof Error)) return fallback
  if (isNetworkError(e)) return CONN_MSG
  // Un camino que cambió la faena sin pasar por el traslado: el trigger lo frena al confirmar.
  if (isFleetStayInvariantError(e)) return USE_TRANSFER_MESSAGE
  // Devolvía `cause.message`, o sea el texto del motor: una violación de FK
  // publicaba el nombre de la constraint en el toast. `safeActionMessage`
  // conserva los errores de negocio y esconde los del driver.
  return safeActionMessage(e, fallback)
}

export async function createFuelLoadAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  let session
  try { session = await requireFuelLoadSession("combustibles:create") }
  catch { return { ok: false, message: "Sin permisos para crear cargas" } }

  const liters = Number(formData.get("liters") ?? 0)
  const baseAmount = Number(formData.get("baseAmount") ?? 0)
  const autoCalc = formData.get("autoCalc") === "true"

  let iecFixed = Number(formData.get("iecFixed") ?? 0)
  let iecVariable = Number(formData.get("iecVariable") ?? 0)
  let iecTotal = Number(formData.get("iecTotal") ?? 0)
  let ivaAmount = Number(formData.get("ivaAmount") ?? 0)
  let totalAmount = Number(formData.get("totalAmount") ?? 0)

  if (autoCalc) {
    const rates = await getFuelIecRates()

    const calc = calculateFuelAmounts({
      liters,
      baseAmount,
      iecFixedRate: rates.iecFixedRate,
      iecVariableRate: rates.iecVariableRate,
    })

    iecFixed = calc.iecFixed
    iecVariable = calc.iecVariable
    iecTotal = calc.iecTotal
    ivaAmount = calc.ivaAmount
    totalAmount = calc.totalAmount
  }

  const loadDate = String(formData.get("loadDate") ?? "")
  const month = loadDate.substring(0, 7)

  const parsed = createFuelLoadSchema.safeParse({
    loadDate,
    month,
    serviceType: formData.get("serviceType"),
    vehicleId: formData.get("vehicleId"),
    fuelSupplierId: formData.get("fuelSupplierId"),
    worksiteId: formData.get("worksiteId"),
    product: formData.get("product"),
    receiptNumber: formData.get("receiptNumber") || undefined,
    odometerReading: await optionalNumber(formData.get("odometerReading")),
    hourMeterReading: await optionalNumber(formData.get("hourMeterReading")),
    liters,
    iecFixed,
    iecVariable,
    baseAmount,
    iecTotal,
    ivaAmount,
    totalAmount,
    notes: formData.get("notes") || undefined,
  })

  if (!parsed.success) {
    return { ok: false, message: "Revisa los datos", fieldErrors: parsed.error.flatten().fieldErrors }
  }

  // Un medidor que retrocede casi siempre es un dígito perdido al teclear. Se
  // caza acá y no sólo en la detección nocturna: un caso de anomalía obliga a
  // alguien a revisarlo después, y este error simplemente no deja que exista.
  // El operador puede declarar un medidor nuevo, que es el único caso legítimo.
  //
  // COM-002: esa declaración era una casilla suelta —apagaba el control y no se
  // guardaba en ninguna parte—. Ahora exige motivo y se persiste con la carga.
  const meterReplacement = readMeterReplacementDeclaration(formData)
  const replacementError = meterReplacementDeclarationError(meterReplacement)
  if (replacementError) {
    return { ok: false, message: "Explica el reemplazo del medidor", fieldErrors: replacementError }
  }

  const expectedTotal = parsed.data.baseAmount + parsed.data.iecTotal + parsed.data.ivaAmount
  if (Math.abs(parsed.data.totalAmount - expectedTotal) > 1) {
    return { ok: false, message: `Total (${parsed.data.totalAmount}) no cuadra con base + IEC + IVA (${expectedTotal})` }
  }

  // El alcance de la faena ANTES de cualquier consulta del equipo: la validación
  // de medidor y el cotejo equipo↔faena devolvían la última lectura, la patente y
  // la faena de un equipo ajeno (CMB-4).
  if (!canAccessWorksite(session, parsed.data.worksiteId)) {
    return { ok: false, message: "No puedes registrar cargas para esta faena" }
  }

  try {
    const id = nanoid()
    // Auditoría dentro de la misma transacción que el insert: si `recordAudit`
    // fallaba, la carga ya había quedado creada sin rastro (CO-025).
    const blocked = await db.transaction(async (tx) => {
      // CMB-3: el chequeo de retroceso del medidor lee la última lectura del
      // equipo. Fuera del candado, dos altas simultáneas pasaban las dos y la
      // serie retrocedía sin marca. Se toma el candado de la serie del equipo
      // (el mismo del alta en terreno) y la validación se hace ya bajo él.
      await lockVehicleSeries(tx, parsed.data.vehicleId)

      const vehicleBlock = await vehicleBlockForLoad(tx, session, parsed.data.vehicleId, parsed.data.worksiteId)
      if (vehicleBlock) return vehicleBlock

      // Un medidor que retrocede casi siempre es un dígito perdido al teclear. Se
      // caza acá y no sólo en la detección nocturna: un caso de anomalía obliga a
      // alguien a revisarlo después, y este error simplemente no deja que exista.
      // El operador puede declarar un medidor nuevo, que es el único caso legítimo.
      if (!meterReplacement.replaced) {
        const meterErrors = await meterReadingFieldErrors(tx, parsed.data)
        if (meterErrors) return { ok: false, message: "Revisa la lectura del medidor", fieldErrors: meterErrors } satisfies ActionState
      }

      await tx.insert(fuelLoads).values({
        id,
        ...parsed.data,
        productId: fuelProductIdForLegacy(parsed.data.product),
        // COM-002: la declaración viaja con la carga, no sólo con el request.
        meterReplaced: meterReplacement.replaced,
        meterReplacementReason: meterReplacement.reason,
        createdBy: session.user.id,
      })

      await recordAudit({
        userId: session.user.id,
        userEmail: session.user.email ?? undefined,
        action: "create",
        entityType: "fuel_load",
        entityId: id,
        newState: { ...parsed.data, worksiteId: parsed.data.worksiteId, meterReplaced: meterReplacement.replaced, meterReplacementReason: meterReplacement.reason },
      }, tx)
      return null
    })
    if (blocked) return blocked
  } catch (e) {
    logger.error("createFuelLoad error", { error: e })
    return { ok: false, message: await dbErrMsg(e, "Error al registrar carga") }
  }

  // redirect() fuera del try/catch: lanza una excepción de control de flujo
  // interna de Next que un catch genérico interceptaría y trataría como
  // error. Se navega server-side en vez de que el cliente haga router.push
  // tras leer el estado: revalidar y redirigir viajan en la misma respuesta.
  // Hasta 2026-09-24 era además obligatorio: la acción vive en
  // /combustibles/pagos/nueva, cualquier revalidatePath re-renderiza la ruta ACTUAL
  // en la misma respuesta, y ese re-render volvía a montar la plataforma
  // entera (AppShell exportado como objeto memo) antes de que el useEffect
  // llegara a disparar el push.
  revalidateFuel()
  redirect(AFTER_SAVE)
}

export async function updateFuelLoadAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  let session
  try { session = await requireFuelLoadSession("combustibles:create") }
  catch { return { ok: false, message: "Sin permisos" } }

  const id = String(formData.get("id") ?? "")
  if (!id) return { ok: false, message: "ID requerido" }

  const existing = await db.query.fuelLoads.findFirst({ where: eq(fuelLoads.id, id) })
  if (!existing) return { ok: false, message: "Carga no encontrada" }
  // Antes sólo `reconciled` bloqueaba: una carga anulada se podía editar y
  // volvía al circuito sin transición alguna.
  if (!(EDITABLE_FUEL_LOAD_STATUSES as readonly string[]).includes(existing.status)) {
    return { ok: false, message: fuelLoadStatusBlockMessage(existing.status, "editar") }
  }

  if (existing.statementId) {
    return { ok: false, message: "No se puede editar una carga que ya está en un estado de cuenta" }
  }
  if (!canAccessWorksite(session, existing.worksiteId)) {
    return { ok: false, message: "Sin acceso a la faena de esta carga" }
  }

  // Validación cruzada: si cambió el vehículo, verificar que su faena coincida
  const newVehicleId = String(formData.get("vehicleId") ?? existing.vehicleId)
  const newWorksiteId = String(formData.get("worksiteId") ?? existing.worksiteId)
  // Hay dos faenas en juego: la actual y la propuesta. Ambas necesitan alcance,
  // igual que al cambiar el vínculo de faena de un vehículo.
  if (!canAccessWorksite(session, newWorksiteId)) {
    return { ok: false, message: "No puedes mover cargas a esta faena" }
  }
  // El cotejo equipo↔faena se hace dentro de la transacción, bajo el candado de
  // la serie (CMB-3) y con mensaje genérico para un equipo fuera del alcance (CMB-4).
  const vehicleOrWorksiteChanged = newVehicleId !== existing.vehicleId || newWorksiteId !== existing.worksiteId

  const loadDate = String(formData.get("loadDate") ?? existing.loadDate)
  const month = loadDate.substring(0, 7)

  const liters = Number(formData.get("liters") ?? existing.liters)
  const baseAmount = Number(formData.get("baseAmount") ?? existing.baseAmount)

  // El IEC es CLP por LITRO: al cambiar los litros hay que recalcularlo. El
  // formulario de edición no conoce las tasas y reenvía el IEC congelado de la
  // carga, así que sin esto el total quedaba subestimado (y el estado de cuenta
  // con él). Sólo se recalcula si el usuario NO tocó el IEC a mano: si lo
  // cambió, manda su valor.
  let iecFixed = Number(formData.get("iecFixed") ?? existing.iecFixed)
  let iecVariable = Number(formData.get("iecVariable") ?? existing.iecVariable)
  let iecTotal = Number(formData.get("iecTotal") ?? existing.iecTotal)
  let ivaAmount = Number(formData.get("ivaAmount") ?? existing.ivaAmount)
  let totalAmount = Number(formData.get("totalAmount") ?? existing.totalAmount)

  const iecUntouched = iecFixed === Number(existing.iecFixed) && iecVariable === Number(existing.iecVariable)
  if (liters !== Number(existing.liters) && iecUntouched) {
    const rates = await getFuelIecRates()
    const calc = calculateFuelAmounts({
      liters,
      baseAmount,
      iecFixedRate: rates.iecFixedRate,
      iecVariableRate: rates.iecVariableRate,
    })
    iecFixed = calc.iecFixed
    iecVariable = calc.iecVariable
    iecTotal = calc.iecTotal
    ivaAmount = calc.ivaAmount
    totalAmount = calc.totalAmount
  }

  const parsed = updateFuelLoadSchema.safeParse({
    id,
    loadDate,
    month,
    serviceType: formData.get("serviceType") ?? existing.serviceType,
    vehicleId: formData.get("vehicleId") ?? existing.vehicleId,
    fuelSupplierId: formData.get("fuelSupplierId") ?? existing.fuelSupplierId,
    worksiteId: formData.get("worksiteId") ?? existing.worksiteId,
    product: formData.get("product") ?? existing.product,
    receiptNumber: formData.get("receiptNumber") ?? existing.receiptNumber,
    odometerReading: await optionalNumber(formData.get("odometerReading")),
    hourMeterReading: await optionalNumber(formData.get("hourMeterReading")),
    liters,
    baseAmount,
    iecFixed,
    iecVariable,
    iecTotal,
    ivaAmount,
    totalAmount,
    notes: formData.get("notes") ?? existing.notes,
  })

  if (!parsed.success) {
    return { ok: false, message: "Revisa los datos", fieldErrors: parsed.error.flatten().fieldErrors }
  }

  // Un medidor que retrocede casi siempre es un dígito perdido al teclear. Se
  // caza acá y no sólo en la detección nocturna: un caso de anomalía obliga a
  // alguien a revisarlo después, y este error simplemente no deja que exista.
  // El operador puede declarar un medidor nuevo, que es el único caso legítimo.
  // COM-002: ver createFuelLoadAction. La declaración también se persiste al
  // editar, porque editar es justamente donde una lectura baja se "arregla"
  // marcando la casilla.
  const meterReplacement = readMeterReplacementDeclaration(formData)
  const replacementError = meterReplacementDeclarationError(meterReplacement)
  if (replacementError) {
    return { ok: false, message: "Explica el reemplazo del medidor", fieldErrors: replacementError }
  }
  const expectedTotal = parsed.data.baseAmount! + parsed.data.iecTotal! + parsed.data.ivaAmount!
  if (Math.abs(parsed.data.totalAmount! - expectedTotal) > 1) {
    return { ok: false, message: `Total (${parsed.data.totalAmount}) no cuadra con base + IEC + IVA (${expectedTotal})` }
  }

  // Los tres campos que definen la identidad del vínculo tributario. Cambiarlos
  // con un DTE encima dejaba el documento apuntando a una carga que ya no lo
  // describe (otro proveedor, otra factura, otro monto), sin ningún aviso.
  const text = (value: unknown) => (value ?? "").toString().trim()
  const identityChanged = (
    text(parsed.data.receiptNumber) !== text(existing.receiptNumber)
    || text(parsed.data.fuelSupplierId) !== text(existing.fuelSupplierId)
    || Number(parsed.data.totalAmount) !== Number(existing.totalAmount)
  )
  if (identityChanged) {
    const dte = await linkedDteDocument(id)
    if (dte) {
      return {
        ok: false,
        message: `Esta carga tiene ${dteReference(dte)} vinculado: no se puede cambiar factura, proveedor ni monto sin desvincularlo antes.`,
      }
    }
  }

  try {
    // El gate de :172 lee una fila que puede quedar obsoleta: createMonthlyStatementAction
    // toma FOR UPDATE sobre las cargas sin estado de cuenta y las asigna. Repetir la precondición
    // en el WHERE hace que, al despertar del lock, la fila ya no calce y no se pise el
    // total congelado del estado de cuenta.
    // Auditoría dentro de la misma transacción que el update (CO-025): antes se
    // llamaba después de que la conexión ya había hecho commit del UPDATE.
    const outcome = await db.transaction(async (tx): Promise<{ blocked: ActionState } | { stale: boolean }> => {
      // CMB-3: bajo el candado de la serie del equipo (y del anterior, si la carga
      // cambia de equipo) se repite el cotejo y el chequeo de retroceso del medidor.
      await lockVehiclesSeries(tx, [existing.vehicleId, parsed.data.vehicleId ?? existing.vehicleId].filter((value): value is string => !!value))
      if (vehicleOrWorksiteChanged) {
        const vehicleBlock = await vehicleBlockForLoad(tx, session, newVehicleId, newWorksiteId)
        if (vehicleBlock) return { blocked: vehicleBlock }
      }
      // Un medidor que retrocede casi siempre es un dígito perdido al teclear; ver createFuelLoadAction.
      if (!meterReplacement.replaced) {
        const meterErrors = await meterReadingFieldErrors(tx, {
          vehicleId: parsed.data.vehicleId ?? existing.vehicleId,
          loadDate: parsed.data.loadDate ?? existing.loadDate,
          odometerReading: parsed.data.odometerReading,
          hourMeterReading: parsed.data.hourMeterReading,
        }, { excludeLoadId: id })
        if (meterErrors) return { blocked: { ok: false, message: "Revisa la lectura del medidor", fieldErrors: meterErrors } }
      }
      const [row] = await tx.update(fuelLoads)
        .set({
          ...parsed.data,
          productId: fuelProductIdForLegacy(parsed.data.product),
          meterReplaced: meterReplacement.replaced,
          meterReplacementReason: meterReplacement.reason,
          updatedAt: new Date().toISOString(),
        })
        .where(and(
          eq(fuelLoads.id, id),
          isNull(fuelLoads.statementId),
          // …y el estado esperado: entre la lectura y este UPDATE otra sesión
          // pudo conciliar o anular la carga.
          inArray(fuelLoads.status, [...EDITABLE_FUEL_LOAD_STATUSES]),
        ))
        .returning({ id: fuelLoads.id })
      if (!row) return { stale: true }

      await recordAudit({
        userId: session.user.id,
        userEmail: session.user.email ?? undefined,
        action: "update",
        entityType: "fuel_load",
        entityId: id,
        // El diff cubría 4 campos: cambiar vehículo, proveedor, factura, producto
        // o fecha no dejaba rastro en el historial. Se guarda el estado editable
        // completo a ambos lados.
        oldState: pickAuditedLoadFields(existing),
        newState: pickAuditedLoadFields({ ...parsed.data, meterReplaced: meterReplacement.replaced, meterReplacementReason: meterReplacement.reason }),
      }, tx)
      return { stale: false }
    })
    if ("blocked" in outcome) return outcome.blocked
    if (outcome.stale) {
      return { ok: false, message: "La carga cambió en otra sesión: se concilió, se anuló o pasó a un estado de cuenta. Recarga antes de continuar." }
    }

    revalidateFuel()
    revalidateFuel()
    notifyAfterCommit(() => reevaluateFuelLoadAnomalies(id, session.user.id))
    notifyAfterCommit(() => resolveCorrectedMeterCases(id, session.user.id))
    return { ok: true, message: "Carga actualizada" }
  } catch (e) {
    return { ok: false, message: await dbErrMsg(e, "Error al actualizar") }
  }
}

export async function deleteFuelLoadAction(id: string): Promise<ActionState> {
  let session
  try { session = await requireFuelLoadSession("combustibles:delete") }
  catch { return { ok: false, message: "Sin permisos para eliminar" } }

  const existing = await db.query.fuelLoads.findFirst({ where: eq(fuelLoads.id, id) })
  if (!existing) return { ok: false, message: "Carga no encontrada" }
  if (existing.statementId) {
    return { ok: false, message: "No se puede eliminar una carga que ya está en un estado de cuenta" }
  }
  if (!canAccessWorksite(session, existing.worksiteId)) {
    return { ok: false, message: "Sin acceso a la faena de esta carga" }
  }
  if (!(DELETABLE_FUEL_LOAD_STATUSES as readonly string[]).includes(existing.status)) {
    return { ok: false, message: fuelLoadStatusBlockMessage(existing.status, "eliminar") }
  }
  // La FK de dte_documents es ON DELETE NO ACTION: sin esta guarda el DELETE
  // llegaba a Postgres y el usuario recibía el 23503 con el nombre de la
  // constraint dentro del toast.
  const dte = await linkedDteDocument(id)
  if (dte) {
    return {
      ok: false,
      message: `No se puede eliminar: esta carga es la contraparte de ${dteReference(dte)}. Desvincula el documento antes de borrarla.`,
    }
  }

  try {
    // Misma carrera que en la edición: sin FK que frene el DELETE, una carga
    // recién asignada a un estado de cuenta desaparecería del detalle sin salir del total.
    // Auditoría dentro de la misma transacción que el delete (CO-025).
    const deleted = await db.transaction(async (tx) => {
      const [row] = await tx.delete(fuelLoads)
        .where(and(
          eq(fuelLoads.id, id),
          isNull(fuelLoads.statementId),
          inArray(fuelLoads.status, [...DELETABLE_FUEL_LOAD_STATUSES]),
        ))
        .returning({ id: fuelLoads.id })
      if (!row) return null

      await recordAudit({
        userId: session.user.id,
        userEmail: session.user.email ?? undefined,
        action: "delete",
        entityType: "fuel_load",
        entityId: id,
        oldState: { worksiteId: existing.worksiteId, totalAmount: existing.totalAmount },
      }, tx)
      return row
    })
    if (!deleted) {
      return { ok: false, message: "La carga cambió en otra sesión: se concilió o pasó a un estado de cuenta. Recarga antes de continuar." }
    }

    revalidateFuel()
    return { ok: true, message: "Carga eliminada" }
  } catch (e) {
    return { ok: false, message: await dbErrMsg(e, "Error al eliminar") }
  }
}

export async function registerFuelLoadAction(id: string): Promise<ActionState> {
  let session
  try { session = await requireFuelLoadSession("combustibles:create") }
  catch { return { ok: false, message: "Sin permisos" } }

  const existing = await db.query.fuelLoads.findFirst({ where: eq(fuelLoads.id, id) })
  if (!existing) return { ok: false, message: "Carga no encontrada" }
  if (existing.status !== "draft") return { ok: false, message: "Solo se pueden registrar cargas en borrador" }
  if (!canAccessWorksite(session, existing.worksiteId)) {
    return { ok: false, message: "Sin acceso a la faena de esta carga" }
  }

  try {
    // El estado esperado viaja en el WHERE: dos clics simultáneos, o un registro
    // que corrió mientras se leía, no pueden reescribir el estado dos veces.
    // La transición draft→registered no auditaba en absoluto (CO-025): quedaba
    // sin rastro quién sacó la carga de borrador y cuándo.
    const registered = await db.transaction(async (tx) => {
      const [row] = await tx.update(fuelLoads)
        .set({ status: "registered", updatedAt: new Date().toISOString() })
        .where(and(eq(fuelLoads.id, id), eq(fuelLoads.status, "draft")))
        .returning({ id: fuelLoads.id })
      if (!row) return null

      await recordAudit({
        userId: session.user.id,
        userEmail: session.user.email ?? undefined,
        action: "update",
        entityType: "fuel_load",
        entityId: id,
        oldState: { status: "draft" },
        newState: { status: "registered" },
      }, tx)
      return row
    })
    if (!registered) return { ok: false, message: "La carga ya no está en borrador. Recarga antes de continuar." }
    revalidateFuel()
    return { ok: true, message: "Carga registrada" }
  } catch (e) {
    return { ok: false, message: await dbErrMsg(e, "Error al registrar") }
  }
}

/**
 * Corrige SÓLO la lectura del medidor de una carga, incluso conciliada.
 *
 * Existe aparte de `updateFuelLoadAction` porque el bloqueo de la conciliada es
 * correcto para todo lo demás —litros, montos, proveedor, fecha: eso ya cuadró
 * contra el DTE— y equivocado para el odómetro, que no aparece en el documento
 * tributario. La acción no puede tocar ningún otro campo, así que abrir esta
 * puerta no reabre la carga.
 */
export async function correctFuelLoadMeterAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  let session
  try { session = await requirePermission("combustibles:create", FUEL_PATHS.pagos) }
  catch { return { ok: false, message: "Sin permisos" } }

  const id = String(formData.get("id") ?? "")
  if (!id) return { ok: false, message: "ID requerido" }

  const existing = await db.query.fuelLoads.findFirst({ where: eq(fuelLoads.id, id) })
  if (!existing) return { ok: false, message: "Carga no encontrada" }
  if (!(METER_CORRECTABLE_FUEL_LOAD_STATUSES as readonly string[]).includes(existing.status)) {
    return { ok: false, message: fuelLoadStatusBlockMessage(existing.status, "editar") }
  }
  if (!canAccessWorksite(session, existing.worksiteId)) {
    return { ok: false, message: "Sin acceso a la faena de esta carga" }
  }

  const odometerReading = await optionalNumber(formData.get("odometerReading"))
  const hourMeterReading = await optionalNumber(formData.get("hourMeterReading"))
  if (odometerReading == null && hourMeterReading == null) {
    return { ok: false, message: "Indica al menos una lectura" }
  }
  for (const value of [odometerReading, hourMeterReading]) {
    if (value != null && (!Number.isFinite(value) || value < 0)) {
      return { ok: false, message: "La lectura debe ser un número ≥ 0" }
    }
  }

  // COM-002: ver createFuelLoadAction.
  const meterReplacement = readMeterReplacementDeclaration(formData)
  const replacementError = meterReplacementDeclarationError(meterReplacement)
  if (replacementError) {
    return { ok: false, message: "Explica el reemplazo del medidor", fieldErrors: replacementError }
  }
  try {
    const blocked = await db.transaction(async (tx) => {
      // CMB-3: chequeo de retroceso bajo el candado de la serie del equipo.
      await lockVehicleSeries(tx, existing.vehicleId)
      if (!meterReplacement.replaced) {
        const meterErrors = await meterReadingFieldErrors(tx, {
          vehicleId: existing.vehicleId,
          loadDate: existing.loadDate,
          odometerReading,
          hourMeterReading,
        }, { excludeLoadId: id })
        if (meterErrors) return { ok: false, message: "Revisa la lectura del medidor", fieldErrors: meterErrors } satisfies ActionState
      }
      // El `WHERE` repite el estado leído: entre la lectura y la escritura otra
      // sesión puede haber anulado la carga.
      const [updated] = await tx.update(fuelLoads)
        .set({
          odometerReading,
          hourMeterReading,
          meterReplaced: meterReplacement.replaced,
          meterReplacementReason: meterReplacement.reason,
          updatedAt: new Date().toISOString(),
        })
        .where(and(
          eq(fuelLoads.id, id),
          inArray(fuelLoads.status, [...METER_CORRECTABLE_FUEL_LOAD_STATUSES]),
        ))
        .returning()
      if (!updated) throw new Error("La carga cambió de estado en otra sesión. Recarga antes de continuar.")
      await recordAudit({
        userId: session.user.id,
        userEmail: session.user.email ?? undefined,
        action: "update",
        entityType: "fuel_load",
        entityId: id,
        oldState: { odometerReading: existing.odometerReading, hourMeterReading: existing.hourMeterReading, meterReplaced: existing.meterReplaced, meterReplacementReason: existing.meterReplacementReason },
        newState: { odometerReading, hourMeterReading, meterReplaced: meterReplacement.replaced, meterReplacementReason: meterReplacement.reason },
        reason: "Corrección de lectura de medidor",
      }, tx)
      return null
    })
    if (blocked) return blocked
  } catch (e) {
    return { ok: false, message: await dbErrMsg(e, "No se pudo corregir la lectura") }
  }

  revalidateFuel()
  revalidateFuel()
  notifyAfterCommit(() => resolveCorrectedMeterCases(id, session.user.id))
  return { ok: true, message: "Lectura corregida" }
}
