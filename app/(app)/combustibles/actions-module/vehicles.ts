"use server"

import { revalidatePath } from "next/cache"
import type { Session } from "next-auth"
import { db } from "@/db"
import { fuelEquipmentTypes, fuelProducts, fuelVehicleOperationalIntervals, fuelVehicleProducts, fuelVehicles } from "@/db/schema"
import { and, eq, inArray, ne } from "drizzle-orm"
import { recordAudit } from "@/lib/audit"
import { can, requirePermission } from "@/lib/auth/can"
import { canAccessWorksite, worksiteScopeSql } from "@/lib/auth/scope"
import { validateFileBuffer, MimeType } from "@/lib/file-validation"
import { nanoid } from "@/lib/id"
import { setVehicleOperationalStatus } from "@/lib/services/fleet"
import { USE_TRANSFER_MESSAGE } from "@/lib/services/fleet-transfers"
import { lockVehicleSeries, recomputeVehicles } from "@/lib/combustibles/control/projection-series"
import { projectWithStaleDecisions, SERIES_START_INSTANT } from "@/lib/combustibles/control/stale-decisions"
import { parseFleetXlsx } from "@/lib/combustibles/fleet-xlsx-import"
import { normalizePlate } from "@/lib/combustibles/xlsx-utils"
import {
  createFuelVehicleSchema,
  fuelEquipmentTypeSlug,
  updateFuelVehicleSchema,
} from "@/lib/combustibles/validation"
import { getFleetAdminSettings } from "@/lib/services/system-settings"
import { equipmentScope, isWorksiteInScope, viewerFromSession } from "@/lib/services/mantencion/access"
import { applyFleetIdentity, recordFleetActivation, resolveFleetIdentity, type FieldErrors as EquipmentFieldErrors } from "@/lib/services/mantencion/equipment"
import { revalidateVehicleFicha } from "@/lib/routing/revalidate-vehicle-ficha"
import type { ActionState } from "@/lib/validation/masters"
import { pluralize } from "@/lib/utils"
import { dbErrMsg } from "./loads"
import { duplicateEquipmentCodeError } from "@/lib/services/fleet-vehicle-code"

/* El padrón se administra desde acá, y por eso las cinco acciones de esta
 * familia piden `admin:fleet_vehicles` y no `combustibles:manage_vehicles`.
 *
 * Ese permiso hacía dos trabajos incompatibles: mantener el padrón (dato
 * maestro, que hace administración o secretaría) y decidir sacar un equipo de
 * servicio por un hallazgo de inspección (decisión operativa de quien administra
 * la flota, ver `stopVehicleForFinding`). Quien digita una patente nueva no es
 * necesariamente quien puede detener un camión en faena. Los grants conservan a
 * todos los que ya administraban el padrón: la separación no quitó acceso. */
const FLEET_CATALOG_PATH = "/admin/flota-catalogos/vehiculos"

function worksiteMatchKey(value: string) {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/\s+/g, " ").trim()
}

function canManageFuelVehicleWorksite(session: Session, worksiteId: string): boolean {
  return canAccessWorksite(session, worksiteId)
}

/**
 * ¿Puede cambiar lo que es del perfil de Mantención (marca de la lista cerrada, «Sin patente»)
 * de un equipo de esta faena? Es lo mismo que pedía «Editar ficha» de Mantención: el padrón no
 * amplía quién decide la marca, de la que dependen las reglas de las pautas (crítica
 * 2026-11-15, paso 4b).
 */
function canChangeMaintenanceProfile(session: Session, worksiteId: string): boolean {
  return can(session, "mant:equipment:manage") && isWorksiteInScope(equipmentScope(viewerFromSession(session)), worksiteId)
}

/**
 * Un equipo de Mantención que no pasó sus reglas: corta la transacción del padrón y vuelve
 * como errores por campo. La resolución va DENTRO de la transacción para que el bloqueo de
 * unidad mire los registros que hay al guardar, no los de un momento antes.
 */
class MaintenanceIdentityRejected extends Error {
  constructor(readonly fieldErrors: EquipmentFieldErrors) {
    super("La identidad no cumple las reglas de Mantención")
  }
}

/** Columna de la planilla del padrón de cada campo que resuelve Mantención. */
const IMPORT_COLUMN_BY_FIELD: Record<string, string> = {
  code: "CODIGO", plate: "PATENTE", noPlate: "PATENTE", equipmentTypeId: "TIPO", brandId: "MARCA", model: "MODELO", year: "AÑO", worksiteId: "FAENA",
}

function maintenanceRejection(error: MaintenanceIdentityRejected): ActionState {
  const fieldErrors = Object.fromEntries(Object.entries(error.fieldErrors).map(([key, message]) => [key, [message]]))
  return { ok: false, message: Object.values(error.fieldErrors)[0] ?? "Revisa los datos", fieldErrors }
}

/**
 * Campos que se pueden dejar vacíos a propósito. Al editar hay tres casos y el
 * formulario los distingue: el campo no viaja (no se toca), viaja vacío (se
 * borra: el esquema lo vuelve `null`) o viaja con valor. Antes `|| undefined`
 * confundía los dos primeros y por eso no se podía borrar un código ni una
 * fecha de vencimiento. Al crear no hay nada que borrar: vacío = sin dato.
 */
function clearableField(formData: FormData, key: string, isUpdate: boolean) {
  if (!isUpdate) return formData.get(key) || undefined
  return formData.has(key) ? String(formData.get(key)) : undefined
}

function vehicleFormData(formData: FormData, id?: string) {
  const isUpdate = id !== undefined
  return {
    ...(id ? { id } : {}),
    plate: formData.get("plate") || undefined,
    equipmentTypeId: formData.get("equipmentTypeId") || undefined,
    meterType: formData.get("meterType") || undefined,
    performanceUnit: formData.get("performanceUnit") || undefined,
    tankCapacityLiters: formData.get("tankCapacityLiters") || undefined,
    comparisonGroup: formData.get("comparisonGroup") || undefined,
    usualFuelSupplierId: formData.get("usualFuelSupplierId") || undefined,
    compatibleProductIds: formData.getAll("compatibleProductIds"),
    operatingDays: formData.getAll("operatingDays"),
    operatingStart: formData.get("operatingStart") || undefined,
    operatingEnd: formData.get("operatingEnd") || undefined,
    operatingTimezone: formData.get("operatingTimezone") || undefined,
    code: clearableField(formData, "code", isUpdate),
    brand: clearableField(formData, "brand", isUpdate),
    model: clearableField(formData, "model", isUpdate),
    year: formData.get("year") || undefined,
    serialNumber: formData.has("serialNumber") ? String(formData.get("serialNumber")) : undefined,
    worksiteId: formData.get("worksiteId") || undefined,
    responsibleUserId: formData.get("responsibleUserId") || undefined,
    operationalStatus: formData.get("operationalStatus") || undefined,
    operationalStatusReason: formData.get("operationalStatusReason") || undefined,
    soapExpiresAt: clearableField(formData, "soapExpiresAt", isUpdate),
    technicalReviewExpiresAt: clearableField(formData, "technicalReviewExpiresAt", isUpdate),
    circulationPermitExpiresAt: clearableField(formData, "circulationPermitExpiresAt", isUpdate),
    insurancePolicyNumber: clearableField(formData, "insurancePolicyNumber", isUpdate),
    insuranceExpiresAt: clearableField(formData, "insuranceExpiresAt", isUpdate),
    notes: clearableField(formData, "notes", isUpdate),
  }
}

/** El índice único ya lo impide, pero su error llega como un mensaje genérico. */
async function serialNumberTaken(serialNumber: string | null | undefined, exceptId?: string): Promise<ActionState | null> {
  if (!serialNumber) return null
  const other = await db.query.fuelVehicles.findFirst({
    where: exceptId ? and(eq(fuelVehicles.serialNumber, serialNumber), ne(fuelVehicles.id, exceptId)) : eq(fuelVehicles.serialNumber, serialNumber),
    columns: { plate: true, code: true },
  })
  if (!other) return null
  const message = `Ese número de serie ya está en ${other.code ? `${other.code} · ${other.plate}` : other.plate}`
  return { ok: false, message, fieldErrors: { serialNumber: [message] } }
}

function vehicleValues<T extends {
  operatingDays?: number[]
  operatingStart?: string
  operatingEnd?: string
  operatingTimezone?: string
  compatibleProductIds?: string[]
  operationalStatusReason?: string
}>(data: T, typeSlug: string) {
  const { operatingDays, operatingStart, operatingEnd, operatingTimezone, compatibleProductIds, operationalStatusReason, ...values } = data
  return {
    ...values,
    type: typeSlug,
    operatingSchedule: operatingDays?.length && operatingStart && operatingEnd
      ? { timezone: operatingTimezone ?? "America/Santiago", days: [...new Set(operatingDays)].sort(), start: operatingStart, end: operatingEnd }
      : null,
    compatibleProductIds: compatibleProductIds ?? [],
    operationalStatusReason,
  }
}

/** Todos existen y están activos. Una lista vacía es válida: no hay nada que consultar. */
async function compatibleProductsAreValid(productIds: string[]): Promise<boolean> {
  if (productIds.length === 0) return true
  const products = await db.query.fuelProducts.findMany({ where: inArray(fuelProducts.id, productIds) })
  return products.length === productIds.length && products.every((product) => product.isActive)
}

/**
 * Medidor, unidad de rendimiento y capacidad del estanque son la base del
 * cálculo de la serie: cambiar cualquiera deja los valores guardados con la
 * unidad o el estanque anterior. Esos tres campos obligan a recalcular.
 */
function seriesInputsChanged(
  existing: { meterType: string; performanceUnit: string; tankCapacityLiters: number | null },
  next: { meterType?: string; performanceUnit?: string; tankCapacityLiters?: number },
): boolean {
  if (next.meterType !== undefined && next.meterType !== existing.meterType) return true
  if (next.performanceUnit !== undefined && next.performanceUnit !== existing.performanceUnit) return true
  return next.tankCapacityLiters !== undefined
    && (existing.tankCapacityLiters === null || Math.abs(Number(existing.tankCapacityLiters) - Number(next.tankCapacityLiters)) > 1e-6)
}

export async function createFuelVehicleAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  let session
  try { session = await requirePermission("admin:fleet_vehicles", FLEET_CATALOG_PATH) }
  catch { return { ok: false, message: "Sin permisos" } }

  const parsed = createFuelVehicleSchema.safeParse(vehicleFormData(formData))

  if (!parsed.success) {
    return { ok: false, message: "Revisa los datos", fieldErrors: parsed.error.flatten().fieldErrors }
  }

  if (!canManageFuelVehicleWorksite(session, parsed.data.worksiteId)) {
    return { ok: false, message: "No puedes gestionar vehículos para esta faena" }
  }
  const serialTaken = await serialNumberTaken(parsed.data.serialNumber)
  if (serialTaken) return serialTaken

  try {
    const id = nanoid()
    const equipmentType = await db.query.fuelEquipmentTypes.findFirst({ where: eq(fuelEquipmentTypes.id, parsed.data.equipmentTypeId) })
    if (!equipmentType?.isActive) return { ok: false, message: "El tipo de equipo no existe o está inactivo" }
    const operationalStatus = parsed.data.operationalStatus ?? (await getFleetAdminSettings()).defaultVehicleStatus
    const { compatibleProductIds, operationalStatusReason: _, ...values } = vehicleValues({ ...parsed.data, operationalStatus }, equipmentType.slug)
    if (!(await compatibleProductsAreValid(compatibleProductIds))) return { ok: false, message: "Hay productos compatibles inexistentes o inactivos" }
    await db.transaction(async (tx) => {
      await tx.insert(fuelVehicles).values({ id, ...values })
      await tx.insert(fuelVehicleOperationalIntervals).values({
        id: nanoid(),
        vehicleId: id,
        status: operationalStatus,
        startedAt: new Date().toISOString(),
        reason: "Alta inicial del equipo",
        changedBy: session.user.id,
      })
      // Un equipo sin medidor (carro, batea) puede no tener ninguno, y Drizzle rechaza `values([])`.
      if (compatibleProductIds.length > 0) {
        await tx.insert(fuelVehicleProducts).values(compatibleProductIds.map((productId) => ({ vehicleId: id, productId })))
      }
      await recordAudit({
        userId: session.user.id,
        userEmail: session.user.email ?? undefined,
        action: "create",
        entityType: "fuel_vehicle",
        entityId: id,
        newState: { ...values, compatibleProductIds },
      }, tx)
    })
    revalidatePath(FLEET_CATALOG_PATH)
    return { ok: true, message: "Vehículo creado", data: { id } }
  } catch (e) {
    return { ok: false, message: duplicateEquipmentCodeError(e, parsed.data.code) ?? await dbErrMsg(e, "Error al crear vehículo") }
  }
}

export async function updateFuelVehicleAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  let session
  try { session = await requirePermission("admin:fleet_vehicles", FLEET_CATALOG_PATH) }
  catch { return { ok: false, message: "Sin permisos" } }

  const id = String(formData.get("id") ?? "")
  if (!id) return { ok: false, message: "ID requerido" }

  const parsed = updateFuelVehicleSchema.safeParse(vehicleFormData(formData, id))

  if (!parsed.success) {
    return { ok: false, message: "Revisa los datos", fieldErrors: parsed.error.flatten().fieldErrors }
  }

  const existing = await db.query.fuelVehicles.findFirst({ where: eq(fuelVehicles.id, id) })
  if (!existing) return { ok: false, message: "Vehículo no encontrado" }
  if (!canManageFuelVehicleWorksite(session, existing.worksiteId)) {
    return { ok: false, message: "No puedes gestionar vehículos para esta faena" }
  }
  // La faena sólo cambia por «Trasladar equipos»: la edición del padrón nunca la escribe. Se ignora la
  // que llegue en el formulario (puede venir vieja si el equipo se trasladó con la hoja abierta); el
  // equipo sigue en la que tiene en la base. La importación del padrón, en cambio, sí rechaza el cambio.
  const { id: _, worksiteId: _submittedWorksiteId, ...parsedData } = parsed.data
  const serialTaken = await serialNumberTaken(parsed.data.serialNumber, id)
  if (serialTaken) return serialTaken
  const canChangeProfile = canChangeMaintenanceProfile(session, existing.worksiteId)
  let inMaintenance = false

  try {
    const equipmentTypeId = parsed.data.equipmentTypeId ?? existing.equipmentTypeId
    const equipmentType = await db.query.fuelEquipmentTypes.findFirst({ where: eq(fuelEquipmentTypes.id, equipmentTypeId) })
    if (!equipmentType) return { ok: false, message: "El tipo de equipo no existe" }
    const { compatibleProductIds, operationalStatusReason, ...data } = vehicleValues(parsedData, equipmentType.slug)
    const statusChanged = data.operationalStatus !== undefined && data.operationalStatus !== existing.operationalStatus
    if (statusChanged && !operationalStatusReason) {
      return { ok: false, message: "Debes indicar el motivo del cambio de estado", fieldErrors: { operationalStatusReason: ["Motivo requerido al cambiar el estado"] } }
    }
    // Con el medidor que el equipo tendrá al guardar: si el formulario no lo envía, vale el actual.
    if ((data.meterType ?? existing.meterType) !== "none" && compatibleProductIds.length === 0) {
      return { ok: false, message: "Revisa los datos", fieldErrors: { compatibleProductIds: ["Selecciona al menos un producto compatible"] } }
    }
    if (!(await compatibleProductsAreValid(compatibleProductIds))) return { ok: false, message: "Hay productos compatibles inexistentes o inactivos" }
    let nextState = { ...data, updatedAt: new Date().toISOString() }
    const recalcSeries = seriesInputsChanged(existing, data)
    await db.transaction(async (tx) => {
      // Un equipo de Mantención se rige además por sus reglas: lo que el padrón dice de su
      // identidad se resuelve como en el alta y se guarda normalizado (crítica 2026-11-15, 4b).
      const identity = await resolveFleetIdentity(tx, id, {
        code: data.code === undefined ? (existing.code ?? "") : (data.code ?? ""),
        plate: formData.has("plate") ? String(formData.get("plate")) : existing.plate,
        noPlate: formData.has("noPlate") ? formData.get("noPlate") === "1" : undefined,
        equipmentTypeId,
        brandId: formData.has("brandId") ? String(formData.get("brandId")) : undefined,
        model: data.model === undefined ? (existing.model ?? "") : (data.model ?? ""),
        year: data.year ?? existing.year ?? null,
        worksiteId: existing.worksiteId,
      }, { canChangeProfile })
      if (identity && !identity.ok) throw new MaintenanceIdentityRejected(identity.fieldErrors)
      if (identity) {
        const { resolved } = identity
        nextState = { ...nextState, code: resolved.code, plate: resolved.plate, brand: resolved.brand.name, model: resolved.model, year: resolved.year ?? undefined }
        inMaintenance = true
      }
      await tx.update(fuelVehicles).set(nextState).where(eq(fuelVehicles.id, id))
      if (recalcSeries) {
        // Sin esto, las cargas siguen con el rendimiento de la unidad vieja y las
        // consultas lo rotulan con la nueva (una excavadora «4,20 L/h» que en
        // realidad era 4,20 km/L). No se borra ninguna carga: se recalcula qué
        // vale cada una con el medidor y la unidad nuevos, y las decisiones
        // tomadas con los valores viejos vuelven a revisarse.
        await lockVehicleSeries(tx, id)
        await projectWithStaleDecisions(
          tx,
          id,
          SERIES_START_INSTANT,
          { userId: session.user.id, userEmail: session.user.email ?? undefined },
          async () => { await recomputeVehicles(tx, [id]) },
        )
      }
      if (statusChanged) {
        await setVehicleOperationalStatus(tx, {
          vehicleId: id,
          status: data.operationalStatus!,
          reason: operationalStatusReason!,
          actorUserId: session.user.id,
        })
      }
      await tx.delete(fuelVehicleProducts).where(eq(fuelVehicleProducts.vehicleId, id))
      if (compatibleProductIds.length > 0) {
        await tx.insert(fuelVehicleProducts).values(compatibleProductIds.map((productId) => ({ vehicleId: id, productId })))
      }
      await recordAudit({
        userId: session.user.id,
        userEmail: session.user.email ?? undefined,
        action: "update",
        entityType: "fuel_vehicle",
        entityId: id,
        oldState: existing,
        newState: { ...nextState, compatibleProductIds, operationalStatusReason },
      }, tx)
      if (identity?.ok) {
        await applyFleetIdentity(tx, { userId: session.user.id, email: session.user.email ?? null }, identity.current, identity.resolved, "padron")
      }
    })
    revalidatePath(FLEET_CATALOG_PATH)
    // Se edita también desde la cabecera de la ficha del vehículo.
    revalidatePath("/flota")
    revalidateVehicleFicha(id)
    if (inMaintenance) revalidatePath("/mantencion/equipos")
    return { ok: true, message: "Vehículo actualizado" }
  } catch (e) {
    if (e instanceof MaintenanceIdentityRejected) return maintenanceRejection(e)
    return { ok: false, message: duplicateEquipmentCodeError(e, parsed.data.code ?? existing.code) ?? await dbErrMsg(e, "Error al actualizar") }
  }
}

/** Mismo umbral que `operationalStatusReason` (validation.ts) y que las
 *  transiciones de mantención: motivo explicable, no un click vacío. */
const MIN_REASON_LENGTH = 5
const REASON_TOO_SHORT: ActionState = {
  ok: false,
  message: "Debes indicar el motivo del cambio de estado",
  fieldErrors: { reason: ["Explica el motivo en al menos 5 caracteres"] },
}

export async function toggleFuelVehicleActiveAction(id: string, activate: boolean, reason: string): Promise<ActionState> {
  let session
  try { session = await requirePermission("admin:fleet_vehicles", FLEET_CATALOG_PATH) }
  catch { return { ok: false, message: "Sin permisos" } }

  const trimmedReason = reason.trim()
  if (trimmedReason.length < MIN_REASON_LENGTH) return REASON_TOO_SHORT

  const existing = await db.query.fuelVehicles.findFirst({ where: eq(fuelVehicles.id, id) })
  if (!existing) return { ok: false, message: "Vehículo no encontrado" }
  if (!canManageFuelVehicleWorksite(session, existing.worksiteId)) {
    return { ok: false, message: "No puedes gestionar vehículos para esta faena" }
  }

  try {
    // Control optimista (mismo patrón que loads.ts): el estado esperado viaja
    // en el WHERE, no sólo en la lectura previa — CO-025/CO-028 pedía además
    // que la baja quedara auditada, cosa que antes no pasaba en absoluto.
    const updated = await db.transaction(async (tx) => {
      const [row] = await tx.update(fuelVehicles)
        .set({ isActive: activate, updatedAt: new Date().toISOString() })
        .where(and(eq(fuelVehicles.id, id), eq(fuelVehicles.isActive, existing.isActive)))
        .returning({ id: fuelVehicles.id })
      if (!row) return null

      await recordAudit({
        userId: session.user.id,
        userEmail: session.user.email ?? undefined,
        action: "update",
        entityType: "fuel_vehicle",
        entityId: id,
        oldState: { isActive: existing.isActive },
        newState: { isActive: activate, reason: trimmedReason },
      }, tx)
      // Si está en Mantención, es su baja o su reactivación: motivo en el perfil y fila en su historial.
      const inMaintenance = existing.isActive !== activate
        ? await recordFleetActivation(tx, { userId: session.user.id }, id, activate, trimmedReason)
        : false
      return { ...row, inMaintenance }
    })
    if (!updated) {
      return { ok: false, message: "El vehículo cambió en otra sesión. Recarga antes de continuar." }
    }
    revalidatePath(FLEET_CATALOG_PATH)
    revalidatePath("/flota")
    revalidateVehicleFicha(id)
    if (updated.inMaintenance) revalidatePath("/mantencion/equipos")
    return { ok: true, message: activate ? "Vehículo activado" : "Vehículo desactivado" }
  } catch (e) {
    return { ok: false, message: await dbErrMsg(e, activate ? "Error al activar" : "Error al desactivar") }
  }
}

export async function bulkToggleFuelVehicleActiveAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  let session
  try { session = await requirePermission("admin:fleet_vehicles", FLEET_CATALOG_PATH) }
  catch { return { ok: false, message: "Sin permisos" } }

  const idsRaw = formData.get("ids") as string
  const activate = formData.get("activate") === "true"
  const reason = String(formData.get("reason") ?? "").trim()
  if (!idsRaw) return { ok: false, message: "IDs requeridos" }
  if (reason.length < MIN_REASON_LENGTH) return REASON_TOO_SHORT

  const ids = [...new Set(idsRaw.split(",").map((s) => s.trim()).filter(Boolean))]
  if (ids.length === 0) return { ok: false, message: "Selecciona al menos un vehículo" }
  if (ids.length > 100) return { ok: false, message: "Máximo 100 vehículos por operación" }

  try {
    const now = new Date().toISOString()
    const scope = worksiteScopeSql(session, fuelVehicles.worksiteId)
    const where = scope ? and(inArray(fuelVehicles.id, ids), scope) : inArray(fuelVehicles.id, ids)
    const updated = await db.transaction(async (tx) => {
      const visible = await tx.select({ id: fuelVehicles.id, isActive: fuelVehicles.isActive }).from(fuelVehicles).where(where)
      if (visible.length !== ids.length) {
        throw new Error("Uno o más vehículos no existen o están fuera de tu alcance")
      }
      const rows = await tx.update(fuelVehicles)
        .set({ isActive: activate, updatedAt: now })
        .where(where)
        .returning({ id: fuelVehicles.id })
      // Una fila de auditoría por vehículo: un resumen agregado no dice cuál
      // cambió ni desde qué estado (CO-025/CO-028).
      let inMaintenance = 0
      for (const vehicle of visible) {
        if (vehicle.isActive !== activate && await recordFleetActivation(tx, { userId: session.user.id }, vehicle.id, activate, reason)) inMaintenance++
        await recordAudit({
          userId: session.user.id,
          userEmail: session.user.email ?? undefined,
          action: "update",
          entityType: "fuel_vehicle",
          entityId: vehicle.id,
          oldState: { isActive: vehicle.isActive },
          newState: { isActive: activate, reason },
        }, tx)
      }
      return { rows, inMaintenance }
    })

    revalidatePath(FLEET_CATALOG_PATH)
    revalidatePath("/flota")
    if (updated.inMaintenance > 0) revalidatePath("/mantencion/equipos")
    return { ok: true, message: `${updated.rows.length} ${pluralize(updated.rows.length, "vehículo")} ${pluralize(updated.rows.length, activate ? "activado" : "desactivado", activate ? "activados" : "desactivados")}` }
  } catch (e) {
    return { ok: false, message: await dbErrMsg(e, activate ? "Error al activar" : "Error al desactivar") }
  }
}

export async function importFuelVehiclesFromXlsx(_prev: ActionState, formData: FormData): Promise<ActionState> {
  let session
  try { session = await requirePermission("admin:fleet_vehicles", FLEET_CATALOG_PATH) }
  catch { return { ok: false, message: "Sin permisos" } }

  const file = formData.get("file")
  if (!(file instanceof File) || file.size === 0) return { ok: false, fieldErrors: { file: ["Selecciona un archivo Excel"] } }
  if (!file.name.toLowerCase().endsWith(".xlsx")) return { ok: false, fieldErrors: { file: ["El archivo debe estar en formato .xlsx"] } }
  if (file.size > 6 * 1024 * 1024) return { ok: false, fieldErrors: { file: ["El archivo no puede superar 6 MB"] } }

  const buffer = Buffer.from(await file.arrayBuffer())
  const fileValidation = validateFileBuffer(buffer, file.size, MimeType.SPREADSHEET)
  if (fileValidation.error) return { ok: false, fieldErrors: { file: [fileValidation.error] } }

  const parsed = await parseFleetXlsx(buffer)
  if (parsed.rows.length === 0) {
    return { ok: false, message: parsed.errors[0]?.message ?? "La planilla no contiene vehículos válidos" }
  }

  const [availableWorksites, existingVehicles, equipmentTypes] = await Promise.all([
    db.query.worksites.findMany(),
    db.query.fuelVehicles.findMany(),
    db.query.fuelEquipmentTypes.findMany(),
  ])
  const worksiteByName = new Map(
    availableWorksites
      .filter((worksite) => canManageFuelVehicleWorksite(session, worksite.id))
      .map((worksite) => [worksiteMatchKey(worksite.name), worksite]),
  )
  const vehicleByPlate = new Map(existingVehicles.map((vehicle) => [normalizePlate(vehicle.plate), vehicle]))
  const errors = [...parsed.errors]
  const importable = parsed.rows.flatMap((row) => {
    const worksite = worksiteByName.get(worksiteMatchKey(row.worksiteName))
    if (!worksite) {
      errors.push({ rowIndex: row.rowIndex, field: "FAENA", message: `No existe una faena administrable que coincida con “${row.worksiteName}”` })
      return []
    }
    const existing = vehicleByPlate.get(row.plate)
    if (existing && !canManageFuelVehicleWorksite(session, existing.worksiteId)) {
      errors.push({ rowIndex: row.rowIndex, field: "PATENTE", message: "El vehículo existente no puede ser administrado desde tu alcance" })
      return []
    }
    if (existing && existing.worksiteId !== worksite.id) {
      errors.push({ rowIndex: row.rowIndex, field: "FAENA", message: USE_TRANSFER_MESSAGE })
      return []
    }
    return [{ ...row, worksiteId: worksite.id, existing, equipmentTypeSlug: fuelEquipmentTypeSlug(row.type) }]
  })

  let created = 0
  let updated = 0
  let maintenanceUpdated = false
  try {
    await db.transaction(async (tx) => {
      const equipmentTypeBySlug = new Map(equipmentTypes.map((item) => [item.slug, item]))
      const missingTypes = [...new Map(importable
        .filter((row) => !equipmentTypeBySlug.has(row.equipmentTypeSlug))
        .map((row) => [row.equipmentTypeSlug, row.type])).entries()]
      if (missingTypes.length > 0) {
        const createdTypes = missingTypes.map(([slug, name], index) => ({
          id: `fet-${nanoid()}`,
          slug,
          name,
          category: "other",
          defaultMeterType: "none",
          defaultPerformanceUnit: "not_applicable",
          description: "Tipo creado desde importación Excel; requiere revisión administrativa.",
          sortOrder: 1000 + index,
        }))
        await tx.insert(fuelEquipmentTypes).values(createdTypes)
        for (const item of createdTypes) equipmentTypeBySlug.set(item.slug, { ...item, performanceFamily: null, isSystem: false, isActive: true, createdAt: "", updatedAt: "" })
      }
      for (const row of importable) {
        const equipmentType = equipmentTypeBySlug.get(row.equipmentTypeSlug)!
        // Campos identificatorios: los únicos que trae la planilla y los únicos
        // que puede pisar una reimportación (contrato de fleet-xlsx-import.ts).
        const values = {
          plate: row.plate,
          code: row.code,
          type: equipmentType.slug,
          equipmentTypeId: equipmentType.id,
          brand: row.brand,
          model: row.model,
          year: row.year,
          worksiteId: row.worksiteId,
        }
        // Sólo semillas para el alta: `meterType` y `performanceUnit` son
        // editables por vehículo. Incluirlos en el UPDATE devolvía cada equipo
        // ajustado a mano al default de su tipo en cada reimportación, y con
        // `not_applicable` el vehículo desaparecía del costo por km/hora.
        const defaultsForNewVehicle = {
          meterType: equipmentType.defaultMeterType,
          performanceUnit: equipmentType.defaultPerformanceUnit,
        }
        if (row.existing) {
          // Un equipo de Mantención pasa por sus reglas también aquí: sin esto, la planilla
          // podía pasar a un tipo de otra unidad (o sin medidor) un equipo con registros, y
          // dejaba su marca en texto libre (crítica 2026-11-15, paso 4b). La marca y «Sin
          // patente» del perfil se conservan: la planilla trae texto, no la lista cerrada.
          const identity = await resolveFleetIdentity(tx, row.existing.id, {
            code: row.code ?? "",
            plate: row.plate,
            equipmentTypeId: equipmentType.id,
            model: row.model ?? "",
            year: row.year ?? null,
            worksiteId: row.worksiteId,
          }, { canChangeProfile: false })
          if (identity && !identity.ok) {
            const [field, message] = Object.entries(identity.fieldErrors)[0] ?? ["code", "No cumple las reglas de Mantención"]
            errors.push({ rowIndex: row.rowIndex, field: IMPORT_COLUMN_BY_FIELD[field] ?? "CODIGO", message: `Equipo de Mantención: ${message}` })
            continue
          }
          // La faena no se escribe: una fila con otra faena se rechazó arriba (sólo cambia por traslado).
          const { worksiteId: _worksiteId, ...identityValues } = values
          const rowValues = identity
            ? { ...identityValues, code: identity.resolved.code, plate: identity.resolved.plate, brand: identity.resolved.brand.name, model: identity.resolved.model, year: identity.resolved.year }
            : identityValues
          updated++
          await tx.update(fuelVehicles).set({ ...rowValues, updatedAt: new Date().toISOString() }).where(eq(fuelVehicles.id, row.existing.id))
          if (identity) {
            maintenanceUpdated = true
            await applyFleetIdentity(tx, { userId: session.user.id, email: session.user.email ?? null }, identity.current, identity.resolved, "padron_import")
          }
        } else {
          created++
          const vehicleId = nanoid()
          const startedAt = new Date().toISOString()
          await tx.insert(fuelVehicles).values({ id: vehicleId, ...values, ...defaultsForNewVehicle })
          await tx.insert(fuelVehicleOperationalIntervals).values({
            id: nanoid(),
            vehicleId,
            status: "operativo",
            startedAt,
            reason: `Alta mediante importación Excel ${file.name}`,
            changedBy: session.user.id,
          })
        }
      }
      // La auditoría comparte la transacción: una importación que crea y pisa
      // equipos no puede confirmarse sin rastro (TRV-7).
      await recordAudit({
        userId: session.user.id,
        userEmail: session.user.email ?? undefined,
        action: "update",
        entityType: "fuel_vehicle",
        entityId: "import_xlsx",
        newState: { fileName: file.name, created, updated, skipped: errors.length },
      }, tx)
    })
  } catch (error) {
    return { ok: false, message: duplicateEquipmentCodeError(error, null) ?? await dbErrMsg(error, "No se pudieron importar los vehículos") }
  }

  const skipped = errors.length
  revalidatePath(FLEET_CATALOG_PATH)
  revalidatePath("/flota")
  if (maintenanceUpdated) revalidatePath("/mantencion/equipos")
  return {
    ok: true,
    message: `Importados: ${created} creados, ${updated} actualizados, ${skipped} omitidos`,
    data: { created, updated, skipped, errors: errors.slice(0, 20).map((error) => `Fila ${error.rowIndex}, ${error.field}: ${error.message}`), totalErrors: errors.length },
  }
}
