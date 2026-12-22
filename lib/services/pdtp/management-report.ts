/**
 * Reporte de gestión: avance y desviaciones por actividad
 * y responsables — con la estructura que mejor comunica la gestión, no la
 * distribución del archivo de origen (esa es responsabilidad del perfil de
 * compatibilidad 2026 opcional, §6.6, todavía no construido).
 */
import { and, desc, eq, inArray } from "drizzle-orm"
import { db } from "@/db"
import { pdtpActivities, pdtpActivityWorksiteParams, pdtpPrograms } from "@/db/schema"
import { assertWorksiteAccess, loadProgramScheduleAndExecutions, loadWorksiteAddedAt, type WorksiteScope } from "./helpers"
import { assertPdtpWorksiteCanOperateProgram } from "./worksites"
import { effectiveActivationFor, filterPdtpRowsFromActivation } from "./period"
import { describePdtpVersionWindow, filterPdtpRowsBeforeSuccessor, loadPdtpVersionWindow } from "./version-window"
import { effectiveApprovedExecutionsByCell, pdtpCountedExecuted } from "./compliance"
import { loadPdtpOwnDateCells, NO_PDTP_OWN_DATES, pdtpOwnDateExecutedCells } from "./own-date-cells"
import { pdtpReportActivityStatus } from "@/lib/prevention/pdtp"

export type PdtpManagementReportActivityRow = {
  activityNumber: number
  activity: string
  /** PRG-17: la actividad fue retirada del programa; se rotula, no se cuenta como atrasada. */
  retired: boolean
  /** Objetivo del programa al que pertenece (evaluación anual, art. 14 DS 44). */
  objectiveId: string | null
  planned: number
  executed: number
  percent: number | null
  meetsTarget: boolean
  responsibles: string[]
  /**
   * Sólo en una meta de personas con fecha propia dentro del período: cuántas
   * van en el año y cuántas exige. «Ejecutado» es la meta cumplida, así que sin
   * esto 8 de 9 personas se leería como «0 de 1».
   */
  peopleGoal?: { counted: number; needed: number }
  /**
   * Desvíos activos de la actividad dentro del período filtrado. Responde la
   * pregunta que el reporte dejaba abierta: una actividad "En desviación"
   * ¿quedó así porque nadie hizo nada, o porque se declaró por qué? Los tres
   * tipos ya están reflejados en `planned`/`executed` a través de la costura
   * única (`not_applicable` y `reprogrammed` cambian el planificado;
   * `not_performed` no), así que este conteo no corrige el avance: lo explica.
   */
  deviations: { notPerformed: number; notApplicable: number; reprogrammed: number }
}

export type PdtpManagementReportFilters = {
  responsibleSlug?: string
  activityNumber?: number
  /** "meets" = cumple la meta del programa; "deviates" = por debajo. Ni una retirada ni una sin plan entran en los dos. */
  status?: "meets" | "deviates"
  monthFrom?: number
  monthTo?: number
}

/**
 * PRG-17: una sola fuente para «cuántas actividades tiene el programa». La
 * ficha, el reporte de gestión y la evaluación anual cuentan con esta función:
 * el total incluye las retiradas, «vigentes» no.
 */
export type PdtpActivityCounts = { total: number; current: number; retired: number }

export function summarizePdtpActivityCounts(rows: ReadonlyArray<{ status: string }>): PdtpActivityCounts {
  const retired = rows.filter((row) => row.status === "retired").length
  return { total: rows.length, current: rows.length - retired, retired }
}

/** «87 actividades: 82 vigentes, 5 retiradas». */
export function pdtpActivityCountsLabel(counts: PdtpActivityCounts): string {
  if (counts.retired === 0) return `${counts.total} ${counts.total === 1 ? "actividad" : "actividades"}`
  return `${counts.total} actividades: ${counts.current} ${counts.current === 1 ? "vigente" : "vigentes"}, ${counts.retired} ${counts.retired === 1 ? "retirada" : "retiradas"}`
}

export async function getPdtpActivityCounts(programId: string): Promise<PdtpActivityCounts> {
  const rows = await db.select({ status: pdtpActivities.status }).from(pdtpActivities)
    .where(eq(pdtpActivities.programId, programId))
  return summarizePdtpActivityCounts(rows)
}

export type PdtpManagementReport = {
  programId: string
  /** PRG-17: total, vigentes y retiradas del programa (misma función que la ficha). */
  counts: PdtpActivityCounts
  programTitle: string
  /** PREV-C05-C: la versión que mide el reporte y las semanas que cubre. */
  programVersion?: number
  versionLabel?: string
  year: number
  worksiteId: string
  target: number
  activities: PdtpManagementReportActivityRow[]
  responsibleOptions: Array<{ value: string; label: string }>
  activityOptions: Array<{ value: number; label: string }>
  indicatorDefinitions: Array<{ code: string; label: string; formula: string }>
}

const INDICATOR_DEFINITIONS = [
  {
    code: "avance_actividad",
    label: "Avance por actividad",
    formula: "Cantidad ejecutada y aprobada / cantidad planificada de la actividad, con ajustes de faena aplicados, en el período filtrado. Cada mes aporta como máximo lo planificado ese mes, y la carga manual y lo acreditado por otro módulo en la misma semana cuentan una vez.",
  },
  {
    code: "desviacion",
    label: "Desviación",
    formula: "Una actividad se marca en desviación cuando su avance es menor a la meta de cumplimiento configurada en el programa.",
  },
]

/**
 * Calcula el avance calendarizado por actividad para una faena autorizada.
 * Reusa `loadProgramScheduleAndExecutions` (ya correcto por-faena) y suma las
 * actividades con fecha o frecuencia propia (`own-date-cells.ts`); no incluye
 * trabajo a demanda/disparado (ese indicador vive aparte, §4.3/6.1).
 */
export async function getPdtpManagementReport(input: {
  programId: string
  worksiteId: string
  scope: WorksiteScope
  filters?: PdtpManagementReportFilters
  /**
   * `false` sólo para recalcular un cierre firmado cuando el reporte medía nada
   * más que la grilla (`PdtpPeriodClosureSnapshot.schemaVersion` 1).
   */
  countOwnDates?: boolean
}): Promise<PdtpManagementReport | null> {
  assertWorksiteAccess(input.worksiteId, input.scope)

  const [program] = await db.select().from(pdtpPrograms).where(eq(pdtpPrograms.id, input.programId)).limit(1)
  if (!program) return null
  await assertPdtpWorksiteCanOperateProgram(program.id, input.worksiteId)

  const window = await loadPdtpVersionWindow(program.id)
  const versionFields = {
    programVersion: program.version,
    versionLabel: window ? describePdtpVersionWindow(window) : `v${program.version}`,
  }
  const activities = await db.select().from(pdtpActivities)
    .where(eq(pdtpActivities.programId, program.id))
    .orderBy(pdtpActivities.displayOrder, pdtpActivities.n)
  if (activities.length === 0) {
    return {
      programId: program.id,
      programTitle: program.title,
      ...versionFields,
      year: program.year,
      worksiteId: input.worksiteId,
      counts: summarizePdtpActivityCounts([]),
      target: program.complianceTarget,
      activities: [],
      responsibleOptions: [],
      activityOptions: [],
      indicatorDefinitions: INDICATOR_DEFINITIONS,
    }
  }

  const filters = input.filters ?? {}
  const allScheduledActivities = activities.filter((activity) => activity.scheduleMode === "scheduled")
  const paramsRows = allScheduledActivities.length > 0
    ? await db.select().from(pdtpActivityWorksiteParams).where(and(
        inArray(pdtpActivityWorksiteParams.activityId, allScheduledActivities.map((activity) => activity.id)),
        eq(pdtpActivityWorksiteParams.worksiteId, input.worksiteId),
      ))
    : []
  const paramsByActivity = new Map(paramsRows.map((row) => [row.activityId, row]))
  const effectiveResponsibleByActivity = new Map(allScheduledActivities.map((activity) => {
    const params = paramsByActivity.get(activity.id)
    const overrideSlugs = Array.isArray(params?.responsibleSlugs)
      ? params.responsibleSlugs.filter((value): value is string => typeof value === "string")
      : null
    return [activity.id, {
      slugs: overrideSlugs ?? (activity.responsibleSlugs as string[]),
      display: overrideSlugs ? params?.responsibleDisplay ?? activity.responsibleDisplay : activity.responsibleDisplay,
    }] as const
  }))
  const responsibleOptionMap = new Map<string, string>()
  for (const activity of allScheduledActivities) {
    const responsible = effectiveResponsibleByActivity.get(activity.id)!
    for (const slug of responsible.slugs) responsibleOptionMap.set(slug, responsible.display)
  }
  const responsibleOptions = [...responsibleOptionMap]
    .map(([value, label]) => ({ value, label }))
    .sort((a, b) => a.label.localeCompare(b.label, "es"))
  const activityOptions = allScheduledActivities.map((activity) => ({
    value: activity.n,
    label: `${activity.n}. ${activity.activity}`,
  }))
  const scheduledActivities = allScheduledActivities.filter((activity) => {
    if (filters.activityNumber !== undefined && activity.n !== filters.activityNumber) return false
    if (filters.responsibleSlug && !effectiveResponsibleByActivity.get(activity.id)!.slugs.includes(filters.responsibleSlug)) return false
    return true
  })

  const activityIds = scheduledActivities.map((a) => a.id)
  const loaded = activityIds.length > 0
    ? await loadProgramScheduleAndExecutions(activityIds, program.year, input.worksiteId)
    : { scheduleRows: [], executionRows: [], deviationRows: [], excludedActivityIds: new Set<string>() }
  // PREV-C05-B: el reporte es de una versión, dentro de su ventana.
  // PRV-09 (auditoría 2026-09-28): el mismo corte por faena que el indicador
  // (`effectiveActivationFor`): una faena incorporada en junio no debe enero
  // a mayo ni en el tablero ni en este reporte.
  const cutoff = effectiveActivationFor(program.activatedAt, await loadWorksiteAddedAt(program.id, input.worksiteId))
  const windowed = <T extends { year: number; month: number; week: number }>(rows: T[]) =>
    filterPdtpRowsBeforeSuccessor(filterPdtpRowsFromActivation(rows, cutoff), window?.until)
  const scheduleRows = windowed(loaded.scheduleRows)
  const executionRows = windowed(loaded.executionRows)
  const deviationRows = windowed(loaded.deviationRows)
  const approvedExecutions = executionRows.filter((row) => row.status === "approved")
  // Las de fecha propia no están en la grilla: su plan son sus ocurrencias.
  const ownDates = input.countOwnDates === false ? NO_PDTP_OWN_DATES : await loadPdtpOwnDateCells({
    program,
    activities: scheduledActivities,
    worksites: [{ worksiteId: input.worksiteId, activationCutoff: cutoff ?? null, excludedActivityIds: loaded.excludedActivityIds }],
    successorActivatedAt: window?.successor?.activatedAt ?? null,
  })

  const inPeriod = (month: number) => (filters.monthFrom === undefined || month >= filters.monthFrom) && (filters.monthTo === undefined || month <= filters.monthTo)

  const deviationsByActivity = new Map<string, { notPerformed: number; notApplicable: number; reprogrammed: number }>()
  for (const row of deviationRows) {
    // Se cuenta por la celda de ORIGEN: una reprogramación se declara sobre la
    // semana que no se va a cumplir, y ésa es la que el filtro de meses
    // selecciona. Contarla además en el destino la duplicaría.
    if (!inPeriod(row.month)) continue
    const entry = deviationsByActivity.get(row.activityId) ?? { notPerformed: 0, notApplicable: 0, reprogrammed: 0 }
    if (row.kind === "not_performed") entry.notPerformed += 1
    else if (row.kind === "not_applicable") entry.notApplicable += 1
    else entry.reprogrammed += 1
    deviationsByActivity.set(row.activityId, entry)
  }

  // PREV-C02: la misma regla que el indicador. Cada semana cuenta una vez
  // (`effectiveApprovedExecutionsByCell`: el mayor entre la carga manual y lo
  // acreditado) y cada mes aporta como máximo su plan (`pdtpCountedExecuted`):
  // lo sobreejecutado en enero no cubre marzo.
  const plannedByActivityMonth = new Map<string, number>()
  for (const row of [...scheduleRows, ...ownDates.all(input.worksiteId, "effective")]) {
    if (!inPeriod(row.month)) continue
    const key = `${row.activityId}:${row.month}`
    plannedByActivityMonth.set(key, (plannedByActivityMonth.get(key) ?? 0) + row.plannedQuantity)
  }
  const executedByActivityMonth = new Map<string, number>()
  const coverageIds = new Set(scheduledActivities.filter((activity) => activity.indicatorMode === "coverage").map((activity) => activity.id))
  const executedCells = [
    // PREV-I08-a: en la grilla, el hecho de una ocurrencia programada cuenta una
    // vez, en la celda de su ocurrencia.
    ...effectiveApprovedExecutionsByCell(
      approvedExecutions.filter((row) => !ownDates.get(input.worksiteId, row.activityId)),
      { instanceCutoff: program.activatedAt, instanceCells: true },
    ),
    ...pdtpOwnDateExecutedCells({
      ownDates,
      worksiteId: input.worksiteId,
      approvedRows: approvedExecutions,
      isCoverage: (activityId) => coverageIds.has(activityId),
      instanceCutoff: cutoff,
    }),
  ]
  for (const cell of executedCells) {
    if (!inPeriod(cell.month)) continue
    const key = `${cell.activityId}:${cell.month}`
    executedByActivityMonth.set(key, (executedByActivityMonth.get(key) ?? 0) + cell.executedQuantity)
  }
  const plannedByActivity = new Map<string, number>()
  const executedByActivity = new Map<string, number>()
  for (const [key, planned] of plannedByActivityMonth) {
    const activityId = key.slice(0, key.lastIndexOf(":"))
    plannedByActivity.set(activityId, (plannedByActivity.get(activityId) ?? 0) + planned)
    const counted = pdtpCountedExecuted(planned, executedByActivityMonth.get(key) ?? 0)
    executedByActivity.set(activityId, (executedByActivity.get(activityId) ?? 0) + counted)
  }

  const reportActivities: PdtpManagementReportActivityRow[] = scheduledActivities
    .map((activity) => {
      const planned = plannedByActivity.get(activity.id) ?? 0
      const executed = executedByActivity.get(activity.id) ?? 0
      const percent = planned > 0 ? Math.round((executed / planned) * 100) / 100 : null
      const meetsTarget = percent !== null && percent >= program.complianceTarget
      const responsible = effectiveResponsibleByActivity.get(activity.id)!
      const peopleGoal = planned > 0 ? ownDates.get(input.worksiteId, activity.id)?.people : null
      return {
        activityNumber: activity.n,
        activity: activity.activity,
        retired: activity.status === "retired",
        objectiveId: activity.objectiveId ?? null,
        planned,
        executed,
        percent,
        meetsTarget,
        responsibles: responsible.display ? [responsible.display] : [],
        ...(peopleGoal ? { peopleGoal } : {}),
        deviations: deviationsByActivity.get(activity.id) ?? { notPerformed: 0, notApplicable: 0, reprogrammed: 0 },
      }
    })
    .filter((row) => !filters.status || pdtpReportActivityStatus(row) === filters.status)

  return {
    programId: program.id,
    programTitle: program.title,
    ...versionFields,
    year: program.year,
    worksiteId: input.worksiteId,
    counts: summarizePdtpActivityCounts(activities),
    target: program.complianceTarget,
    activities: reportActivities,
    responsibleOptions,
    activityOptions,
    indicatorDefinitions: INDICATOR_DEFINITIONS,
  }
}

/**
 * Para enlazar cada fila a su actividad. Va aparte de las filas porque el
 * reporte entero se congela en el cierre mensual: un campo más marcaría como
 * desviados los cierres ya firmados.
 */
export async function getPdtpActivityIdsByNumber(programId: string): Promise<Map<number, string>> {
  const rows = await db.select({ id: pdtpActivities.id, n: pdtpActivities.n }).from(pdtpActivities)
    .where(eq(pdtpActivities.programId, programId))
  return new Map(rows.map((row) => [row.n, row.id]))
}

/** Programa activo (o el más reciente) de un año, para resolver el reporte sin pedir un programId explícito. */
export async function resolveActivePdtpProgramId(year: number): Promise<string | null> {
  const programs = await db.select({ id: pdtpPrograms.id, status: pdtpPrograms.status }).from(pdtpPrograms)
    .where(eq(pdtpPrograms.year, year)).orderBy(desc(pdtpPrograms.version)).limit(10)
  return programs.find((p) => p.status === "active")?.id ?? programs[0]?.id ?? null
}
