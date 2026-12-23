import { and, desc, eq, inArray } from "drizzle-orm"
import { db } from "@/db"
import { pdtpActivities, pdtpActivitySchedule, pdtpExecutionDeviations, pdtpExecutions, pdtpPrograms, pdtpProgramWorksites, pdtpSheetActivities, pdtpSheets, preventionInspectionRuns } from "@/db/schema"
import { MONTH_LABELS } from "./constants"
import { SHEET_EXPORT_NAMES } from "@/lib/services/pdtp-adapters/sheet-meta-2026"
import { assertWorksiteAccess, emptyMonthlyTotals, loadProgramScheduleAndExecutions, loadProgramScheduleAndExecutionsForWorksites, resolveSheetForProgram } from "./helpers"
import type { WorksiteScope } from "./helpers"
import type { PdtpSheetCode } from "@/lib/services/prevention-pdtp-catalog"
import type { ReportData, ReportCell, ReportSheet } from "@/lib/reports/export"
// `sheetCode` es `string`, no `PdtpSheetCode`: un programa distinto al 2026
// puede tener vistas propias con cualquier código. `SHEET_EXPORT_NAMES` solo
// cubre las ocho hojas de la referencia 2026; para cualquier otro código se
// usa `sheet.label`, que sí es genérico (ver getPdtpSheetViewByProgram).
import { listActionsByProgram, countActionsByExecution } from "./action-plan"
import { listFollowups } from "./followups"
import { readPdtpActivityContent } from "./activity-content"
import {
  countOverdueMonths,
  currentPdtpPeriod,
  deriveActivityStatus,
  effectiveActivationFor,
  filterPdtpRowsFromActivation,
  type PdtpActivityStatus,
  type PdtpActivityStatusOptions,
  type PdtpPeriod,
} from "./period"
import { EXCEL_DATE_FORMAT, excelPlainDate } from "@/lib/reports/excel-dates"
import { loadAdoptedCatalogTitles } from "./catalog-activities"
import { filterPdtpRowsBeforeSuccessor } from "./version-window"
import { loadPdtpProgramForRequest, loadPdtpVersionWindowForRequest } from "./request-cache"
import { effectiveApprovedExecutionsByCell, pdtpApplyScheduledInstanceCutoff, pdtpCountedExecuted } from "./compliance"
import { loadPdtpOwnDateCells, type PdtpOwnDateCell } from "./own-date-cells"

/**
 * No conformes por ejecución, para el distintivo de la planilla.
 *
 * Antes contaba respuestas `no_cumple` de `pdtp_execution_checklist_responses`.
 * Ese motor se retiró y sus dos tablas quedaron vacías, así que el distintivo
 * daba 0 en todas partes. La misma cuenta la lleva el motor de inspecciones en
 * `non_conforming_count`, alcanzado por la ejecución que la inspección acreditó.
 * Mismo significado para quien mira la planilla, y ahora con datos reales.
 */
async function countNoCumpleByExecution(executionIds: string[]): Promise<Map<string, number>> {
  const result = new Map<string, number>()
  if (executionIds.length === 0) return result
  const rows = await db.select({
    executionId: pdtpExecutions.id,
    nonConforming: preventionInspectionRuns.nonConformingCount,
  })
    .from(pdtpExecutions)
    .innerJoin(preventionInspectionRuns, eq(preventionInspectionRuns.id, pdtpExecutions.sourceId))
    .where(and(
      inArray(pdtpExecutions.id, executionIds),
      eq(pdtpExecutions.sourceType, "inspeccion"),
    ))
  for (const row of rows) {
    if (row.nonConforming > 0) result.set(row.executionId, row.nonConforming)
  }
  return result
}

/**
 * Lo aprobado por mes con cada semana contada una vez (PREV-C02): la carga
 * manual y la acreditación de la misma celda valen `max`, no la suma — la
 * misma regla que `compliance.ts`.
 */
type SheetExecutionRow = Parameters<typeof effectiveApprovedExecutionsByCell>[0][number] & { status: string }

function approvedExecutedByMonth(
  rows: SheetExecutionRow[],
  options: { instanceCells: boolean } = { instanceCells: true },
): number[] {
  const months = Array.from({ length: 12 }, () => 0)
  // PREV-I08-a: el hecho de una ocurrencia que cuenta se lleva a la celda de
  // esa ocurrencia, que es donde lo cuenta el indicador, y no se suma además en
  // la suya. El corte de exigibilidad de la ocurrencia ya viene aplicado a las
  // filas efectivas (`pdtpApplyScheduledInstanceCutoff`): la vista agregada
  // mezcla faenas con cortes distintos.
  for (const cell of effectiveApprovedExecutionsByCell(rows.filter((row) => row.status === "approved"), options)) {
    months[cell.month - 1]! += cell.executedQuantity
  }
  return months
}

/**
 * Lo ejecutado por mes de UNA actividad en UNA faena. Con fechas propias
 * (`ownDateCells`), sus ocurrencias ya traen lo que cumplieron: del libro sólo
 * se suma lo que no es el hecho de una de ellas. En una meta de cobertura las
 * asistencias no son «ejecutado»: cuenta si la meta de cada fecha se cumplió.
 */
function executedByMonthOf(
  activity: { indicatorMode: string | null },
  rows: SheetExecutionRow[],
  ownDateCells: PdtpOwnDateCell[] | null | undefined,
): number[] {
  if (!ownDateCells) return approvedExecutedByMonth(rows)
  const months = activity.indicatorMode === "coverage"
    ? Array.from({ length: 12 }, () => 0)
    : approvedExecutedByMonth(rows, { instanceCells: false })
  for (const cell of ownDateCells) months[cell.month - 1]! += cell.executedQuantity
  return months
}

const sumOf = (values: readonly number[]) => values.reduce((total, value) => total + value, 0)

function countedTotal(plannedByMonth: number[], executedByMonth: number[]): number {
  return plannedByMonth.reduce((sum, planned, index) => sum + pdtpCountedExecuted(planned, executedByMonth[index] ?? 0), 0)
}

export type PdtpSheetView = {
  program: typeof pdtpPrograms.$inferSelect
  sheet: typeof pdtpSheets.$inferSelect
  activities: Array<typeof pdtpActivities.$inferSelect & {
    /** El título de catálogo que el programa adoptó: el mismo nombre que en el editor. Ausente = sólo tiene su texto. */
    displayTitle?: string
    schedule: Array<typeof pdtpActivitySchedule.$inferSelect>
    /** Cronograma exigible desde la activación; `schedule` conserva el plan
     * histórico completo para trazabilidad y exportación. */
    effectiveSchedule: Array<typeof pdtpActivitySchedule.$inferSelect>
    totalPlanned: number
    totalExecuted: number
    monthlyPlanned: number[]
    monthlyExecuted: number[]
    effectiveTotalPlanned: number
    effectiveTotalExecuted: number
    /**
     * PREV-C02: lo que la actividad aporta al cumplimiento — por faena y mes,
     * como máximo lo planificado (`pdtpCountedExecuted`). `totalExecuted`
     * sigue mostrando la sobreejecución; el % sale de estos.
     */
    countedTotalExecuted: number
    effectiveCountedTotalExecuted: number
    effectiveMonthlyPlanned: number[]
    effectiveMonthlyExecuted: number[]
    /**
     * Ejecuciones `approved` por mes con recorte de vigencia. Desde PREV-C01
     * coincide con `effectiveMonthlyExecuted` en la vista por faena (las dos
     * cuentan sólo lo aprobado, el criterio de `compliance.ts`); se mantiene
     * porque alimenta `isPdtpActivityZeroThisMonth` también en la vista
     * agregada.
     */
    approvedMonthlyExecuted: number[]
    /**
     * PREV-C01: cantidades enviadas y aún sin revisar, por mes. No son
     * "ejecutado" —no cuentan para el cumplimiento— pero la tabla las muestra
     * como pendientes de aprobación. Sólo en la vista por faena.
     */
    pendingMonthlyExecuted?: number[]
    pendingTotalExecuted?: number
    /**
     * Sólo en metas de personas con fecha propia: cuántas cuentan y cuántas
     * exige la meta. Ahí `executed` dice si la meta de la fecha se cumplió, no
     * cuánta gente asistió; el avance se lee acá. En la vista agregada es la
     * suma de las faenas.
     */
    peopleGoal?: { counted: number; needed: number }
    /**
     * Cuántos desvíos "no realizada" activos tiene la actividad en cada mes
     * (índice 0 = enero) para esta faena. Alimenta `deriveActivityStatus`
     * (estado `not_performed`) y `countOverdueMonths`. No altera
     * `effectiveMonthlyPlanned`: un `not_performed` declara el motivo, no
     * cambia lo exigido — a diferencia de `not_applicable`/`reprogrammed`,
     * que ya vienen aplicados en el planificado por la costura única.
     */
    monthlyNotPerformed: number[]
    /**
     * Desvíos activos de esta actividad en la faena, tal como los devolvió
     * `loadProgramScheduleAndExecutions` (ya filtrados por exclusión y
     * vigencia) y recortados desde la activación del programa. La vista
     * agregada concatena los de todas las faenas del alcance.
     */
    deviations: Array<{
      id: string
      month: number
      week: number
      kind: string
      reason: string
      targetMonth: number | null
      targetWeek: number | null
      /**
       * `active` o, sólo en la vista por faena, `pending_review` (PREV-C07):
       * un "No aplica" que espera revisión se muestra para que se pueda
       * seguir y retirar, pero no está aplicado al planificado.
       */
      status: string
    }>
    executions: Array<{
      id: string
      year: number
      month: number
      week: number
      executedQuantity: number
      status: string
      rejectionReason: string | null
      evidenceText: string | null
      evidenceUrl: string | null
      evidencePhotos: string[]
      noCumpleCount: number
      actionsPending: number
      actionsOverdue: number
    }>
  }>
  /** Estos totales conservan el plan y avance históricos completos. Los
   * estados y KPI exigibles deben usar los campos `effective*` de actividad.
   * `percent` aquí es entero 0-100 (no fracción). No confundir con
   * `PdtpComplianceIndicators.percent`, que es fracción 0-1 para compararse
   * directo contra `complianceTarget`. Hoy `monthlyTotals[].percent` no se
   * renderiza en ninguna UI (solo `planned`/`executed`); si se consume, usar
   * este valor tal cual (ya es %, no multiplicar por 100 de nuevo). */
  monthlyTotals: Array<{ month: number; planned: number; executed: number; percent: number | null }>
}

/**
 * Lectura agregada por alcance. No lleva ejecuciones ni evidencias individuales:
 * esas sólo se entregan mediante la vista detallada de una faena concreta.
 */
export type PdtpAggregateActivityWorksite = {
  worksiteId: string
  /** Plan y ejecución exigibles desde la activación; alimentan el estado. */
  planned: number
  executed: number
  status: PdtpActivityStatus
  /** Meses vencidos e impagos en esta faena (badge "Atrasado · N meses"). */
  overdueMonths: number
  /** Valores previos a la activación, dentro de la aplicabilidad declarada. */
  historicalPlanned: number
  historicalExecuted: number
}

export type PdtpAggregateWorksiteSummary = Pick<
  PdtpAggregateActivityWorksite,
  "worksiteId" | "planned" | "executed" | "historicalPlanned" | "historicalExecuted"
>

export type PdtpAggregatedSheetView = Omit<PdtpSheetView, "activities"> & {
  aggregate: true
  activities: Array<PdtpSheetView["activities"][number] & { worksiteSummaries: PdtpAggregateActivityWorksite[] }>
  worksiteSummaries: PdtpAggregateWorksiteSummary[]
}

type DeviationRow = Awaited<ReturnType<typeof loadProgramScheduleAndExecutions>>["deviationRows"][number]

/** Proyección de un desvío para la vista: sin ids de usuario ni estado interno. */
function toSheetDeviation(row: DeviationRow): PdtpSheetView["activities"][number]["deviations"][number] {
  return {
    id: row.id,
    month: row.month,
    week: row.week,
    kind: row.kind,
    reason: row.reason,
    targetMonth: row.targetMonth,
    targetWeek: row.targetWeek,
    status: row.status,
  }
}

/** Conteo mensual (12 posiciones) de desvíos "no realizada" de un set de filas. */
function monthlyNotPerformedFrom(rows: DeviationRow[]): number[] {
  const monthly = Array.from({ length: 12 }, () => 0)
  for (const row of rows) {
    if (row.kind !== "not_performed") continue
    monthly[row.month - 1] = (monthly[row.month - 1] ?? 0) + 1
  }
  return monthly
}

export async function getPdtpAggregatedSheetViewByProgram(
  programId: string,
  sheetCode: string,
  worksiteIds: string[],
  period: PdtpPeriod,
  /** Hoy, para el corte de lo vencido (`pdtpOverdueCutoffMonth`). */
  today: PdtpPeriod = currentPdtpPeriod(),
): Promise<PdtpAggregatedSheetView | null> {
  // I12: deduplicada por request con el indicador (`request-cache.ts`).
  const program = await loadPdtpProgramForRequest(programId)
  if (!program) return null
  // La misma lectura trae la incorporación de cada faena: el corte de
  // exigibilidad es por faena (`effectiveActivationFor`), una sola consulta
  // para todas en vez de una por faena.
  const members = await db.select({ worksiteId: pdtpProgramWorksites.worksiteId, addedAt: pdtpProgramWorksites.addedAt })
    .from(pdtpProgramWorksites)
    .where(and(eq(pdtpProgramWorksites.programId, programId), eq(pdtpProgramWorksites.isActive, true)))
  const memberIds = new Set(members.map((member) => member.worksiteId))
  const addedAtByWorksite = new Map(members.map((member) => [member.worksiteId, member.addedAt]))
  const authorizedWorksiteIds = members.length === 0
    ? (program.appliesToAllWorksites ? [...new Set(worksiteIds)] : [])
    : [...new Set(worksiteIds.filter((worksiteId) => memberIds.has(worksiteId)))]
  const sheet = await resolveSheetForProgram(programId, sheetCode)
  if (!sheet) return null
  const memberships = await db.select().from(pdtpSheetActivities)
    .where(eq(pdtpSheetActivities.sheetId, sheet.id))
    .orderBy(pdtpSheetActivities.displayOrder)
  if (memberships.length === 0) return { program, sheet, activities: [], monthlyTotals: emptyMonthlyTotals(), aggregate: true, worksiteSummaries: [] }

  const activityIds = memberships.map((membership) => membership.activityId)
  const [activityRows, loadedPerWorksite, titles] = await Promise.all([
    db.select().from(pdtpActivities).where(and(inArray(pdtpActivities.id, activityIds), eq(pdtpActivities.programId, programId))),
    // I12: una carga para todas las faenas, con la costura aplicada por faena
    // (antes, siete consultas por faena).
    loadProgramScheduleAndExecutionsForWorksites(activityIds, program.year, authorizedWorksiteIds)
      .then((byWorksite) => authorizedWorksiteIds.map((worksiteId) => ({ worksiteId, ...byWorksite.get(worksiteId)! }))),
    loadAdoptedCatalogTitles(programId),
  ])
  // PREV-C06: cada faena se recorta desde su propia incorporación. Con el corte
  // único del programa, una faena incorporada en junio arrastraba las casillas
  // de marzo y la planilla la marcaba atrasada.
  // PREV-C05-B: una versión reemplazada sólo se lee dentro de su ventana; lo
  // posterior es de su sucesora.
  const versionWindow = await loadPdtpVersionWindowForRequest(program.id)
  const until = versionWindow?.until ?? null
  const cutoffOf = (worksiteId: string) => effectiveActivationFor(program.activatedAt, addedAtByWorksite.get(worksiteId) ?? null)
  // Las actividades con fecha propia no están en la grilla: su plan son sus
  // ocurrencias, ya recortadas por día con la regla del indicador.
  const ownDates = await loadPdtpOwnDateCells({
    program,
    activities: activityRows,
    worksites: loadedPerWorksite.map(({ worksiteId, excludedActivityIds }) => ({
      worksiteId, activationCutoff: cutoffOf(worksiteId) ?? null, excludedActivityIds,
    })),
    successorActivatedAt: versionWindow?.successor?.activatedAt ?? null,
  })
  const historicalPerWorksite = loadedPerWorksite.map((entry) => ({
    ...entry,
    scheduleRows: [...entry.scheduleRows, ...ownDates.all(entry.worksiteId, "full")],
  }))
  const effectivePerWorksite = loadedPerWorksite.map((entry) => {
    const cutoff = cutoffOf(entry.worksiteId)
    const windowed = <T extends { year: number; month: number; week: number }>(rows: T[]) =>
      filterPdtpRowsBeforeSuccessor(filterPdtpRowsFromActivation(rows, cutoff), until)
    return {
      ...entry,
      scheduleRows: [...windowed(entry.scheduleRows), ...ownDates.all(entry.worksiteId, "effective")],
      executionRows: pdtpApplyScheduledInstanceCutoff(windowed(entry.executionRows), cutoff ?? null),
      deviationRows: windowed(entry.deviationRows),
    }
  })
  // La vista agregada mezcla faenas: los desvíos se concatenan (cada uno
  // pertenece a una faena concreta) y "no realizada" se suma, igual que
  // `planned`/`executed`.
  const deviationsByActivity = new Map<string, DeviationRow[]>()
  for (const { deviationRows } of effectivePerWorksite) {
    for (const row of deviationRows) {
      const rows = deviationsByActivity.get(row.activityId) ?? []
      rows.push(row)
      deviationsByActivity.set(row.activityId, rows)
    }
  }
  const activityById = new Map(activityRows.map((activity) => [activity.id, activity]))
  const schedulesByActivity = new Map<string, Array<typeof pdtpActivitySchedule.$inferSelect>>()
  const executionsByActivity = new Map<string, Array<typeof pdtpExecutions.$inferSelect>>()
  const effectiveSchedulesByActivity = new Map<string, Array<typeof pdtpActivitySchedule.$inferSelect>>()
  const effectiveExecutionsByActivity = new Map<string, Array<typeof pdtpExecutions.$inferSelect>>()
  const rawByWorksite = new Map(historicalPerWorksite.map((entry) => [entry.worksiteId, entry]))
  // Misma regla que el resto de la planilla: la semana cargada a mano y
  // acreditada desde su módulo cuenta una vez (PREV-C02).
  const executedInWorksite = (worksiteId: string, rows: Array<SheetExecutionRow & { activityId: string }>, kind: "full" | "effective") => {
    const ownDateActivities = activityRows.filter((activity) => ownDates.get(worksiteId, activity.id))
    const ownDateIds = new Set(ownDateActivities.map((activity) => activity.id))
    return ownDateActivities.reduce(
      (total, activity) => total + sumOf(executedByMonthOf(activity, rows.filter((row) => row.activityId === activity.id), ownDates.get(worksiteId, activity.id)?.[kind])),
      sumOf(approvedExecutedByMonth(rows.filter((row) => !ownDateIds.has(row.activityId)))),
    )
  }
  const worksiteSummaries: PdtpAggregateWorksiteSummary[] = effectivePerWorksite.map(({ worksiteId, scheduleRows, executionRows }) => {
    const raw = rawByWorksite.get(worksiteId)
    return {
      worksiteId,
      planned: scheduleRows.reduce((total, row) => total + row.plannedQuantity, 0),
      executed: executedInWorksite(worksiteId, executionRows, "effective"),
      historicalPlanned: raw?.scheduleRows.reduce((total, row) => total + row.plannedQuantity, 0) ?? 0,
      historicalExecuted: executedInWorksite(worksiteId, raw?.executionRows ?? [], "full"),
    }
  })
  for (const { scheduleRows, executionRows } of historicalPerWorksite) {
    for (const row of scheduleRows) {
      const rows = schedulesByActivity.get(row.activityId) ?? []
      rows.push(row)
      schedulesByActivity.set(row.activityId, rows)
    }
    for (const row of executionRows) {
      const rows = executionsByActivity.get(row.activityId) ?? []
      rows.push(row)
      executionsByActivity.set(row.activityId, rows)
    }
  }
  for (const { scheduleRows, executionRows } of effectivePerWorksite) {
    for (const row of scheduleRows) {
      const rows = effectiveSchedulesByActivity.get(row.activityId) ?? []
      rows.push(row)
      effectiveSchedulesByActivity.set(row.activityId, rows)
    }
    for (const row of executionRows) {
      const rows = effectiveExecutionsByActivity.get(row.activityId) ?? []
      rows.push(row)
      effectiveExecutionsByActivity.set(row.activityId, rows)
    }
  }
  const monthlyTotals = emptyMonthlyTotals()
  const activities: PdtpAggregatedSheetView["activities"] = []
  for (const membership of memberships) {
    const activity = activityById.get(membership.activityId)
    if (!activity) continue
    const schedule = (schedulesByActivity.get(activity.id) ?? []).sort((a, b) => a.month - b.month || a.week - b.week)
    const effectiveSchedule = (effectiveSchedulesByActivity.get(activity.id) ?? []).sort((a, b) => a.month - b.month || a.week - b.week)
    const monthlyPlanned = Array.from({ length: 12 }, () => 0)
    const monthlyExecuted = Array.from({ length: 12 }, () => 0)
    const effectiveMonthlyPlanned = Array.from({ length: 12 }, () => 0)
    const effectiveMonthlyExecuted = Array.from({ length: 12 }, () => 0)
    for (const row of schedule) {
      monthlyPlanned[row.month - 1]! += row.plannedQuantity
      monthlyTotals[row.month - 1]!.planned += row.plannedQuantity
    }
    const ownDateCellsOf = (kind: "full" | "effective") => {
      const perWorksite = authorizedWorksiteIds.flatMap((worksiteId) => ownDates.get(worksiteId, activity.id) ?? [])
      return perWorksite.length > 0 ? perWorksite.flatMap((cells) => cells[kind]) : null
    }
    executedByMonthOf(activity, executionsByActivity.get(activity.id) ?? [], ownDateCellsOf("full")).forEach((executed, index) => {
      monthlyExecuted[index]! += executed
      monthlyTotals[index]!.executed += executed
    })
    for (const row of effectiveSchedule) effectiveMonthlyPlanned[row.month - 1]! += row.plannedQuantity
    executedByMonthOf(activity, effectiveExecutionsByActivity.get(activity.id) ?? [], ownDateCellsOf("effective")).forEach((executed, index) => {
      effectiveMonthlyExecuted[index]! += executed
    })
    // Lo computable topa por faena y mes: sumar primero entre faenas dejaría
    // que la sobreejecución de una cubra a otra que quedó en cero.
    let countedTotalExecuted = 0
    let effectiveCountedTotalExecuted = 0
    const activityWorksiteSummaries = effectivePerWorksite.map(({ worksiteId, scheduleRows, executionRows, deviationRows }) => {
      const raw = rawByWorksite.get(worksiteId)
      const ownDateCells = ownDates.get(worksiteId, activity.id)
      const plannedByMonth = Array.from({ length: 12 }, () => 0)
      const historicalPlannedByMonth = Array.from({ length: 12 }, () => 0)
      for (const row of scheduleRows) if (row.activityId === activity.id) plannedByMonth[row.month - 1]! += row.plannedQuantity
      const executedByMonth = executedByMonthOf(activity, executionRows.filter((row) => row.activityId === activity.id), ownDateCells?.effective)
      for (const row of raw?.scheduleRows ?? []) if (row.activityId === activity.id) historicalPlannedByMonth[row.month - 1]! += row.plannedQuantity
      const historicalExecutedByMonth = executedByMonthOf(activity, (raw?.executionRows ?? []).filter((row) => row.activityId === activity.id), ownDateCells?.full)
      countedTotalExecuted += countedTotal(historicalPlannedByMonth, historicalExecutedByMonth)
      effectiveCountedTotalExecuted += countedTotal(plannedByMonth, executedByMonth)
      // D9: un envío pendiente de aprobación paga el mes para el estado (no
      // para el indicador, que sigue contando sólo lo aprobado).
      const submittedByMonth = Array.from({ length: 12 }, () => 0)
      for (const row of executionRows) {
        if (row.activityId === activity.id && row.status === "submitted") submittedByMonth[row.month - 1]! += row.executedQuantity
      }
      const statusOptions: PdtpActivityStatusOptions = {
        monthlyNotPerformed: monthlyNotPerformedFrom(deviationRows.filter((row) => row.activityId === activity.id)),
        monthlySubmitted: submittedByMonth,
        programYear: program.year,
        today,
      }
      return {
        worksiteId,
        planned: plannedByMonth.reduce((sum, value) => sum + value, 0),
        executed: executedByMonth.reduce((sum, value) => sum + value, 0),
        status: deriveActivityStatus(plannedByMonth, executedByMonth, period, statusOptions),
        overdueMonths: countOverdueMonths(plannedByMonth, executedByMonth, period, statusOptions),
        historicalPlanned: historicalPlannedByMonth.reduce((sum, value) => sum + value, 0),
        historicalExecuted: historicalExecutedByMonth.reduce((sum, value) => sum + value, 0),
      }
    })
    const activityDeviations = deviationsByActivity.get(activity.id) ?? []
    const peopleGoals = authorizedWorksiteIds.flatMap((worksiteId) => ownDates.get(worksiteId, activity.id)?.people ?? [])
    activities.push({
      ...activity,
      displayTitle: titles[activity.id],
      ...(peopleGoals.length > 0
        ? { peopleGoal: { counted: sumOf(peopleGoals.map((goal) => goal.counted)), needed: sumOf(peopleGoals.map((goal) => goal.needed)) } }
        : {}),
      schedule,
      effectiveSchedule,
      monthlyPlanned,
      monthlyExecuted,
      effectiveMonthlyPlanned,
      effectiveMonthlyExecuted,
      // Este camino (agregado) ya filtraba `effectiveMonthlyExecuted` a solo
      // `approved` (líneas de arriba); es el mismo array, solo con el nombre
      // que `isPdtpActivityZeroThisMonth` espera para no depender de que cada
      // vista use el mismo criterio "por casualidad".
      approvedMonthlyExecuted: effectiveMonthlyExecuted,
      monthlyNotPerformed: monthlyNotPerformedFrom(activityDeviations),
      deviations: activityDeviations.map(toSheetDeviation),
      totalPlanned: monthlyPlanned.reduce((sum, value) => sum + value, 0),
      totalExecuted: monthlyExecuted.reduce((sum, value) => sum + value, 0),
      effectiveTotalPlanned: effectiveMonthlyPlanned.reduce((sum, value) => sum + value, 0),
      effectiveTotalExecuted: effectiveMonthlyExecuted.reduce((sum, value) => sum + value, 0),
      countedTotalExecuted,
      effectiveCountedTotalExecuted,
      executions: [],
      worksiteSummaries: activityWorksiteSummaries,
    })
  }
  for (const month of monthlyTotals) month.percent = month.planned > 0 ? Math.round((month.executed / month.planned) * 100) : null
  return { program, sheet, activities, monthlyTotals, aggregate: true, worksiteSummaries }
}

/**
 * Vista de hoja PDTP por programId. Busca la hoja (template o program-scoped)
 * y filtra las actividades al programa indicado.
 */
export async function getPdtpSheetViewByProgram(programId: string, sheetCode: string, worksiteId?: string): Promise<PdtpSheetView | null> {
  // I12: deduplicada por request con el indicador (`request-cache.ts`).
  const program = await loadPdtpProgramForRequest(programId)
  if (!program) return null

  // La página y el export filtran la faena antes de llegar acá, pero este
  // servicio también se consume desde rutas históricas y callers internos.
  // No permitas que un `programId + faena` directo lea planificación o
  // ejecuciones fuera del alcance declarado por el programa.
  // PREV-C06: el corte de exigibilidad de la faena es el más tardío entre la
  // activación del programa y su incorporación (`effectiveActivationFor`); la
  // misma consulta de membresía trae `addedAt`.
  let activationCutoff: string | null | undefined = program.activatedAt
  if (worksiteId) {
    const members = await db.select({ worksiteId: pdtpProgramWorksites.worksiteId, addedAt: pdtpProgramWorksites.addedAt })
      .from(pdtpProgramWorksites)
      .where(and(
        eq(pdtpProgramWorksites.programId, programId),
        eq(pdtpProgramWorksites.isActive, true),
      ))
    const allowed = members.length === 0
      // Drafts can be previewed/exported while their scope is being prepared;
      // only a vigente version must already declare corporate scope or members.
      ? program.appliesToAllWorksites || !["active", "closed"].includes(program.status)
      : members.some((member) => member.worksiteId === worksiteId)
    if (!allowed) return null
    activationCutoff = effectiveActivationFor(
      program.activatedAt,
      members.find((member) => member.worksiteId === worksiteId)?.addedAt ?? null,
    )
  }

  const sheet = await resolveSheetForProgram(programId, sheetCode)
  if (!sheet) return null

  const memberships = await db.select().from(pdtpSheetActivities)
    .where(eq(pdtpSheetActivities.sheetId, sheet.id))
    .orderBy(pdtpSheetActivities.displayOrder)
  if (memberships.length === 0) {
    return { program, sheet, activities: [], monthlyTotals: emptyMonthlyTotals() }
  }

  const activityIds = memberships.map((m) => m.activityId)
  const [activityRows, loaded, titles] = await Promise.all([
    db.select().from(pdtpActivities).where(and(
      inArray(pdtpActivities.id, activityIds),
      eq(pdtpActivities.programId, programId),
    )),
    loadProgramScheduleAndExecutions(activityIds, program.year, worksiteId),
    loadAdoptedCatalogTitles(programId),
  ])
  // La vista conserva el cronograma y las ejecuciones completas. El recorte de
  // vigencia vive en campos `effective*`, usados sólo por estados y KPI.
  const executionRows = loaded.executionRows
  // Los desvíos ya vienen filtrados por exclusión y vigencia desde la costura
  // única; acá sólo se recortan desde la activación, igual que el resto de lo
  // que la vista muestra como "efectivo".
  // PREV-C05-B: lo "efectivo" de una versión reemplazada termina donde empieza
  // su sucesora.
  const versionWindow = await loadPdtpVersionWindowForRequest(program.id)
  const successorUntil = versionWindow?.until ?? null
  // Las actividades con fecha propia no están en la grilla: su plan son sus
  // ocurrencias, ya recortadas por día con la regla del indicador.
  const ownDates = await loadPdtpOwnDateCells({
    program,
    activities: activityRows,
    worksites: [{ worksiteId: worksiteId ?? null, activationCutoff: activationCutoff ?? null, excludedActivityIds: loaded.excludedActivityIds }],
    successorActivatedAt: versionWindow?.successor?.activatedAt ?? null,
  })
  const windowed = <T extends { year: number; month: number; week: number }>(rows: T[]) =>
    filterPdtpRowsBeforeSuccessor(filterPdtpRowsFromActivation(rows, activationCutoff), successorUntil)
  const deviationRows = windowed(loaded.deviationRows)
  // PREV-C07: los "No aplica" en revisión no pasan por la costura única (no
  // cambian el planificado), pero la faena tiene que verlos para seguirlos o
  // retirarlos. Sólo se agregan a la lista que se muestra.
  const pendingReviewRows = worksiteId
    ? await db.select().from(pdtpExecutionDeviations).where(and(
        inArray(pdtpExecutionDeviations.activityId, activityIds),
        eq(pdtpExecutionDeviations.worksiteId, worksiteId),
        eq(pdtpExecutionDeviations.year, program.year),
        eq(pdtpExecutionDeviations.status, "pending_review"),
      ))
    : []
  const deviationsByActivity = new Map<string, DeviationRow[]>()
  for (const row of [...deviationRows, ...pendingReviewRows]) {
    const current = deviationsByActivity.get(row.activityId) ?? []
    current.push(row)
    deviationsByActivity.set(row.activityId, current)
  }

  const activityById = new Map(activityRows.map((a) => [a.id, a]))
  const scheduleByActivity = new Map<string, Array<typeof pdtpActivitySchedule.$inferSelect>>()
  for (const s of loaded.scheduleRows) {
    const current = scheduleByActivity.get(s.activityId) ?? []
    current.push(s)
    scheduleByActivity.set(s.activityId, current)
  }
  const executionsByActivity = new Map<string, Array<typeof pdtpExecutions.$inferSelect>>()
  for (const e of executionRows) {
    const current = executionsByActivity.get(e.activityId) ?? []
    current.push(e)
    executionsByActivity.set(e.activityId, current)
  }

  // Badges de checklist/plan de acción por ejecución: dos queries batch (no
  // N+1 por ejecución) sobre todas las ejecuciones del programa.
  const executionIds = executionRows.map((e) => e.id)
  const [noCumpleByExecution, actionsByExecution] = await Promise.all([
    countNoCumpleByExecution(executionIds),
    countActionsByExecution(executionIds),
  ])

  const monthlyTotals = emptyMonthlyTotals()
  const activities: Array<NonNullable<PdtpSheetView["activities"][number]>> = []
  for (const membership of memberships) {
    const activity = activityById.get(membership.activityId)
    // Skip sheet memberships from other programs (template sheets can be
    // shared across programs, so a membership may reference an activity
    // from a different program that was filtered out above).
    if (!activity) continue
    const ownDateCells = ownDates.get(worksiteId ?? null, activity.id)
    const gridSchedule = scheduleByActivity.get(activity.id) ?? []
    const byPeriod = (a: { month: number; week: number }, b: { month: number; week: number }) => a.month - b.month || a.week - b.week
    const schedule = [...gridSchedule, ...(ownDateCells?.full ?? [])].sort(byPeriod)
    const effectiveSchedule = [...windowed(gridSchedule), ...(ownDateCells?.effective ?? [])].sort(byPeriod)
    const monthlyPlanned = Array.from({ length: 12 }, () => 0)
    const monthlyExecuted = Array.from({ length: 12 }, () => 0)
    const effectiveMonthlyPlanned = Array.from({ length: 12 }, () => 0)
    const effectiveMonthlyExecuted = Array.from({ length: 12 }, () => 0)
    // Solo `approved` — igual criterio que `compliance.ts`. Vive aparte de
    // `effectiveMonthlyExecuted` (que sigue sumando cualquier estado para la
    // tabla) porque este alimenta `isPdtpActivityZeroThisMonth`, no un badge.
    const approvedMonthlyExecuted = Array.from({ length: 12 }, () => 0)

    for (const cell of schedule) {
      monthlyPlanned[cell.month - 1] = (monthlyPlanned[cell.month - 1] ?? 0) + cell.plannedQuantity
      monthlyTotals[cell.month - 1]!.planned += cell.plannedQuantity
    }
    // PREV-C01 (auditoría 2026-09-26): "ejecutado" es sólo lo aprobado, igual
    // que en `compliance.ts`. Antes la tabla y su Excel sumaban cualquier
    // estado —una rechazada o un borrador se veían "Ejecutada"—. Lo enviado
    // y aún no revisado se lleva aparte, como pendiente de aprobación.
    const pendingMonthlyExecuted = Array.from({ length: 12 }, () => 0)
    const activityExecutions = executionsByActivity.get(activity.id) ?? []
    for (const execution of activityExecutions) {
      if (execution.status === "submitted") {
        pendingMonthlyExecuted[execution.month - 1] = (pendingMonthlyExecuted[execution.month - 1] ?? 0) + execution.executedQuantity
      }
    }
    // PREV-C02: la carga manual y la acreditación de la misma semana cuentan
    // una vez (`max`), igual que el indicador.
    executedByMonthOf(activity, activityExecutions, ownDateCells?.full).forEach((executed, index) => {
      monthlyExecuted[index] = (monthlyExecuted[index] ?? 0) + executed
      monthlyTotals[index]!.executed += executed
    })
    for (const cell of effectiveSchedule) {
      effectiveMonthlyPlanned[cell.month - 1] = (effectiveMonthlyPlanned[cell.month - 1] ?? 0) + cell.plannedQuantity
    }
    const effectiveActivityExecutions = pdtpApplyScheduledInstanceCutoff(windowed(activityExecutions), activationCutoff ?? null)
    executedByMonthOf(activity, effectiveActivityExecutions, ownDateCells?.effective).forEach((executed, index) => {
      effectiveMonthlyExecuted[index] = (effectiveMonthlyExecuted[index] ?? 0) + executed
      approvedMonthlyExecuted[index] = (approvedMonthlyExecuted[index] ?? 0) + executed
    })

    const activityDeviations = deviationsByActivity.get(activity.id) ?? []

    activities.push({
      ...activity, displayTitle: titles[activity.id], ...(ownDateCells?.people ? { peopleGoal: ownDateCells.people } : {}),
      schedule, effectiveSchedule, monthlyPlanned, monthlyExecuted,
      effectiveMonthlyPlanned, effectiveMonthlyExecuted, approvedMonthlyExecuted,
      monthlyNotPerformed: monthlyNotPerformedFrom(activityDeviations),
      deviations: activityDeviations.map(toSheetDeviation),
      totalPlanned: monthlyPlanned.reduce((s, v) => s + v, 0),
      totalExecuted: monthlyExecuted.reduce((s, v) => s + v, 0),
      effectiveTotalPlanned: effectiveMonthlyPlanned.reduce((s, v) => s + v, 0),
      effectiveTotalExecuted: effectiveMonthlyExecuted.reduce((s, v) => s + v, 0),
      countedTotalExecuted: countedTotal(monthlyPlanned, monthlyExecuted),
      effectiveCountedTotalExecuted: countedTotal(effectiveMonthlyPlanned, effectiveMonthlyExecuted),
      pendingMonthlyExecuted,
      pendingTotalExecuted: pendingMonthlyExecuted.reduce((s, v) => s + v, 0),
      executions: activityExecutions
        // Una rechazada va siempre: hay que ver el motivo para corregirla, aunque llegara sin respaldo.
        .filter((e) => e.status === "rejected" || e.evidenceUrl || (Array.isArray(e.evidencePhotos) && e.evidencePhotos.length > 0) || e.evidenceText)
        .map((e) => ({
          id: e.id,
          year: e.year,
          month: e.month,
          week: e.week,
          executedQuantity: e.executedQuantity,
          status: e.status,
          rejectionReason: e.rejectionReason,
          evidenceText: e.evidenceText,
          evidenceUrl: e.evidenceUrl,
          evidencePhotos: Array.isArray(e.evidencePhotos) ? e.evidencePhotos : [],
          noCumpleCount: noCumpleByExecution.get(e.id) ?? 0,
          actionsPending: actionsByExecution.get(e.id)?.pending ?? 0,
          actionsOverdue: actionsByExecution.get(e.id)?.overdue ?? 0,
        })),
    })
  }

  for (const month of monthlyTotals) {
    month.percent = month.planned > 0 ? Math.round((month.executed / month.planned) * 100) : null
  }

  return { program, sheet, activities, monthlyTotals }
}

/**
 * HALLAZGO SEC-002 (S3/P2): `scope` tenía `= "all"` como valor por omisión, o
 * sea que olvidarlo no restringía sino que **abría** el export a todas las
 * faenas. Ahora es obligatorio: omitirlo no compila.
 */
export async function buildPdtpExport({ programId, year, sheetCode, worksiteId, scope }: {
  programId?: string; year: number; sheetCode: string; worksiteId: string; scope: WorksiteScope
}): Promise<ReportData> {
  assertWorksiteAccess(worksiteId, scope)
  const view = programId
    ? await getPdtpSheetViewByProgram(programId, sheetCode, worksiteId)
    : await getPdtpSheetView(year, sheetCode, worksiteId)
  if (!view) {
    // Antes esto devolvía un Excel "vacío" (headers/rows []) sin avisar al
    // usuario que no existe programa/hoja para ese año o sheetCode. Mejor
    // fallar explícito: el caller (route de export) ya maneja errores.
    throw new Error(`No se encontró un programa PDTP para ${programId ? `programId=${programId}` : `año ${year}`} / hoja ${sheetCode}.`)
  }

  // El export también debe hacer explícita la misma distinción que la tabla:
  // histórico completo dentro de la aplicabilidad declarada para trazabilidad
  // y exigible desde activación para la lectura operativa. No se sobreescribe
  // un valor con el otro.
  const monthHeaders = MONTH_LABELS.flatMap((month) => [
    `${month} P histórico`, `${month} E histórico`,
    `${month} P exigible`, `${month} E exigible`,
  ])
  const headers = [
    "N°", "Actividad preventiva", "Guía de ejecución", "Responsables", ...monthHeaders,
    "Plan anual histórico", "Ejecutado anual histórico", "Ejecutado computable histórico", "% histórico",
    "Plan anual exigible", "Ejecutado anual exigible", "Ejecutado computable exigible", "% exigible",
  ]
  const rows: ReportCell[][] = view.activities.map((activity) => {
    const content = readPdtpActivityContent(activity)
    const monthly = MONTH_LABELS.flatMap((_, index) => [
      activity.monthlyPlanned[index] ?? 0,
      activity.monthlyExecuted[index] ?? 0,
      activity.effectiveMonthlyPlanned[index] ?? 0,
      activity.effectiveMonthlyExecuted[index] ?? 0,
    ])
    // PREV-C02: el % sale de la columna computable (cada mes topado a su
    // plan), no del ejecutado bruto — que sigue a la vista para no esconder
    // la sobreejecución, pero ya no compensa los meses en cero.
    const historicalPercent = activity.totalPlanned > 0 ? Math.round((activity.countedTotalExecuted / activity.totalPlanned) * 100) : null
    const effectivePercent = activity.effectiveTotalPlanned > 0 ? Math.round((activity.effectiveCountedTotalExecuted / activity.effectiveTotalPlanned) * 100) : null
    return [
      activity.n, content.activityDescription, content.executionGuidance, activity.responsibleDisplay,
      ...monthly,
      activity.totalPlanned, activity.totalExecuted, activity.countedTotalExecuted, historicalPercent,
      activity.effectiveTotalPlanned, activity.effectiveTotalExecuted, activity.effectiveCountedTotalExecuted, effectivePercent,
    ]
  })

  const actionItems = await listActionsByProgram(view.program.id, scope, { worksiteId })
  const actionPlanSheet = buildActionPlanSheet(actionItems)
  const seguimientoSheet = await buildSeguimientoSheet(actionItems)

  // Nombre de hoja: el catálogo de nombres 2026 solo cubre sus ocho códigos
  // fijos; cualquier otro programa usa el label real de su vista (`view.sheet`),
  // que ya es un dato general por-programa y no depende del adaptador 2026.
  const worksheetName = SHEET_EXPORT_NAMES[sheetCode as PdtpSheetCode] ?? view.sheet.label

  // El filename usa el año real del programa (view.program.year), no el
  // arg `year`: cuando el caller pasa `programId`, ese `year` puede venir
  // de un `?year=` legado que no coincide con el programa resuelto.
  return {
    filenameBase: `pdtp-sg-sst-${view.program.year}-${sheetCode}`,
    worksheetName,
    headers,
    rows,
    sheets: [
      { worksheetName, headers, rows },
      actionPlanSheet,
      seguimientoSheet,
    ],
  }
}

function buildActionPlanSheet(items: Awaited<ReturnType<typeof listActionsByProgram>>): ReportSheet {
  const headers = ["N°", "Hallazgo", "Acción", "Responsable", "Rol", "Plazo", "Prioridad", "Estado", "Vencida"]
  const rows: ReportCell[][] = items.map((item) => [
    item.n, item.hallazgo, item.accion, item.responsable, item.responsableRole,
    excelPlainDate(item.plazo) ?? item.plazo, item.prioridad, item.estado, item.vencida ? "Sí" : "No",
  ])
  return { worksheetName: "Plan de acción", headers, rows, columnFormats: { 5: EXCEL_DATE_FORMAT } }
}

async function buildSeguimientoSheet(items: Awaited<ReturnType<typeof listActionsByProgram>>): Promise<ReportSheet> {
  const headers = ["Acción N°", "Fecha", "Estado anterior", "Estado nuevo", "Observación"]
  const rows = (await Promise.all(items.map(async (item) => {
    const followups = await listFollowups(item.id)
    return followups.map((followup): ReportCell[] => [
      item.n,
      // Día civil de Chile del instante; `fecha` (UTC) sólo si faltara.
      excelPlainDate(followup.createdAt) ?? excelPlainDate(followup.fecha),
      followup.estadoAnterior,
      followup.estadoNuevo,
      followup.observacion,
    ])
  }))).flat()
  return { worksheetName: "Seguimiento", headers, rows, columnFormats: { 1: EXCEL_DATE_FORMAT } }
}

/**
 * Backward-compatible: busca por año. Usa el programa activo o el más reciente.
 */
export async function getPdtpSheetView(year: number, sheetCode: string, worksiteId?: string): Promise<PdtpSheetView | null> {
  const programs = await db.select().from(pdtpPrograms)
    .where(eq(pdtpPrograms.year, year))
    .orderBy(desc(pdtpPrograms.version))
  const program = programs.find((p) => p.status === "active") ?? programs[0]
  if (!program) return null
  return getPdtpSheetViewByProgram(program.id, sheetCode, worksiteId)
}
