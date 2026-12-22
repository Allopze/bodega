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
import { describePdtpWhen } from "@/lib/prevention/pdtp/activity-summary"
import { pdtpTriggerEventLabel } from "@/lib/prevention/pdtp/creator-connectors"
import { pdtpHasOwnDates, type PdtpScheduleDefinition } from "@/lib/services/pdtp/schedule-definition"
import type { PdtpOccurrenceOutcome } from "@/lib/services/pdtp/scheduled-outcome-options"
import type { PdtpAggregateActivityWorksite, PdtpSheetView } from "@/lib/services/prevention-pdtp"
import { isPdtpActivityZeroThisMonth, pdtpActivationPeriod, pdtpPeriodFromChileDate, pdtpSheetActivityStatus, type PdtpActivityStatusFilter, type PdtpPeriod, type PdtpSheetActivityStatus } from "@/lib/services/pdtp/period"
import { isPdtpActivityEffectiveForPeriod, listPdtpEffectiveWeeks } from "@/lib/services/pdtp/retirement"
import { PdtpExecutionForm } from "./pdtp-execution-form"
import { PdtpApprovalButtons } from "./pdtp-approval-buttons"
import { PdtpOverrideForm } from "./pdtp-override-form"
import { PdtpDeviationForm, PdtpDeviationList, type PdtpOccurrencePermissions } from "./pdtp-deviation-form"
import { PdtpAssigneeChip, PdtpAssigneePicker } from "./pdtp-assignee-picker"
import { PdtpEvidenceThumbs } from "./pdtp-evidence-thumbs"
import {
  PdtpActivityName,
  PdtpStatusBadge,
  PdtpExecutionStatusBadge,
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

type PendingApproval = { id: string; activityId: string; month: number; week: number }

type ExecutionForBadges = { noCumpleCount: number; actionsPending: number; actionsOverdue: number }

/** Badges de checklist/plan de acción por ejecución (no_cumple, pendientes, vencidas). */
function PdtpExecutionBadges({ exec }: { exec: ExecutionForBadges }) {
  if (exec.noCumpleCount === 0 && exec.actionsPending === 0 && exec.actionsOverdue === 0) return null
  return (
    <>
      {exec.noCumpleCount > 0 && (
        <MetaBadge meta={{ label: `${exec.noCumpleCount} no cumple`, variant: "warning" }} />
      )}
      {exec.actionsOverdue > 0 && (
        <MetaBadge meta={{ label: `${exec.actionsOverdue} vencidas`, variant: "danger" }} />
      )}
      {exec.actionsPending > 0 && (
        <MetaBadge meta={{ label: `${exec.actionsPending} pendientes`, variant: "outline" }} />
      )}
    </>
  )
}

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
  return <details className="mt-2 text-2xs text-[var(--color-text-muted)]"><summary className="cursor-pointer">Desglose por faena ({summaries.length})</summary>{chips}</details>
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
 * Celda en la que abre "Registrar": la primera semana planificada del primer
 * mes vencido e impago (PREV-C06), o el período mirado si no hay atraso. La
 * deuda más antigua es la que se salda primero, y abrir en la semana de hoy
 * obligaba a buscarla a mano.
 */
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

function registerCellFor(activity: SheetActivity, status: PdtpSheetActivityStatus, currentPeriod: PdtpPeriod): { month: number; week: number } {
  if (status.status !== "overdue" || status.firstOverdueMonth === null) return { month: currentPeriod.month, week: currentPeriod.week }
  const weeks = activity.effectiveSchedule
    .filter((cell) => cell.month === status.firstOverdueMonth && cell.plannedQuantity > 0)
    .map((cell) => cell.week)
  return { month: status.firstOverdueMonth, week: weeks.length > 0 ? Math.min(...weeks) : 1 }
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
  occurrencePermissions,
  occurrenceOutcomes = EMPTY_OCCURRENCE_OUTCOMES,
}: PdtpSheetTableProps) {
  const canDecideDates = Boolean(occurrencePermissions?.canDeclareNotApplicable || occurrencePermissions?.canCancel)
  const canOperate = canExecute || canManageProgram || canManageAssignees || canDecideDates
  const registrable = React.useMemo(() => registrableActivityIds ? new Set(registrableActivityIds) : null, [registrableActivityIds])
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
  const canRegister = (activity: SheetActivity) => canExecute
    && (registrable === null || registrable.has(activity.id))
    && hasEffectiveWeeks(activity, todayPeriod)
  const canSetGoal = (activity: SheetActivity) => canManageProgram && !plansByOwnDates(activity)
    && isPdtpActivityEffectiveForPeriod(activity, programYear, currentPeriod.month, currentPeriod.week)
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
  // Derive status for all activities in the current view
  const viewActivities = viewMode === "semana" ? weeklyActivities : objectiveScopedActivities
  const sourceActivities = viewActivities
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
  const tableRef = React.useRef<HTMLDivElement>(null)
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
  const filteredActivities = statusFilter === "all"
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
    // La tabla tiene su propio scroll vertical (`stickyHeader`): sin esto la
    // página nueva se abría a la altura donde estaba el botón.
    tableRef.current?.scrollTo?.({ top: 0 })
  }
  // La agrupación por objetivo sólo aplica a la vista anual y sólo si el
  // programa declaró objetivos: fuera de eso, un único grupo "Actividades",
  // exactamente como se veía antes de que existieran los objetivos.
  const groupedActivities = viewMode === "anual" && objectives.length > 0
    ? groupActivitiesByObjective(displayActivities, objectives)
    : [{ label: "Actividades", activities: displayActivities }]
    const rowPy = density === "compact" ? "py-1.5" : "py-3"

  return (
    <div className="space-y-4">
      {/* Activity status summary + density toggle */}
      {sourceActivities.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <PdtpActivitySummary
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
          />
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

      {viewMode === "semana" ? (
        weeklyActivities.length === 0 ? (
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
          <TableRoot ref={tableRef} stickyHeader>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-12">N°</TableHead>
                  <TableHead className="min-w-[22rem]">Actividad</TableHead>
                  <TableHead className="min-w-[10rem]">Responsables</TableHead>
                  <TableHead>Estado</TableHead>
                  {canOperate && worksiteId && <TableHead className="w-48">Registrar</TableHead>}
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
                      const registerCell = registerCellFor(activity, resolvedStatus, currentPeriod)
                      const outcomes = occurrenceOutcomes[activity.id] ?? EMPTY_OCCURRENCES
                      return (
                        <TableRow key={activity.id}>
                          <TableCell className={`font-mono text-xs text-[var(--color-text-faint)] ${rowPy}`}>
                            {activity.n}
                          </TableCell>
                          <TableCell className={rowPy}>
                            <div className="max-w-[36rem]">
                              <PdtpActivityName title={activity.displayTitle} text={activity.activity} />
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
                              {worksiteId && (
                                <PdtpDeviationList
                                  deviations={deviationsForMonth(activity, currentPeriod.month)}
                                  canWithdraw={canOperate}
                                  // Lo que espera revisión se ve siempre; lo aprobado, en su mes.
                                  occurrences={outcomes.filter((outcome) => outcome.status === "pending_review" || pdtpPeriodFromChileDate(outcome.scheduledFor)?.month === currentPeriod.month)}
                                />
                              )}
                              {worksiteId && activity.executions.length > 0 && (
                                <div className="mt-2 space-y-2">
                                  {activity.executions.map((exec) => (
                                    <div key={exec.id} className="rounded border border-[var(--color-border)] bg-[var(--color-surface-2)] px-2 py-1.5">
                                      <div className="mb-1 flex items-center gap-2 text-2xs text-[var(--color-text-subtle)]">
                                        <span className="font-mono">{MONTH_LABELS[exec.month - 1]} · Sem {exec.week}</span>
                                        <span>·</span>
                                        <span>{exec.executedQuantity}</span>
                                        <PdtpExecutionStatusBadge status={exec.status} />
                                      </div>
                                      <PdtpEvidenceThumbs
                                        evidenceUrl={exec.evidenceUrl}
                                        evidencePhotos={exec.evidencePhotos}
                                        evidenceText={exec.evidenceText}
                                      />
                                      <div className="mt-1 flex flex-wrap items-center gap-1.5">
                                        <Link
                                          href={`/prevencion/pdtp/${view.program.id}/ejecucion/${exec.id}`}
                                          className="text-2xs font-medium text-[var(--color-primary)] hover:underline"
                                        >
                                          Ver verificación →
                                        </Link>
                                        <PdtpExecutionBadges exec={exec} />
                                      </div>
                                    </div>
                                  ))}
                                </div>
                              )}
                            </div>
                          </TableCell>
                          <TableCell className={rowPy}>
                            <PdtpResponsibleChips display={activity.responsibleDisplay} />
                            <PdtpAssigneeChip names={(assigneesByActivity[activity.id] ?? EMPTY_ASSIGNEE_LIST).map((person) => person.name)} />
                          </TableCell>
                          <TableCell className={rowPy}>
                            <PdtpStatusBadge status={status} when={activityWhen(activity)} overdueMonths={overdueMonths} notPerformedReasons={notPerformedReasonsForMonth(activity, currentPeriod.month)} />
                          </TableCell>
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
                                  defaultMonth={currentPeriod.month}
                                  defaultWeek={currentPeriod.week}
                                  canDeclareNotPerformed={canExecute}
                                  canManagePlanning={canManageProgram}
                                  occurrence={plansByOwnDates(activity) ? occurrencePermissions ?? NO_OCCURRENCE_PERMISSIONS : undefined}
                                  retiredFrom={retiredFromOf(activity)}
                                />}
                              </div>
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
            <TableRoot ref={tableRef} stickyHeader aria-describedby="pdtp-horizontal-scroll-hint pdtp-plan-view-description">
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
                      const registerCell = registerCellFor(activity, resolvedStatus, currentPeriod)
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
                                <summary className="cursor-pointer hover:text-[var(--color-text)]">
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
                              {worksiteId && activity.executions.length > 0 && (
                                <details className="mt-2 text-2xs">
                                  <summary className="cursor-pointer text-[var(--color-text-muted)]">
                                    {countOf(activity.executions.length, "ejecución con evidencia", "ejecuciones con evidencia")}
                                  </summary>
                                  <div className="mt-1 space-y-2">
                                    {activity.executions.map((exec) => (
                                      <div key={exec.id} className="rounded border border-[var(--color-border)] bg-[var(--color-surface-2)] px-2 py-1.5">
                                        <div className="mb-1 flex items-center gap-2 text-2xs text-[var(--color-text-subtle)]">
                                          <span className="font-mono">{MONTH_LABELS[exec.month - 1]} · Sem {exec.week}</span>
                                          <span>·</span>
                                          <span>{exec.executedQuantity}</span>
                                          <PdtpExecutionStatusBadge status={exec.status} />
                                        </div>
                                        <PdtpEvidenceThumbs
                                          evidenceUrl={exec.evidenceUrl}
                                          evidencePhotos={exec.evidencePhotos}
                                          evidenceText={exec.evidenceText}
                                        />
                                        <div className="mt-1 flex flex-wrap items-center gap-1.5">
                                          <Link
                                            href={`/prevencion/pdtp/${view.program.id}/ejecucion/${exec.id}`}
                                            className="text-2xs font-medium text-[var(--color-primary)] hover:underline"
                                          >
                                            Ver verificación →
                                          </Link>
                                          <PdtpExecutionBadges exec={exec} />
                                        </div>
                                      </div>
                                    ))}
                                  </div>
                                </details>
                              )}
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
                                  defaultMonth={currentPeriod.month}
                                  defaultWeek={currentPeriod.week}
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
                              <PdtpApprovalButtons activityId={activity.id} pendingApprovals={pendingApprovals} />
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
