/** Alta de un equipo o incorporación de un vehículo de la flota (applyCreate, createEquipment). */

import { and, eq, isNull } from "drizzle-orm"
import { db, type Tx } from "@/db"
import { fuelEquipmentTypes, fuelVehicleOperationalIntervals, fuelVehicleWorksiteIntervals, fuelVehicles, mantEquipmentProfiles, users, worksites } from "@/db/schema"
import { isUniqueViolation } from "@/lib/action-error"
import { USE_TRANSFER_MESSAGE, transferVehiclesTx } from "@/lib/services/fleet-transfers"
import { recordAudit } from "@/lib/audit"
import { nanoid } from "@/lib/id"
import { logger } from "@/lib/logger"
import { isRouteOperational } from "@/lib/services/module-toggles"
import { EQUIPMENT_OUT_OF_SCOPE, actorEquipmentScope, isWorksiteInScope } from "../access"
import { diffEquipmentFields, summarizeChanges, writeEquipmentHistory, type EquipmentFields } from "../equipment-history"
import { NEW_WORKSITE, equipmentFailure, resolveEquipment, type EquipmentInput, type EquipmentResult, type FieldErrors, type ResolvedEquipment, type VehicleIdentity } from "../equipment-resolve"
import { todayInChile } from "@/lib/utils"
import { FUEL_VEHICLE_CODE_UNIQUE, duplicateEquipmentCodeMessage } from "@/lib/services/fleet-vehicle-code"
import { fleetCalceConflicts } from "./fleet-calce"
import { type EquipmentActor, NEW_WORKSITE_NOT_ALLOWED, TRANSFER_PERMISSION, auditState } from "./shared"

/** Índice único de la patente en la flota compartida. */
const PLATE_UNIQUE = "fuel_vehicles_plate_unique"

/** Motivo con que queda registrado el traslado que nace al incorporar un vehículo a otra faena. */
export const INCORPORATION_TRANSFER_REASON = "Incorporación a Mantención de equipos"

/** Mientras «Traslados» está apagado (antes de reconstruir el pasado) no nace ningún traslado. */
export const INCORPORATION_TRANSFERS_DISABLED = "Los traslados aún no están habilitados: incorpóralo en su faena actual."

/** El traslado de hoy no sería posterior a la llegada: el formulario no deja elegir otra fecha. */
export const INCORPORATION_ARRIVED_TODAY = "El equipo llegó a su faena actual hoy: espera a mañana o regístralo con «Trasladar equipos»."

/** El traslado de una incorporación fue rechazado: aborta la transacción y se informa como error de la faena. */
class IncorporationTransferRejected extends Error {}

/**
 * «Nuevo equipo» sobre un vehículo de la flota cuyos datos no calzan (UI-EQ-1): no se escribe nada y no se traslada.
 * Lleva un error por campo para que el formulario lo marque donde corresponde.
 */
class FleetCalceRejected extends Error {
  readonly fieldErrors: FieldErrors
  constructor(fieldErrors: FieldErrors, message: string) {
    super(message)
    this.fieldErrors = fieldErrors
  }
}

/** PK del perfil: el vehículo ya entró a la mantención (dos «incorporar» a la vez). */
const PROFILE_PK = "mant_equipment_profiles_pkey"

/**
 * Traduce una violación única al campo que la causó. Atribuir toda violación a
 * la patente mandaba a corregir un campo que no tenía nada que ver.
 */
function uniqueFailure(error: unknown, codeHint?: string | null): { ok: false; message: string; fieldErrors: FieldErrors } | null {
  if (!isUniqueViolation(error)) return null
  // Índice del código normalizado: «KA-071» y «KA-71» son el mismo equipo (el pre-chequeo no los distingue).
  if (isUniqueViolation(error, FUEL_VEHICLE_CODE_UNIQUE)) return equipmentFailure({ code: duplicateEquipmentCodeMessage(codeHint) })
  if (isUniqueViolation(error, PLATE_UNIQUE)) return equipmentFailure({ plate: "Esa patente ya está en otro equipo." })
  if (isUniqueViolation(error, PROFILE_PK)) {
    return equipmentFailure({ code: "Ese vehículo ya está en la mantención: recarga la página y vuelve a intentarlo." })
  }
  logger.warn("[mantencion/equipos] violación única no prevista al guardar un equipo", error)
  return equipmentFailure({}, "No se pudo guardar: otro equipo con los mismos datos ya existe. Recarga la página y vuelve a intentarlo.")
}

/**
 * Escribe un alta: inserta el vehículo (o incorpora el que ya estaba en la
 * flota) y su perfil. Lo comparten el formulario y la importación.
 */
export async function applyCreate(
  tx: Tx,
  actor: EquipmentActor,
  resolved: ResolvedEquipment,
  incorporate: VehicleIdentity | null,
  /** `fleet`: «Incorporar desde la flota» (sólo ficha de mantención; la flota no cambia). */
  origin: "create" | "import" | "fleet",
  /**
   * `transfersEnabled`: el submódulo «Traslados» está encendido (`isRouteOperational`). Se lee
   * ANTES de la transacción y llega aquí; sin él, incorporar a otra faena se rechaza.
   */
  options: { transfersEnabled?: boolean } = {},
): Promise<{ vehicleId: string; incorporated: boolean }> {
  if (!resolved.worksite.id) throw new Error("La faena del equipo no se resolvió.")
  const worksiteId = resolved.worksite.id
  const now = new Date().toISOString()
  const vehicleId = incorporate?.id ?? nanoid()
  const sharedValues = {
    code: resolved.code,
    plate: resolved.plate,
    type: resolved.type.slug,
    equipmentTypeId: resolved.type.id,
    brand: resolved.brand.name,
    model: resolved.model,
    year: resolved.year,
    worksiteId: resolved.worksite.id,
  }
  let before: EquipmentFields | null = null
  // Lo que la flota guarda del vehículo que se incorpora: el historial y la auditoría lo dicen así (UI-EQ-1).
  let fields: EquipmentFields = resolved.fields
  if (incorporate) {
    // FOR SHARE, sin escribir: un traslado toma FOR UPDATE sobre la flota, así que espera a que confirme esta alta. El
    // historial y la auditoría de esta transacción dicen la faena que se leyó aquí, no la que un traslado deja a mitad.
    const [row] = await tx
      .select({
        code: fuelVehicles.code, plate: fuelVehicles.plate, brand: fuelVehicles.brand, model: fuelVehicles.model,
        year: fuelVehicles.year, typeName: fuelEquipmentTypes.name, worksiteName: worksites.name, worksiteId: fuelVehicles.worksiteId,
        equipmentTypeId: fuelVehicles.equipmentTypeId,
      })
      .from(fuelVehicles)
      .innerJoin(fuelEquipmentTypes, eq(fuelEquipmentTypes.id, fuelVehicles.equipmentTypeId))
      .innerJoin(worksites, eq(worksites.id, fuelVehicles.worksiteId))
      .where(eq(fuelVehicles.id, vehicleId))
      .limit(1)
      .for("share", { of: fuelVehicles })
    if (row) {
      before = {
        code: row.code ?? "", plate: row.plate, noPlate: false, type: row.typeName, unit: null, brand: row.brand ?? "",
        model: row.model, year: row.year, worksite: row.worksiteName, schedule: null, initialReading: null, initialReadingDate: null,
      }
    }
    if (origin === "create") {
      // UI-EQ-1: «Nuevo equipo» no pisa la flota. Código, patente, tipo y faena tienen que coincidir con los de la flota:
      // si no, se rechaza sin escribir nada y sin trasladar (la faena sólo cambia con `transferVehiclesTx`, desde
      // «Trasladar equipos»). Modelo y año son de la flota y el alta no los escribe.
      if (!row) throw new Error("El vehículo de la flota ya no existe: recarga la página.")
      const conflicts = fleetCalceConflicts(
        { code: resolved.code, plate: resolved.plate, equipmentTypeId: resolved.type.id, worksiteId, model: resolved.model ?? "", year: resolved.year },
        {
          code: row.code, plate: row.plate, equipmentTypeId: row.equipmentTypeId, typeName: row.typeName,
          worksiteId: row.worksiteId, worksiteName: row.worksiteName, model: row.model, year: row.year,
        },
      )
      if (Object.keys(conflicts).length > 0) {
        throw new FleetCalceRejected(conflicts, `${row.code ?? row.plate} ya está en la flota con otros datos: no se incorporó ni se cambió nada.`)
      }
      fields = {
        ...resolved.fields, code: row.code ?? resolved.fields.code, plate: row.plate, type: row.typeName, worksite: row.worksiteName,
        model: row.model, year: row.year,
      }
    }
    // Tramo de traslado: «create» ya no lo alcanza (una faena distinta se rechaza antes, en `FleetCalceRejected`). Lo siguen
    // usando «import» y «fleet». No se borra en este paquete.
    if (origin !== "create" && row && row.worksiteId !== worksiteId) {
      if (!options.transfersEnabled) throw new IncorporationTransferRejected(INCORPORATION_TRANSFERS_DISABLED)
      // Mover el equipo de faena es un traslado: sin `flota:transfer` no se hace, aunque quien incorpora administre Mantención (FLO-1).
      if (!actor.permissions?.includes(TRANSFER_PERMISSION)) throw new IncorporationTransferRejected(USE_TRANSFER_MESSAGE)
      const today = todayInChile()
      const [openStay] = await tx.select({ startedOn: fuelVehicleWorksiteIntervals.startedOn })
        .from(fuelVehicleWorksiteIntervals)
        .where(and(eq(fuelVehicleWorksiteIntervals.vehicleId, vehicleId), isNull(fuelVehicleWorksiteIntervals.endedOn)))
        .limit(1)
      if (openStay?.startedOn && openStay.startedOn >= today) throw new IncorporationTransferRejected(INCORPORATION_ARRIVED_TODAY)
      // «Autorizado por: quien incorpora» (spec): la persona, no el módulo.
      const [person] = await tx.select({ name: users.name, email: users.email }).from(users).where(eq(users.id, actor.userId)).limit(1)
      const outcome = await transferVehiclesTx(tx, { userId: actor.userId, email: actor.email, scope: actor.scope ?? "all" }, {
        toWorksiteId: resolved.worksite.id,
        effectiveDate: today,
        reason: INCORPORATION_TRANSFER_REASON,
        authorizedBy: person?.name.trim() || person?.email || actor.email || "",
        vehicleIds: [vehicleId],
      }, today)
      if (!outcome.ok) {
        throw new IncorporationTransferRejected(
          outcome.rowErrors?.[vehicleId] ?? outcome.fieldErrors?.toWorksiteId ?? Object.values(outcome.fieldErrors ?? {})[0] ?? outcome.message,
        )
      }
    }
    // «Nuevo equipo» sobre un vehículo que calza no escribe la flota (UI-EQ-1).
    if (origin !== "create") {
      // «Incorporar desde la flota» sólo crea la ficha: el texto libre de marca de la flota se conserva.
      // La faena no se escribe aquí: si cambia, ya la movió el traslado.
      const { worksiteId: _worksiteId, ...sharedWithoutWorksite } = sharedValues
      const { brand: _fleetBrand, ...fleetSafe } = sharedWithoutWorksite
      await tx.update(fuelVehicles).set({ ...(origin === "fleet" ? fleetSafe : sharedWithoutWorksite), updatedAt: now }).where(eq(fuelVehicles.id, vehicleId))
    }
  } else {
    // `meterType` y `performanceUnit` sólo se siembran en el alta: son editables por vehículo.
    await tx.insert(fuelVehicles).values({
      id: vehicleId, ...sharedValues, meterType: resolved.type.meterType, performanceUnit: resolved.type.performanceUnit, isActive: true,
    })
    await tx.insert(fuelVehicleOperationalIntervals).values({
      id: nanoid(), vehicleId, status: "operativo", startedAt: now, reason: "Alta en Mantención de equipos", changedBy: actor.userId,
    })
  }
  await tx.insert(mantEquipmentProfiles).values({
    vehicleId,
    brandId: resolved.brand.id,
    // La unidad de Mantención se fija en el alta: la que se eligió (`km` u `h`) o, si no, la de su tipo (`equipment-unit.ts`).
    unit: resolved.unit,
    scheduleId: resolved.schedule?.id ?? null,
    initialReading: resolved.initialReading,
    initialReadingDate: resolved.initialReadingDate,
    noPlate: resolved.noPlate,
    updatedBy: actor.userId,
  })
  // «Nuevo equipo» no escribe la marca de texto de la flota: la del formulario va al perfil de Mantención. Por eso la marca de
  // la flota no es referencia del diff; si lo fuera, el historial diría «Marca: VOLVO → Scania» aunque la flota no cambió.
  const reference = before && origin === "create" ? { ...before, brand: fields.brand } : before
  const changes = reference ? diffEquipmentFields(reference, fields) : {}
  const summary = origin === "import"
    ? (incorporate ? "Incorporado a la mantención desde la planilla de importación" : "Creado desde la planilla de importación")
    : origin === "fleet" ? "Incorporado a la mantención desde la flota"
    : incorporate ? "Equipo incorporado a la mantención desde la flota" : "Equipo creado"
  await writeEquipmentHistory(tx, {
    vehicleId,
    action: origin === "import" ? "import" : "create",
    summary: incorporate && Object.keys(changes).length ? `${summary} · ${summarizeChanges(changes)}` : summary,
    changes,
    userId: actor.userId,
  })
  await recordAudit({
    userId: actor.userId,
    userEmail: actor.email ?? undefined,
    action: "create",
    entityType: "mant_equipment",
    entityId: vehicleId,
    entityCode: resolved.code,
    newState: { ...auditState(fields), incorporated: !!incorporate, origin },
    worksiteId: resolved.worksite.id,
  }, tx)
  return { vehicleId, incorporated: !!incorporate }
}

/** Alta de un equipo (o incorporación de un vehículo que ya estaba en la flota). */
export async function createEquipment(
  actor: EquipmentActor,
  input: EquipmentInput,
): Promise<EquipmentResult<{ vehicleId: string; incorporated: boolean }>> {
  const scope = actorEquipmentScope(actor)
  if (input.worksiteId === NEW_WORKSITE) return equipmentFailure({ worksiteId: NEW_WORKSITE_NOT_ALLOWED })
  // Fuera de la transacción: la lectura de interruptores usa su propia conexión.
  const transfersEnabled = await isRouteOperational("/flota/traslados")
  try {
    return await db.transaction(async (tx) => {
      const resolved = await resolveEquipment(tx, input, { current: null })
      if (!resolved.ok) return equipmentFailure(resolved.fieldErrors)
      if (!resolved.value.worksite.id) return equipmentFailure({ worksiteId: NEW_WORKSITE_NOT_ALLOWED })
      if (!isWorksiteInScope(scope, resolved.value.worksite.id)) return equipmentFailure({ worksiteId: EQUIPMENT_OUT_OF_SCOPE })
      // Incorporar un vehículo de la flota también lo puede trasladar: su faena ACTUAL
      // tiene que ser del alcance de quien lo incorpora (auditoría I-2).
      if (resolved.incorporate && !isWorksiteInScope(scope, resolved.incorporate.worksiteId)) {
        return equipmentFailure({ code: "Ese vehículo es de una faena que no administras: no puedes incorporarlo." })
      }
      const data = await applyCreate(tx, actor, resolved.value, resolved.incorporate, "create", { transfersEnabled })
      return { ok: true as const, data, message: data.incorporated ? "El vehículo ya estaba en la flota: se incorporó a la mantención." : "Equipo creado." }
    })
  } catch (error) {
    if (error instanceof FleetCalceRejected) return equipmentFailure(error.fieldErrors, error.message)
    if (error instanceof IncorporationTransferRejected) return equipmentFailure({ worksiteId: error.message })
    const mapped = uniqueFailure(error, input.code)
    if (mapped) return mapped
    throw error
  }
}
