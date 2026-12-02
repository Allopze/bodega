import { and, eq, inArray, isNotNull, isNull } from "drizzle-orm"
import type { Tx } from "@/db"
import { fuelEquipmentTypes, fuelVehicles, mantEquipmentProfiles, mantSchedules } from "@/db/schema"
import type { MantUnit } from "@/lib/mantencion/types"
import { effectiveMeterSql } from "./unit-sql"

/**
 * Pautas que puede usar cada equipo (Trinorma 2026-12): la suya propia y las de su TIPO que tienen asignadas otros equipos
 * activos, vigentes y de su unidad efectiva. Es la única regla de pertenencia: la aplica el registro (app nueva), el término de
 * la OT (`closure.ts`) y el catálogo que baja la app (`allowedScheduleIds`), para que los tres digan lo mismo.
 *
 * Una pauta de otro tipo con la misma unidad NO entra: el registro sólo mira la unidad, así que esta regla es la que la OT aplica.
 */

/** Unidad de cada medidor efectivo. Un medidor sin unidad (`none`) no tiene pautas. */
export const UNIT_OF_METER: Record<string, MantUnit> = { odometer: "km", hour_meter: "h" }

export interface SchedulePool {
  /** La pauta del perfil del equipo (la sugerida), o `null` si no tiene. */
  ownScheduleId: string | null
  /** Pautas que el equipo puede usar, incluida la propia cuando es vigente y de su unidad. */
  allowed: Set<string>
}

type Reader = Pick<Tx, "select">

/**
 * Pautas permitidas de varios equipos con pocas consultas (no una por equipo). Un equipo que no existe no aparece en el mapa.
 */
export async function schedulePools(client: Reader, vehicleIds: readonly string[]): Promise<Map<string, SchedulePool>> {
  const pools = new Map<string, SchedulePool>()
  if (vehicleIds.length === 0) return pools

  const targets = await client
    .select({
      id: fuelVehicles.id,
      typeId: fuelVehicles.equipmentTypeId,
      ownScheduleId: mantEquipmentProfiles.scheduleId,
      meter: effectiveMeterSql,
    })
    .from(fuelVehicles)
    .innerJoin(fuelEquipmentTypes, eq(fuelEquipmentTypes.id, fuelVehicles.equipmentTypeId))
    .leftJoin(mantEquipmentProfiles, eq(mantEquipmentProfiles.vehicleId, fuelVehicles.id))
    .where(inArray(fuelVehicles.id, [...vehicleIds]))
  if (targets.length === 0) return pools

  const typeIds = [...new Set(targets.map((row) => row.typeId))]
  const sameType = await client
    .select({ typeId: fuelVehicles.equipmentTypeId, scheduleId: mantEquipmentProfiles.scheduleId })
    .from(mantEquipmentProfiles)
    .innerJoin(fuelVehicles, eq(fuelVehicles.id, mantEquipmentProfiles.vehicleId))
    .where(and(inArray(fuelVehicles.equipmentTypeId, typeIds), eq(fuelVehicles.isActive, true), isNotNull(mantEquipmentProfiles.scheduleId)))

  const candidateIds = [...new Set([
    ...targets.map((row) => row.ownScheduleId),
    ...sameType.map((row) => row.scheduleId),
  ].filter((id): id is string => !!id))]
  // Unidad de cada pauta viva. Una pauta borrada o sin fila no entra en ningún conjunto.
  const liveUnit = new Map<string, string>()
  if (candidateIds.length > 0) {
    const live = await client
      .select({ id: mantSchedules.id, unit: mantSchedules.unit })
      .from(mantSchedules)
      .where(and(inArray(mantSchedules.id, candidateIds), isNull(mantSchedules.deletedAt)))
    for (const row of live) liveUnit.set(row.id, row.unit)
  }

  for (const target of targets) {
    const ownScheduleId = target.ownScheduleId ?? null
    const unit = UNIT_OF_METER[target.meter]
    const allowed = new Set<string>()
    if (unit) {
      const ids = [ownScheduleId, ...sameType.filter((row) => row.typeId === target.typeId).map((row) => row.scheduleId)]
      for (const id of ids) if (id && liveUnit.get(id) === unit) allowed.add(id)
    }
    pools.set(target.id, { ownScheduleId, allowed })
  }
  return pools
}
