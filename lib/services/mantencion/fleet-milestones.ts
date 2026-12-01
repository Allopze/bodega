import { and, eq, inArray, sql } from "drizzle-orm"
import { db } from "@/db"
import { fuelEquipmentTypes, fuelVehicles, mantEquipmentProfiles, mantRecordMilestones, mantRecords } from "@/db/schema"
import { effectiveUnitSql } from "./fleet"

/**
 * Lo que `loadFleet` necesita de la cadena de hitos de cada equipo (UI-PAN-6): el mayor hito
 * cubierto por sus preventivas vigentes —de la unidad efectiva, como `recentRecords`— y cuántas
 * están por confirmar o sin fila. Es una consulta agregada aparte porque el máximo es de TODAS las
 * vigentes, no de las cinco más recientes que trae la ventana de `loadFleet`.
 */
export interface MilestoneAggregate {
  vehicleId: string
  maxCovered: number | null
  /** Preventivas vigentes por confirmar o todavía sin fila de hito. */
  toConfirm: number
}

export async function loadMilestoneAggregates(vehicleIds: string[]): Promise<Map<string, MilestoneAggregate>> {
  if (vehicleIds.length === 0) return new Map()
  const rows = await db
    .select({
      vehicleId: mantRecords.vehicleId,
      maxCovered: sql<number | null>`max(${mantRecordMilestones.covered})`,
      toConfirm: sql<number>`count(*) filter (where ${mantRecordMilestones.recordId} is null or ${mantRecordMilestones.basis} = 'por_confirmar')::int`,
    })
    .from(mantRecords)
    .innerJoin(fuelVehicles, eq(fuelVehicles.id, mantRecords.vehicleId))
    .innerJoin(fuelEquipmentTypes, eq(fuelEquipmentTypes.id, fuelVehicles.equipmentTypeId))
    .innerJoin(mantEquipmentProfiles, eq(mantEquipmentProfiles.vehicleId, mantRecords.vehicleId))
    .leftJoin(mantRecordMilestones, eq(mantRecordMilestones.recordId, mantRecords.id))
    .where(and(
      inArray(mantRecords.vehicleId, vehicleIds),
      eq(mantRecords.status, "vigente"),
      eq(mantRecords.kind, "P"),
      eq(mantRecords.unit, effectiveUnitSql),
    ))
    .groupBy(mantRecords.vehicleId)
  return new Map(rows.map((row) => [row.vehicleId, {
    vehicleId: row.vehicleId,
    maxCovered: row.maxCovered === null ? null : Number(row.maxCovered),
    toConfirm: Number(row.toConfirm),
  }]))
}
