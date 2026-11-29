import { and, eq, isNull, sql } from "drizzle-orm"
import { db, type Tx } from "@/db"
import {
  fuelEquipmentTypes, fuelVehicleOperationalIntervals, fuelVehicleWorksiteIntervals, fuelVehicles, mantEquipmentProfiles,
  users, worksites,
} from "@/db/schema"
import { isUniqueViolation } from "@/lib/action-error"
import { USE_TRANSFER_MESSAGE, transferVehiclesTx } from "@/lib/services/fleet-transfers"
import { recordAudit } from "@/lib/audit"
import { nanoid } from "@/lib/id"
import { logger } from "@/lib/logger"
import { isRouteOperational } from "@/lib/services/module-toggles"
import { isValidReason, reasonRequiredMessage } from "@/lib/validation/reason-thresholds"
import { EQUIPMENT_OUT_OF_SCOPE, actorEquipmentScope, isWorksiteInScope } from "./access"
import {
  EQUIPMENT_FIELD_LABELS, diffEquipmentFields, summarizeChanges, writeEquipmentHistory, type EquipmentFields, type MantActor,
} from "./equipment-history"
import {
  NEW_WORKSITE, equipmentFailure, loadEquipmentCurrent, loadScheduleCatalog, plateKey, resolveEquipment, resolveEquipmentPlan, resolvePriorPreventive,
  type EquipmentCurrent, type EquipmentInput, type EquipmentPlanInput, type EquipmentResult, type FieldErrors, type ResolvedEquipment,
  type VehicleIdentity,
} from "./equipment-resolve"
import { unitName } from "@/lib/mantencion/format"
import { nameKey, normalizeCode, resolvePlate } from "@/lib/mantencion/normalize"
import { maintenanceUnitOfMeter } from "@/lib/mantencion/padron-identity"
import { getCurrentScheduleSnapshots } from "./schedule-versions"
import { todayInChile } from "@/lib/utils"
import { FUEL_VEHICLE_CODE_UNIQUE, duplicateEquipmentCodeMessage } from "@/lib/services/fleet-vehicle-code"

export { NEW_WORKSITE, countEquipmentRecords, hasMaintenanceProfile } from "./equipment-resolve"
export type { EquipmentCurrent, EquipmentInput, EquipmentPlanInput, EquipmentResult, FieldErrors, ResolvedEquipment } from "./equipment-resolve"

/**
 * Escritura de equipos (§10): alta (o incorporación de un vehículo que ya
 * estaba en la flota), edición, baja y reactivación, con historial y auditoría
 * en la MISMA transacción. Es la ÚNICA puerta de escritura; la validación vive
 * en `equipment-resolve.ts`. El permiso `mant:equipment:manage` lo exige la
 * acción que llama, y el alcance de faenas llega en `MantActor.scope`: un
 * encargado no global no puede tocar equipos de otra faena por id.
 *
 * Desde la crítica del 2026-11-15 (paso 4b) la identidad de un equipo que ya existe —código,
 * patente, tipo, marca, modelo, año y faena— se edita en un solo lugar, el padrón de Vehículos,
 * que pasa por `resolveFleetIdentity` y `applyFleetIdentity` con estas mismas reglas. Mantención
 * edita lo suyo: pauta, lectura inicial y baja (`updateEquipmentPlan`).
 */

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
 * El formulario de equipo no crea faenas: el equipo se asigna a una que ya existe. Antes ofrecía «Nueva faena…» y,
 * tras la unificación de faenas, reabría el riesgo de duplicados («Santa Fe» frente a «Santa Fé»). Una faena nueva se
 * crea en Administración › Faenas. (La importación desde Excel conserva su propia vía, con casilla de confirmación.)
 */
const NEW_WORKSITE_NOT_ALLOWED = "No puedes crear faenas nuevas desde un equipo: elige una de las faenas existentes. Las faenas nuevas se crean en Administración › Faenas."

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

/** Faena actual del vehículo: la del ANTERIOR estado, antes de aplicar cambios. */
async function currentWorksiteId(client: Pick<Tx, "select">, vehicleId: string): Promise<string | null> {
  const [row] = await client.select({ worksiteId: fuelVehicles.worksiteId }).from(fuelVehicles).where(eq(fuelVehicles.id, vehicleId)).limit(1)
  return row?.worksiteId ?? null
}

function auditState(fields: EquipmentFields) {
  return { ...fields } as Record<string, unknown>
}

/** Permiso de la flota que mueve un equipo entre faenas («Trasladar equipos»). */
const TRANSFER_PERMISSION = "flota:transfer"

/**
 * Quien escribe un equipo. `permissions` son los permisos de su cuenta, tal como los da la sesión: cambiar la faena
 * de un equipo de la flota exige `flota:transfer` (FLO-1). Sin ellos, quien no los trae no puede trasladar.
 */
export interface EquipmentActor extends MantActor {
  permissions?: readonly string[]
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

/** Lo que la flota guarda de un vehículo que calza con lo que escribe «Nuevo equipo». */
export interface FleetCalceFacts {
  code: string | null
  plate: string
  equipmentTypeId: string
  typeName: string
  worksiteId: string
  worksiteName: string
  model: string | null
  year: number | null
}

/** Modelo para comparar: sin tildes, en minúsculas y sin espacios («FH 460» = «fh460»). */
const modelKey = (value: string) => nameKey(value).replace(/\s+/g, "")

/**
 * Diferencias entre lo que escribe «Nuevo equipo» y la flota, para un vehículo que calza por código o patente (UI-EQ-1).
 * Mismo criterio que la importación (`fleetConflicts`): código, patente, tipo y faena son de la flota compartida y el alta
 * no los cambia. El modelo y el año también son de la flota: el alta no los escribe, así que un valor escrito que no calza
 * se rechaza con su motivo y no se pierde en silencio. Un campo vacío no es una diferencia. Devuelve un mensaje por campo;
 * vacío = calza.
 */
export function fleetCalceConflicts(
  typed: { code: string; plate: string; equipmentTypeId: string; worksiteId: string; model: string; year: number | null },
  fleet: FleetCalceFacts,
): FieldErrors {
  const errors: FieldErrors = {}
  const label = fleet.code ?? fleet.plate
  if (typed.code && normalizeCode(fleet.code ?? "") !== typed.code) {
    errors.code = fleet.code
      ? `La patente ${fleet.plate} es del equipo ${fleet.code} en la flota: usa ese código.`
      : `La patente ${fleet.plate} es de un vehículo de la flota sin código: asígnale su código en Vehículos.`
  }
  if (typed.plate && plateKey(typed.plate) !== plateKey(fleet.plate)) {
    errors.plate = `La patente de ${label} es ${fleet.plate} en la flota: no se cambia desde aquí. Corrígela en Vehículos.`
  }
  if (typed.equipmentTypeId && typed.equipmentTypeId !== fleet.equipmentTypeId) {
    errors.equipmentTypeId = `${label} es «${fleet.typeName}» en la flota: el tipo no se cambia desde aquí. Cámbialo en Vehículos.`
  }
  if (typed.worksiteId && typed.worksiteId !== fleet.worksiteId) {
    errors.worksiteId = `La faena de ${label} es ${fleet.worksiteName}. ${USE_TRANSFER_MESSAGE}`
  }
  if (typed.model.trim() && modelKey(typed.model) !== modelKey(fleet.model ?? "")) {
    errors.model = fleet.model
      ? `El modelo de ${label} en la flota es ${fleet.model}: no se cambia desde aquí. Corrígelo en Vehículos.`
      : `La flota no tiene modelo para ${label}: no se completa desde aquí. Complétalo en Vehículos.`
  }
  if (typed.year !== null && typed.year !== fleet.year) {
    errors.year = fleet.year !== null
      ? `El año de ${label} en la flota es ${fleet.year}: no se cambia desde aquí. Corrígelo en Vehículos.`
      : `La flota no tiene año para ${label}: no se completa desde aquí. Complétalo en Vehículos.`
  }
  return errors
}

/** Un equipo de la flota que «Nuevo equipo» puede incorporar, tal como lo muestra el formulario (UI-EQ-1). */
export interface FleetCalceMatch {
  vehicleId: string
  code: string | null
  plate: string
  /** La flota lo tiene «Sin patente»: su patente es el código. */
  noPlate: boolean
  equipmentTypeId: string
  typeName: string
  worksiteId: string
  worksiteName: string
  model: string | null
  year: number | null
  /** Diferencias con lo escrito. Vacío = calza: el formulario bloquea la identidad y la faena. */
  conflicts: string[]
}

/** Lo que dice la flota de un código o una patente que escribe «Nuevo equipo». Sólo lectura. */
export type FleetCalceLookup =
  | { kind: "none" }
  | { kind: "outside"; message: string }
  | { kind: "match"; match: FleetCalceMatch; canTransfer: boolean }

/**
 * Mensaje genérico para un vehículo fuera de las faenas de quien consulta: no dice ni su código, ni su patente, ni su faena
 * ni su tipo. Confirma sólo que el código o la patente ya están en uso, lo mismo que el rechazo del alta.
 */
export const FLEET_CALCE_OUTSIDE = "Ese código o patente ya está en la flota de una faena que no administras: no puedes usarlo para incorporar un equipo."

async function loadFleetCalceRows(client: Pick<Tx, "select">) {
  const rows = await client
    .select({
      id: fuelVehicles.id, code: fuelVehicles.code, plate: fuelVehicles.plate, isActive: fuelVehicles.isActive,
      equipmentTypeId: fuelVehicles.equipmentTypeId, typeName: fuelEquipmentTypes.name, typeActive: fuelEquipmentTypes.isActive,
      worksiteId: fuelVehicles.worksiteId, worksiteName: worksites.name, worksiteActive: worksites.isActive,
      model: fuelVehicles.model, year: fuelVehicles.year, profile: mantEquipmentProfiles.vehicleId,
    })
    .from(fuelVehicles)
    .innerJoin(fuelEquipmentTypes, eq(fuelEquipmentTypes.id, fuelVehicles.equipmentTypeId))
    .innerJoin(worksites, eq(worksites.id, fuelVehicles.worksiteId))
    .leftJoin(mantEquipmentProfiles, eq(mantEquipmentProfiles.vehicleId, fuelVehicles.id))
  return rows.map((row) => ({ ...row, hasProfile: row.profile !== null }))
}

/**
 * Consulta de calce de «Nuevo equipo»: ¿el código o la patente que se escribe ya están en la flota? Usa el mismo criterio
 * que el alta (`resolveEquipment`: primero el código, si no la patente) y no escribe nada. Un vehículo fuera de las faenas
 * de quien consulta da sólo el mensaje genérico. Con perfil o dado de baja no hay incorporación: no se muestra aviso y el
 * alta explica el motivo al enviar.
 */
export async function lookupFleetCalce(
  actor: EquipmentActor,
  input: { code: string; plate: string; noPlate: boolean; equipmentTypeId: string; worksiteId: string; model: string; year: number | null },
): Promise<FleetCalceLookup> {
  const code = normalizeCode(input.code)
  if (!code) return { kind: "none" }
  const plateResult = resolvePlate(input.plate, code, input.noPlate)
  const plate = plateResult.ok ? plateResult.plate : ""
  const fleet = await loadFleetCalceRows(db)
  const codeHits = fleet.filter((row) => row.code !== null && normalizeCode(row.code) === code)
  const plateHits = plate ? fleet.filter((row) => plateKey(row.plate) === plate) : []
  const candidate = codeHits[0] ?? plateHits[0]
  if (!candidate) return { kind: "none" }
  if (!isWorksiteInScope(actorEquipmentScope(actor), candidate.worksiteId)) return { kind: "outside", message: FLEET_CALCE_OUTSIDE }
  if (candidate.hasProfile || !candidate.isActive) return { kind: "none" }
  const conflicts = Object.values(fleetCalceConflicts(
    { code, plate, equipmentTypeId: input.equipmentTypeId, worksiteId: input.worksiteId, model: input.model, year: input.year },
    candidate,
  ))
  // Un tipo o una faena inactivos no se pueden elegir en el formulario: el aviso lo dice aquí, en vez de bloquear campos
  // que después el alta rechazaría sin explicarlo.
  if (!candidate.typeActive) conflicts.push(`El tipo «${candidate.typeName}» está inactivo: no se puede incorporar el equipo hasta reactivarlo.`)
  if (!candidate.worksiteActive) conflicts.push(`La faena ${candidate.worksiteName} está inactiva: no se puede incorporar el equipo hasta reactivarla.`)
  const canTransfer = (actor.permissions ?? []).includes(TRANSFER_PERMISSION) && await isRouteOperational("/flota/traslados")
  return {
    kind: "match",
    canTransfer,
    match: {
      vehicleId: candidate.id,
      code: candidate.code,
      plate: candidate.plate,
      noPlate: candidate.code !== null && normalizeCode(candidate.plate) === normalizeCode(candidate.code),
      equipmentTypeId: candidate.equipmentTypeId,
      typeName: candidate.typeName,
      worksiteId: candidate.worksiteId,
      worksiteName: candidate.worksiteName,
      model: candidate.model?.trim() || null,
      year: candidate.year,
      conflicts,
    },
  }
}

export interface EquipmentStatusInput {
  active: boolean
  /** Motivo de la baja; obligatorio al desactivar. */
  retiredReason: string
}

function historyActionFor(changes: Record<string, unknown>): "update" | "schedule_change" | "initial_reading" {
  const keys = Object.keys(changes)
  if (keys.length === 1 && keys[0] === "Pauta") return "schedule_change"
  if (keys.length > 0 && keys.every((key) => key === "Lectura inicial" || key === "Fecha de la lectura inicial")) return "initial_reading"
  return "update"
}

/** Resumen del historial de una asignación de pauta (la comparten edición y asignación masiva). */
export function scheduleChangeSummary(before: string | null, after: string | null): string {
  if (after && before) return `Pauta asignada: «${after}» (antes «${before}»)`
  if (after) return `Pauta asignada: «${after}»`
  return `Pauta quitada: «${before ?? ""}»`
}

/** Aplica los cambios de ficha de un equipo existente; devuelve si hubo alguno. */
export async function applyUpdate(
  tx: Tx,
  actor: MantActor,
  current: EquipmentCurrent,
  resolved: ResolvedEquipment,
  origin: "update" | "import",
): Promise<boolean> {
  const changes = diffEquipmentFields(current.fields, resolved.fields)
  if (Object.keys(changes).length === 0) return false
  if (!resolved.worksite.id) throw new Error("La faena del equipo no se resolvió.")
  // Red de seguridad: la validación de filas ya rechaza un cambio de faena; si uno llegara hasta aquí, no se escribe.
  if (EQUIPMENT_FIELD_LABELS.worksite in changes) throw new Error(USE_TRANSFER_MESSAGE)
  const now = new Date().toISOString()
  // El medidor de Combustible sólo se reescribe si cambia la unidad DEL TIPO (tipo anterior frente al nuevo), como antes.
  // La unidad de Mantención del equipo va en su perfil y esto no la toca: un camión en horas con tipo de odómetro
  // no debe disparar aquí una escritura de Combustible en cada importación.
  const [previousType] = await tx.select({ meterType: fuelEquipmentTypes.defaultMeterType }).from(fuelEquipmentTypes)
    .where(eq(fuelEquipmentTypes.id, current.equipmentTypeId)).limit(1)
  const typeUnitChanged = maintenanceUnitOfMeter(previousType?.meterType ?? "none") !== resolved.type.unit
  const unitChanged = resolved.unit !== current.unit
  await tx.update(fuelVehicles).set({
    code: resolved.code,
    plate: resolved.plate,
    type: resolved.type.slug,
    equipmentTypeId: resolved.type.id,
    brand: resolved.brand.name,
    model: resolved.model,
    year: resolved.year,
    // La faena no se escribe: sólo cambia por traslado (la planilla ya rechaza la fila que la cambia).
    // Cambiar a un tipo de otra unidad (sólo posible sin registros) lleva sus defaults de medidor.
    ...(typeUnitChanged ? { meterType: resolved.type.meterType, performanceUnit: resolved.type.performanceUnit } : {}),
    updatedAt: now,
  }).where(eq(fuelVehicles.id, current.vehicleId))
  await tx.update(mantEquipmentProfiles).set({
    brandId: resolved.brand.id,
    scheduleId: resolved.schedule?.id ?? null,
    initialReading: resolved.initialReading,
    initialReadingDate: resolved.initialReadingDate,
    noPlate: resolved.noPlate,
    // Con un cambio de unidad, el perfil sube su `updated_at` (la ETag del historial de la app del mecánico lo usa).
    ...(unitChanged ? { unit: resolved.unit } : {}),
    updatedAt: now,
    updatedBy: actor.userId,
  }).where(eq(mantEquipmentProfiles.vehicleId, current.vehicleId))
  const action = origin === "import" ? "import" : historyActionFor(changes)
  await writeEquipmentHistory(tx, {
    vehicleId: current.vehicleId,
    action,
    summary: action === "schedule_change"
      ? scheduleChangeSummary(current.fields.schedule, resolved.fields.schedule)
      : `${origin === "import" ? "Actualizado por importación" : "Editado"} · ${summarizeChanges(changes)}`,
    changes,
    userId: actor.userId,
  })
  await recordAudit({
    userId: actor.userId,
    userEmail: actor.email ?? undefined,
    action: "update",
    entityType: "mant_equipment",
    entityId: current.vehicleId,
    entityCode: resolved.code,
    oldState: auditState(current.fields),
    newState: auditState(resolved.fields),
    worksiteId: resolved.worksite.id,
  }, tx)
  return true
}

async function applyRetire(tx: Tx, actor: MantActor, vehicleId: string, code: string, reason: string) {
  const now = new Date().toISOString()
  await tx.update(fuelVehicles).set({ isActive: false, updatedAt: now }).where(eq(fuelVehicles.id, vehicleId))
  await tx.update(mantEquipmentProfiles).set({ retiredReason: reason, updatedAt: now, updatedBy: actor.userId })
    .where(eq(mantEquipmentProfiles.vehicleId, vehicleId))
  await writeEquipmentHistory(tx, { vehicleId, action: "retire", summary: `Dado de baja: ${reason}`, changes: { Estado: { from: "Activo", to: "Dado de baja" } }, userId: actor.userId })
  await recordAudit({
    userId: actor.userId, userEmail: actor.email ?? undefined, action: "status_change",
    entityType: "mant_equipment", entityId: vehicleId, entityCode: code,
    oldState: { active: true }, newState: { active: false }, reason,
  }, tx)
}

async function applyReactivate(tx: Tx, actor: MantActor, vehicleId: string, code: string) {
  const now = new Date().toISOString()
  await tx.update(fuelVehicles).set({ isActive: true, updatedAt: now }).where(eq(fuelVehicles.id, vehicleId))
  await tx.update(mantEquipmentProfiles).set({ retiredReason: null, updatedAt: now, updatedBy: actor.userId })
    .where(eq(mantEquipmentProfiles.vehicleId, vehicleId))
  await writeEquipmentHistory(tx, { vehicleId, action: "reactivate", summary: "Reactivado", changes: { Estado: { from: "Dado de baja", to: "Activo" } }, userId: actor.userId })
  await recordAudit({
    userId: actor.userId, userEmail: actor.email ?? undefined, action: "status_change",
    entityType: "mant_equipment", entityId: vehicleId, entityCode: code,
    oldState: { active: false }, newState: { active: true },
  }, tx)
}

/**
 * «Editar mantención»: la pauta, la lectura inicial, la preventiva declarada anterior a la
 * plataforma y, si cambia, el estado (activo / dado de baja), en una sola transacción: un error en
 * cualquier parte no deja la ficha a medias. La identidad del equipo no se toca aquí: se edita en el
 * padrón (`resolveFleetIdentity`). Quien llama exige `mant:equipment:manage` (jefatura de
 * mantención y administración).
 */
export async function updateEquipmentPlan(
  actor: MantActor,
  vehicleId: string,
  input: EquipmentPlanInput,
  status: EquipmentStatusInput,
): Promise<EquipmentResult<{ changed: boolean }>> {
  return db.transaction((tx) => updateEquipmentPlanTx(tx, actor, vehicleId, input, status))
}

/** `updateEquipmentPlan` dentro de la transacción de quien llama (el cargador de la planilla de Trinorma). */
export async function updateEquipmentPlanTx(
  tx: Tx,
  actor: MantActor,
  vehicleId: string,
  input: EquipmentPlanInput,
  status: EquipmentStatusInput,
): Promise<EquipmentResult<{ changed: boolean }>> {
  const scope = actorEquipmentScope(actor)
  const current = await loadEquipmentCurrent(tx, vehicleId)
  if (!current) return equipmentFailure({}, "Ese equipo no existe en la mantención.")
  if (!isWorksiteInScope(scope, current.worksiteId)) return equipmentFailure({}, EQUIPMENT_OUT_OF_SCOPE)
  if (!status.active && current.active && !isValidReason(status.retiredReason)) {
    return equipmentFailure({ retiredReason: reasonRequiredMessage("el motivo de la baja") })
  }
  // Edición concurrente: si la ficha cambió después de abrir el formulario (otra persona o la carga de
  // la planilla), no se guarda; un formulario viejo borraría lo que se cargó entretanto.
  // El sello se compara como instante y en SQL, no como texto (el formato cambia según cómo se lea:
  // select directo o consulta relacional por JSON), y con la ficha bloqueada hasta el final.
  if (input.expectedUpdatedAt) {
    const [token] = await tx
      .select({ matches: sql<boolean>`${mantEquipmentProfiles.updatedAt} = ${input.expectedUpdatedAt}::timestamptz` })
      .from(mantEquipmentProfiles)
      .where(eq(mantEquipmentProfiles.vehicleId, vehicleId))
      .for("update")
    if (!token?.matches) {
      return equipmentFailure({}, "La ficha cambió mientras la editabas. Recarga la página y vuelve a intentarlo.")
    }
  }
  const today = todayInChile()
  // Con una declaración nueva en la entrada, ésa se valida contra la lectura (abajo); sin ella, la
  // lectura se valida contra la declaración guardada.
  const plan = resolveEquipmentPlan(await loadScheduleCatalog(tx), input, current.unit, current, { today, checkStoredPrior: input.priorPreventive === undefined })
  if (Object.keys(plan.errors).length > 0) return equipmentFailure(plan.errors)

  const { schedule, initialReading, initialReadingDate } = plan.value
  // Preventiva declarada: se valida contra la lectura inicial y la pauta que quedan guardadas.
  let prior = {
    date: current.fields.priorPreventiveDate ?? null,
    reading: current.fields.priorPreventiveReading ?? null,
    intervalValue: current.fields.priorPreventiveInterval ?? null,
    evidence: current.fields.priorPreventiveEvidence ?? null,
    declaredBy: current.priorPreventiveDeclaredBy,
    source: current.priorPreventiveSource,
  }
  if (input.priorPreventive !== undefined) {
    const intervals = schedule ? ((await getCurrentScheduleSnapshots([schedule.id], tx))[0]?.intervals ?? []) : []
    const empty = { date: null, reading: null, intervalValue: null, evidence: null }
    const resolved = resolvePriorPreventive(input.priorPreventive ?? empty, { initialReading, initialReadingDate, hasSchedule: !!schedule, intervals, storedInterval: prior.intervalValue, firstActiveRecord: current.firstActiveRecord, unit: current.unit }, today)
    if (Object.keys(resolved.errors).length > 0) return equipmentFailure(resolved.errors)
    const value = resolved.value
    // La misma declaración vuelve con cada guardado del formulario: si no cambió, se conserva quién la
    // declaró y de dónde salió (si no, editar la pauta pisaría al Jefe y a la planilla con quien guardó).
    const unchanged = value !== null
      && value.date === prior.date && value.reading === prior.reading
      && value.intervalValue === prior.intervalValue && value.evidence === prior.evidence
    prior = !value
      ? { date: null, reading: null, intervalValue: null, evidence: null, declaredBy: null, source: null }
      : unchanged
        ? { ...value, declaredBy: prior.declaredBy, source: prior.source }
        : { ...value, declaredBy: input.priorPreventive?.declaredBy ?? actor.userId, source: input.priorPreventive?.source?.trim() || "Editar mantención" }
  }
  const fields: EquipmentFields = {
    ...current.fields,
    schedule: schedule?.name ?? null,
    initialReading,
    initialReadingDate,
    priorPreventiveDate: prior.date,
    priorPreventiveReading: prior.reading,
    priorPreventiveInterval: prior.intervalValue,
    priorPreventiveEvidence: prior.evidence,
  }
  const changes = diffEquipmentFields(current.fields, fields)
  const edited = Object.keys(changes).length > 0
  if (edited) {
    const priorChanged = Object.keys(changes).some((label) => label.includes("preventiva declarada"))
    await tx.update(mantEquipmentProfiles).set({
      scheduleId: schedule?.id ?? null,
      initialReading,
      initialReadingDate,
      priorPreventiveDate: prior.date,
      priorPreventiveReading: prior.reading,
      priorPreventiveInterval: prior.intervalValue,
      priorPreventiveEvidence: prior.evidence,
      priorPreventiveDeclaredBy: prior.declaredBy,
      priorPreventiveSource: prior.source,
      updatedAt: new Date().toISOString(),
      updatedBy: actor.userId,
    }).where(eq(mantEquipmentProfiles.vehicleId, vehicleId))
    const action = historyActionFor(changes)
    // La bitácora dice quién la declaró y de dónde salió; quién la cargó es `userId`.
    const origin = priorChanged && prior.date ? ` · Declarada, anterior a la plataforma (fuente: ${prior.source})` : ""
    await writeEquipmentHistory(tx, {
      vehicleId,
      action,
      summary: action === "schedule_change"
        ? scheduleChangeSummary(current.fields.schedule, fields.schedule)
        : `Editado · ${summarizeChanges(changes)}${origin}`,
      changes,
      userId: actor.userId,
    })
    await recordAudit({
      userId: actor.userId,
      userEmail: actor.email ?? undefined,
      action: "update",
      entityType: "mant_equipment",
      entityId: vehicleId,
      entityCode: current.fields.code,
      oldState: { ...auditState(current.fields), priorPreventiveDeclaredBy: current.priorPreventiveDeclaredBy, priorPreventiveSource: current.priorPreventiveSource },
      newState: { ...auditState(fields), priorPreventiveDeclaredBy: prior.declaredBy, priorPreventiveSource: prior.source },
      reason: priorChanged && prior.source ? `Preventiva declarada anterior a la plataforma · fuente: ${prior.source}` : undefined,
      worksiteId: current.worksiteId,
    }, tx)
  }
  let statusChanged = false
  if (!status.active && current.active) {
    await applyRetire(tx, actor, vehicleId, current.fields.code, status.retiredReason.trim())
    statusChanged = true
  } else if (status.active && !current.active) {
    await applyReactivate(tx, actor, vehicleId, current.fields.code)
    statusChanged = true
  }
  const changed = edited || statusChanged
  return { ok: true as const, data: { changed }, message: changed ? `Cambios guardados en ${current.fields.code}.` : "No había cambios que guardar." }
}

/** Lo que el padrón dice de la identidad de un vehículo (Vehículos › Editar vehículo). */
export interface FleetIdentityInput {
  code: string
  /** Tal como se escribió: la regla 16 la normaliza («bcdf 12» → `BCDF-12`). */
  plate: string
  /** `undefined` = el formulario no lo trae: se conserva el del perfil. */
  noPlate?: boolean
  equipmentTypeId: string
  /** Marca de la lista cerrada; `undefined` = se conserva la del perfil. */
  brandId?: string
  model: string
  year: number | null
  worksiteId: string
}

export type FleetIdentityResolution =
  | { ok: true; current: EquipmentCurrent; resolved: ResolvedEquipment }
  | { ok: false; fieldErrors: FieldErrors }

/**
 * La identidad de un equipo de Mantención, editada desde el padrón (crítica 2026-11-15, paso
 * 4b). Antes había dos formularios para lo mismo: el padrón guardaba la marca en texto libre,
 * sin historial y sin mirar los registros, y Mantención la tomaba de su lista cerrada. Ahora,
 * para un vehículo con perfil, el padrón resuelve aquí con las MISMAS reglas que el alta
 * (`resolveEquipment`): código único, patente de la regla 16 o «Sin patente», tipo medido en
 * km u horas que no cambia de unidad con registros, marca de la lista y faena activa (o la que
 * ya tenía). La pauta y la lectura inicial no se tocan.
 *
 * La marca y «Sin patente» son del perfil de Mantención: sin `canChangeProfile`
 * (`mant:equipment:manage` en la faena del equipo) se conservan las actuales, digan lo que
 * digan los campos. El padrón no amplía quién decide la marca, de la que dependen las reglas
 * de las pautas.
 *
 * `null` si el vehículo no está en Mantención: el padrón sigue con sus propias reglas.
 */
export async function resolveFleetIdentity(
  tx: Pick<Tx, "select">,
  vehicleId: string,
  identity: FleetIdentityInput,
  options: { canChangeProfile: boolean },
): Promise<FleetIdentityResolution | null> {
  const current = await loadEquipmentCurrent(tx, vehicleId)
  if (!current) return null
  const keepProfile = !options.canChangeProfile
  const input: EquipmentInput = {
    code: identity.code,
    plate: identity.plate,
    noPlate: keepProfile || identity.noPlate === undefined ? current.fields.noPlate : identity.noPlate,
    equipmentTypeId: identity.equipmentTypeId,
    brandId: keepProfile || identity.brandId === undefined ? current.brandId : identity.brandId,
    model: identity.model,
    year: identity.year,
    worksiteId: identity.worksiteId,
    newWorksiteName: "",
    scheduleId: current.scheduleId,
    initialReading: current.fields.initialReading,
    initialReadingDate: current.fields.initialReadingDate,
  }
  if (input.worksiteId === NEW_WORKSITE) return { ok: false, fieldErrors: { worksiteId: NEW_WORKSITE_NOT_ALLOWED } }
  const result = await resolveEquipment(tx, input, {
    current,
    keepWorksiteId: current.worksiteId,
    keepEquipmentTypeId: current.equipmentTypeId,
    keepBrandId: current.brandId,
  })
  if (!result.ok) return { ok: false, fieldErrors: fleetIdentityErrors(result.fieldErrors, current) }
  return { ok: true, current, resolved: result.value }
}

/**
 * Los errores, dichos para el formulario del padrón. La pauta y la lectura inicial no están en
 * él: si el tipo nuevo choca con la pauta, el error va en el tipo y dice dónde se arregla.
 */
function fleetIdentityErrors(errors: FieldErrors, current: EquipmentCurrent): FieldErrors {
  const { scheduleId, initialReading, initialReadingDate, ...rest } = errors
  const mapped: FieldErrors = { ...rest }
  if (scheduleId && !mapped.equipmentTypeId) {
    mapped.equipmentTypeId = `Tiene la pauta «${current.fields.schedule ?? ""}», que se mide en ${unitName(current.unit)}: quítala o cámbiala en la pestaña Mantención antes de cambiar a un tipo de otra unidad.`
  }
  const other = initialReading ?? initialReadingDate
  if (other && Object.keys(mapped).length === 0) mapped.code = other
  return mapped
}

/**
 * Aplica en el perfil lo que el padrón cambió de un equipo de Mantención (marca, «Sin patente»)
 * y deja el rastro: una fila de historial —el que se ve en la pestaña Mantención— y una de
 * auditoría, en la transacción del padrón. Las columnas del vehículo las escribe el padrón con
 * los valores ya resueltos. Devuelve si hubo cambios.
 */
export async function applyFleetIdentity(
  tx: Tx,
  actor: MantActor,
  current: EquipmentCurrent,
  resolved: ResolvedEquipment,
  origin: "padron" | "padron_import",
): Promise<boolean> {
  const changes = diffEquipmentFields(current.fields, resolved.fields)
  if (Object.keys(changes).length === 0) return false
  // La unidad de Mantención también es del perfil: cambia sólo si el equipo no está fijado a la suya y cambia el tipo.
  const unitChanged = resolved.unit !== current.unit
  if (resolved.brand.id !== current.brandId || resolved.noPlate !== current.fields.noPlate || unitChanged) {
    await tx.update(mantEquipmentProfiles).set({
      brandId: resolved.brand.id,
      noPlate: resolved.noPlate,
      // Al cambiar de unidad, la lectura inicial de la unidad vieja se borra con ella (EQ-8): `resolved` ya la trae en null,
      // y así el perfil y el historial dicen lo mismo.
      ...(unitChanged ? { unit: resolved.unit, initialReading: resolved.initialReading, initialReadingDate: resolved.initialReadingDate } : {}),
      updatedAt: new Date().toISOString(),
      updatedBy: actor.userId,
    }).where(eq(mantEquipmentProfiles.vehicleId, current.vehicleId))
  }
  await writeEquipmentHistory(tx, {
    vehicleId: current.vehicleId,
    action: "update",
    summary: `${origin === "padron_import" ? "Actualizado por la importación de Vehículos" : "Editado en Vehículos"} · ${summarizeChanges(changes)}`,
    changes,
    userId: actor.userId,
  })
  await recordAudit({
    userId: actor.userId,
    userEmail: actor.email ?? undefined,
    action: "update",
    entityType: "mant_equipment",
    entityId: current.vehicleId,
    entityCode: resolved.code,
    oldState: auditState(current.fields),
    newState: { ...auditState(resolved.fields), origin },
    worksiteId: resolved.worksite.id,
  }, tx)
  return true
}

/**
 * El padrón activa o desactiva un vehículo (Vehículos › Activar/Desactivar, también en lote). Si
 * está en Mantención eso es su reactivación o su baja: queda el motivo en el perfil y una fila en
 * su historial, como cuando se hace desde «Editar mantención» (crítica 2026-11-15, paso 6). Antes
 * el equipo salía de la app del mecánico sin rastro en su ficha. El padrón escribe la columna del
 * vehículo y su auditoría; esto, el lado de Mantención. Devuelve si el vehículo tenía perfil.
 */
export async function recordFleetActivation(
  tx: Tx,
  actor: { userId: string },
  vehicleId: string,
  active: boolean,
  reason: string,
): Promise<boolean> {
  const [profile] = await tx.select({ vehicleId: mantEquipmentProfiles.vehicleId }).from(mantEquipmentProfiles)
    .where(eq(mantEquipmentProfiles.vehicleId, vehicleId)).limit(1)
  if (!profile) return false
  await tx.update(mantEquipmentProfiles)
    .set({ retiredReason: active ? null : reason, updatedAt: new Date().toISOString(), updatedBy: actor.userId })
    .where(eq(mantEquipmentProfiles.vehicleId, vehicleId))
  await writeEquipmentHistory(tx, {
    vehicleId,
    action: active ? "reactivate" : "retire",
    summary: active ? `Reactivado en Vehículos: ${reason}` : `Dado de baja en Vehículos: ${reason}`,
    changes: { Estado: active ? { from: "Dado de baja", to: "Activo" } : { from: "Activo", to: "Dado de baja" } },
    userId: actor.userId,
  })
  return true
}

/** Da de baja un equipo con su motivo (sus registros se conservan). */
export async function retireEquipment(actor: MantActor, vehicleId: string, reason: string): Promise<EquipmentResult<undefined>> {
  if (!isValidReason(reason)) return equipmentFailure({ retiredReason: reasonRequiredMessage("el motivo de la baja") })
  const scope = actorEquipmentScope(actor)
  return db.transaction(async (tx) => {
    const current = await loadEquipmentCurrent(tx, vehicleId)
    if (!current) return equipmentFailure({}, "Ese equipo no existe en la mantención.")
    if (!isWorksiteInScope(scope, await currentWorksiteId(tx, vehicleId))) return equipmentFailure({}, EQUIPMENT_OUT_OF_SCOPE)
    if (!current.active) return equipmentFailure({}, "El equipo ya estaba dado de baja.")
    await applyRetire(tx, actor, vehicleId, current.fields.code, reason.trim())
    return { ok: true as const, data: undefined, message: `${current.fields.code} quedó dado de baja.` }
  })
}

/** Vuelve a activar un equipo dado de baja. */
export async function reactivateEquipment(actor: MantActor, vehicleId: string): Promise<EquipmentResult<undefined>> {
  const scope = actorEquipmentScope(actor)
  return db.transaction(async (tx) => {
    const current = await loadEquipmentCurrent(tx, vehicleId)
    if (!current) return equipmentFailure({}, "Ese equipo no existe en la mantención.")
    if (!isWorksiteInScope(scope, await currentWorksiteId(tx, vehicleId))) return equipmentFailure({}, EQUIPMENT_OUT_OF_SCOPE)
    if (current.active) return equipmentFailure({}, "El equipo ya estaba activo.")
    await applyReactivate(tx, actor, vehicleId, current.fields.code)
    return { ok: true as const, data: undefined, message: `${current.fields.code} volvió a estar activo.` }
  })
}
