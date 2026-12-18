import { and, asc, eq, exists, gte, inArray, lte, or, sql, type SQL } from "drizzle-orm"
import type { Session } from "next-auth"
import { db } from "@/db"
import { mantHistoricalRecords, mantRecords, mantWorkOrders, worksites } from "@/db/schema"
import { bucketLabel, type IndicatorGranularity } from "@/lib/indicators/period"
import { EQUIPMENT_STATE_LABEL } from "@/lib/mantencion/format"
import { PRIOR_PREVENTIVE_LABEL } from "@/lib/mantencion/preventive-origin"
import { OT_STATUS_LABELS, type OtStatus } from "@/lib/mantencion/work-order-states"
import { formatDate, formatQty } from "@/lib/utils"
import { equipmentScope, recordVisibility, recordWorksiteVisibilitySql, type MantViewer } from "./access"
import type { MantWorksiteScope } from "./fleet"
import type { FindingsWithoutWork, MaintenanceWorkRow, MaintenanceWorkSummary } from "./maintenance-work"
import type { OutOfServiceIndicators, PautaState, RecordIndicators, RepairRankingRow, WorkOrderSeriesPoint } from "./indicators"
import type { ReporteEquiposIndicators } from "./reporte-equipos"
import { AGE_BUCKETS } from "./reporte-equipos-metrics"
import { loadMantencionQueueOwnership, mantencionRecordsToReviewWhere, mantencionSourceBranches } from "./work-queue-sources"

/**
 * Lecturas compartidas del Panel de mantención (`/mantencion/panel`) y de sus Indicadores. Reglas que
 * no se negocian:
 *
 * - Todo lo que cuenta REGISTROS excluye los anulados y respeta el alcance del
 *   usuario por la faena DEL REGISTRO (`recordWorksiteVisibilitySql`): el panel de un supervisor es el de su faena, también tras un traslado.
 * - Todo lo que cuenta EQUIPOS (vencidas, próximas, en taller, estado de la
 *   flota) sale de `loadFleet`, la única fuente del estado de un equipo.
 *
 * El Panel viejo (`loadPanel`, sus tarjetas y su libro de Excel) se retiró el 2026-11-16: desde que
 * los Indicadores son el Panel nadie lo leía. Aquí queda sólo lo que siguen usando la página y
 * `indicators.ts`.
 */

/** El filtro de faena sólo puede achicar el alcance de equipos, nunca agrandarlo. */
export function fleetScopeFor(viewer: MantViewer, worksiteId: string | undefined): MantWorksiteScope {
  const scope = equipmentScope(viewer)
  if (!worksiteId) return scope
  if (scope === "all") return [worksiteId]
  return scope.includes(worksiteId) ? [worksiteId] : []
}

/**
 * Base de todo lo que cuenta REGISTROS: vigentes, dentro del alcance del usuario y de la faena
 * elegida (sin período). La comparten el panel y los Indicadores.
 */
function recordsBase(viewer: MantViewer, worksiteId: string | undefined): SQL {
  return and(
    // Por la faena DEL REGISTRO: un equipo trasladado lleva su historia a la ficha, no sus cifras al Panel.
    recordWorksiteVisibilitySql(recordVisibility(viewer)),
    eq(mantRecords.status, "vigente"),
    worksiteId ? eq(mantRecords.worksiteId, worksiteId) : undefined,
  )!
}

export type RecordSeriesGranularity = "day" | "week" | "month"

export interface RecordSeriesRow {
  /** Primer día del balde, `YYYY-MM-DD` (el lunes en la semana; el día 1 en el mes). */
  bucket: string
  kind: "P" | "C"
  n: number
}

/**
 * Registros vigentes por balde y tipo (preventiva «P» / correctiva «C»). Es la consulta del
 * gráfico semanal del panel, extraída para que los Indicadores la usen con otra ventana y
 * granularidad. Sólo devuelve baldes con registros: quien dibuja rellena los vacíos.
 *
 * `to` es opcional: el panel no pone tope superior (las 8 semanas llegan hasta hoy).
 * La granularidad entra como literal SQL de una lista cerrada, no como parámetro: con un
 * parámetro `date_trunc($1, …)` en el SELECT y en el GROUP BY serían expresiones distintas
 * para Postgres.
 */
export async function loadRecordSeries(
  viewer: MantViewer,
  input: { from: string; to?: string; granularity: RecordSeriesGranularity; worksiteId?: string },
): Promise<RecordSeriesRow[]> {
  const bucketExpr = {
    day: sql<string>`to_char(date_trunc('day', ${mantRecords.workDate}::date), 'YYYY-MM-DD')`,
    week: sql<string>`to_char(date_trunc('week', ${mantRecords.workDate}::date), 'YYYY-MM-DD')`,
    month: sql<string>`to_char(date_trunc('month', ${mantRecords.workDate}::date), 'YYYY-MM-DD')`,
  }[input.granularity]
  const rows = await db.select({ bucket: bucketExpr, kind: mantRecords.kind, n: sql<number>`count(*)::int` })
    .from(mantRecords)
    .where(and(
      recordsBase(viewer, input.worksiteId),
      gte(mantRecords.workDate, input.from),
      input.to ? lte(mantRecords.workDate, input.to) : undefined,
    ))
    .groupBy(bucketExpr, mantRecords.kind)
  return rows.map((row) => ({ bucket: row.bucket, kind: row.kind === "P" ? "P" : "C", n: row.n }))
}

/**
 * Registros vigentes que esperan revisión de la jefatura, sin período: es trabajo pendiente
 * hoy, no una cifra del período. Misma regla que la pestaña «Por revisar» de Registros.
 */
export async function countPendingReview(viewer: MantViewer, worksiteId: string | undefined): Promise<number> {
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(mantRecords)
    .where(and(recordsBase(viewer, worksiteId), eq(mantRecords.review, "pendiente")))
  return row?.n ?? 0
}

/** Las acciones de OT que la cola reparte (`work-queue-sources.ts`): las mismas filas que cuenta el aviso del menú. */
export const QUEUE_ORDER_ACTIONS = ["assign", "receive", "conform", "start", "work"] as const
export type QueueOrderAction = (typeof QUEUE_ORDER_ACTIONS)[number]

/**
 * Lo que le toca a quien mira, con la definición de la cola de trabajo y del menú lateral (P1, crítica 2026-12-01: el
 * Panel decía 71 por revisar y el menú 68). Se acota a la faena elegida en el Panel con la misma columna `worksite_id`
 * que usa el filtro «Faena» de Mis pendientes.
 */
export interface PanelQueueCounts {
  /** Registros que esta persona puede revisar (los del aviso del menú); `null` si no revisa en ninguna faena. */
  reviewable: number | null
  /** Pendientes visibles que firmó o ejecutó ella misma: nadie revisa lo propio (`markRecordReviewed`). */
  ownPending: number
  /** Filas de OT de la cola por acción (por asignar, por recibir, por conformidad y las suyas por ingresar o en taller). */
  orders: Record<QueueOrderAction, number>
}

/** postgres-js devuelve el arreglo directo; PGlite lo envuelve en `rows`. */
function resultRows<T>(result: unknown): T[] {
  return ((result as { rows?: unknown[] }).rows ?? (result as unknown[])) as T[]
}

/**
 * Cuenta, para la franja «Hoy», lo mismo que cuenta el menú: arma las ramas de la cola de ESTA sesión
 * (`mantencionSourceBranches`) y el predicado por registro (`mantencionRecordsToReviewWhere`) sin repetir su regla, y
 * los acota a la faena elegida. Los pendientes propios salen del mismo alcance que `countPendingReview`.
 */
export async function loadPanelQueueCounts(session: Session, viewer: MantViewer, worksiteId: string | undefined): Promise<PanelQueueCounts> {
  const ownership = await loadMantencionQueueOwnership(session)
  const reviewWhere = mantencionRecordsToReviewWhere(session, ownership)
  const branches = mantencionSourceBranches(session, ownership)
  const userId = session.user.id
  const inWorksite = worksiteId ? eq(mantRecords.worksiteId, worksiteId) : undefined

  const [reviewable, ownPending, orderRows] = await Promise.all([
    reviewWhere
      // Sólo los pendientes: la franja abre la pestaña «Por revisar», que no lista los observados con respuesta (esos cuentan
      // en el menú y en «Mis pendientes», `reviewableRecordsWhere`, y se ven en «Observados»).
      ? db.select({ n: sql<number>`count(*)::int` }).from(mantRecords).where(and(reviewWhere, inWorksite, eq(mantRecords.review, "pendiente"))).then(([row]) => row?.n ?? 0)
      : Promise.resolve(null),
    db.select({ n: sql<number>`count(*)::int` }).from(mantRecords).where(and(
      recordsBase(viewer, worksiteId),
      eq(mantRecords.review, "pendiente"),
      or(eq(mantRecords.registeredBy, userId), eq(mantRecords.executorUserId, userId)),
    )).then(([row]) => row?.n ?? 0),
    branches.length === 0
      ? Promise.resolve([] as Array<{ action_key: string; n: number | string }>)
      : db.execute(sql`
          SELECT action_key, COUNT(*)::int AS n
          FROM (${sql.join(branches.map((branch) => branch.query), sql` UNION ALL `)}) AS panel_queue
          WHERE source_type = 'mant_work_order'${worksiteId ? sql` AND worksite_id = ${worksiteId}` : sql``}
          GROUP BY action_key
        `).then((result) => resultRows<{ action_key: string; n: number | string }>(result)),
  ])

  const orders = Object.fromEntries(QUEUE_ORDER_ACTIONS.map((action) => [action, 0])) as Record<QueueOrderAction, number>
  for (const row of orderRows) {
    if ((QUEUE_ORDER_ACTIONS as readonly string[]).includes(row.action_key)) orders[row.action_key as QueueOrderAction] = Number(row.n)
  }
  return { reviewable, ownPending, orders }
}

/**
 * Faenas del selector del panel: las ACTIVAS de su alcance de equipos (nunca las de otros), más las inactivas que
 * tienen historial de mantención (registros, OT o historial importado). Así una faena cerrada, como Pacífico el
 * 25-11, sigue pudiendo mirarse y su enlace no se descarta (UI-PAN-20). Sin `mant_worksite_settings`, que ofrecía
 * faenas desactivadas (duplicadas por la unificación) y omitía activas sin configuración. La barra del Panel usa la
 * misma regla (`loadLookerOptions`).
 */
export async function loadPanelWorksites(viewer: MantViewer): Promise<Array<{ id: string; name: string; isActive: boolean }>> {
  const scope = equipmentScope(viewer)
  if (scope !== "all" && scope.length === 0) return []
  const withHistory = or(
    exists(db.select({ one: sql`1` }).from(mantRecords).where(eq(mantRecords.worksiteId, worksites.id))),
    exists(db.select({ one: sql`1` }).from(mantWorkOrders).where(eq(mantWorkOrders.worksiteId, worksites.id))),
    exists(db.select({ one: sql`1` }).from(mantHistoricalRecords).where(eq(mantHistoricalRecords.worksiteId, worksites.id))),
  )
  return db
    .select({ id: worksites.id, name: worksites.name, isActive: worksites.isActive })
    .from(worksites)
    .where(and(
      or(eq(worksites.isActive, true), withHistory),
      scope === "all" ? undefined : inArray(worksites.id, scope),
    ))
    .orderBy(asc(worksites.name))
}

// ── Libro de Excel de «Hoy» (UI-PAN-43) ────────────────────────────────────
//
// El libro se arma en el SERVIDOR con los mismos datos que la pantalla (`loadHoyPanelData`, en `hoy-tab.tsx`) y con el
// alcance de quien exporta. Las filas no vienen del navegador. Cada tabla lleva el mismo título y las mismas
// columnas que su «Ver datos» en pantalla.

/** Datos que muestra «Hoy» y que exporta su libro. `null` = la consulta no se pudo leer (la exportación entonces falla). */
export interface HoyPanelData {
  /** Granularidad de los gráficos de evolución (la ventana `period.chart`). */
  chartGranularity: IndicatorGranularity
  /** Granularidad del período: la que usan los gráficos que siguen al período (reportes). */
  periodGranularity: IndicatorGranularity
  /** Sin equipo elegido: «Hoy» mide la faena o la flota completa (faena, pautas, reportes y los registros). */
  byFleet: boolean
  /**
   * El período incluye días en que los formularios aún contaban (`periodIncludesForms`). Si no, la pantalla oculta la
   * sección de pautas y hallazgos de formularios cuando no hay hallazgos, y el libro no repite su cifra en «Resumen».
   */
  formsInPeriod: boolean
  canViewOrders: boolean
  series: WorkOrderSeriesPoint[] | null
  byStatus: Array<{ status: OtStatus; count: number }> | null
  ranking: RepairRankingRow[] | null
  pautas: PautaState | null
  records: RecordIndicators | null
  outOfService: OutOfServiceIndicators | null
  work: { summary: MaintenanceWorkSummary; includesOrders: boolean; rows: MaintenanceWorkRow[] } | null
  findings: FindingsWithoutWork | null
  reporte: ReporteEquiposIndicators | null
}

/** Una tabla del libro: título, columnas y filas tal como se leen en pantalla. */
export interface HoyBoardTable {
  title: string
  headers: string[]
  rows: Array<Array<string | number | null>>
}

/** Rótulos del período, la faena y el equipo, como los dice la pantalla («Metadatos» y la hoja «Resumen»). */
export interface HoyBoardLabels {
  periodo: string
  faena: string
  equipo: string | null
}

const PAUTA_TABLE_STATES = ["vencida", "proxima", "sin_preventiva", "al_dia", "sin_lecturas", "sin_pauta"] as const

/** Un decimal, como número: en el Excel una celda numérica se suma y se ordena; un texto «2,5» no (UI-PAN-43). */
const oneDecimal = (value: number) => Math.round(value * 10) / 10

/** Rótulo de un balde, con el año, como en el eje de los gráficos («1 nov 2026», «nov 2026»). */
function bucketText(key: string, partial: boolean | undefined, granularity: IndicatorGranularity): string {
  const full = granularity === "month" ? bucketLabel(key, "month") : `${bucketLabel(key, "day")} ${key.slice(0, 4)}`
  return `${full}${partial ? " (parcial)" : ""}`
}

/** `code · plate`, con el código primero; sin repetir si son iguales (la misma regla que la pantalla). */
function equipmentText(code: string, plate: string): string {
  const parts = [code, plate].filter((part, index, all) => part && all.indexOf(part) === index)
  return parts.join(" · ") || "Equipo"
}

/** Un gráfico de barras por período sólo se dibuja si tiene algo que mostrar: su tabla también se omite. */
function hasSomething(values: number[]): boolean {
  return values.some((value) => value > 0)
}

/**
 * Las tablas del libro de «Hoy», en el orden de la pantalla. Cada una sale de los mismos datos que su gráfico y
 * sólo existe si el gráfico se pintaría: sin datos no hay hoja vacía. La hoja «Resumen» va primera, con las cifras de
 * la franja y el período.
 */
export function buildHoyBoardTables(data: HoyPanelData, labels: HoyBoardLabels): HoyBoardTable[] {
  const tables: HoyBoardTable[] = []
  const chartGranularity = data.chartGranularity

  // Órdenes de trabajo: sólo con permiso de verlas, como la sección de la pantalla.
  if (data.canViewOrders && data.byStatus && data.byStatus.length > 0) {
    tables.push({
      title: "OT abiertas hoy, por estado",
      headers: ["Estado", "OT"],
      rows: data.byStatus.map((item) => [OT_STATUS_LABELS[item.status], item.count]),
    })
  }
  if (data.canViewOrders && data.series) {
    const series = data.series
    if (hasSomething(series.flatMap((point) => [point.created, point.closed, point.backlog]))) {
      tables.push({
        title: "Órdenes de trabajo: creadas, cerradas y en cola",
        headers: ["Período", "Creadas", "Cerradas", "En cola al cierre"],
        rows: series.map((point) => [bucketText(point.key, point.partial, chartGranularity), point.created, point.closed, point.backlog]),
      })
    }
    if (hasSomething(series.flatMap((point) => [point.repairOnly, point.maintenanceOnly, point.both]))) {
      tables.push({
        title: "Reparación y mantención en las OT creadas",
        headers: ["Período", "Reparación", "Mantención", "Reparación y mantención"],
        rows: series.map((point) => [bucketText(point.key, point.partial, chartGranularity), point.repairOnly, point.maintenanceOnly, point.both]),
      })
    }
  }

  // Pautas y disponibilidad (sólo con la faena o la flota completa, como en la pantalla).
  if (data.byFleet && data.records && hasSomething(data.records.points.flatMap((point) => [point.preventive, point.corrective]))) {
    tables.push({
      title: "Registros firmados: preventivos y correctivos",
      headers: ["Período", "Preventivos", "Correctivos"],
      rows: data.records.points.map((point) => [bucketText(point.key, point.partial, chartGranularity), point.preventive, point.corrective]),
    })
  }
  const pautas = data.byFleet ? data.pautas : null
  if (pautas && PAUTA_TABLE_STATES.some((state) => pautas.counts[state] > 0)) {
    tables.push({
      title: "Estado de las pautas hoy",
      headers: ["Estado", "Equipos"],
      rows: PAUTA_TABLE_STATES.map((state) => [
        state === "sin_pauta" ? "Sin pauta definida" : EQUIPMENT_STATE_LABEL[state],
        pautas.counts[state],
      ]),
    })
  }
  if (pautas?.declaredPreventives && pautas.declaredPreventives.length > 0) {
    tables.push({
      title: "Preventivas declaradas",
      headers: ["Equipo", "Estado", "Fecha", "Lectura", "Servicio", "Respaldo", "Origen"],
      rows: pautas.declaredPreventives.map((row) => [
        equipmentText(row.code, row.plate),
        EQUIPMENT_STATE_LABEL[row.state],
        formatDate(row.date),
        formatQty(row.reading),
        formatQty(row.intervalValue),
        row.evidence,
        PRIOR_PREVENTIVE_LABEL,
      ]),
    })
  }
  if (data.canViewOrders && data.byFleet && data.ranking && data.ranking.length > 0) {
    tables.push({
      title: "Equipos con más OT de reparación",
      headers: ["Equipo", "Patente", "OT de reparación"],
      rows: data.ranking.map((row) => [row.code, row.plate, row.count]),
    })
  }
  if (data.outOfService && hasSomething(data.outOfService.points.map((point) => point.days))) {
    tables.push({
      title: "Días detenidos",
      headers: ["Período", "Días detenidos"],
      rows: data.outOfService.points.map((point) => [bucketText(point.key, point.partial, chartGranularity), oneDecimal(point.days)]),
    })
  }

  // Trabajos de mantención (historial + OT + registros; ver `maintenance-work.ts`).
  const work = data.work?.summary ?? null
  if (work) {
    const seriesTotal = work.series.reduce((sum, point) => sum + point.preventiva + point.correctiva + point.predictiva + point.sin_clasificar, 0)
    if (seriesTotal > 0) {
      tables.push({
        title: "Trabajos de mantención por tipo",
        headers: ["Período", "Preventiva", "Correctiva", "Predictiva", "Sin clasificar"],
        rows: work.series.map((point) => [bucketText(point.key, point.partial, chartGranularity), point.preventiva, point.correctiva, point.predictiva, point.sin_clasificar]),
      })
    }
    if (data.byFleet) {
      const daysByWorksite = work.byWorksite.filter((site) => site.workshopDays > 0)
      if (daysByWorksite.length > 0) {
        tables.push({
          title: "Días en taller por faena",
          headers: ["Faena", "Días en taller", "Mantenciones"],
          rows: daysByWorksite.map((site) => [site.name, oneDecimal(site.workshopDays), site.count]),
        })
      }
      const hoursByWorksite = work.byWorksite.filter((site) => site.laborHours > 0)
      if (hoursByWorksite.length > 0) {
        tables.push({
          title: "Horas hombre por faena",
          headers: ["Faena", "Horas hombre", "Mantenciones"],
          rows: hoursByWorksite.map((site) => [site.name, oneDecimal(site.laborHours), site.count]),
        })
      }
    }
    if (work.topCorrective.length > 0) {
      tables.push({
        title: "Equipos con más correctivas",
        headers: ["Equipo", "Correctivas"],
        rows: work.topCorrective.map((row) => [row.label, row.count]),
      })
    }
  }

  // Pautas y hallazgos de formularios.
  if (data.findings && data.findings.byEquipment.length > 0) {
    tables.push({
      title: "Hallazgos «mal estado» sin trabajo, por equipo",
      headers: ["Equipo", "Faena", "Hallazgos", "Desde", "Ítems"],
      rows: data.findings.byEquipment.map((row) => [row.label, row.worksiteName ?? "Sin faena", row.count, formatDate(row.firstFoundOn), row.items.join("; ")]),
    })
  }

  // Reportes de equipos (sólo con `prevention:inspections:view`: el cargador no los trae sin él).
  const reporte = data.byFleet ? data.reporte : null
  if (reporte && reporte.hasRuns) {
    const periodGranularity = data.periodGranularity
    if (hasSomething(reporte.coverage.points.flatMap((point) => [point.expected, point.received]))) {
      const unit = periodGranularity === "day" ? "día" : "mes"
      tables.push({
        title: `Reportes recibidos por ${unit}`,
        headers: ["Período", "Esperados", "Recibidos"],
        rows: reporte.coverage.points.map((point) => [bucketText(point.key, point.partial, periodGranularity), point.expected, point.received]),
      })
    }
    if (reporte.hours.byEquipment.length > 0) {
      tables.push({
        title: "Horas operadas por equipo",
        headers: ["Equipo", "Patente", "Horas operadas"],
        rows: reporte.hours.byEquipment.map((row) => [row.code, row.plate, oneDecimal(row.hours)]),
      })
    }
    if (reporte.failures.byEquipment.length > 0) {
      tables.push({
        title: "Fallas abiertas por antigüedad",
        headers: ["Equipo", "Patente", ...AGE_BUCKETS.map((bucket) => bucket.label), "Total", "De seguridad"],
        rows: reporte.failures.byEquipment.map((row) => [row.code, row.plate, row.fresh, row.week, row.old, row.total, row.safety]),
      })
    }
    if (reporte.bySystem.length > 0) {
      tables.push({
        title: "Fallas reportadas por sistema",
        headers: ["Sistema", "Fallas reportadas"],
        rows: reporte.bySystem.map((row) => [row.label, row.count]),
      })
    }
  }

  return [resumenTable(data, labels), ...tables]
}

/** Hoja «Resumen»: el período, la faena y las cifras de la franja y de los gráficos, sin tablas ni gráficos. */
function resumenTable(data: HoyPanelData, labels: HoyBoardLabels): HoyBoardTable {
  const rows: Array<Array<string | number | null>> = [
    ["Período", labels.periodo],
    ["Faena", labels.faena],
    ["Equipo", labels.equipo ?? "Todos los equipos"],
  ]
  if (data.work) rows.push(["Mantenciones del período", data.work.summary.total])
  if (data.byStatus) rows.push(["OT abiertas", data.byStatus.reduce((sum, item) => sum + item.count, 0)])
  if (data.pautas && data.byFleet) {
    rows.push(["Equipos en taller", data.pautas.inWorkshop])
    rows.push(["Pautas vencidas hoy", data.pautas.counts.vencida])
    rows.push(["Pautas próximas hoy", data.pautas.counts.proxima])
    rows.push(["Vencen en 7 días", data.pautas.dueIn7Days])
  }
  if (data.outOfService) rows.push(["Días detenidos", oneDecimal(data.outOfService.total)])
  // Como la pantalla: sin formularios en el período y sin hallazgos importados, la cifra no existe (SIM-PAN-2).
  if (data.findings && (data.formsInPeriod || data.findings.total > 0)) rows.push(["Hallazgos «mal estado» sin trabajo", data.findings.withoutWork])
  return { title: "Resumen", headers: ["Cifra", "Valor"], rows }
}
