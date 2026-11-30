/** «Nuevo equipo» frente a la flota: calce de código y patente, sin escribir nada. */

import { eq } from "drizzle-orm"
import { db, type Tx } from "@/db"
import { fuelEquipmentTypes, fuelVehicles, mantEquipmentProfiles, worksites } from "@/db/schema"
import { USE_TRANSFER_MESSAGE } from "@/lib/services/fleet-transfers"
import { isRouteOperational } from "@/lib/services/module-toggles"
import { actorEquipmentScope, isWorksiteInScope } from "../access"
import { plateKey, type FieldErrors } from "../equipment-resolve"
import { nameKey, normalizeCode, resolvePlate } from "@/lib/mantencion/normalize"
import { type EquipmentActor, TRANSFER_PERMISSION } from "./shared"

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
