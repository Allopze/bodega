/**
 * Órdenes de trabajo en los indicadores del Panel: serie por balde (creadas, cerradas, backlog y mezcla de reparación y
 * mantención), cifras del período (cerradas y MTTR), OT abiertas por estado y ranking de reparaciones por equipo. Se
 * acotan con la visibilidad de la lista de OT y por la faena de imputación.
 */
import { and, desc, eq, gte, inArray, isNull, lte, ne, or, sql, type AnyColumn, type SQL } from "drizzle-orm"
import { db } from "@/db"
import { fuelVehicles, mantWorkOrders } from "@/db/schema"
import { bucketKey, isPartialBucket, listBuckets, type IndicatorGranularity } from "@/lib/indicators/period"
import { OT_OPEN_STATUSES, type OtStatus } from "@/lib/mantencion/work-order-states"
import { addDaysToPlainDate, chileDayStartInstant, todayInChile } from "@/lib/utils"
import type { MantViewer } from "../access"
import { workOrderImputationVisibilitySql, workOrderVisibility } from "../work-orders/access"
import { meanTimeToRepairHours } from "../work-orders/metrics"
import { bucketWindow, type MantIndicatorQuery } from "./shared"

export interface WorkOrderSeriesRow {
  requestDate: string
  status: string
  repair: boolean
  maintenance: boolean
  /** Fecha civil de Chile del cierre; `null` si no está cerrada. */
  closedDate: string | null
  /** Fecha civil de Chile de la anulación; `null` si no está anulada. */
  voidedDate: string | null
}

export interface WorkOrderSeriesPoint {
  key: string
  created: number
  closed: number
  /** OT pedidas, no cerradas ni anuladas al terminar el balde (o hoy, si el balde sigue en curso). */
  backlog: number
  repairOnly: number
  maintenanceOnly: number
  both: number
  /** El balde en curso: sus cifras valen sólo hasta hoy. */
  partial: boolean
}

/**
 * OT creadas, cerradas y backlog por balde, más la mezcla reparación/mantención de las
 * creadas. Los baldes vacíos van con ceros (un día sin OT es un cero, no un hueco).
 */
export function buildWorkOrderSeries(
  rows: readonly WorkOrderSeriesRow[],
  query: { from: string; to: string; granularity: IndicatorGranularity; today: string },
): WorkOrderSeriesPoint[] {
  const { from, to, granularity, today } = query
  const keys = listBuckets(from, to, granularity)
  const points = new Map<string, WorkOrderSeriesPoint>(
    keys.map((key) => [key, {
      key, created: 0, closed: 0, backlog: 0, repairOnly: 0, maintenanceOnly: 0, both: 0,
      partial: isPartialBucket(key, granularity, today) && to >= today,
    }]),
  )
  for (const row of rows) {
    if (row.status !== "anulada" && row.requestDate >= from && row.requestDate <= to) {
      const point = points.get(bucketKey(row.requestDate, granularity))
      if (point) {
        point.created += 1
        if (row.repair && row.maintenance) point.both += 1
        else if (row.repair) point.repairOnly += 1
        else point.maintenanceOnly += 1
      }
    }
    if (row.status === "cerrada" && row.closedDate && row.closedDate >= from && row.closedDate <= to) {
      const point = points.get(bucketKey(row.closedDate, granularity))
      if (point) point.closed += 1
    }
  }
  const range = { from, to }
  for (const key of keys) {
    const end = bucketWindow(key, granularity, range, today).to
    let backlog = 0
    for (const row of rows) {
      if (row.requestDate > end) continue
      if (row.closedDate && row.closedDate <= end) continue
      if (row.voidedDate && row.voidedDate <= end) continue
      backlog += 1
    }
    points.get(key)!.backlog = backlog
  }
  return keys.map((key) => points.get(key)!)
}

function workOrderScope(viewer: MantViewer, worksiteId: string | undefined, vehicleId?: string): SQL {
  return and(
    // Por la faena de IMPUTACIÓN: la OT de un equipo trasladado se lista en la faena actual, pero cuenta donde se imputó.
    workOrderImputationVisibilitySql(workOrderVisibility(viewer)),
    worksiteId ? eq(mantWorkOrders.worksiteId, worksiteId) : undefined,
    vehicleId ? eq(mantWorkOrders.vehicleId, vehicleId) : undefined,
  )!
}

const SANTIAGO_DAY = (column: AnyColumn) =>
  sql<string | null>`to_char(${column} AT TIME ZONE 'America/Santiago', 'YYYY-MM-DD')`

/**
 * OT creadas / cerradas / backlog por balde y mezcla reparación-mantención, sobre la ventana de los
 * gráficos (`query.chart`), no sobre el período: la serie no entrega totales, así que no hay nada que
 * recortar al período.
 */
export async function loadWorkOrderSeries(viewer: MantViewer, query: MantIndicatorQuery): Promise<WorkOrderSeriesPoint[]> {
  const today = query.today ?? todayInChile()
  const { chart } = query
  const fromInstant = chileDayStartInstant(chart.from)
  // Una OT cerrada o anulada antes del rango no cuenta en ningún balde (ni en el backlog).
  const rows = await db.select({
    requestDate: mantWorkOrders.requestDate,
    status: mantWorkOrders.status,
    repair: mantWorkOrders.repair,
    maintenance: mantWorkOrders.maintenance,
    closedDate: SANTIAGO_DAY(mantWorkOrders.closedAt),
    voidedDate: SANTIAGO_DAY(mantWorkOrders.voidedAt),
  })
    .from(mantWorkOrders)
    .where(and(
      workOrderScope(viewer, query.worksiteId, query.vehicleId),
      lte(mantWorkOrders.requestDate, chart.to),
      or(isNull(mantWorkOrders.closedAt), gte(mantWorkOrders.closedAt, fromInstant)),
      or(isNull(mantWorkOrders.voidedAt), gte(mantWorkOrders.voidedAt, fromInstant)),
    ))
  return buildWorkOrderSeries(rows, { from: chart.from, to: chart.to, granularity: chart.granularity, today })
}

export interface WorkOrderPeriodStats {
  closed: number
  closedPrevious: number
  /** Horas promedio en taller de las reparaciones cerradas en el período; `null` si no hubo ninguna que medir. */
  mttrHours: number | null
  repairClosed: number
  /**
   * De esas reparaciones, las que tienen entrada y salida de taller: la muestra (`n`) del promedio. El promedio divide
   * por éstas, no por todas las cerradas: una sin fechas no suma horas y antes bajaba el promedio como si fuera 0 h.
   * Opcional sólo para los datos de prueba anteriores; el servicio siempre lo trae.
   */
  repairMeasured?: number
}

/** Cifras del período para los tiles de OT (mismas definiciones que `getVehicleWorkOrderMetrics`). */
export async function loadWorkOrderPeriodStats(viewer: MantViewer, query: MantIndicatorQuery): Promise<WorkOrderPeriodStats> {
  const start = chileDayStartInstant(query.from)
  const end = chileDayStartInstant(addDaysToPlainDate(query.to, 1))
  const prevStart = chileDayStartInstant(query.previous.from)
  const prevEnd = chileDayStartInstant(addDaysToPlainDate(query.previous.to, 1))
  const closedIn = (a: string, b: string) =>
    sql`${mantWorkOrders.status} = 'cerrada' AND ${mantWorkOrders.closedAt} >= ${a}::timestamptz AND ${mantWorkOrders.closedAt} < ${b}::timestamptz`
  const closedNow = closedIn(start, end)
  const repairMeasured = sql`${closedNow} AND ${mantWorkOrders.repair} AND ${mantWorkOrders.workshopEntryAt} IS NOT NULL AND ${mantWorkOrders.workshopExitAt} IS NOT NULL`
  const [row] = await db.select({
    closed: sql<number>`(COUNT(*) FILTER (WHERE ${closedNow}))::int`,
    closedPrevious: sql<number>`(COUNT(*) FILTER (WHERE ${closedIn(prevStart, prevEnd)}))::int`,
    repairClosed: sql<number>`(COUNT(*) FILTER (WHERE ${closedNow} AND ${mantWorkOrders.repair}))::int`,
    repairMeasured: sql<number>`(COUNT(*) FILTER (WHERE ${repairMeasured}))::int`,
    repairHours: sql<number>`COALESCE(SUM(EXTRACT(EPOCH FROM (${mantWorkOrders.workshopExitAt} - ${mantWorkOrders.workshopEntryAt})) / 3600) FILTER (WHERE ${repairMeasured}), 0)::float8`,
  })
    .from(mantWorkOrders)
    .where(and(ne(mantWorkOrders.status, "anulada"), workOrderScope(viewer, query.worksiteId, query.vehicleId)))
  const repairMeasuredCount = Number(row?.repairMeasured ?? 0)
  return {
    closed: Number(row?.closed ?? 0),
    closedPrevious: Number(row?.closedPrevious ?? 0),
    repairClosed: Number(row?.repairClosed ?? 0),
    repairMeasured: repairMeasuredCount,
    mttrHours: meanTimeToRepairHours(repairMeasuredCount, Number(row?.repairHours ?? 0)),
  }
}

/** OT abiertas hoy por estado (sólo estados con OT). */
export async function loadOpenWorkOrdersByStatus(
  viewer: MantViewer,
  worksiteId: string | undefined,
  vehicleId?: string,
): Promise<Array<{ status: OtStatus; count: number }>> {
  const rows = await db.select({ status: mantWorkOrders.status, count: sql<number>`count(*)::int` })
    .from(mantWorkOrders)
    .where(and(inArray(mantWorkOrders.status, [...OT_OPEN_STATUSES]), workOrderScope(viewer, worksiteId, vehicleId)))
    .groupBy(mantWorkOrders.status)
  const byStatus = new Map(rows.map((row) => [row.status, Number(row.count)]))
  // Orden del ciclo de vida, no el de tamaño.
  return OT_OPEN_STATUSES
    .map((status) => ({ status, count: byStatus.get(status) ?? 0 }))
    .filter((item) => item.count > 0)
}

export interface RepairRankingRow {
  vehicleId: string
  code: string
  plate: string
  count: number
}

/**
 * Equipos con más OT de reparación creadas en el rango. Sólo entran los que tienen al menos
 * `minCount` (2 por defecto): con una sola OT cada equipo, el «ranking» es una lista de empates
 * que no distingue a nadie y coronar a uno es inventar un líder.
 */
export async function loadTopRepairEquipment(
  viewer: MantViewer,
  query: Pick<MantIndicatorQuery, "from" | "to" | "worksiteId" | "vehicleId">,
  limit = 50,
  minCount = 2,
): Promise<RepairRankingRow[]> {
  const count = sql<number>`count(*)::int`
  const rows = await db.select({
    vehicleId: mantWorkOrders.vehicleId,
    code: fuelVehicles.code,
    plate: fuelVehicles.plate,
    count,
  })
    .from(mantWorkOrders)
    .innerJoin(fuelVehicles, eq(fuelVehicles.id, mantWorkOrders.vehicleId))
    .where(and(
      eq(mantWorkOrders.repair, true),
      ne(mantWorkOrders.status, "anulada"),
      gte(mantWorkOrders.requestDate, query.from),
      lte(mantWorkOrders.requestDate, query.to),
      workOrderScope(viewer, query.worksiteId, query.vehicleId),
    ))
    .groupBy(mantWorkOrders.vehicleId, fuelVehicles.code, fuelVehicles.plate)
    .having(sql`count(*) >= ${minCount}`)
    .orderBy(desc(count), fuelVehicles.plate)
    .limit(limit)
  return rows.map((row) => ({ vehicleId: row.vehicleId, code: row.code ?? row.plate, plate: row.plate, count: Number(row.count) }))
}
