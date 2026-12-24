"use client"

import * as React from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { ArrowDown, ArrowUp, ArrowsClockwise, Copy, Plus, Trash } from "@phosphor-icons/react"
import { Button } from "@/components/ui/button"
import { SegmentedControl } from "@/components/ui/segmented-control"
import { Input } from "@/components/ui/input"
import { Checkbox } from "@/components/ui/checkbox"
import { DatePicker } from "@/components/ui/date-picker"
import { Textarea } from "@/components/ui/textarea"
import { Field, FieldGroup } from "@/components/ui/field"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { MetaBadge } from "@/components/states/state-badge"
import { Callout } from "@/components/ui/callout"
import { EmptyState } from "@/components/ui/empty-state"
import { RowActions } from "@/components/ui/row-actions"
import { describePdtpActivitySummary, describePdtpGoal, describePdtpWhen } from "@/lib/prevention/pdtp/activity-summary"
import type { SavedActivity } from "@/components/prevention/pdtp-activity-creator/types"
import { CREATOR_DIALOG_CLASS } from "../add-activity-dialog"
import {
  updatePdtpActivityAction,
  duplicatePdtpActivityAction,
  batchUpdatePdtpActivitiesAction,
  deletePdtpActivityAction,
  reorderPdtpActivitiesAction,
  adoptLatestCatalogRevisionAction,
  setPdtpActivityObjectiveAction,
} from "../../../actions"
import type { PdtpActivityPickerOption } from "@/components/prevention/pdtp-activity-picker"
import type { PdtpObjective } from "@/lib/services/prevention-pdtp"
import {
  derivePdtpScheduleSource,
  deriveScheduleHorizon,
  describePdtpRecurrenceImpact,
  diffScheduleCells,
  projectRecurrenceToLegacySchedule,
  recurrenceRulesEqual,
  type PdtpRecurrenceFrequency,
  type PdtpRecurrenceRule,
  type PdtpScheduleCell,
  type PdtpScheduleHorizon,
} from "@/lib/services/pdtp/recurrence"
import { expandPdtpScheduleDefinition, type PdtpScheduleDefinition } from "@/lib/services/pdtp/schedule-definition"
import { pdtpAnnualMinimumAllowed } from "@/lib/services/pdtp/annual-minimum"
import type { PdtpCompletionPolicy } from "@/lib/services/pdtp/connectors"
import { todayLocalISO } from "@/lib/sst/date"
import { countOf, formatDate, matchesQuery, MONTH_LABELS } from "@/lib/utils"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRoot, TableRow } from "@/components/ui/table"
import type { pdtpActivityExecutionConfigs, pdtpActivityReminderRules } from "@/db/schema"
import { DialogDescription } from "@/components/ui/dialog"
import {
  PdtpActivityCreator,
  type CreatorCapabilityOption,
  type CreatorConnectorOption,
  type CreatorWorksiteOption,
  type PdtpActivityCreatorInitialValue,
  type PopulationHints,
} from "@/components/prevention/pdtp-activity-creator"
import { PdtpLinkStateBadge } from "@/components/prevention/pdtp-links/link-state-badge"
import type { PdtpAccreditationMode, PdtpCoverageCounting, PdtpLinkState } from "@/lib/services/pdtp/instrument-links-contract"


import type { PdtpActivityRow, PdtpScheduleRow } from "./types"

/** Estado de vinculación de una actividad con sus instrumentos, tal como lo pinta la tabla. */
export type PdtpActivityLinkStateRow = {
  activityId: string
  state: PdtpLinkState
  reason: string
  /** Qué hay que hacer para resolverlo (`link`, `enable`, `fix`, `manual`, `request`), o `null`. */
  nextAction: string | null
}

/** Una actividad necesita atención cuando el vínculo falta, no está vigente o la configuración no puede acreditar. */
function needsAttention(state: PdtpLinkState): boolean {
  return state === "pending_link" || state === "pending_enablement" || state === "invalid"
}

const ATTENTION_ACTION_LABEL: Record<string, string> = {
  link: "Vincular",
  enable: "Habilitar",
  fix: "Corregir",
  request: "Revisar",
  manual: "Revisar",
}

/**
 * Si la actividad calza con lo escrito: cada palabra tiene que estar en alguno de
 * los textos, en cualquier orden y sin importar tildes. Un número solo busca el N°
 * exacto: «7» no trae también la 17 y la 70.
 */
function matchesActivitySearch(query: string, n: number, texts: Array<string | null | undefined>): boolean {
  const number = /^\s*(?:n\s*[°º.]?\s*)?(\d+)\s*$/i.exec(query)?.[1]
  if (number) return n === Number(number)
  return query.split(/\s+/).every((word) => matchesQuery(word, texts))
}

/** El Centro de vinculaciones, parado en la actividad. */
function centerHref(programId: string, activityId: string): string {
  return `/prevencion/pdtp/${programId}/habilitacion?pestana=actividades&actividad=${encodeURIComponent(activityId)}`
}

const LEGACY_FREQUENCY_TEXT: Record<PdtpRecurrenceFrequency, string> = {
  weekly: "Cada semana",
  monthly: "Cada mes",
  quarterly: "Cada trimestre",
  semiannual: "Cada semestre",
  annual: "Una vez al año",
  custom: "En meses elegidos",
}

/** «¿Para cuándo?» de una fila: su definición o, en las anteriores, la grilla de semanas. */
function describeRowWhen(
  activity: PdtpActivityRow,
  cells: PdtpScheduleCell[],
  period: { startDate: string; endDate: string },
  connectors: CreatorConnectorOption[],
): string {
  const definition = activity.scheduleDefinition as PdtpScheduleDefinition | null
  if (definition && definition.kind !== "legacy_grid") {
    const eventLabel = definition.kind === "event"
      ? connectors.find((connector) => connector.key === definition.triggerConnectorKey)
          ?.supportedEvents.find((event) => event.key === definition.triggerEventKey)?.label
      : null
    let occurrences: number | null = null
    if (definition.kind === "recurring") {
      // Una definición guardada con fechas imposibles se describe sin la cuenta.
      try { occurrences = expandPdtpScheduleDefinition(definition, period).length } catch { occurrences = null }
    }
    return describePdtpWhen(definition, { eventLabel, occurrences }) ?? "Sin fechas definidas"
  }
  if (activity.scheduleMode === "on_demand") return "Cuando se necesite"
  if (activity.scheduleMode === "triggered") {
    return activity.triggerDescription ? `Cuando ocurra: ${activity.triggerDescription}` : "Cuando ocurra un evento"
  }
  const weeks = cells.filter((cell) => cell.plannedQuantity > 0).length
  if (weeks > 0) return countOf(weeks, "semana planificada", "semanas planificadas")
  const rule = activity.recurrenceRule as PdtpRecurrenceRule | null
  return rule ? LEGACY_FREQUENCY_TEXT[rule.frequency] : "Sin semanas planificadas"
}

export function ActividadesTab({
  programId,
  programYear,
  periodStart,
  periodEnd,
  activities,
  schedule,
  responsibleCatalog,
  catalogActivities,
  connectors,
  programWorksites,
  canLinkAllWorksites,
  canCreateCatalogActivity = false,
  adoptedTitles = {},
  capabilities,
  populationHints,
  linkStates = [],
  activityExecutionConfigs = [],
  activityReminderRules = [],
  onSaved,
  objectives = [],
  onAdd,
  savedActivity = null,
}: {
  programId: string
  programYear: number
  periodStart: string | null
  periodEnd: string | null
  activities: PdtpActivityRow[]
  /** Celdas del año del programa. El diálogo de edición las necesita para saber
   *  si la planificación vigente se ajustó a mano antes de reemplazarla. */
  schedule: PdtpScheduleRow[]
  responsibleCatalog: Array<{ slug: string; displayName: string }>
  catalogActivities: Array<PdtpActivityPickerOption & { executionGuidance: string; currentRevision: number }>
  connectors?: CreatorConnectorOption[]
  /** Faenas del programa donde se puede vincular un instrumento. */
  programWorksites?: CreatorWorksiteOption[]
  canLinkAllWorksites?: boolean
  /** `admin:pdtp_catalog`: al editar puede corregir el título y el texto de la actividad. */
  canCreateCatalogActivity?: boolean
  /** Por actividad, el título de la revisión de catálogo que este programa adoptó. */
  adoptedTitles?: Record<string, string>
  capabilities?: CreatorCapabilityOption[]
  populationHints?: PopulationHints
  /** Estado de vinculación por actividad; sin él la tabla no marca nada. */
  linkStates?: PdtpActivityLinkStateRow[]
  activityExecutionConfigs?: Array<typeof pdtpActivityExecutionConfigs.$inferSelect>
  activityReminderRules?: Array<typeof pdtpActivityReminderRules.$inferSelect>
  onSaved?: () => void
  /** Abre «Agregar actividad»; con la lista vacía se ofrece ahí mismo. */
  onAdd?: () => void
  /** La recién agregada: se trae a la vista, se destaca y recibe el foco. */
  savedActivity?: SavedActivity | null
  /** Sin objetivos, la columna y el select por fila no se muestran: la tabla
   *  se ve igual que antes de que este programa tuviera objetivos. */
  objectives?: PdtpObjective[]
}) {
  const router = useRouter()
  const effectivePeriodStart = periodStart ?? `${programYear}-01-01`
  const effectivePeriodEnd = periodEnd ?? `${programYear}-12-31`
  const defaultRetirementDate = (() => {
    const today = todayLocalISO()
    return today >= effectivePeriodStart && today <= effectivePeriodEnd ? today : effectivePeriodStart
  })()
  const horizon = React.useMemo(
    () => deriveScheduleHorizon({ year: programYear, periodStart, periodEnd }),
    [programYear, periodStart, periodEnd],
  )
  const cellsByActivity = React.useMemo(() => {
    const map = new Map<string, PdtpScheduleCell[]>()
    for (const cell of schedule) {
      const cells = map.get(cell.activityId) ?? []
      cells.push({ month: cell.month, week: cell.week, plannedQuantity: Number(cell.plannedQuantity) })
      map.set(cell.activityId, cells)
    }
    return map
  }, [schedule])
  const [items, setItems] = React.useState(activities)
  const [editing, setEditing] = React.useState<PdtpActivityRow | null>(null)
  const [modernEditing, setModernEditing] = React.useState<PdtpActivityRow | null>(null)
  // «Vincular» abre «Editar» ya parado en «¿Cómo se acredita?».
  const [configureFocus, setConfigureFocus] = React.useState<"accreditation" | undefined>(undefined)
  const [onlyAttention, setOnlyAttention] = React.useState(false)
  const [search, setSearch] = React.useState("")
  const [retiring, setRetiring] = React.useState<PdtpActivityRow | null>(null)
  const [retirementReason, setRetirementReason] = React.useState("")
  const [retirementDate, setRetirementDate] = React.useState(defaultRetirementDate)
  const [busyId, setBusyId] = React.useState<string | null>(null)
  const [error, setError] = React.useState<string | null>(null)
  const [selectedIds, setSelectedIds] = React.useState<string[]>([])
  const [batchOpen, setBatchOpen] = React.useState(false)

  // Ver nota en WorksiteScopePanel: `activities` cambia de identidad en cada
  // render, así que el efecto descartaba el reordenamiento optimista en curso.
  const savedActivities = JSON.stringify(activities)
  const [lastSavedActivities, setLastSavedActivities] = React.useState(savedActivities)
  if (lastSavedActivities !== savedActivities) {
    setLastSavedActivities(savedActivities)
    setItems(activities)
  }

  async function move(index: number, dir: -1 | 1) {
    const target = index + dir
    if (target < 0 || target >= items.length) return
    const next = [...items]
    ;[next[index], next[target]] = [next[target]!, next[index]!]
    setItems(next)
    setBusyId(next[target]!.id)
    setError(null)
    try {
      const result = await reorderPdtpActivitiesAction({ programId, orderedIds: next.map((a) => a.id) })
      if (!result.ok) {
        setError(result.message ?? "Error al reordenar.")
        setItems(activities)
      } else {
        router.refresh()
      }
    } finally {
      setBusyId(null)
    }
  }

  async function handleRetire(activityId: string) {
    setBusyId(activityId)
    setError(null)
    try {
      const result = await deletePdtpActivityAction({
        activityId,
        reason: retirementReason,
        effectiveFrom: retirementDate,
      })
      if (!result.ok) {
        setError(result.message ?? "No se pudo retirar la actividad.")
      } else {
        setRetiring(null)
        setRetirementReason("")
        setRetirementDate(defaultRetirementDate)
        // Una retirada no se puede editar en lote y su casilla queda
        // deshabilitada: si siguiera seleccionada, no habría cómo quitarla.
        setSelectedIds((current) => current.filter((id) => id !== activityId))
        router.refresh()
      }
    } finally {
      setBusyId(null)
    }
  }

  async function handleDuplicate(activityId: string) {
    setBusyId(activityId)
    setError(null)
    try {
      const result = await duplicatePdtpActivityAction({ activityId })
      if (!result.ok) setError(result.message ?? "Error al duplicar la actividad.")
      else router.refresh()
    } finally {
      setBusyId(null)
    }
  }

  async function handleAdoptRevision(activityId: string) {
    setBusyId(activityId)
    setError(null)
    try {
      const result = await adoptLatestCatalogRevisionAction({ activityId })
      if (!result.ok) setError(result.message ?? "No se pudo adoptar la revisión.")
      else router.refresh()
    } finally {
      setBusyId(null)
    }
  }

  async function handleSetObjective(activityId: string, objectiveId: string | null) {
    setBusyId(activityId)
    setError(null)
    try {
      const result = await setPdtpActivityObjectiveAction({ programId, activityId, objectiveId })
      if (!result.ok) setError(result.message ?? "No se pudo actualizar el objetivo.")
      else router.refresh()
    } finally {
      setBusyId(null)
    }
  }

  const selectedIdSet = new Set(selectedIds)
  const hasObjectives = objectives.length > 0
  const configByActivity = React.useMemo(() => new Map(activityExecutionConfigs.map((config) => [config.activityId, config])), [activityExecutionConfigs])
  const remindersByActivity = React.useMemo(() => {
    const map = new Map<string, typeof activityReminderRules>()
    for (const rule of activityReminderRules) map.set(rule.activityId, [...(map.get(rule.activityId) ?? []), rule])
    return map
  }, [activityReminderRules])

  const linkStateByActivity = React.useMemo(() => new Map(linkStates.map((row) => [row.activityId, row])), [linkStates])
  const isAttention = (activity: PdtpActivityRow) => {
    const row = linkStateByActivity.get(activity.id)
    return activity.status !== "retired" && row !== undefined && needsAttention(row.state)
  }
  const attentionCount = items.filter(isAttention).length
  // Si ya no queda nada por resolver, el filtro se apaga solo en vez de dejar una lista vacía.
  const filterAttention = onlyAttention && attentionCount > 0
  const catalogById = React.useMemo(() => new Map(catalogActivities.map((entry) => [entry.id, entry])), [catalogActivities])
  // El título que ESTE programa adoptó: el catálogo puede tener uno más nuevo.
  const titleOf = (activity: PdtpActivityRow) =>
    adoptedTitles[activity.id] ?? (activity.catalogActivityId ? catalogById.get(activity.catalogActivityId)?.title : undefined) ?? activity.activity
  const isSearching = search.trim() !== ""
  // La recién agregada se muestra aunque los filtros la dejarían fuera.
  const visibleItems = items.filter((activity) => activity.id === savedActivity?.activityId || (
    (!filterAttention || isAttention(activity))
    && matchesActivitySearch(search, activity.n, [titleOf(activity), activity.activity, activity.responsibleDisplay])
  ))
  const visibleIds = new Set(visibleItems.map((activity) => activity.id))
  const hiddenSelectedCount = selectedIds.filter((id) => !visibleIds.has(id)).length

  const rowRefs = React.useRef(new Map<string, HTMLTableRowElement>())
  const revealed = React.useRef<SavedActivity | null>(null)
  const [highlightId, setHighlightId] = React.useState<string | null>(null)
  // La fila llega con el `router.refresh()` del formulario, después del aviso de guardado.
  const savedRowId = items.find((activity) => activity.id === savedActivity?.activityId)?.id
  React.useEffect(() => {
    if (!savedActivity || !savedRowId || revealed.current === savedActivity) return
    revealed.current = savedActivity
    const row = rowRefs.current.get(savedRowId)
    const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
    row?.scrollIntoView?.({ block: "center", behavior: reducedMotion ? "auto" : "smooth" })
    row?.querySelector<HTMLElement>("[data-row-edit]")?.focus({ preventScroll: true })
    setHighlightId(savedRowId)
  }, [savedActivity, savedRowId])
  React.useEffect(() => {
    if (!highlightId) return
    const timer = window.setTimeout(() => setHighlightId(null), 1500)
    return () => window.clearTimeout(timer)
  }, [highlightId])

  const capabilityName = (code: string) => capabilities?.find((capability) => capability.code === code)?.name ?? code
  const summaryOf = (activity: PdtpActivityRow) => describePdtpActivitySummary({
    responsible: activity.responsibleDisplay,
    when: describeRowWhen(activity, cellsByActivity.get(activity.id) ?? [], { startDate: effectivePeriodStart, endDate: effectivePeriodEnd }, connectors ?? []),
    goal: describePdtpGoal({
      indicatorMode: activity.indicatorMode,
      targetValue: activity.targetValue === null || activity.targetValue === undefined ? null : Number(activity.targetValue),
      subjectSource: activity.subjectSource,
      capabilityNames: Array.isArray(activity.subjectCapabilityCodes)
        ? activity.subjectCapabilityCodes.filter((code): code is string => typeof code === "string").map(capabilityName)
        : [],
    }),
  })
  const isModern = (activity: PdtpActivityRow) => activity.scheduleDefinition != null && (activity.scheduleDefinition as PdtpScheduleDefinition).kind !== "legacy_grid"
  function openConfigure(activity: PdtpActivityRow, focus?: "accreditation") {
    setConfigureFocus(focus)
    setModernEditing(activity)
  }
  // «Corregir» del Centro llega como `?corregir=<id>`: abre el formulario completo también en las
  // actividades anteriores, porque el diálogo histórico no tiene responsable ni cómo se comprueba.
  React.useEffect(() => {
    const id = new URLSearchParams(window.location.search).get("corregir")
    const activity = id ? activities.find((item) => item.id === id && item.status !== "retired") : undefined
    if (activity) setModernEditing(activity)
    // Sólo al llegar: un refresco de los datos no debe reabrir lo que la persona cerró.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  function closeConfigure() {
    setModernEditing(null)
    setConfigureFocus(undefined)
    const params = new URLSearchParams(window.location.search)
    if (!params.has("corregir")) return
    params.delete("corregir")
    const query = params.toString()
    router.replace(`${window.location.pathname}${query ? `?${query}` : ""}`, { scroll: false })
  }

  function modernInitialValue(activity: PdtpActivityRow): PdtpActivityCreatorInitialValue {
    const config = configByActivity.get(activity.id)
    const acceptedEvidenceKinds = Array.isArray(config?.acceptedEvidenceKinds)
      ? config.acceptedEvidenceKinds.filter((kind): kind is "file" | "photo" | "checklist" | "signature" | "generated_record" => typeof kind === "string")
      : []
    return {
      id: activity.id,
      n: activity.n,
      catalogActivityId: activity.catalogActivityId,
      activity: activity.activity,
      program: activity.program,
      title: adoptedTitles[activity.id] ?? null,
      catalogRevision: activity.catalogRevision,
      responsibleSlugs: Array.isArray(activity.responsibleSlugs) ? activity.responsibleSlugs.filter((value): value is string => typeof value === "string") : [],
      responsibleDisplay: activity.responsibleDisplay,
      audienceRoles: Array.isArray(activity.audienceRoles) ? activity.audienceRoles.filter((value): value is string => typeof value === "string") : [],
      scheduleMode: activity.scheduleMode as "scheduled" | "on_demand" | "triggered",
      recurrenceRule: activity.recurrenceRule as PdtpActivityCreatorInitialValue["recurrenceRule"],
      scheduleDefinition: activity.scheduleDefinition as PdtpActivityCreatorInitialValue["scheduleDefinition"],
      triggerType: activity.triggerType,
      triggerDescription: activity.triggerDescription,
      dueDays: activity.dueDays,
      dueHours: activity.dueHours,
      evidenceRequirement: activity.evidenceRequirement,
      notes: activity.notes,
      executionConfig: config ? {
        destinationConnectorKey: config.destinationConnectorKey,
        accreditationBindingId: config.accreditationBindingId,
        completionPolicy: config.completionPolicy as PdtpCompletionPolicy,
        evidenceRequired: config.evidenceRequired,
        acceptedEvidenceKinds,
        accreditationMode: config.accreditationMode as PdtpAccreditationMode | null,
        completionEventKey: config.completionEventKey,
      } : null,
      measurement: {
        indicatorMode: activity.indicatorMode,
        coverageCounting: activity.coverageCounting as PdtpCoverageCounting,
        targetValue: activity.targetValue,
        subjectSource: activity.subjectSource,
        subjectCapabilityCodes: activity.subjectCapabilityCodes,
      },
      reminderRules: (remindersByActivity.get(activity.id) ?? []).map((rule) => ({ offsetValue: rule.offsetValue, offsetUnit: rule.offsetUnit as "hour" | "day" })),
    }
  }

  return (
    <div className="space-y-3">
      {error && (
        <p className="rounded-[var(--radius)] border border-[var(--color-danger-line)] bg-[var(--color-danger-tint)] px-3 py-2 text-sm text-[var(--color-danger)]">
          {error}
        </p>
      )}
      {items.length > 0 && (
        <div className="flex flex-wrap items-end justify-between gap-3">
          <Field label="Buscar actividad" htmlFor="pdtp-activity-search" className="w-full sm:w-80">
            <Input
              id="pdtp-activity-search"
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="N°, nombre o responsable…"
              autoComplete="off"
            />
          </Field>
          {attentionCount > 0 && (
            <SegmentedControl
              ariaLabel="Filtrar actividades"
              variant="segmented"
              items={[
                { key: "all", label: `Todas (${items.length})`, active: !filterAttention, onClick: () => setOnlyAttention(false) },
                { key: "attention", label: `Requiere tu atención (${attentionCount})`, active: filterAttention, onClick: () => setOnlyAttention(true) },
              ]}
            />
          )}
        </div>
      )}
      <p role="status" className="sr-only">{isSearching ? countOf(visibleItems.length, "actividad encontrada", "actividades encontradas") : ""}</p>
      {items.length > 0 && (
        <div className="flex items-center justify-between gap-3 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-2)] px-3 py-2">
          <p className="text-xs text-[var(--color-text-muted)]">
            {countOf(selectedIds.length, "actividad seleccionada", "actividades seleccionadas")}
            {hiddenSelectedCount > 0 && ` (${hiddenSelectedCount} fuera de esta lista)`}
          </p>
          <Button type="button" size="sm" variant="secondary" disabled={selectedIds.length === 0} onClick={() => setBatchOpen(true)}>Editar selección</Button>
        </div>
      )}
      {items.length === 0 ? (
        <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)]">
          <EmptyState
            compact
            title="Este programa aún no tiene actividades"
            description="Agrega la primera: qué hay que hacer, quién responde y para cuándo."
            action={onAdd ? <Button type="button" size="sm" onClick={onAdd}><Plus size={14} aria-hidden />Agregar actividad</Button> : undefined}
          />
        </div>
      ) : visibleItems.length === 0 ? (
        <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)]">
          <EmptyState
            compact
            title={`Ninguna actividad coincide con «${search.trim()}»`}
            description={filterAttention ? "Estás viendo sólo las que requieren tu atención." : "Prueba con el N°, una palabra del nombre o quién responde."}
            action={<Button type="button" size="sm" variant="secondary" onClick={() => { setSearch(""); setOnlyAttention(false) }}>Ver todas</Button>}
          />
        </div>
      ) : (
        <div className="relative overflow-x-auto rounded-lg border border-[var(--color-border)]">
          <TableRoot framed={false}>
          <Table className="text-sm max-sm:block">
            <caption className="sr-only">Actividades del programa PDTP</caption>
            <TableHeader className="max-sm:hidden">
              <TableRow>
                <TableHead className="w-10"><span className="sr-only">Seleccionar</span></TableHead>
                <TableHead className="w-12">N°</TableHead><TableHead>Actividad</TableHead>
                {hasObjectives && <TableHead className="w-56">Objetivo</TableHead>}
                <TableHead className="w-40 text-right">Acciones</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody className="max-sm:block">
              {visibleItems.map((activity) => {
                const index = items.indexOf(activity)
                const linkRow = linkStateByActivity.get(activity.id)
                const attention = isAttention(activity)
                const attentionAction = linkRow?.nextAction ? ATTENTION_ACTION_LABEL[linkRow.nextAction] ?? "Revisar" : "Revisar"
                const catalog = activity.catalogActivityId ? catalogById.get(activity.catalogActivityId) : undefined
                const title = titleOf(activity)
                const hasNewRevision = Boolean(catalog && activity.catalogRevision && activity.catalogRevision < catalog.currentRevision)
                return (
                <TableRow
                  key={activity.id}
                  id={`actividad-${activity.n}`}
                  ref={(node) => { if (node) rowRefs.current.set(activity.id, node); else rowRefs.current.delete(activity.id) }}
                  data-highlight={highlightId === activity.id ? "" : undefined}
                  className={`scroll-mt-4 max-sm:flex max-sm:flex-wrap max-sm:items-start ${activity.status === "retired" ? "bg-[var(--color-surface-2)] opacity-70" : "bg-[var(--color-surface)]"}`}
                >
                  <TableCell className="max-sm:block max-sm:pr-1"><Checkbox labelHidden label={`Seleccionar actividad ${activity.n}`} disabled={activity.status === "retired"} checked={selectedIdSet.has(activity.id)} onChange={(event) => setSelectedIds((current) => event.target.checked ? [...current, activity.id] : current.filter((id) => id !== activity.id))} /></TableCell>
                  <TableCell className="font-mono text-xs text-[var(--color-text-subtle)] max-sm:block max-sm:px-1">{activity.n}</TableCell>
                  <TableCell className="max-sm:block max-sm:min-w-0 max-sm:flex-1 max-sm:pl-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-medium text-[var(--color-text)]">{title}</p>
                      {activity.status === "retired" && <MetaBadge meta={{ label: "Retirada", variant: "outline" }} />}
                      {hasNewRevision && activity.status !== "retired" && <MetaBadge meta={{ label: "Hay un texto nuevo en el catálogo", variant: "outline" }} />}
                    </div>
                    <p className="mt-0.5 text-xs text-[var(--color-text-muted)]">{summaryOf(activity)}</p>
                    {catalog && activity.activity !== title && <p className="mt-0.5 line-clamp-1 text-xs text-[var(--color-text-subtle)]" title={activity.activity}>{activity.activity}</p>}
                    {attention && linkRow && (
                      // Sólo se marca la fila que se sale de lo normal (TB2) y se dice qué hacer (TB3): el estado va con palabras y la acción al lado.
                      <div className="mt-1.5 flex flex-wrap items-center gap-2">
                        <PdtpLinkStateBadge state={linkRow.state} />
                        <span className="text-xs text-[var(--color-text-muted)]">{linkRow.reason}</span>
                        {linkRow.nextAction === "link" && isModern(activity) ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="secondary"
                            disabled={busyId !== null}
                            aria-label={`${attentionAction} la actividad ${activity.n}`}
                            onClick={() => openConfigure(activity, "accreditation")}
                          >
                            {attentionAction}
                          </Button>
                        ) : (
                          <Button asChild size="sm" variant="secondary">
                            <Link href={centerHref(programId, activity.id)} aria-label={`${attentionAction} la actividad ${activity.n} en el Centro de vinculaciones`}>{attentionAction}</Link>
                          </Button>
                        )}
                      </div>
                    )}
                    {activity.status === "retired" && activity.retiredReason && (
                      <p className="mt-1 text-xs text-[var(--color-text-subtle)]">
                        Desde {activity.retiredEffectiveFrom ? formatDate(activity.retiredEffectiveFrom) : "fecha no disponible"} · {activity.retiredReason}
                      </p>
                    )}
                  </TableCell>
                  {hasObjectives && (
                    // En el teléfono la fila lleva menos datos (TB6): el objetivo se cambia con «Editar selección».
                    <TableCell className="max-sm:hidden">
                      {/* Ancho fijo: el nombre largo del objetivo estiraba la columna y dejaba «Actividad» en 130 px. */}
                      <div className="w-56">
                        <Select
                          value={activity.objectiveId ?? "none"}
                          onValueChange={(value) => handleSetObjective(activity.id, value === "none" ? null : value)}
                          disabled={busyId !== null || activity.status === "retired"}
                        >
                          <SelectTrigger aria-label={`Objetivo de la actividad ${activity.n}`}><SelectValue /></SelectTrigger>
                          <SelectContent>
                            <SelectItem value="none">Sin objetivo</SelectItem>
                            {objectives.map((objective) => <SelectItem key={objective.id} value={objective.id}>{objective.code} · {objective.name}</SelectItem>)}
                          </SelectContent>
                        </Select>
                      </div>
                    </TableCell>
                  )}
                  <TableCell className="max-sm:block max-sm:w-full max-sm:pt-0">
                    {/* TB4: a la vista, «Editar» (y la acción de la señal, junto a la identidad); el resto en «⋯». */}
                    {activity.status !== "retired" && (
                      <div className="flex items-center justify-end gap-1">
                        <Button type="button" variant="ghost" size="sm" data-row-edit disabled={busyId !== null} aria-label={`Editar la actividad ${activity.n}`} onClick={() => {
                          if (isModern(activity)) openConfigure(activity)
                          else setEditing(activity)
                        }}>Editar</Button>
                        <RowActions
                          label={`la actividad ${activity.n}`}
                          actions={[
                            { label: "Subir", icon: <ArrowUp size={15} aria-hidden />, hidden: isSearching, disabled: busyId !== null || index === 0, onSelect: () => move(index, -1) },
                            { label: "Bajar", icon: <ArrowDown size={15} aria-hidden />, hidden: isSearching, disabled: busyId !== null || index === items.length - 1, onSelect: () => move(index, 1) },
                            { label: "Duplicar", icon: <Copy size={15} aria-hidden />, hidden: Boolean(activity.catalogActivityId), disabled: busyId !== null, onSelect: () => handleDuplicate(activity.id) },
                            { label: "Usar el texto nuevo", icon: <ArrowsClockwise size={15} aria-hidden />, hidden: !hasNewRevision, disabled: busyId !== null, onSelect: () => handleAdoptRevision(activity.id) },
                            { label: "Retirar", icon: <Trash size={15} aria-hidden />, tone: "danger", disabled: busyId !== null, onSelect: () => { setRetirementDate(defaultRetirementDate); setRetiring(activity) } },
                          ]}
                        />
                      </div>
                    )}
                  </TableCell>
                </TableRow>
                )
              })}
            </TableBody>
          </Table>
          </TableRoot>
        </div>
      )}

      <EditActivityDialog
        activity={editing}
        horizon={horizon}
        currentCells={editing ? cellsByActivity.get(editing.id) ?? [] : []}
        onClose={() => setEditing(null)}
        onSaved={() => router.refresh()}
      />
      <Dialog open={modernEditing !== null} onOpenChange={(open) => { if (!open) closeConfigure() }}>
        {/* Alto estable: «¿Cómo se acredita?» y «¿Cómo se mide?» alternan
            secciones según la opción elegida; sin esto la caja salta de alto. */}
        <DialogContent stableHeight className={`max-w-3xl ${CREATOR_DIALOG_CLASS}`} onInteractOutside={(event) => event.preventDefault()}>
          <DialogHeader>
            <DialogTitle>Editar actividad N°{modernEditing?.n}</DialogTitle>
            <DialogDescription>Lo que no toques se conserva, y lo ya registrado no cambia.</DialogDescription>
          </DialogHeader>
          {modernEditing && (
            <PdtpActivityCreator
              mode="edit"
              hideHeader
              programId={programId}
              responsibleCatalog={responsibleCatalog}
              catalogActivities={catalogActivities}
              programYear={programYear}
              programPeriodStart={periodStart}
              programPeriodEnd={periodEnd}
              connectors={connectors}
              programWorksites={programWorksites}
              canLinkAllWorksites={canLinkAllWorksites}
              canCreateCatalogActivity={canCreateCatalogActivity}
              capabilities={capabilities}
              populationHints={populationHints}
              initialActivity={modernInitialValue(modernEditing)}
              focusSection={configureFocus}
              onSaved={() => { closeConfigure(); onSaved?.() }}
              onCancel={closeConfigure}
            />
          )}
        </DialogContent>
      </Dialog>
      <BatchEditActivitiesDialog
        open={batchOpen}
        onOpenChange={setBatchOpen}
        programId={programId}
        activityIds={selectedIds}
        responsibleCatalog={responsibleCatalog}
        objectives={objectives}
        onSaved={() => { setSelectedIds([]); router.refresh() }}
      />

      <Dialog open={retiring !== null} onOpenChange={(open) => { if (!open) setRetiring(null) }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Retirar actividad N°{retiring?.n}</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-[var(--color-text-muted)]">
            El retiro detiene obligaciones futuras, pero conserva el número, la planificación histórica y todas las ejecuciones registradas.
          </p>
          <FieldGroup className="gap-3">
            <Field label="Fecha efectiva" htmlFor="retirement-date" required>
              <DatePicker
                id="retirement-date"
                value={retirementDate}
                onChange={setRetirementDate}
                min={effectivePeriodStart}
                max={effectivePeriodEnd}
                ariaLabel="Fecha efectiva"
              />
            </Field>
            <Field label="Motivo del retiro" htmlFor="retirement-reason" required helper="Escribe al menos 10 caracteres.">
              <Textarea id="retirement-reason" value={retirementReason} onChange={(event) => setRetirementReason(event.target.value)} minLength={10} maxLength={3000} required />
            </Field>
          </FieldGroup>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => setRetiring(null)} disabled={busyId !== null}>Cancelar</Button>
            <Button type="button" variant="destructive" onClick={() => retiring && handleRetire(retiring.id)} disabled={busyId !== null || retirementReason.trim().length < 10 || !retirementDate}>
              {busyId !== null ? "Retirando..." : "Retirar actividad"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

function BatchEditActivitiesDialog({ open, onOpenChange, programId, activityIds, responsibleCatalog, objectives, onSaved }: {
  open: boolean
  onOpenChange: (open: boolean) => void
  programId: string
  activityIds: string[]
  responsibleCatalog: Array<{ slug: string; displayName: string }>
  objectives: PdtpObjective[]
  onSaved: () => void
}) {
  const [responsible, setResponsible] = React.useState("keep")
  const [replaceEvidence, setReplaceEvidence] = React.useState(false)
  const [evidence, setEvidence] = React.useState("")
  const [objective, setObjective] = React.useState("keep")
  const [pending, setPending] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  async function save() {
    const targetResponsible = responsible === "keep" ? undefined : responsibleCatalog.find((item) => item.slug === responsible)
    // `undefined` = sin cambio, `null` = quitar objetivo, string = asignar.
    const objectiveChange: string | null | undefined = objective === "keep" ? undefined : objective === "none" ? null : objective
    if (!targetResponsible && !replaceEvidence && objectiveChange === undefined) {
      setError("Selecciona al menos un cambio para aplicar.")
      return
    }
    setPending(true)
    setError(null)
    try {
      // Un único envío atómico: `batchUpdatePdtpActivities` ya valida
      // pertenencia del objetivo, rechaza retiradas y escribe el UPDATE + su
      // entrada de changelog dentro de la misma transacción. Antes esto
      // disparaba N `setPdtpActivityObjectiveAction` (una por actividad
      // seleccionada) sin atomicidad: si una fallaba a mitad, las anteriores
      // ya habían escrito y la UI se quedaba sin refrescar.
      const result = await batchUpdatePdtpActivitiesAction({
        programId,
        activityIds,
        responsibleSlugs: targetResponsible ? [targetResponsible.slug] : undefined,
        responsibleDisplay: targetResponsible?.displayName,
        evidenceRequirement: replaceEvidence ? evidence : undefined,
        objectiveId: objectiveChange,
      })
      if (!result.ok) { setError(result.message ?? "No se pudo editar la selección."); return }
      // El diálogo sigue montado: sin esto el próximo lote abriría con estos
      // cambios ya elegidos y los aplicaría a otra selección.
      setResponsible("keep")
      setReplaceEvidence(false)
      setEvidence("")
      setObjective("keep")
      onOpenChange(false)
      onSaved()
    } finally {
      setPending(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader><DialogTitle>Editar {countOf(activityIds.length, "actividad", "actividades")}</DialogTitle></DialogHeader>
        <FieldGroup className="gap-4">
          <Field label="Cambiar responsable" htmlFor="batch-responsible">
            <Select value={responsible} onValueChange={setResponsible}>
              <SelectTrigger id="batch-responsible"><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value="keep">Sin cambio</SelectItem>{responsibleCatalog.map((item) => <SelectItem key={item.slug} value={item.slug}>{item.displayName}</SelectItem>)}</SelectContent>
            </Select>
          </Field>
          <Checkbox label="Reemplazar evidencia mínima" checked={replaceEvidence} onChange={(event) => setReplaceEvidence(event.target.checked)} />
          {replaceEvidence && <Textarea value={evidence} onChange={(event) => setEvidence(event.target.value)} maxLength={3000} placeholder="Evidencia mínima común para la selección" />}
          {objectives.length > 0 && (
            <Field label="Cambiar objetivo" htmlFor="batch-objective">
              <Select value={objective} onValueChange={setObjective}>
                <SelectTrigger id="batch-objective"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="keep">Sin cambio</SelectItem>
                  <SelectItem value="none">Quitar objetivo</SelectItem>
                  {objectives.map((item) => <SelectItem key={item.id} value={item.id}>{item.code} · {item.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </Field>
          )}
          <p className="text-xs text-[var(--color-text-muted)]">Solo se cambian los campos indicados. Calendario, vistas, checklist y ejecuciones permanecen asociados.</p>
          {error && <p role="alert" className="text-sm text-[var(--color-danger)]">{error}</p>}
        </FieldGroup>
        <DialogFooter>
          <Button type="button" variant="ghost" onClick={() => onOpenChange(false)} disabled={pending}>Cancelar</Button>
          <Button type="button" onClick={save} disabled={pending}>{pending ? "Aplicando..." : "Aplicar cambios"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function EditActivityDialog({ activity, horizon, currentCells, onClose, onSaved }: {
  activity: PdtpActivityRow | null
  horizon: PdtpScheduleHorizon
  currentCells: PdtpScheduleCell[]
  onClose: () => void
  onSaved: () => void
}) {
  const [activityText, setActivityText] = React.useState("")
  const [executionGuidance, setExecutionGuidance] = React.useState("")
  const [evidenceRequirement, setEvidenceRequirement] = React.useState("")
  const [notes, setNotes] = React.useState("")
  const [scheduleMode, setScheduleMode] = React.useState<"scheduled" | "on_demand" | "triggered">("scheduled")
  const [frequency, setFrequency] = React.useState<PdtpRecurrenceFrequency>("monthly")
  const [interval, setRecurrenceInterval] = React.useState(1)
  const [plannedQuantity, setPlannedQuantity] = React.useState(1)
  const [weekOfMonth, setWeekOfMonth] = React.useState(1)
  const [months, setMonths] = React.useState<number[]>([])
  const [replaceConfirmed, setReplaceConfirmed] = React.useState(false)
  /** El calendario sólo se reescribe si la persona lo tocó: corregir una nota no planifica nada. */
  const [scheduleTouched, setScheduleTouched] = React.useState(false)
  const [triggerDescription, setTriggerDescription] = React.useState("")
  const [dueDays, setDueDays] = React.useState(5)
  /** Texto del input: vacío = sin mínimo anual. */
  const [minAnnualExecutions, setMinAnnualExecutions] = React.useState("")
  const [pending, setPending] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)

  const [prevActivity, setPrevActivity] = React.useState(activity)
  if (activity !== prevActivity) {
    setPrevActivity(activity)
    if (activity) {
      setActivityText(activity.activity)
      setExecutionGuidance(activity.program)
      setEvidenceRequirement(activity.evidenceRequirement ?? "")
      setNotes(activity.notes ?? "")
      setScheduleMode((activity.scheduleMode ?? "scheduled") as "scheduled" | "on_demand" | "triggered")
      const rule = activity.recurrenceRule as PdtpRecurrenceRule | null
      setFrequency(rule?.frequency ?? "monthly")
      setRecurrenceInterval(rule?.interval ?? 1)
      setPlannedQuantity(rule?.plannedQuantity ?? 1)
      setWeekOfMonth(rule?.weekOfMonth ?? 1)
      // `months` se hidrata y se reenvía siempre: descartarlo hacía que una
      // actividad con frecuencia "meses seleccionados" fuera inguardable, y
      // por tanto ineditable incluso para corregir su texto.
      setMonths(rule?.months ?? [])
      setReplaceConfirmed(false)
      setScheduleTouched(false)
      setTriggerDescription(activity.triggerDescription ?? "")
      setDueDays(activity.dueDays ?? 5)
      setMinAnnualExecutions(activity.minAnnualExecutions != null ? String(activity.minAnnualExecutions) : "")
      setError(null)
    }
  }

  // Las actividades nuevas tienen una definición civil/ISO en
  // `scheduleDefinition`; este diálogo histórico sólo entiende la grilla de
  // cuatro semanas. No debe enviar una recurrencia legacy encima de esa
  // definición (en particular, tampoco `dueDays=5` sobre una actividad que
  // usa horas), porque dejaría dos fuentes de verdad o violaría el CHECK de
  // días/horas. La edición textual sigue disponible y la programación se
  // conserva intacta hasta que se abra el creador guiado correspondiente.
  const modernSchedule = Boolean(
    activity
    && activity.scheduleDefinition
    && (activity.scheduleDefinition as PdtpScheduleDefinition).kind !== "legacy_grid",
  )

  // El mínimo anual depende del modo que quedará guardado: el elegido en este
  // diálogo o, si la programación es nueva y este editor no la toca, el vigente.
  const effectiveScheduleMode = modernSchedule ? (activity?.scheduleMode ?? "scheduled") : scheduleMode
  const annualMinimumAllowed = pdtpAnnualMinimumAllowed(effectiveScheduleMode, activity?.indicatorMode)
  const parsedAnnualMinimum = minAnnualExecutions.trim() === "" ? null : Number(minAnnualExecutions)
  const annualMinimumInvalid = annualMinimumAllowed && parsedAnnualMinimum !== null
    && (!Number.isInteger(parsedAnnualMinimum) || parsedAnnualMinimum < 1)

  const nextRule: PdtpRecurrenceRule | null = scheduleMode === "scheduled"
    ? { frequency, interval, plannedQuantity, weekOfMonth, ...(frequency === "custom" ? { months } : {}) }
    : null

  // Sin frecuencia guardada no hay «Mensual» que mostrar: se dice lo que tiene hoy.
  const keepsCurrentPlan = activity !== null && !scheduleTouched
    && (activity.scheduleMode ?? "scheduled") === "scheduled" && !activity.recurrenceRule
  const plannedWeeks = currentCells.filter((cell) => cell.plannedQuantity > 0).length
  const currentPlanLabel = plannedWeeks > 0 ? "Semanas marcadas a mano" : "Sin semanas todavía"
  const offersCurrentPlan = activity !== null
    && (activity.scheduleMode ?? "scheduled") === "scheduled" && !activity.recurrenceRule
  // La importada sin programación llega «por confirmar» y así no se puede enviar
  // a revisión. Lo que muestra el diálogo se confirma al guardar, y se dice:
  // si ya estaba bien no hay ningún cambio que hacer para dejarla lista.
  const awaitsConfirmation = !modernSchedule && !scheduleTouched
    && activity?.scheduleClassificationStatus === "needs_review"
  const changeSchedule = <T,>(set: (value: T) => void) => (value: T) => {
    setScheduleTouched(true)
    set(value)
  }

  // Qué pasaría con la planificación vigente si se guarda esto. Se calcula con
  // los mismos helpers que usa el servidor, así que el aviso y la puerta de
  // confirmación del servicio no pueden discrepar.
  const currentSource = activity
    ? derivePdtpScheduleSource({
        cells: currentCells,
        scheduleMode: (activity.scheduleMode ?? "scheduled") as "scheduled" | "on_demand" | "triggered",
        recurrenceRule: activity.recurrenceRule as PdtpRecurrenceRule | null,
        horizon,
      })
    : "none"
  const nextCells = scheduleMode === "scheduled" && nextRule
    ? projectRecurrenceToLegacySchedule(nextRule, horizon)
    : []
  const scheduleDiff = diffScheduleCells(currentCells, nextCells)
  // Solo se reescribe el calendario si el modo o la regla cambian de verdad
  // (mismo criterio que resolveScheduleWrite en el servicio). Sin esta guarda,
  // abrir el diálogo para corregir un texto ya avisaría y bloquearía Guardar en
  // toda actividad con matriz manual.
  const scheduleWouldBeRewritten = activity !== null && scheduleTouched
    && (scheduleMode !== (activity.scheduleMode ?? "scheduled")
      || !recurrenceRulesEqual(nextRule, activity.recurrenceRule as PdtpRecurrenceRule | null))
  const wouldReplaceManualSchedule = scheduleWouldBeRewritten
    && currentSource === "manual"
    && (scheduleDiff.removedCells.length > 0 || scheduleDiff.changedCells.some((cell) => cell.to < cell.from))

  async function handleSave() {
    if (!activity) return
    setPending(true)
    setError(null)
    try {
      const result = await updatePdtpActivityAction({
        activityId: activity.id,
        activity: activityText,
        program: executionGuidance,
        evidenceRequirement: evidenceRequirement.trim() || null,
        notes,
        // Fuera del modo que lo admite no se envía: el servicio lo limpia solo.
        ...(annualMinimumAllowed ? { minAnnualExecutions: parsedAnnualMinimum } : {}),
        ...(modernSchedule || !(scheduleTouched || awaitsConfirmation) ? {} : {
          scheduleMode,
          scheduleClassificationStatus: "confirmed" as const,
          // Confirmar no planifica: sin tocar el calendario, la frecuencia y las semanas quedan como están.
          ...(awaitsConfirmation ? {} : { recurrenceRule: nextRule }),
          triggerDescription: scheduleMode === "triggered" ? triggerDescription : null,
          dueDays: scheduleMode === "scheduled" ? null : dueDays,
          ...(replaceConfirmed ? { scheduleReplaceConfirmed: true } : {}),
        }),
      })
      if (!result.ok) {
        setError(result.message ?? "Error al guardar.")
      } else {
        onSaved()
        onClose()
      }
    } finally {
      setPending(false)
    }
  }

  return (
    <Dialog open={activity !== null} onOpenChange={(open) => { if (!open) onClose() }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Editar actividad N°{activity?.n}</DialogTitle>
        </DialogHeader>
        <FieldGroup className="gap-3">
          <Field label="Actividad preventiva" htmlFor="edit-activity">
            <Textarea id="edit-activity" value={activityText} onChange={(e) => setActivityText(e.target.value)} rows={4} maxLength={4000} />
          </Field>
          <Field label="Guía de ejecución" htmlFor="edit-execution-guidance">
            <Textarea id="edit-execution-guidance" value={executionGuidance} onChange={(e) => setExecutionGuidance(e.target.value)} rows={3} maxLength={2000} />
          </Field>
          <Field
            label="Evidencia mínima esperada"
            htmlFor="edit-evidence-requirement"
            helper="Define qué debe quedar respaldado. El archivo u observación se agrega después, al registrar la ejecución."
          >
            <Textarea id="edit-evidence-requirement" value={evidenceRequirement} onChange={(e) => setEvidenceRequirement(e.target.value)} rows={2} maxLength={3000} />
          </Field>
          {modernSchedule ? (
            <Callout tone="info" className="text-xs">
              Esta actividad usa la programación nueva (fecha, recurrencia o evento) y conserva su configuración,
              instrumento, evidencia y recordatorios. El editor histórico no la reemplaza por la grilla de cuatro semanas.
            </Callout>
          ) : (<>
          <Field
            label="Cuándo se realiza"
            htmlFor="edit-schedule-mode"
            helper={awaitsConfirmation
              ? "Falta confirmarlo. Si es correcto, guarda; si no, cámbialo."
              : keepsCurrentPlan
              ? plannedWeeks > 0
                ? `${countOf(plannedWeeks, "semana marcada", "semanas marcadas")}. Se conservan si no cambias esto.`
                : "Queda así si no cambias esto."
              : undefined}
          >
            <Select
              value={keepsCurrentPlan ? "keep" : scheduleMode}
              onValueChange={(value) => {
                setScheduleTouched(value !== "keep")
                setScheduleMode(value === "keep" ? "scheduled" : value as typeof scheduleMode)
              }}
            >
              <SelectTrigger id="edit-schedule-mode"><SelectValue /></SelectTrigger>
              <SelectContent>
                {offersCurrentPlan && <SelectItem value="keep">{currentPlanLabel}</SelectItem>}
                <SelectItem value="scheduled">Con frecuencia</SelectItem>
                <SelectItem value="on_demand">Cuando se necesite</SelectItem>
                <SelectItem value="triggered">Cuando ocurra un evento</SelectItem>
              </SelectContent>
            </Select>
          </Field>
          {keepsCurrentPlan ? null : scheduleMode === "scheduled" ? (
            <div className="grid gap-3 sm:grid-cols-4">
              <Field label="Frecuencia" htmlFor="edit-frequency">
                <Select value={frequency} onValueChange={(value) => changeSchedule(setFrequency)(value as PdtpRecurrenceFrequency)}>
                  <SelectTrigger id="edit-frequency"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="weekly">Semanal</SelectItem>
                    <SelectItem value="monthly">Mensual</SelectItem>
                    <SelectItem value="quarterly">Trimestral</SelectItem>
                    <SelectItem value="semiannual">Semestral</SelectItem>
                    <SelectItem value="annual">Anual</SelectItem>
                    <SelectItem value="custom">Meses seleccionados</SelectItem>
                  </SelectContent>
                </Select>
              </Field>
              <Field label="Cada" htmlFor="edit-interval"><Input id="edit-interval" type="number" min={1} max={52} value={interval} onChange={(event) => changeSchedule(setRecurrenceInterval)(Number(event.target.value))} /></Field>
              <Field label="Cantidad" htmlFor="edit-planned-quantity"><Input id="edit-planned-quantity" type="number" min={0.01} step={0.25} value={plannedQuantity} onChange={(event) => changeSchedule(setPlannedQuantity)(Number(event.target.value))} /></Field>
              <Field label="Semana" htmlFor="edit-week"><Input id="edit-week" type="number" min={1} max={4} value={weekOfMonth} onChange={(event) => changeSchedule(setWeekOfMonth)(Number(event.target.value))} /></Field>
            </div>
          ) : null}
          {!keepsCurrentPlan && scheduleMode === "scheduled" && frequency === "custom" ? (
            <fieldset className="rounded-[var(--radius)] border border-[var(--color-border)] p-3">
              <legend className="px-1 text-xs font-medium text-[var(--color-text-muted)]">Meses en que se realiza</legend>
              <div className="flex flex-wrap gap-x-4 gap-y-2">
                {MONTH_LABELS.map((label, index) => {
                  const month = index + 1
                  return (
                    <Checkbox
                      key={month}
                      label={label}
                      checked={months.includes(month)}
                      onChange={(event) => changeSchedule(setMonths)(
                        event.target.checked ? [...months, month].sort((a, b) => a - b) : months.filter((m) => m !== month),
                      )}
                    />
                  )
                })}
              </div>
            </fieldset>
          ) : null}
          {scheduleMode === "triggered" ? (
            <div className="grid gap-3 sm:grid-cols-[1fr_8rem]">
              <Field label="Evento disparador" htmlFor="edit-trigger" required><Input id="edit-trigger" value={triggerDescription} onChange={(event) => changeSchedule(setTriggerDescription)(event.target.value)} required /></Field>
              <Field label="Plazo (días)" htmlFor="edit-trigger-days"><Input id="edit-trigger-days" type="number" min={0} max={3650} value={dueDays} onChange={(event) => changeSchedule(setDueDays)(Number(event.target.value))} /></Field>
            </div>
          ) : scheduleMode === "on_demand" ? (
            <Field label="Plazo objetivo cuando haya un caso" htmlFor="edit-demand-days"><Input id="edit-demand-days" type="number" min={0} max={3650} value={dueDays} onChange={(event) => changeSchedule(setDueDays)(Number(event.target.value))} /></Field>
          ) : null}
          {activity && !keepsCurrentPlan && <RecurrenceImpactPreview
            activity={activity}
            horizon={horizon}
            nextMode={scheduleMode}
            nextRule={scheduleTouched ? nextRule : activity.recurrenceRule as PdtpRecurrenceRule | null}
          />}
          {wouldReplaceManualSchedule && (
            <Callout tone="warning" className="text-xs">
              <p>
                Esta actividad tiene {countOf(currentCells.length, "semana planificada que no viene", "semanas planificadas que no vienen")} de esta frecuencia.
                Guardar las reemplaza: {countOf(scheduleDiff.removedCells.length, "semana", "semanas")} {scheduleDiff.removedCells.length === 1 ? "se elimina" : "se eliminan"} y la cantidad planificada
                pasa de {scheduleDiff.currentPlannedTotal} a {scheduleDiff.nextPlannedTotal}.
              </p>
              <div className="mt-2">
                <Checkbox
                  label="Entiendo que se reemplazará la planificación ajustada manualmente"
                  checked={replaceConfirmed}
                  onChange={(event) => setReplaceConfirmed(event.target.checked)}
                />
              </div>
            </Callout>
          )}
          </>)}
          {annualMinimumAllowed && (
            <Field
              label="Mínimo de ejecuciones al año"
              htmlFor="edit-min-annual"
              helper="Cuando corresponda, pero al menos esta cantidad por faena en el año. Si no hubo casos suficientes, lo que falte se exige al cierre (diciembre). Déjalo vacío para no exigir un mínimo."
              error={annualMinimumInvalid ? "Ingresa un número entero mayor o igual a 1." : undefined}
            >
              <Input
                id="edit-min-annual"
                type="number"
                min={1}
                max={1000}
                step={1}
                inputMode="numeric"
                value={minAnnualExecutions}
                onChange={(event) => setMinAnnualExecutions(event.target.value)}
                aria-invalid={annualMinimumInvalid || undefined}
              />
            </Field>
          )}
          <Field label="Notas" htmlFor="edit-notes">
            <Textarea id="edit-notes" value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} />
          </Field>
          {error && (
            <p className="rounded-[var(--radius)] border border-[var(--color-danger-line)] bg-[var(--color-danger-tint)] px-3 py-2 text-sm text-[var(--color-danger)]">
              {error}
            </p>
          )}
        </FieldGroup>
        <DialogFooter>
          <Button type="button" variant="ghost" size="sm" onClick={onClose} disabled={pending}>Cancelar</Button>
          <Button
            type="button"
            size="sm"
            onClick={handleSave}
            disabled={pending || annualMinimumInvalid || (wouldReplaceManualSchedule && !replaceConfirmed)}
          >
            {pending ? "Guardando..." : "Guardar"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function RecurrenceImpactPreview({
  activity,
  horizon,
  nextMode,
  nextRule,
}: {
  activity: PdtpActivityRow
  horizon: PdtpScheduleHorizon
  nextMode: "scheduled" | "on_demand" | "triggered"
  nextRule: PdtpRecurrenceRule | null
}) {
  const currentRule = activity.recurrenceRule as PdtpRecurrenceRule | null
  // Con `horizon`: sin él el conteo se calculaba sobre 12 meses y no coincidía
  // con lo que se guarda en un programa de período parcial.
  const { currentCount, nextCount, changed } = describePdtpRecurrenceImpact(
    (activity.scheduleMode ?? "scheduled") as "scheduled" | "on_demand" | "triggered",
    currentRule,
    nextMode,
    nextRule,
    horizon,
  )
  return (
    <Callout tone="info" className="text-xs">
      {changed
        ? `Impacto antes de guardar: pasará de ${currentCount} a ${countOf(nextCount, "obligación calendarizada", "obligaciones calendarizadas")}; las ejecuciones existentes no se modifican.`
        : `${countOf(nextCount, "obligación calendarizada", "obligaciones calendarizadas")}; no hay cambio de recurrencia pendiente.`}
    </Callout>
  )
}
