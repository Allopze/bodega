"use client"

import * as React from "react"
import Link from "next/link"
import { usePathname, useRouter, useSearchParams } from "next/navigation"
import { NotePencil } from "@phosphor-icons/react"
import {
  Table,
  TableBody,
  TableCell,
  TableCellNum,
  TableHead,
  TableHeader,
  TableRoot,
  TableRow,
} from "@/components/ui/table"
import { Pagination } from "@/components/ui/pagination"
import { MetaBadge } from "@/components/states/state-badge"
import { Button } from "@/components/ui/button"
import { ResponsiveDataListCard, ResponsiveDataListField } from "@/components/ui/responsive-data-list"
import { describePdtpWhen } from "@/lib/prevention/pdtp/activity-summary"
import { pdtpTriggerEventLabel } from "@/lib/prevention/pdtp/creator-connectors"
import { pdtpHasOwnDates, type PdtpScheduleDefinition } from "@/lib/services/pdtp/schedule-definition"
import type { PdtpOccurrenceOutcome } from "@/lib/services/pdtp/scheduled-outcome-options"
import type { PdtpAggregateActivityWorksite, PdtpSheetView } from "@/lib/services/prevention-pdtp"
import { isPdtpActivityZeroThisMonth, pdtpActivationPeriod, pdtpPeriodFromChileDate, pdtpSheetActivityStatus, type PdtpActivityStatusFilter, type PdtpPeriod, type PdtpSheetActivityStatus } from "@/lib/services/pdtp/period"
import { isPdtpActivityEffectiveForPeriod, listPdtpEffectiveWeeks } from "@/lib/services/pdtp/retirement"
import { PdtpExecutionForm } from "./pdtp-execution-form"
import { PdtpExecutionRecords } from "./pdtp-execution-records"
import { PdtpApprovalButtons } from "./pdtp-approval-buttons"
import { PdtpOverrideForm } from "./pdtp-override-form"
import { PdtpDeviationForm, PdtpDeviationList, type PdtpOccurrencePermissions } from "./pdtp-deviation-form"
import { PdtpAssigneeChip, PdtpAssigneePicker } from "./pdtp-assignee-picker"
import {
  PdtpActivityName,
  PdtpStatusBadge,
  PdtpResponsibleChips,
  PdtpActivitySummary,
  PdtpDensityToggle,
  usePdtpDensity,
  PdtpPlanViewToggle,
  usePdtpPlanViewMode,
  type PdtpPlanViewMode,
  formatQuantity,
  usePdtpMonthWindow,
  type PdtpStatusCounts,
} from "./pdtp-sheet-table-ui"
import { pdtpDeviationKindLabel, pdtpOccurrenceOutcomeName } from "@/lib/prevention/pdtp"
import { countOf, formatDate, MONTH_LABELS } from "@/lib/utils"

/** Mes del período PDTP (1–12); etiqueta en `MONTH_LABELS[mes - 1]`. */
const PDTP_MONTHS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] as const

const EMPTY_PENDING_APPROVALS: PendingApproval[] = []

type PendingApproval = { id: string; activityId: string; month: number; week: number; origin?: string; executedByUserId?: string | null }

/** La fecha del retiro, para que los formularios de la fila sólo ofrezcan semanas anteriores. */
function retiredFromOf(activity: SheetActivity): string | null {
  return activity.status === "retired" ? activity.retiredEffectiveFrom : null
}

/** Lo que la fila dice en vez de «No programada este mes»: que se retiró o, con fecha propia, cuándo se hace. */
function activityWhen(activity: PdtpSheetView["activities"][number]): string | null {
  if (activity.status === "retired") return "Retirada"
  const definition = activity.scheduleDefinition as PdtpScheduleDefinition | null
  return describePdtpWhen(definition, { eventLabel: pdtpTriggerEventLabel(definition) })
}

/**
 * El plan de la fila son fechas, no semanas de la grilla. «Reprogramada» y
 * «Fijar meta por faena» actúan sobre la grilla: la primera se rechazaría y la
 * meta se sumaría a las fechas en vez de reemplazarlas, así que ninguna de las
 * dos vistas las ofrece. En su lugar, «Declarar desvío» pide «No aplica» o la
 * cancelación sobre una fecha.
 */
function plansByOwnDates(activity: PdtpSheetView["activities"][number]): boolean {
  return pdtpHasOwnDates(activity.scheduleDefinition)
}

function PdtpAggregateBreakdown({ summaries, worksiteNames, planViewMode, when = null, bare = false }: { summaries: PdtpAggregateActivityWorksite[]; worksiteNames: Record<string, string>; planViewMode: PdtpPlanViewMode; when?: string | null; bare?: boolean }) {
  if (summaries.length === 0) return null
  const chips = <div className="mt-1 flex flex-wrap gap-1.5">{summaries.map((summary) => {
    const planned = planViewMode === "historico" ? summary.historicalPlanned : summary.planned
    const executed = planViewMode === "historico" ? summary.historicalExecuted : summary.executed
    // Con fecha o frecuencia propia, «No programada este mes» no dice nada: vale cuándo se hace.
    if (summary.status === "not_scheduled" && when) {
      const figures = planned > 0
        ? `Plan ${formatQuantity(planned)} · ejecutado ${formatQuantity(executed)} · `
        : executed > 0 ? `ejecutado ${formatQuantity(executed)} · ` : ""
      return <MetaBadge key={summary.worksiteId} meta={{ label: `${worksiteNames[summary.worksiteId] ?? "Faena"}: ${figures}${when}`, variant: "outline" }} />
    }
    const statusLabel = summary.status === "executed" ? "Ejecutada" : summary.status === "overdue" ? "Atrasada" : summary.status === "pending" ? "Pendiente" : summary.status === "not_performed" ? "No realizada" : "No programada este mes"
    return <MetaBadge key={summary.worksiteId} meta={{ label: `${worksiteNames[summary.worksiteId] ?? "Faena"}: Plan ${formatQuantity(planned)} · ejecutado ${formatQuantity(executed)} · Estado exigible: ${statusLabel}`, variant: "outline" }} />
  })}</div>
  // `bare`: sin <details> propio, para vivir dentro del expander único de la
  // vista anual (UI/UX 2026-08-05, B1b — antes había dos expanders por fila).
  if (bare) return chips
  return <details className="mt-2 text-2xs text-[var(--color-text-muted)]"><summary className="cursor-pointer py-1 pointer-coarse:py-3.5">Desglose por faena ({summaries.length})</summary>{chips}</details>
}

function aggregateSummaries(activity: PdtpSheetView["activities"][number]): PdtpAggregateActivityWorksite[] | null {
  return "worksiteSummaries" in activity ? activity.worksiteSummaries as PdtpAggregateActivityWorksite[] : null
}

/**
 * Agrupa actividades por objetivo, en el orden de `objectives` (ya viene
 * ordenado por `displayOrder` desde `listPdtpObjectives`). Un objetivo sin
 * actividades en esta vista no aparece: mostrar un grupo vacío no aporta. Las
 * actividades sin objetivo asignado quedan al final, en un grupo aparte.
 */
function groupActivitiesByObjective<A extends { objectiveId: string | null }>(
  activities: A[],
  objectives: ObjectiveSummary[],
): Array<{ label: string; activities: A[] }> {
  const byObjectiveId = new Map<string, A[]>()
  const unassigned: A[] = []
  for (const activity of activities) {
    if (activity.objectiveId) {
      const bucket = byObjectiveId.get(activity.objectiveId) ?? []
      bucket.push(activity)
      byObjectiveId.set(activity.objectiveId, bucket)
    } else {
      unassigned.push(activity)
    }
  }
  const groups = objectives
    .map((objective) => ({ label: `${objective.code} · ${objective.name}`, activities: byObjectiveId.get(objective.id) ?? [] }))
    .filter((group) => group.activities.length > 0)
  if (unassigned.length > 0) groups.push({ label: "Sin objetivo asignado", activities: unassigned })
  return groups
}

type SheetActivity = PdtpSheetView["activities"][number]
type SheetDeviation = SheetActivity["deviations"][number]

/**
 * PRV-08 (auditoría 2026-09-28): semanas con una ejecución aprobada que no
 * alcanzó lo planificado. Registrar ahí crea un complemento revisable, y el
 * formulario lo dice en vez de parecer que reescribe lo aprobado.
 */
function partialApprovedCellsFor(activity: SheetActivity): Array<{ month: number; week: number; executed: number; planned: number }> {
  const approved = new Map<string, number>()
  for (const execution of activity.executions) {
    if (execution.status !== "approved") continue
    const key = `${execution.month}-${execution.week}`
    approved.set(key, (approved.get(key) ?? 0) + execution.executedQuantity)
  }
  return activity.effectiveSchedule.flatMap((cell) => {
    const executed = approved.get(`${cell.month}-${cell.week}`) ?? 0
    return executed > 0 && executed < cell.plannedQuantity
      ? [{ month: cell.month, week: cell.week, executed, planned: cell.plannedQuantity }]
      : []
  })
}

type Cell = { month: number; week: number }

type CellWindow = { programYear: number; today: PdtpPeriod; effectiveFrom: PdtpPeriod | null }

const cellOrder = (year: number, cell: Cell) => year * 10_000 + cell.month * 100 + cell.week

/** Semana que se puede pedir: desde la activación, hasta hoy y antes del retiro. */
function isRequestableCell(activity: SheetActivity, cell: Cell, { programYear, today, effectiveFrom }: CellWindow): boolean {
  const order = cellOrder(programYear, cell)
  return order <= cellOrder(today.year, today)
    && (!effectiveFrom || order >= cellOrder(effectiveFrom.year, effectiveFrom))
    && isPdtpActivityEffectiveForPeriod(activity, programYear, cell.month, cell.week)
}

/** Lo aprobado más lo enviado en una semana: lo enviado ya no hay que volver a registrarlo. */
function coveredQuantity(activity: SheetActivity, programYear: number, cell: Cell): number {
  return activity.executions
    .filter((execution) => execution.year === programYear && execution.month === cell.month && execution.week === cell.week
      && (execution.status === "approved" || execution.status === "submitted"))
    .reduce((total, execution) => total + execution.executedQuantity, 0)
}

function plannedQuantityFor(activity: SheetActivity, cell: Cell): number {
  return activity.effectiveSchedule
    .filter((planned) => planned.month === cell.month && planned.week === cell.week)
    .reduce((total, planned) => total + planned.plannedQuantity, 0)
}

/**
 * `executions` sólo trae lo que tiene respaldo; el total del mes trae todo. Un
 * mes completo con registros que no vienen en la lista no tiene semanas que pedir.
 */
function isSettledOutsideList(activity: SheetActivity, programYear: number, month: number): boolean {
  const total = (activity.effectiveMonthlyExecuted[month - 1] ?? 0) + (activity.pendingMonthlyExecuted?.[month - 1] ?? 0)
  const listed = activity.executions
    .filter((execution) => execution.year === programYear && execution.month === month
      && (execution.status === "approved" || execution.status === "submitted"))
    .reduce((sum, execution) => sum + execution.executedQuantity, 0)
  return total > listed && total >= (activity.effectiveMonthlyPlanned[month - 1] ?? 0)
}

const byCell = (a: Cell, b: Cell) => a.month - b.month || a.week - b.week

/**
 * La primera semana exigible a la que todavía le falta algo (PREV-C06): la deuda
 * más antigua se salda primero. Una semana con motivo ya declarado («no
 * realizada» o «no aplica») no se vuelve a proponer.
 */
function pendingCellFor(activity: SheetActivity, window: CellWindow): Cell | null {
  const declared = (cell: Cell) => activity.deviations.some((deviation) =>
    (deviation.kind === "not_performed" || deviation.kind === "not_applicable")
    && deviation.month === cell.month && deviation.week === cell.week)
  const pending = activity.effectiveSchedule
    .filter((cell) => isRequestableCell(activity, cell, window)
      && !declared(cell)
      && !isSettledOutsideList(activity, window.programYear, cell.month)
      && plannedQuantityFor(activity, cell) > coveredQuantity(activity, window.programYear, cell))
    .sort(byCell)[0]
  return pending ? { month: pending.month, week: pending.week } : null
}

/** Una rechazada que sigue por corregir: ni otro registro cubrió la semana ni se declaró un desvío después. */
function isAwaitingCorrection(activity: SheetActivity, programYear: number, execution: SheetActivity["executions"][number]): boolean {
  if (execution.status !== "rejected" || execution.year !== programYear) return false
  if (activity.deviations.some((deviation) => deviation.month === execution.month && deviation.week === execution.week)) return false
  return coveredQuantity(activity, programYear, execution) < Math.max(plannedQuantityFor(activity, execution), 1)
}

/**
 * La semana de una ejecución rechazada que nadie volvió a enviar: corregirla va
 * primero. Si hay varias, manda la que se está mirando: el aviso del rechazo
 * abre la suya.
 */
function rejectedCellFor(activity: SheetActivity, window: CellWindow, viewed: Cell): Cell | null {
  const rejected = activity.executions
    .filter((execution) => isAwaitingCorrection(activity, window.programYear, execution) && isRequestableCell(activity, execution, window))
    .sort((a, b) => Number(byCell(b, viewed) === 0) - Number(byCell(a, viewed) === 0) || byCell(a, b))[0]
  return rejected ? { month: rejected.month, week: rejected.week } : null
}

/** Semanas rechazadas con su motivo, para que el formulario diga qué hay que corregir. */
function rejectedNotesFor(activity: SheetActivity, programYear: number): Array<Cell & { reason: string }> {
  return activity.executions.flatMap((execution) =>
    execution.rejectionReason && isAwaitingCorrection(activity, programYear, execution)
      ? [{ month: execution.month, week: execution.week, reason: execution.rejectionReason }]
      : [])
}

/**
 * Marca discreta en la celda de un mes cuando esa celda tiene desvíos
 * declarados. El `title` lista tipo, semana y motivo: sin él, una celda cuyo
 * P bajó por un "no aplica" o se movió por una reprogramación se lee como un
 * número que cambió solo.
 */
function PdtpDeviationMonthMark({ deviations, occurrences }: { deviations: SheetDeviation[]; occurrences: PdtpOccurrenceOutcome[] }) {
  const total = deviations.length + occurrences.length
  if (total === 0) return null
  const detail = [
    ...occurrences.map((occurrence) => {
      const enRevision = occurrence.status === "pending_review" ? " (en revisión)" : ""
      return `${pdtpOccurrenceOutcomeName(occurrence.outcome)}${enRevision} · ${formatDate(occurrence.scheduledFor)}: ${occurrence.reason}`
    }),
    ...deviations.map((deviation) => {
      const destino = deviation.targetMonth !== null && deviation.targetWeek !== null
        ? ` → ${MONTH_LABELS[deviation.targetMonth - 1]} sem ${deviation.targetWeek}`
        : ""
      // PREV-C07: un "No aplica" en revisión todavía no cambió el planificado.
      const enRevision = deviation.status === "pending_review" ? " (en revisión)" : ""
      return `${pdtpDeviationKindLabel(deviation.kind)}${enRevision} · sem ${deviation.week}${destino}: ${deviation.reason}`
    }),
  ].join("\n")
  return (
    <span
      className="ml-1 cursor-help align-super text-2xs font-semibold text-[var(--color-signal-ink)]"
      title={detail}
      aria-label={`Desvíos declarados en el mes: ${total}`}
    >
      ✱
    </span>
  )
}

/** Desvíos de una actividad en un mes concreto. */
function deviationsForMonth(activity: SheetActivity, month: number): SheetDeviation[] {
  return activity.deviations.filter((deviation) => deviation.month === month)
}

/** Lo pedido sobre las fechas de una actividad que caen en un mes. */
function occurrencesForMonth(outcomes: PdtpOccurrenceOutcome[], month: number): PdtpOccurrenceOutcome[] {
  return outcomes.filter((outcome) => pdtpPeriodFromChileDate(outcome.scheduledFor)?.month === month)
}

/** Motivos declarados de "no realizada" para un mes, para el tooltip del badge. */
function notPerformedReasonsForMonth(activity: SheetActivity, month: number): string[] {
  return activity.deviations
    .filter((deviation) => deviation.kind === "not_performed" && deviation.month === month)
    .map((deviation) => deviation.reason)
}

type ObjectiveSummary = { id: string; code: string; name: string }

type PdtpSheetTableProps = {
  view: PdtpSheetView
  worksiteId?: string
  canExecute?: boolean
  canManageProgram?: boolean
  canApprove?: boolean
  pendingApprovals?: PendingApproval[]
  /** Quien mira: lo que registró no lo puede aprobar. */
  currentUserId?: string
  viewMode: "semana" | "anual"
  currentPeriod: PdtpPeriod
  sheetCode: string
  initialStatusFilter?: PdtpActivityStatusFilter | "all"
  aggregateWorksiteNames?: Record<string, string>
  /** Objetivos del programa, ordenados. Sin objetivos (la mayoría de los
  *  programas hoy), la tabla se comporta exactamente igual que antes: sin
   *  filtro ni agrupación. */
  objectives?: ObjectiveSummary[]
  /** Id de objetivo seleccionado por `?objetivo=` en el visor transversal. */
  objectiveFilter?: string
  /**
  * Fase 5 — asignación nominal vigente hoy en la faena seleccionada, por
   * actividad. Esta vista muestra TODAS las actividades (a diferencia de
   * Pendientes, que sólo muestra lo propio): el chip dice de quién es cada una.
   */
  assigneesByActivity?: Record<string, Array<{ userId: string; name: string }>>
  /** `prevention:pdtp:assignee:manage`: habilita el menú "Asignar a…". */
  canManageAssignees?: boolean
  /** Con `?asignado=yo`, el id del usuario por el que se filtra la tabla. */
  assigneeFilterUserId?: string
  /** Día chileno de hoy (`AAAA-MM-DD`), resuelto en el servidor. */
  today?: string
  /**
  * PREV-I03: actividades que esta persona puede registrar en la faena (las de
   * su cargo, las asignadas a ella). Sin la lista se ofrece todo —Prevención—.
   * Esconde el botón; la frontera real es el servidor.
   */
  registrableActivityIds?: readonly string[]
  /**
   * Desvíos que declaró esta persona: los únicos que puede retirar. Sin la lista
   * —quien administra el programa— se ofrece en todos. El servidor rechaza igual.
   */
  ownDeviationIds?: readonly string[]
  /**
   * F131: qué puede pedir esta persona sobre una fecha programada. Sin esto —o
   * sin faena elegida— no se ofrece nada.
   */
  occurrencePermissions?: PdtpOccurrencePermissions
  /** Lo ya pedido sobre fechas de la faena, por actividad (en revisión y aprobado). */
  occurrenceOutcomes?: Record<string, PdtpOccurrenceOutcome[]>
}

const EMPTY_OCCURRENCE_OUTCOMES: Record<string, PdtpOccurrenceOutcome[]> = {}
const EMPTY_OCCURRENCES: PdtpOccurrenceOutcome[] = []
const EMPTY_DEVIATIONS: SheetDeviation[] = []
const NO_OCCURRENCE_PERMISSIONS: PdtpOccurrencePermissions = { canDeclareNotApplicable: false, canCancel: false }
const EMPTY_OBJECTIVES: ObjectiveSummary[] = []
const EMPTY_ASSIGNEES_BY_ACTIVITY: Record<string, Array<{ userId: string; name: string }>> = {}
const EMPTY_ASSIGNEE_LIST: Array<{ userId: string; name: string }> = []

export function PdtpSheetTable({
  view,
  worksiteId,
  canExecute = false,
  canManageProgram = false,
  canApprove = false,
  pendingApprovals = EMPTY_PENDING_APPROVALS,
  currentUserId,
  viewMode,
  currentPeriod,
  sheetCode,
  initialStatusFilter = "all",
  aggregateWorksiteNames = {},
  objectives = EMPTY_OBJECTIVES,
  objectiveFilter,
  assigneesByActivity = EMPTY_ASSIGNEES_BY_ACTIVITY,
  canManageAssignees = false,
  assigneeFilterUserId,
  today = "",
  registrableActivityIds,
  ownDeviationIds,
  occurrencePermissions,
  occurrenceOutcomes = EMPTY_OCCURRENCE_OUTCOMES,
}: PdtpSheetTableProps) {
  const canDecideDates = Boolean(occurrencePermissions?.canDeclareNotApplicable || occurrencePermissions?.canCancel)
  const canOperate = canExecute || canManageProgram || canManageAssignees || canDecideDates
  const registrable = React.useMemo(() => registrableActivityIds ? new Set(registrableActivityIds) : null, [registrableActivityIds])
  const withdrawableIds = React.useMemo(() => ownDeviationIds ? new Set(ownDeviationIds) : null, [ownDeviationIds])
  const router = useRouter()
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const [statusFilter, setStatusFilter] = React.useState<PdtpActivityStatusFilter | "all">(initialStatusFilter)
  React.useEffect(() => setStatusFilter(initialStatusFilter), [initialStatusFilter])
  const [density, toggleDensity] = usePdtpDensity()
  const [planViewMode, setPlanViewMode] = usePdtpPlanViewMode()
  const [visibleMonths, monthsExpanded, toggleMonthsExpanded] = usePdtpMonthWindow(currentPeriod.month)
  const effectiveFrom = pdtpActivationPeriod(view.program.activatedAt)
  const aggregatePlanViewMode: PdtpPlanViewMode = viewMode === "anual" ? planViewMode : "exigible"
  const planViewDescription = planViewMode === "historico"
    ? "Plan / ejecutado incluye todas las semanas registradas aplicables a la faena; el estado sigue lo exigible desde la activación."
    : "Plan / ejecutado y estado consideran sólo las semanas exigibles desde la activación; las exclusiones por faena se respetan en ambos modos."
    // PREV-C06: la ÚNICA derivación de estado de la tabla. Conteos, filtro,
  // badge, filas de la vista semanal y la celda de "Registrar" pasan por acá;
  // el KPI "Atrasadas" del tablero usa la misma `pdtpSheetActivityStatus`.
  // "Hoy" viene del servidor (`today`) para no depender del reloj del navegador.
  const todayPeriod = pdtpPeriodFromChileDate(today) ?? currentPeriod
  const programYear = view.program.year ?? currentPeriod.year
  // F125: retirada no es lo mismo que cerrada. Lo anterior al retiro se puede
  // registrar tarde o justificar; lo posterior el servidor lo rechaza, así que
  // sin semanas vigentes no se ofrece nada.
  const hasEffectiveWeeks = (activity: SheetActivity, until?: PdtpPeriod) =>
    activity.status !== "retired" || listPdtpEffectiveWeeks(activity, programYear, { effectiveFrom, until }).length > 0
  // Registrar y declarar «No realizada» son de quien responde por la actividad.
  const answersFor = (activity: SheetActivity) => canExecute && (registrable === null || registrable.has(activity.id))
  const canRegister = (activity: SheetActivity) => answersFor(activity) && hasEffectiveWeeks(activity, todayPeriod)
  const canSetGoal = (activity: SheetActivity) => canManageProgram && !plansByOwnDates(activity)
    && isPdtpActivityEffectiveForPeriod(activity, programYear, currentPeriod.month, currentPeriod.week)
  const cellWindow: CellWindow = { programYear, today: todayPeriod, effectiveFrom }
  const currentCell: Cell = { month: currentPeriod.month, week: currentPeriod.week }
  // «Registrar» y «Declarar desvío» parten de la misma semana pendiente; sólo
  // «Registrar» pone antes lo rechazado, que es lo que se corrige registrando.
  const deviationCellFor = (activity: SheetActivity) => pendingCellFor(activity, cellWindow) ?? currentCell
  const registerCellFor = (activity: SheetActivity) => rejectedCellFor(activity, cellWindow, currentCell) ?? deviationCellFor(activity)
  const statusCache = new Map<string, PdtpSheetActivityStatus>()
  const statusOf = (activity: SheetActivity): PdtpSheetActivityStatus => {
    const cached = statusCache.get(activity.id)
    if (cached) return cached
    const resolved = pdtpSheetActivityStatus(
      { ...activity, worksiteSummaries: aggregateSummaries(activity) ?? undefined },
      currentPeriod,
      { programYear, today: todayPeriod },
    )
    statusCache.set(activity.id, resolved)
    return resolved
  }
  const plannedQuantityForCurrentWeek = (activity: PdtpSheetView["activities"][number]) =>
    activity.effectiveSchedule
      .filter((cell) => cell.month === currentPeriod.month && cell.week === currentPeriod.week)
      .reduce((total, cell) => total + cell.plannedQuantity, 0)
      // El filtro por objetivo se aplica antes de derivar semana/anual: así el
  // conteo por estado, la paginación y el estado vacío de "sin actividades
  // esta semana" ya reflejan sólo el objetivo elegido.
  const objectiveFilteredActivities = objectiveFilter
    ? view.activities.filter((activity) => activity.objectiveId === objectiveFilter)
    : view.activities
    // `?asignado=yo`: la vista sigue pudiendo mostrarlo todo, pero deja verlo
  // acotado a lo propio sin tener que ir a Pendientes.
  const objectiveScopedActivities = assigneeFilterUserId
    ? objectiveFilteredActivities.filter((activity) =>
        (assigneesByActivity[activity.id] ?? EMPTY_ASSIGNEE_LIST).some((person) => person.userId === assigneeFilterUserId),
      )
    : objectiveFilteredActivities
    // D9: la vista semanal también muestra lo atrasado, aunque esta semana no
  // tenga plan. Es la vista de trabajo de la faena y el destino del KPI
  // "Atrasadas": sin esto el tile contaba filas que la lista no mostraba.
  const weeklyActivities = objectiveScopedActivities.filter(
    (activity) => plannedQuantityForCurrentWeek(activity) > 0 || statusOf(activity).status === "overdue",
  )
  // Lo planificado en otra semana del mes no entra en la lista semanal y, hasta
  // que termina el mes, tampoco está atrasado: sin decirlo, parece que no falta nada.
  const pendingInOtherWeeks = objectiveScopedActivities.filter(
    (activity) => plannedQuantityForCurrentWeek(activity) === 0 && statusOf(activity).status === "pending",
  ).length
  // `?actividad=<id>` (reporte y Constancias): sólo esa, aunque no toque esta
  // semana ni pase los demás filtros. Un id que no está en la vista se ignora.
  const focusedId = searchParams.get("actividad")
  const focused = view.activities.find((activity) => activity.id === focusedId) ?? null
  // Derive status for all activities in the current view
  const viewActivities = viewMode === "semana" ? weeklyActivities : objectiveScopedActivities
  const sourceActivities = focused ? [focused] : viewActivities
  const hrefWithout = (...keys: string[]) => {
    const params = new URLSearchParams(searchParams.toString())
    for (const key of keys) params.delete(key)
    return `${pathname}${params.size ? `?${params}` : ""}`
  }
  const pendingOfMonthHref = (() => {
    const params = new URLSearchParams(searchParams.toString())
    params.set("vista", "anual")
    params.set("estado", "pending")
    params.delete("page")
    return `${pathname}?${params}`
  })()
  // Las dos vistas paginan de a 30 con el mismo `Pagination` y la página en
  // `?page=`. W8: la semanal cortaba en 30 sin botón ni páginas, y la
  // actividad 31 en adelante no se podía ver ni registrar. La anual ofrecía en
  // cambio "Mostrar las N": expandido, volver desde una ficha la dejaba otra vez
  // en 30 (el estado no viajaba en la URL) y la tabla crecía a 100+ filas con
  // un control de registro cada una. La página en la URL deja al usuario donde
  // estaba al volver, en cualquiera de las dos vistas.
  const ROWS_PER_PAGE = 30
  const requestedPageParam = searchParams.get("page") ?? "1"
  const requestedPage = Number.parseInt(requestedPageParam, 10)
  const pageFromUrl = Number.isSafeInteger(requestedPage) && requestedPage > 1 ? requestedPage : 1
  const [page, setPage] = React.useState(pageFromUrl)
  // Cambiar de vista, faena u hoja borra `?page=` (lo hace `useUrlFilters`):
  // sin esto la tabla seguía en la página 3 de la vista anterior.
  React.useEffect(() => setPage(pageFromUrl), [pageFromUrl])
  const listTopRef = React.useRef<HTMLDivElement>(null)
  // Compute status counts for the summary
  const statusCounts: PdtpStatusCounts = (() => {
    const counts = { executed: 0, pending: 0, overdue: 0, not_scheduled: 0, not_performed: 0, zero: 0 }
    for (const activity of sourceActivities) {
      counts[statusOf(activity).status]++
      // `zero` se superpone a `pending`/`overdue` (ver el comentario de
      // `PdtpStatusCounts`): se recalcula aparte, no se deriva de `counts[s]`.
      // Usa `approvedMonthlyExecuted`, no `effectiveMonthlyExecuted`: el
      // indicador de cumplimiento (`compliance.ts`) solo cuenta ejecuciones
      // `approved`, así que una `submitted` sin aprobar no debe sacar a la
      // actividad de "en cero" aunque la tabla ya la muestre como ejecutada.
      if (isPdtpActivityZeroThisMonth(activity, activity.effectiveMonthlyPlanned, activity.approvedMonthlyExecuted, currentPeriod)) {
        counts.zero++
      }
    }
    return counts
  })()
  // Apply filter, then pagination for large tables. "en_cero" no es un
  // `PdtpActivityStatus` exacto: es `pending ∪ overdue` sin `coverage`/
  // `closed_on_time`, el mismo criterio que `zeroActivityIds` en
  // `compliance.ts` — de ahí que use su propio predicado en vez de comparar
  // contra `deriveActivityStatus(...) === statusFilter`, y que mire
  // `approvedMonthlyExecuted` (solo `approved`) en vez de
  // `effectiveMonthlyExecuted` (cualquier estado, lo que la tabla muestra).
  const filteredActivities = focused || statusFilter === "all"
    ? sourceActivities
    : statusFilter === "en_cero"
      ? sourceActivities.filter((activity) =>
          isPdtpActivityZeroThisMonth(activity, activity.effectiveMonthlyPlanned, activity.approvedMonthlyExecuted, currentPeriod),
        )
      : sourceActivities.filter((activity) => statusOf(activity).status === statusFilter)
      // La paginación se mide sobre lo que realmente se ve: si el filtro de estado
  // deja pocas filas no hay nada que paginar, y el contador del botón tiene que
  // hablar de esas filas y no del total sin filtrar.
  const totalActivityCount = filteredActivities.length
  const totalPages = Math.max(1, Math.ceil(totalActivityCount / ROWS_PER_PAGE))
  // Un `?page=` mayor que las páginas que quedan (p. ej. tras registrar y que
  // la lista se acorte) cae en la última en vez de mostrar una tabla vacía.
  const currentPage = Math.min(page, totalPages)
  const displayActivities = filteredActivities.slice((currentPage - 1) * ROWS_PER_PAGE, currentPage * ROWS_PER_PAGE)
  const goToPage = (next: number) => {
    setPage(next)
    const params = new URLSearchParams(searchParams.toString())
    if (next > 1) params.set("page", String(next))
    else params.delete("page")
    router.replace(`${pathname}${params.size ? `?${params}` : ""}`, { scroll: false })
    // La tabla crece con sus filas y el único scroll vertical es el del pozo (sin
    // `stickyHeader`, pedido del usuario 2026-12-23): sin esto la página nueva se
    // abría a la altura donde estaba el botón, al final de la lista.
    listTopRef.current?.scrollIntoView?.({ block: "start" })
  }
  // La agrupación por objetivo sólo aplica a la vista anual y sólo si el
  // programa declaró objetivos: fuera de eso, un único grupo "Actividades",
  // exactamente como se veía antes de que existieran los objetivos.
  const groupedActivities = viewMode === "anual" && objectives.length > 0
    ? groupActivitiesByObjective(displayActivities, objectives)
    : [{ label: "Actividades", activities: displayActivities }]
    const rowPy = density === "compact" ? "py-1.5" : "py-3"

  // Fila (desde `md`) y tarjeta (teléfono) salen de acá: así ofrecen lo mismo y
  // con los mismos permisos.
  const renderWeeklyActions = (activity: SheetActivity) => {
    if (!worksiteId) return null
    const registerCell = registerCellFor(activity)
    const deviationCell = deviationCellFor(activity)
    return (
      <>
        {canRegister(activity) && <PdtpExecutionForm
          activityId={activity.id}
          activityN={activity.n}
          activityName={activity.displayTitle ?? activity.activity}
          worksiteId={worksiteId}
          year={view.program.year}
          defaultMonth={registerCell.month}
          defaultWeek={registerCell.week}
          effectiveFrom={effectiveFrom}
          retiredFrom={retiredFromOf(activity)}
          evidenceRequirement={activity.evidenceRequirement}
          mechanism={activity.mechanism}
          manualEvidencePolicy={activity.manualEvidencePolicy}
          canMarkDeclarative={canManageProgram}
          partialApprovedCells={partialApprovedCellsFor(activity)}
          rejectedCells={rejectedNotesFor(activity, programYear)}
        />}
        {canSetGoal(activity) && <PdtpOverrideForm
          programId={view.program.id}
          activityId={activity.id}
          activityN={activity.n}
          activityName={activity.displayTitle ?? activity.activity}
          worksiteId={worksiteId}
          year={view.program.year}
          defaultMonth={currentPeriod.month}
          defaultWeek={currentPeriod.week}
          globalQuantity={plannedQuantityForCurrentWeek(activity)}
          hoja={sheetCode}
        />}
        {hasEffectiveWeeks(activity) && <PdtpDeviationForm
          activityId={activity.id}
          activityN={activity.n}
          activityName={activity.displayTitle ?? activity.activity}
          worksiteId={worksiteId}
          year={view.program.year}
          defaultMonth={deviationCell.month}
          defaultWeek={deviationCell.week}
          canDeclareNotPerformed={answersFor(activity)}
          canManagePlanning={canManageProgram}
          occurrence={plansByOwnDates(activity) ? occurrencePermissions ?? NO_OCCURRENCE_PERMISSIONS : undefined}
          retiredFrom={retiredFromOf(activity)}
        />}
      </>
    )
  }
  const responsibles = (activity: SheetActivity) => (
    <>
      <PdtpResponsibleChips display={activity.responsibleDisplay} />
      <PdtpAssigneeChip names={(assigneesByActivity[activity.id] ?? EMPTY_ASSIGNEE_LIST).map((person) => person.name)} />
    </>
  )
  // Los desvíos del mes viven bajo la actividad, no detrás de un ícono: explican
  // por qué la semana se ve como se ve. Lo que espera revisión se ve siempre.
  const renderWeeklyDeviations = (activity: SheetActivity) => (
    <PdtpDeviationList
      deviations={deviationsForMonth(activity, currentPeriod.month)}
      canWithdraw={canOperate}
      withdrawableIds={withdrawableIds}
      occurrences={(occurrenceOutcomes[activity.id] ?? EMPTY_OCCURRENCES).filter((outcome) => outcome.status === "pending_review" || pdtpPeriodFromChileDate(outcome.scheduledFor)?.month === currentPeriod.month)}
    />
  )

  return (
    <div ref={listTopRef} className="space-y-4">
      {/* Activity status summary + density toggle */}
      {sourceActivities.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          {focused ? (
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-sm text-[var(--color-text-muted)]">Viendo sólo la actividad N°{focused.n}</p>
              <Button type="button" size="sm" variant="ghost" className="pointer-coarse:min-h-11" onClick={() => router.replace(hrefWithout("actividad"), { scroll: false })}>
                Ver todas
              </Button>
            </div>
          ) : <PdtpActivitySummary
            counts={statusCounts}
            activeFilter={statusFilter}
            onFilter={(next) => {
              setStatusFilter(next)
              setPage(1)
              const params = new URLSearchParams(searchParams.toString())
              if (next === "all") params.delete("estado")
              else params.set("estado", next)
              params.delete("page")
              router.replace(`${pathname}${params.size ? `?${params}` : ""}`, { scroll: false })
            }}
          />}
          {/* Densidad, semántica de las cifras y meses no recortan el
              conjunto: son cómo se lee la tabla. Estaban en la misma fila que
              los chips y las empujaban a dos líneas antes de la primera
              actividad (A2, UIUX-111). */}
          <details className="relative">
            <summary className="inline-flex min-h-11 cursor-pointer list-none items-center rounded-[var(--radius-md)] border border-[var(--color-border-control)] bg-[var(--color-surface)] px-2.5 text-xs font-medium text-[var(--color-text-muted)] hover:bg-[var(--color-surface-2)] hover:text-[var(--color-text)] sm:min-h-0 sm:h-[34px]">
              Opciones de tabla
            </summary>
            <div className="mt-2 flex flex-col items-start gap-2 rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface)] p-3 shadow-sm">
              <PdtpDensityToggle density={density} onToggle={toggleDensity} />
              {viewMode === "anual" && (
                <>
                  <PdtpPlanViewToggle mode={planViewMode} onChange={setPlanViewMode} />
                  <button
                    type="button"
                    onClick={toggleMonthsExpanded}
                    className="rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] px-2.5 py-1 text-xs text-[var(--color-text-muted)] transition-colors hover:bg-[var(--color-surface-2)] hover:text-[var(--color-text)]"
                  >
                    {monthsExpanded ? "Colapsar meses" : `Ver todos los meses (${visibleMonths.length}/12)`}
                  </button>
                  {planViewDescription && (
                    <p id="pdtp-plan-view-description" className="max-w-sm text-xs text-[var(--color-text-muted)]">
                      {planViewDescription}
                    </p>
                  )}
                </>
              )}
            </div>
          </details>
        </div>
      )}

      {viewMode === "semana" && !focused && statusFilter === "all" && pendingInOtherWeeks > 0 && (
        <p className="text-sm text-[var(--color-text-muted)]">
          {pendingInOtherWeeks === 1
            ? "Este mes queda 1 actividad pendiente en otra semana."
            : `Este mes quedan ${pendingInOtherWeeks} actividades pendientes en otras semanas.`}{" "}
          <Link href={pendingOfMonthHref} scroll={false} className="inline-flex min-h-6 items-center font-medium text-[var(--color-primary-ink)] underline pointer-coarse:min-h-11">
            {pendingInOtherWeeks === 1 ? "Verla" : "Verlas"}
          </Link>
        </p>
      )}

      {!focused && assigneeFilterUserId && viewActivities.length === 0 ? (
        <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-4 py-5">
          <p className="font-medium text-[var(--color-text)]">
            {objectiveScopedActivities.length === 0 ? "No tienes actividades asignadas" : "No tienes actividades asignadas esta semana"}
          </p>
          <Button type="button" size="sm" variant="secondary" className="mt-3 pointer-coarse:min-h-11" onClick={() => router.replace(hrefWithout("asignado", "page"), { scroll: false })}>
            Ver todas las actividades
          </Button>
        </div>
      ) : viewMode === "semana" ? (
        !focused && weeklyActivities.length === 0 ? (
          <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-4 py-5">
            <p className="font-medium text-[var(--color-text)]">Sin actividades esta semana</p>
            <p className="mt-1 text-sm text-[var(--color-text-muted)]">
              No hay actividades planificadas para esta semana.
            </p>
          </div>
        ) : filteredActivities.length === 0 ? (
          <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-4 py-5">
            <p className="font-medium text-[var(--color-text)]">Sin resultados para este filtro</p>
            <p className="mt-1 text-sm text-[var(--color-text-muted)]">
              Prueba seleccionando &ldquo;Todas&rdquo; para ver todas las actividades.
            </p>
          </div>
        ) : (
          <>
          <div className="hidden md:block">
          <TableRoot>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-12">N°</TableHead>
                  {/* Bajo `xl` el responsable va con la actividad: con columna propia, el estado y
                      «Registrar» quedaban fuera de la vista a 1024 px. */}
                  <TableHead className="min-w-[16rem] xl:min-w-[22rem]">Actividad</TableHead>
                  <TableHead className="hidden min-w-[10rem] xl:table-cell">Responsables</TableHead>
                  <TableHead>Estado</TableHead>
                  {canOperate && worksiteId && <TableHead className="w-48 min-w-[11rem]">Registrar</TableHead>}
                </TableRow>
              </TableHeader>
              <TableBody>
                {groupedActivities.map((group) => (
                  <React.Fragment key={group.label}>
                    {/* Section header row */}
                    <TableRow className="bg-[var(--color-surface-2)] hover:bg-[var(--color-surface-2)]">
                      <TableCell
                        colSpan={canOperate && worksiteId ? 5 : 4}
                        className="text-eyebrow py-1.5 pl-4 text-[var(--color-text-faint)]"
                      >
                        {group.label}
                      </TableCell>
                    </TableRow>
                    {group.activities.map((activity) => {
                      const resolvedStatus = statusOf(activity)
                      const { status, overdueMonths } = resolvedStatus
                      return (
                        <TableRow key={activity.id}>
                          <TableCell className={`font-mono text-xs text-[var(--color-text-faint)] ${rowPy}`}>
                            {activity.n}
                          </TableCell>
                          <TableCell className={rowPy}>
                            <div className="max-w-[36rem]">
                              <PdtpActivityName title={activity.displayTitle} text={activity.activity} />
                              <div className="mt-1 xl:hidden">{responsibles(activity)}</div>
                              {activity.notes && (
                                <p
                                  className="mt-1 flex items-start gap-1 text-2xs text-[var(--color-text-subtle)]"
                                  title={activity.notes}
                                >
                                  <NotePencil size={12} className="mt-0.5 shrink-0" aria-hidden />
                                  <span>{activity.notes.length > 100 ? `${activity.notes.slice(0, 100)}…` : activity.notes}</span>
                                </p>
                              )}
                              {!worksiteId && <PdtpAggregateBreakdown summaries={aggregateSummaries(activity) ?? []} when={activityWhen(activity)} planViewMode={aggregatePlanViewMode} worksiteNames={aggregateWorksiteNames} />}
                              {/* Los desvíos del mes viven bajo la actividad,
                                  no detrás de un ícono: explican por qué la
                                  celda de esta semana se ve como se ve. */}
                              {worksiteId && renderWeeklyDeviations(activity)}
                              {worksiteId && <PdtpExecutionRecords executions={activity.executions} programId={view.program.id} period={focused ? undefined : currentPeriod} defaultOpen={Boolean(focused)} />}
                            </div>
                          </TableCell>
                          <TableCell className={`hidden xl:table-cell ${rowPy}`}>{responsibles(activity)}</TableCell>
                          <TableCell className={rowPy}>
                            <PdtpStatusBadge status={status} when={activityWhen(activity)} overdueMonths={overdueMonths} notPerformedReasons={notPerformedReasonsForMonth(activity, currentPeriod.month)} />
                          </TableCell>
                          {canOperate && worksiteId && (
                            <TableCell className={rowPy}>
                              <div className="flex flex-wrap items-center gap-1.5">{renderWeeklyActions(activity)}</div>
                            </TableCell>
                          )}
                        </TableRow>
                      )
                    })}
                  </React.Fragment>
                ))}
              </TableBody>
            </Table>
          </TableRoot>
          </div>
          <ul className="space-y-3 md:hidden" aria-label="Actividades">
            {displayActivities.map((activity) => {
              const { status, overdueMonths } = statusOf(activity)
              const name = activity.displayTitle ?? activity.activity
              const weekPlanned = plannedQuantityForCurrentWeek(activity)
              const weekExecutions = activity.executions.filter((execution) => execution.month === currentPeriod.month && execution.week === currentPeriod.week)
              const weekQuantity = (executionStatus: string) => weekExecutions
                .filter((execution) => execution.status === executionStatus)
                .reduce((total, execution) => total + execution.executedQuantity, 0)
              return (
                <li key={activity.id} className="min-w-0">
                  <ResponsiveDataListCard
                    title={<span className="line-clamp-3 whitespace-normal">N°{activity.n} · {name}</span>}
                    description={<div className="mt-1"><PdtpStatusBadge status={status} when={activityWhen(activity)} overdueMonths={overdueMonths} notPerformedReasons={notPerformedReasonsForMonth(activity, currentPeriod.month)} /></div>}
                    actions={canOperate && worksiteId
                      ? <div className="flex w-full flex-wrap justify-end gap-2 [&>button]:min-h-11">{renderWeeklyActions(activity)}</div>
                      : undefined}
                    footer={worksiteId ? (
                      <>
                        {renderWeeklyDeviations(activity)}
                        <PdtpExecutionRecords executions={activity.executions} programId={view.program.id} period={focused ? undefined : currentPeriod} defaultOpen={Boolean(focused)} />
                      </>
                    ) : (
                      <PdtpAggregateBreakdown summaries={aggregateSummaries(activity) ?? []} when={activityWhen(activity)} planViewMode={aggregatePlanViewMode} worksiteNames={aggregateWorksiteNames} />
                    )}
                  >
                    {/* Una atrasada sin plan esta semana mostraba «Plan - · Ejecutado -»: dos líneas que no dicen nada. */}
                    {(weekPlanned > 0 || weekExecutions.length > 0) && <ResponsiveDataListField label="Plan de la semana">{formatQuantity(weekPlanned)}</ResponsiveDataListField>}
                    {worksiteId && (weekPlanned > 0 || weekExecutions.length > 0) && (
                      <ResponsiveDataListField label="Ejecutado en la semana">
                        {formatQuantity(weekQuantity("approved"))}
                        {weekQuantity("submitted") > 0 && (
                          <span className="block text-[var(--color-warning-ink)]">+{formatQuantity(weekQuantity("submitted"))} por aprobar</span>
                        )}
                      </ResponsiveDataListField>
                    )}
                    <ResponsiveDataListField label="Responsables" className="col-span-2">
                      {responsibles(activity)}
                    </ResponsiveDataListField>
                    {activity.notes && (
                      <ResponsiveDataListField label="Nota" className="col-span-2">{activity.notes}</ResponsiveDataListField>
                    )}
                  </ResponsiveDataListCard>
                </li>
              )
            })}
          </ul>
          <Pagination
            page={currentPage}
            total={totalActivityCount}
            perPage={ROWS_PER_PAGE}
            onPage={goToPage}
          />
          </>
        )
      ) : (
        filteredActivities.length === 0 ? (
          <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-4 py-5">
            <p className="font-medium text-[var(--color-text)]">Sin resultados para este filtro</p>
            <p className="mt-1 text-sm text-[var(--color-text-muted)]">
              Prueba seleccionando &ldquo;Todas&rdquo; para ver todas las actividades.
            </p>
          </div>
        ) : (
          <>
            <p id="pdtp-horizontal-scroll-hint" className="mb-2 text-xs text-[var(--color-text-muted)] sm:hidden">
              Desliza horizontalmente para revisar más semanas y columnas.
            </p>
            <TableRoot scrollHint aria-describedby="pdtp-horizontal-scroll-hint pdtp-plan-view-description">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="sticky left-0 z-20 w-12 bg-[var(--color-surface-2)] shadow-[1px_0_0_var(--color-border)]">N°</TableHead>
                  {/* PREV-I01 (D29): bajo `md` sólo el N° queda fijo. Con N° + Actividad
                      fijos (48 + 352 px) la columna ocupaba todo el ancho de un
                      teléfono y tapaba "Registrar" por más que se deslizara. */}
                  <TableHead className="min-w-[22rem] md:sticky md:left-12 md:z-20 md:shadow-[1px_0_0_var(--color-border)]">Actividad</TableHead>
                  <TableHead>Estado</TableHead>
                  {visibleMonths.map((mi) => (
                    <TableHead
                      key={mi}
                      className="text-right"
                      title={`Plan / ejecutado · ${planViewMode === "historico" ? "histórico completo" : "exigible desde activación"}`}
                    >
                      {MONTH_LABELS[(PDTP_MONTHS[mi] ?? mi + 1) - 1]}
                    </TableHead>
                  ))}
                  <TableHead className="min-w-[7.5rem] text-right" title={planViewDescription}>
                    <span className="block">Plan / ejecutado</span>
                    <span className="block text-2xs font-normal text-[var(--color-text-muted)]">{planViewMode === "historico" ? "Histórico" : "Exigible"}</span>
                  </TableHead>
                  {canOperate && worksiteId && <TableHead className="w-48">Registrar</TableHead>}
                  {canApprove && worksiteId && pendingApprovals.length > 0 && <TableHead className="min-w-[10rem]">Aprobar</TableHead>}
                </TableRow>
              </TableHeader>
              <TableBody>
                {groupedActivities.map((group) => (
                  <React.Fragment key={group.label}>
                    {/* Section header row */}
                    <TableRow className="bg-[var(--color-surface-2)] hover:bg-[var(--color-surface-2)]">
                      <TableCell
                          colSpan={
                            3 + visibleMonths.length + 1
                            + (canOperate && worksiteId ? 1 : 0)
                            + (canApprove && worksiteId && pendingApprovals.length > 0 ? 1 : 0)
                          }
                        className="text-eyebrow py-1.5 pl-4 text-[var(--color-text-faint)]"
                      >
                        {group.label}
                      </TableCell>
                    </TableRow>
                    {group.activities.map((activity) => {
                      const resolvedStatus = statusOf(activity)
                      const { status, overdueMonths } = resolvedStatus
                      const registerCell = registerCellFor(activity)
                      const deviationCell = deviationCellFor(activity)
                      const outcomes = occurrenceOutcomes[activity.id] ?? EMPTY_OCCURRENCES
                      // `group` + `group-hover` en las celdas sticky: su fondo
                      // sólido tapaba el hover de la fila y el gris se veía solo
                      // de ESTADO a la derecha — la "fila cortada" de la
                      // auditoría (UI/UX 2026-08-05, B1c).
                      return (
                        <TableRow key={activity.id} className="group">
                          <TableCell className={`sticky left-0 z-[1] bg-[var(--color-surface)] group-hover:bg-[var(--color-surface-2)] font-mono text-xs text-[var(--color-text-faint)] shadow-[1px_0_0_var(--color-border)] ${rowPy}`}>
                            {activity.n}
                          </TableCell>
                          <TableCell className={`md:sticky md:left-12 md:z-[1] md:bg-[var(--color-surface)] md:group-hover:bg-[var(--color-surface-2)] md:shadow-[1px_0_0_var(--color-border)] ${rowPy}`}>
                            <div className="max-w-[36rem]">
                              <PdtpActivityName title={activity.displayTitle} text={activity.activity} />
                              <details className="mt-1 text-2xs text-[var(--color-text-muted)]">
                                <summary className="cursor-pointer py-1 hover:text-[var(--color-text)] pointer-coarse:py-3.5">
                                  {worksiteId ? "Ver programa y responsables" : "Ver programa, responsables y faenas"}
                                </summary>
                                <div className="mt-1.5 space-y-1 border-l border-[var(--color-border)] pl-2">
                                  <p>{activity.program}</p>
                                  <PdtpResponsibleChips display={activity.responsibleDisplay} />
                                  <PdtpAssigneeChip names={(assigneesByActivity[activity.id] ?? EMPTY_ASSIGNEE_LIST).map((person) => person.name)} />
                                  {!worksiteId && <PdtpAggregateBreakdown bare summaries={aggregateSummaries(activity) ?? []} when={activityWhen(activity)} planViewMode={aggregatePlanViewMode} worksiteNames={aggregateWorksiteNames} />}
                                </div>
                              </details>
                              {/* Lo aprobado ya se lee en la marca del mes; lo que espera revisión va
                                  a la vista para poder seguirlo y retirarlo. */}
                              {worksiteId && <PdtpDeviationList deviations={EMPTY_DEVIATIONS} occurrences={outcomes.filter((outcome) => outcome.status === "pending_review")} />}
                              {worksiteId && <PdtpExecutionRecords executions={activity.executions} programId={view.program.id} defaultOpen={Boolean(focused)} />}
                            </div>
                          </TableCell>
                          <TableCell className={rowPy}>
                            <PdtpStatusBadge status={status} when={activityWhen(activity)} overdueMonths={overdueMonths} notPerformedReasons={notPerformedReasonsForMonth(activity, currentPeriod.month)} />
                          </TableCell>
                          {visibleMonths.map((mi) => {
                            const planned = (planViewMode === "historico" ? activity.monthlyPlanned : activity.effectiveMonthlyPlanned)[mi] ?? 0
                            const executed = (planViewMode === "historico" ? activity.monthlyExecuted : activity.effectiveMonthlyExecuted)[mi] ?? 0
                            return (
                              <TableCellNum
                                key={mi}
                                className={[
                                  rowPy,
                                  planned > 0 ? "text-[var(--color-text)]" : "text-[var(--color-text-faint)]",
                                ].join(" ")}
                              >
                                <div className="whitespace-nowrap">
                                  <span>{formatQuantity(planned)}</span>
                                  <span className="text-2xs text-[var(--color-success-ink)]"> / {formatQuantity(executed)}</span>
                                  <PdtpDeviationMonthMark
                                    deviations={deviationsForMonth(activity, (PDTP_MONTHS[mi] ?? mi + 1))}
                                    occurrences={occurrencesForMonth(outcomes, (PDTP_MONTHS[mi] ?? mi + 1))}
                                  />
                                </div>
                              </TableCellNum>
                            )
                          })}
                          <TableCellNum className={`font-semibold whitespace-nowrap ${rowPy}`}>
                            {formatQuantity(planViewMode === "historico" ? activity.totalPlanned : activity.effectiveTotalPlanned)}<span className="text-[var(--color-success-ink)]"> / {formatQuantity(planViewMode === "historico" ? activity.totalExecuted : activity.effectiveTotalExecuted)}</span>
                            {/* En una meta de personas «ejecutado» es la meta cumplida; el avance va aparte. */}
                            {activity.peopleGoal && (
                              <span className="block text-xs font-normal text-[var(--color-text-muted)]">
                                {activity.peopleGoal.counted} de {countOf(activity.peopleGoal.needed, "persona")}
                              </span>
                            )}
                            {/* PREV-C01: lo enviado sin revisar no es "ejecutado"; se muestra aparte. */}
                            {(activity.pendingTotalExecuted ?? 0) > 0 && (
                              <span className="block text-xs font-normal text-[var(--color-warning-ink)]">
                                +{formatQuantity(activity.pendingTotalExecuted ?? 0)} por aprobar
                              </span>
                            )}
                          </TableCellNum>
                          {canOperate && worksiteId && (
                            <TableCell className={rowPy}>
                              <div className="flex flex-wrap items-center gap-1.5">
                                {canRegister(activity) && <PdtpExecutionForm
                                  activityId={activity.id}
                                  activityN={activity.n}
                                  activityName={activity.displayTitle ?? activity.activity}
                                  worksiteId={worksiteId}
                                  year={view.program.year}
                                  defaultMonth={registerCell.month}
                                  defaultWeek={registerCell.week}
                                  effectiveFrom={effectiveFrom}
                                  retiredFrom={retiredFromOf(activity)}
                                  evidenceRequirement={activity.evidenceRequirement}
                                  mechanism={activity.mechanism}
                                  manualEvidencePolicy={activity.manualEvidencePolicy}
                                  canMarkDeclarative={canManageProgram}
                                  partialApprovedCells={partialApprovedCellsFor(activity)}
                                  rejectedCells={rejectedNotesFor(activity, programYear)}
                                />}
                                {canSetGoal(activity) && <PdtpOverrideForm
                                  programId={view.program.id}
                                  activityId={activity.id}
                                  activityN={activity.n}
                                  activityName={activity.displayTitle ?? activity.activity}
                                  worksiteId={worksiteId}
                                  year={view.program.year}
                                  defaultMonth={currentPeriod.month}
                                  defaultWeek={currentPeriod.week}
                                  globalQuantity={(planViewMode === "historico" ? activity.monthlyPlanned : activity.effectiveMonthlyPlanned)[currentPeriod.month - 1] ?? 0}
                                  hoja={sheetCode}
                                />}
                                {/* Con fechas propias, lo que ajusta el plan de la faena no es una meta sino
                                    quitar una fecha. Se ofrece también aquí porque una futura no aparece en
                                    la semanal hasta que llega su semana. */}
                                {canDecideDates && plansByOwnDates(activity) && hasEffectiveWeeks(activity) && <PdtpDeviationForm
                                  activityId={activity.id}
                                  activityN={activity.n}
                                  activityName={activity.displayTitle ?? activity.activity}
                                  worksiteId={worksiteId}
                                  year={view.program.year}
                                  defaultMonth={deviationCell.month}
                                  defaultWeek={deviationCell.week}
                                  occurrence={occurrencePermissions}
                                />}
                                {/* Asignar es por faena: sin faena seleccionada
                                    no hay a quién nombrar, y la vista anual
                                    agregada no distingue de cuál se trata.
                                    Una retirada no admite asignaciones. */}
                                {canManageAssignees && activity.status !== "retired" && <PdtpAssigneePicker
                                  activityId={activity.id}
                                  activityN={activity.n}
                                  activityName={activity.displayTitle ?? activity.activity}
                                  worksiteId={worksiteId}
                                  currentAssignees={assigneesByActivity[activity.id] ?? EMPTY_ASSIGNEE_LIST}
                                  today={today}
                                />}
                              </div>
                            </TableCell>
                          )}
                          {canApprove && worksiteId && pendingApprovals.length > 0 && (
                            <TableCell className={rowPy}>
                              <PdtpApprovalButtons activityId={activity.id} pendingApprovals={pendingApprovals} currentUserId={currentUserId} context={`actividad N°${activity.n}`} />
                            </TableCell>
                          )}
                        </TableRow>
                      )
                    })}
                  </React.Fragment>
                ))}
              </TableBody>
            </Table>
          </TableRoot>
          <Pagination
            page={currentPage}
            total={totalActivityCount}
            perPage={ROWS_PER_PAGE}
            onPage={goToPage}
          />
          </>
        )
      )}
    </div>
  )
}
