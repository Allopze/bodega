import { and, asc, desc, eq, gt, gte, inArray, isNull, lt, lte, ne, or, sql } from "drizzle-orm"
import { db } from "@/db"
import {
  contractVehicleAssignments, fuelAnomalyRules, fuelEquipmentTypes, fuelMeterReadings, fuelVehicleOperationalIntervals, fuelVehicles,
} from "@/db/schema"
import type { PortalBlock } from "@/lib/client-portal/blocks"
import { availabilityByWorksite, daysOfMonth, spanOn, type AssignedSpan, type EquipmentUsage, type WorksiteAvailability } from "@/lib/client-portal/operation-view"
import { maxMeterRatePerDayOf, type MeterSeriesPoint } from "@/lib/combustibles/meter-series"
import { isPersonalUseDay } from "@/lib/fleet/personal-use"
import { normalizeCode } from "@/lib/mantencion/normalize"
import { dailyAdvanceFromSeries, GPS_METER_SOURCES, pickGpsMeterSource, type GpsMeterSource, type GpsMeterType } from "@/lib/services/fleet-gps-indicators"
import { loadPersonalUseIndex } from "@/lib/services/fleet-personal-use"
import { addDaysToPlainDate, chileDayStartInstant, todayInChile } from "@/lib/utils"
import { listClientContracts, type ClientScope } from "./scope"

export interface ClientOperation {
  /** Nulo = ese bloque no se muestra. */
  availability: WorksiteAvailability[] | null
  usage: EquipmentUsage[] | null
}

/**
 * Disponibilidad y uso de un mes. De cada equipo cuentan sólo los días en que estuvo asignado a un contrato vigente del
 * mandante y no en uso personal: lo que hizo para otro no es asunto suyo. Lee lo que hace falta para `blocks` y nada más.
 */
export async function loadClientOperation(
  scope: ClientScope, month: string, blocks: readonly PortalBlock[], now: Date = new Date(),
): Promise<ClientOperation> {
  const wants = { availability: blocks.includes("disponibilidad"), usage: blocks.includes("uso") }
  const days = daysOfMonth(month, todayInChile(now))
  const contracts = await listClientContracts(scope, { currentOnly: true, today: todayInChile(now) })
  const empty: ClientOperation = { availability: wants.availability ? [] : null, usage: wants.usage ? [] : null }
  if (contracts.length === 0 || days.length === 0 || (!wants.availability && !wants.usage)) return empty
  const first = days[0]!
  const last = days.at(-1)!
  const contractById = new Map(contracts.map((contract) => [contract.id, contract]))

  const rows = await db.select({
    vehicleId: fuelVehicles.id, code: fuelVehicles.code, plate: fuelVehicles.plate, typeName: fuelEquipmentTypes.name, typeSlug: fuelEquipmentTypes.slug,
    contractId: contractVehicleAssignments.contractId, validFrom: contractVehicleAssignments.validFrom, validTo: contractVehicleAssignments.validTo,
  })
    .from(contractVehicleAssignments)
    .innerJoin(fuelVehicles, eq(fuelVehicles.id, contractVehicleAssignments.vehicleId))
    .innerJoin(fuelEquipmentTypes, eq(fuelEquipmentTypes.id, fuelVehicles.equipmentTypeId))
    .where(and(
      inArray(contractVehicleAssignments.contractId, [...contractById.keys()]),
      lte(contractVehicleAssignments.validFrom, last),
      or(isNull(contractVehicleAssignments.validTo), gte(contractVehicleAssignments.validTo, first)),
      eq(fuelVehicles.isActive, true),
      ne(fuelVehicles.operationalStatus, "baja"),
    ))
    .orderBy(asc(fuelVehicles.code), asc(fuelVehicles.plate), desc(contractVehicleAssignments.validFrom))
  if (rows.length === 0) return empty

  const ids = [...new Set(rows.map((row) => row.vehicleId))]
  const spans: AssignedSpan[] = rows.map((row) => {
    const contract = contractById.get(row.contractId)!
    return { vehicleId: row.vehicleId, worksiteName: contract.worksiteName ?? contract.name, validFrom: row.validFrom, validTo: row.validTo }
  })
  const start = chileDayStartInstant(first)
  const end = chileDayStartInstant(addDaysToPlainDate(last, 1))
  const [personalUse, intervals, readings] = await Promise.all([
    loadPersonalUseIndex(ids),
    wants.availability
      ? db.select({
          vehicleId: fuelVehicleOperationalIntervals.vehicleId, status: fuelVehicleOperationalIntervals.status,
          startedAt: fuelVehicleOperationalIntervals.startedAt, endedAt: fuelVehicleOperationalIntervals.endedAt,
        }).from(fuelVehicleOperationalIntervals).where(and(
          inArray(fuelVehicleOperationalIntervals.vehicleId, ids),
          lt(fuelVehicleOperationalIntervals.startedAt, end),
          or(isNull(fuelVehicleOperationalIntervals.endedAt), gt(fuelVehicleOperationalIntervals.endedAt, start)),
        ))
      : [],
    wants.usage ? loadDailyReadings(ids, chileDayStartInstant(addDaysToPlainDate(first, -1)), end) : null,
  ])
  const isExcludedDay = (vehicleId: string, day: string) => isPersonalUseDay(personalUse, vehicleId, day)

  return {
    availability: wants.availability ? availabilityByWorksite({ days, spans, intervals, now, isExcludedDay }) : null,
    usage: readings && ids.map((id) => {
      const vehicle = rows.find((row) => row.vehicleId === id)!
      const own = spans.filter((span) => span.vehicleId === id)
      const counts = (day: string) => day >= first && day <= last && spanOn(own, day) !== undefined
      const advance = (meter: GpsMeterType): number | null => {
        const bySource = readings.series.get(`${id}|${meter}`)
        const source = bySource && pickGpsMeterSource(meter, Object.fromEntries([...bySource].map(([key, points]) => [key, points.length])))
        if (!source) return null
        const points = bySource.get(source)!
        if (!points.some((point) => counts(todayInChile(point.occurredAt)))) return null
        const cap = maxMeterRatePerDayOf(readings.rule, meter === "odometer" ? "km" : "hora", vehicle.typeSlug || undefined)
        return dailyAdvanceFromSeries(points, cap, (day) => isExcludedDay(id, day))
          .reduce((total, item) => (counts(item.day) ? total + item.advance : total), 0)
      }
      return {
        id,
        code: vehicle.code,
        // Sin patente, la ficha repite el código interno en su lugar.
        plate: vehicle.code && normalizeCode(vehicle.plate) === normalizeCode(vehicle.code) ? null : vehicle.plate,
        typeName: vehicle.typeName,
        // Con dos asignaciones en el mes, la más nueva.
        worksiteName: own[0]!.worksiteName,
        km: advance("odometer"),
        hours: advance("hour_meter"),
      }
    }),
  }
}

/** La última lectura de cada día por equipo, medidor y fuente GPS, igual que los Indicadores de Flota. */
async function loadDailyReadings(vehicleIds: string[], start: string, end: string) {
  const day = sql<string>`to_char((${fuelMeterReadings.occurredAt}::timestamptz at time zone 'America/Santiago'), 'YYYY-MM-DD')`
  const [rows, [rule]] = await Promise.all([
    db.selectDistinctOn([fuelMeterReadings.vehicleId, fuelMeterReadings.source, fuelMeterReadings.meterType, day], {
      vehicleId: fuelMeterReadings.vehicleId, source: fuelMeterReadings.source, meterType: fuelMeterReadings.meterType,
      occurredAt: fuelMeterReadings.occurredAt, value: fuelMeterReadings.value,
    })
      .from(fuelMeterReadings)
      .where(and(
        inArray(fuelMeterReadings.source, [...GPS_METER_SOURCES]),
        inArray(fuelMeterReadings.vehicleId, vehicleIds),
        gte(fuelMeterReadings.occurredAt, start),
        lt(fuelMeterReadings.occurredAt, end),
      ))
      .orderBy(fuelMeterReadings.vehicleId, fuelMeterReadings.source, fuelMeterReadings.meterType, day, desc(fuelMeterReadings.occurredAt)),
    db.select({ config: fuelAnomalyRules.config }).from(fuelAnomalyRules).where(eq(fuelAnomalyRules.code, "salto_medidor_implausible")).limit(1),
  ])
  const series = new Map<string, Map<GpsMeterSource, MeterSeriesPoint[]>>()
  for (const row of rows) {
    const key = `${row.vehicleId}|${row.meterType}`
    const bySource = series.get(key) ?? new Map<GpsMeterSource, MeterSeriesPoint[]>()
    series.set(key, bySource)
    const source = row.source as GpsMeterSource
    bySource.set(source, [...(bySource.get(source) ?? []), { value: Number(row.value), occurredAt: row.occurredAt }])
  }
  return { series, rule: { config: rule?.config ?? null } }
}
