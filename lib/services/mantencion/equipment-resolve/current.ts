/** Ficha actual de un equipo, o de todos los que tienen perfil de mantención. */

import { and, count, eq, isNull, sql } from "drizzle-orm"
import { fuelEquipmentTypes, fuelVehicles, mantBrands, mantEquipmentProfiles, mantRecords, mantSchedules, worksites } from "@/db/schema"
import { mantEquipmentFeatureLabels, type MantEquipmentFeature } from "@/lib/mantencion/features"
import { unitName } from "@/lib/mantencion/format"
import { effectiveMaintenanceUnit, maintenanceUnitOfMeter } from "@/lib/mantencion/equipment-unit"
import { type EquipmentCurrent, type Reader } from "./types"

/** La ficha actual de uno (con `vehicleId`) o de todos los equipos con perfil de mantención. */
export async function loadEquipmentCurrents(client: Reader, vehicleId?: string): Promise<EquipmentCurrent[]> {
  const rows = await client
    .select({
      vehicleId: mantEquipmentProfiles.vehicleId,
      worksiteId: fuelVehicles.worksiteId,
      equipmentTypeId: fuelVehicles.equipmentTypeId,
      code: fuelVehicles.code,
      plate: fuelVehicles.plate,
      model: fuelVehicles.model,
      year: fuelVehicles.year,
      isActive: fuelVehicles.isActive,
      typeName: fuelEquipmentTypes.name,
      meterType: fuelEquipmentTypes.defaultMeterType,
      brandName: mantBrands.name,
      worksiteName: worksites.name,
      scheduleName: mantSchedules.name,
      noPlate: mantEquipmentProfiles.noPlate,
      brandId: mantEquipmentProfiles.brandId,
      profileUnit: mantEquipmentProfiles.unit,
      scheduleId: mantSchedules.id,
      retiredReason: mantEquipmentProfiles.retiredReason,
      initialReading: mantEquipmentProfiles.initialReading,
      initialReadingDate: mantEquipmentProfiles.initialReadingDate,
      priorPreventiveDate: mantEquipmentProfiles.priorPreventiveDate,
      priorPreventiveReading: mantEquipmentProfiles.priorPreventiveReading,
      priorPreventiveInterval: mantEquipmentProfiles.priorPreventiveInterval,
      priorPreventiveMilestone: mantEquipmentProfiles.priorPreventiveMilestone,
      priorPreventiveEvidence: mantEquipmentProfiles.priorPreventiveEvidence,
      priorPreventiveDeclaredBy: mantEquipmentProfiles.priorPreventiveDeclaredBy,
      priorPreventiveSource: mantEquipmentProfiles.priorPreventiveSource,
      features: mantEquipmentProfiles.features,
      profileUpdatedAt: mantEquipmentProfiles.updatedAt,
    })
    .from(mantEquipmentProfiles)
    .innerJoin(fuelVehicles, eq(fuelVehicles.id, mantEquipmentProfiles.vehicleId))
    .innerJoin(fuelEquipmentTypes, eq(fuelEquipmentTypes.id, fuelVehicles.equipmentTypeId))
    .innerJoin(mantBrands, eq(mantBrands.id, mantEquipmentProfiles.brandId))
    .innerJoin(worksites, eq(worksites.id, fuelVehicles.worksiteId))
    .leftJoin(mantSchedules, and(eq(mantSchedules.id, mantEquipmentProfiles.scheduleId), isNull(mantSchedules.deletedAt)))
    .where(vehicleId ? eq(mantEquipmentProfiles.vehicleId, vehicleId) : undefined)
  // Una sola consulta agrupada para todos los equipos (la importación carga la flota entera): el total,
  // los vigentes y el primer vigente, sin una consulta por fila.
  const firstActiveBy = (column: typeof mantRecords.workDate | typeof mantRecords.reading) =>
    sql<string | null>`(array_agg(${column} order by ${mantRecords.workDate}, ${mantRecords.receivedAt}) filter (where ${mantRecords.status} = 'vigente'))[1]`
  // Agrupado también por unidad: sólo cuentan los registros en la unidad que el equipo mide HOY (EQ-8). Un registro de
  // la unidad vieja (p. ej. km de antes de fijar el equipo en horas) no fija su lectura inicial ni valida su preventiva.
  const recordRows = await client
    .select({
      vehicleId: mantRecords.vehicleId,
      unit: mantRecords.unit,
      n: count(),
      active: sql<number>`count(*) filter (where ${mantRecords.status} = 'vigente')::int`,
      firstDate: firstActiveBy(mantRecords.workDate),
      firstReading: firstActiveBy(mantRecords.reading),
    })
    .from(mantRecords)
    .where(vehicleId ? eq(mantRecords.vehicleId, vehicleId) : undefined)
    .groupBy(mantRecords.vehicleId, mantRecords.unit)
  const withRecords = new Map(recordRows.map((row) => [`${row.vehicleId}|${row.unit}`, row]))

  const currents: EquipmentCurrent[] = []
  for (const row of rows) {
    // La unidad que mide Mantención: la de su perfil o, si no tiene, la de su tipo (`equipment-unit.ts`).
    const unit = effectiveMaintenanceUnit(row.profileUnit, row.meterType)
    if (!unit) continue
    const records = withRecords.get(`${row.vehicleId}|${unit}`)
    currents.push({
      vehicleId: row.vehicleId,
      worksiteId: row.worksiteId,
      equipmentTypeId: row.equipmentTypeId,
      active: row.isActive,
      retiredReason: row.retiredReason,
      unit,
      typeUnit: maintenanceUnitOfMeter(row.meterType),
      recordCount: records?.n ?? 0,
      activeRecordCount: Number(records?.active ?? 0),
      firstActiveRecord: records?.firstDate && records.firstReading != null ? { date: records.firstDate, reading: Number(records.firstReading) } : null,
      brandId: row.brandId,
      scheduleId: row.scheduleId,
      features: row.features as MantEquipmentFeature[],
      fields: {
        code: row.code ?? row.plate,
        plate: row.plate,
        noPlate: row.noPlate,
        type: row.typeName,
        unit: unitName(unit),
        brand: row.brandName,
        model: row.model?.trim() || null,
        year: row.year,
        worksite: row.worksiteName,
        schedule: row.scheduleName,
        initialReading: row.initialReading,
        initialReadingDate: row.initialReadingDate,
        priorPreventiveDate: row.priorPreventiveDate,
        priorPreventiveReading: row.priorPreventiveReading,
        priorPreventiveInterval: row.priorPreventiveInterval,
        priorPreventiveMilestone: row.priorPreventiveMilestone,
        priorPreventiveEvidence: row.priorPreventiveEvidence,
        features: mantEquipmentFeatureLabels(row.features) || null,
      },
      priorPreventiveDeclaredBy: row.priorPreventiveDeclaredBy,
      priorPreventiveSource: row.priorPreventiveSource,
      profileUpdatedAt: row.profileUpdatedAt,
    })
  }
  return currents
}

export async function loadEquipmentCurrent(client: Reader, vehicleId: string): Promise<EquipmentCurrent | null> {
  return (await loadEquipmentCurrents(client, vehicleId))[0] ?? null
}
