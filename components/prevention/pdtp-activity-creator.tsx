"use client"

import { cardSurface } from "@/components/ui/card"
import * as React from "react"
import { useRouter } from "next/navigation"
import { Button } from "@/components/ui/button"
import { Callout } from "@/components/ui/callout"
import { Field, FieldGroup } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import { cn, codeYear, pluralize } from "@/lib/utils"
import { useOperation, type OperationResult } from "@/lib/hooks/use-operation"
import { toast } from "@/lib/toast"
import type { PdtpRecurrenceRule } from "@/lib/services/pdtp/recurrence"
import { expandPdtpScheduleDefinition, type PdtpScheduleDefinition } from "@/lib/services/pdtp/schedule-definition"
import { listCreatorConnectors } from "@/lib/prevention/pdtp/creator-connectors"
import { CREATOR_ERRORS, CREATOR_QUESTIONS, CREATOR_SOURCE_LABELS, proofLabel } from "@/lib/prevention/pdtp/creator-copy"
import { peopleGoalNotice, scheduleChoiceOf, scheduleChoicePatch, scheduleForPeopleGoal, type ScheduleChoice } from "@/lib/prevention/pdtp/schedule-choice"
import { describePdtpActivitySummary, describePdtpGoal, describePdtpWhen } from "@/lib/prevention/pdtp/activity-summary"
import type { PdtpInstrumentSummary } from "@/lib/services/pdtp/instrument-links-contract"
import {
  accreditationChanged,
  accreditationChoiceOptions,
  buildAccreditationInput,
  buildMeasurementInput,
  choiceToMode,
  describeAccreditationChanges,
  describeAccreditationPreview,
  eventKeyFromCompletionKey,
  instrumentNoun,
  knownPopulation,
  measurementChanged,
  measurementDraftFromSaved,
  parseTargetPercent,
  reconcileAccreditationForConnector,
  reconcileMeasurementForSchedule,
  validateAccreditationDraft,
  validateMeasurementDraft,
  type AccreditationErrors,
  type AccreditationInputDraft,
  type AccreditationSnapshot,
  type MeasurementErrors,
  type MeasurementDraft,
  type PdtpAccreditationChoice,
  type PopulationHints,
} from "@/lib/prevention/pdtp/accreditation-preview"
import { savePdtpProgramActivityAction, updatePdtpActivityAction } from "@/app/(app)/prevencion/pdtp/actions"
import { PdtpActivityPicker, type PdtpActivityPickerOption } from "@/components/prevention/pdtp-activity-picker"
import { AccreditationDetails, AccreditationSection } from "@/components/prevention/pdtp-activity-creator/accreditation-section"
import { MeasurementDetails, MeasurementSection } from "@/components/prevention/pdtp-activity-creator/measurement-section"
import { MoreOptionsSection, summarizeMoreOptions, type MoreOptionsErrors, type MoreOptionsValue } from "@/components/prevention/pdtp-activity-creator/more-options-section"
import { focusFirstInvalid } from "@/components/prevention/pdtp-activity-creator/focus"
import { ScheduleDetails, ScheduleSection } from "@/components/prevention/pdtp-activity-creator/schedule-section"
import { QuestionBlock } from "@/components/prevention/pdtp-activity-creator/question-block"
import {
  EMPTY_DRAFT,
  compatibilityFrequency,
  draftFromInitial,
  isBlankDraft,
  sanitizeStoredDraft,
  savedMeasurementOf,
  type Draft,
  type PdtpActivityCreatorInitialValue,
} from "@/components/prevention/pdtp-activity-creator/draft"
import { ActivityPreview, ActivitySummary } from "@/components/prevention/pdtp-activity-creator/preview-section"
import type {
  CreatorCapabilityOption,
  CreatorConnectorOption,
  CreatorWorksiteOption,
  ReminderDraft,
  SavedActivity,
  ScheduleErrors,
  ScheduleFields,
} from "@/components/prevention/pdtp-activity-creator/types"

export type { CreatorCapabilityOption, CreatorConnectorOption, CreatorWorksiteOption, SavedActivity } from "@/components/prevention/pdtp-activity-creator/types"
export type { PopulationHints } from "@/lib/prevention/pdtp/accreditation-preview"
export type { PdtpActivityCreatorInitialValue } from "@/components/prevention/pdtp-activity-creator/draft"

type ResponsibleOption = { slug: string; displayName: string }

export type PdtpActivityCreatorMode = "annual_add" | "admin_create_and_add" | "edit"

export type PdtpActivityCreatorProgramOption = {
  id: string
  title: string
  year: number
  version?: number
  periodStart?: string | null
  periodEnd?: string | null
}

const DEFAULT_CONNECTORS: CreatorConnectorOption[] = listCreatorConnectors()

export type PdtpActivityCreatorProps = {
  mode: PdtpActivityCreatorMode
  programId?: string
  programs?: PdtpActivityCreatorProgramOption[]
  responsibleCatalog: ResponsibleOption[]
  catalogActivities: Array<PdtpActivityPickerOption & { executionGuidance: string; currentRevision: number }>
  generalViewCode?: string
  programYear?: number
  programPeriodStart?: string | null
  programPeriodEnd?: string | null
  connectors?: CreatorConnectorOption[]
  /** Faenas del programa donde se puede vincular. Sin ellas no se ofrece «Vincular ahora». */
  programWorksites?: CreatorWorksiteOption[]
  /** `true` si la persona puede vincular «Todas las faenas» (alcance global). */
  canLinkAllWorksites?: boolean
  /** Capacidades activas para armar el grupo de personas de una cobertura. */
  capabilities?: CreatorCapabilityOption[]
  /** Padrones conocidos por faena; sin ellos la vista previa no muestra cifras. */
  populationHints?: PopulationHints
  initialCatalogActivityId?: string
  initialActivity?: PdtpActivityCreatorInitialValue
  canCreateCatalogActivity?: boolean
  /** Al editar: lleva la vista a «¿Cómo se acredita?» al abrir (desde «Vincular» de la tabla). */
  focusSection?: "accreditation"
  /** Recibe con qué nombre avisar y qué fila destacar; con él, el aviso es un toast (la vista se cierra). */
  onSaved?: (saved: SavedActivity) => void
  onCancel?: () => void
  /** No pinta el título ni la descripción del formulario: el diálogo que lo contiene ya los tiene. */
  hideHeader?: boolean
  /**
   * Ruta a la que vuelve quien sale a crear el curso o la plantilla que falta.
   * Sin ella se usa la URL actual del navegador.
   */
  returnTo?: string
}

const NO_WORKSITES: CreatorWorksiteOption[] = []
const NO_CAPABILITIES: CreatorCapabilityOption[] = []

/** Campos del servidor que el formulario pinta junto a su control; el resto se lista en el aviso. */
const MAPPED_FIELD_ERRORS = new Set([
  "code", "title", "description", "executionGuidance",
  "initialLink", "completionEventKey",
  "subjectSource", "subjectCapabilityCodes", "targetValue",
  "completionPolicy", "acceptedKinds", "evidenceRequirement", "audienceRoles", "notes",
  "date", "startDate", "endDate", "every", "interval", "dayOfMonth", "plannedQuantity", "dueValue", "dueDays", "dueHours", "offsetValue",
])

/** Poblaciones que se cuentan por los casos que ocurren: se miden aunque no haya fechas (`subject-registry.ts`). */
const FLOW_SUBJECT_SOURCE = "trabajadores_nuevos"

const MEASUREMENT_CHANGED_NOTICE = "Quitamos «Llegar a un % de personas»: sin fechas en el calendario, una meta de personas no se mide. Quedó «Cerrar cada caso a tiempo»."

const ACTIVITY_ERROR_MIN = {
  title: "El título debe tener al menos 3 caracteres.",
  description: "Describe en qué consiste (al menos 3 caracteres).",
  guidance: "Escribe la guía de ejecución.",
}

/** El error de una pregunta cuyo control no va en un `Field` (lo rotula el encabezado de la pregunta). */
function QuestionError({ id, message }: { id: string; message?: string }) {
  if (!message) return null
  return <p id={id} data-field-error="" role="alert" className="mt-1.5 text-xs text-[var(--color-danger)]">{message}</p>
}

/** El calendario que se guardaría con lo contestado hasta ahora. */
function scheduleDefinitionOf(draft: Draft): PdtpScheduleDefinition {
  if (draft.scheduleMode === "scheduled") {
    return draft.scheduleKind === "one_time"
      ? { version: 1, kind: "one_time", date: draft.oneTimeDate }
      : {
          version: 1,
          kind: "recurring",
          startDate: draft.startDate,
          endDate: draft.endDate,
          every: draft.recurrenceEvery,
          unit: draft.recurrenceUnit,
          ...(draft.recurrenceUnit === "week" ? { weekdays: draft.weekdays } : {}),
          ...(draft.recurrenceUnit === "month" || draft.recurrenceUnit === "year" ? { dayOfMonth: draft.dayOfMonth } : {}),
          plannedQuantity: draft.plannedQuantity,
        }
  }
  const dueValue = draft.dueUnit === "day" ? draft.dueDays : draft.dueHours
  return draft.scheduleMode === "triggered"
    ? { version: 1, kind: "event", triggerConnectorKey: draft.triggerConnectorKey, triggerEventKey: draft.triggerEventKey, dueValue, dueUnit: draft.dueUnit }
    : { version: 1, kind: "on_demand", dueValue, dueUnit: draft.dueUnit }
}

const eventLabelFor = (connectors: CreatorConnectorOption[], draft: Draft) => connectors.find((connector) => connector.key === draft.triggerConnectorKey)
  ?.supportedEvents.find((item) => item.key === draft.triggerEventKey)?.label ?? null

/** Lo que «¿Para cuándo?» guardaría: si no cambia, al editar no se reenvía. */
function calendarKey(connectors: CreatorConnectorOption[], draft: Draft): string {
  return JSON.stringify([
    draft.scheduleMode,
    scheduleDefinitionOf(draft),
    draft.scheduleMode === "triggered" ? draft.triggerDescription.trim() || eventLabelFor(connectors, draft) : null,
  ])
}

/** La configuración del destino, ajustada a lo que ese submódulo admite. */
function executionConfigOf(connectors: CreatorConnectorOption[], draft: Draft) {
  const connector = connectors.find((item) => item.key === draft.destinationConnectorKey)
  if (!connector) return null
  return {
    destinationConnectorKey: connector.key,
    completionPolicy: connector.supportedCompletionPolicies.includes(draft.completionPolicy)
      ? draft.completionPolicy
      : connector.supportedCompletionPolicies[0] ?? "manual_confirmed",
    evidencePolicy: {
      required: draft.evidenceRequired,
      acceptedKinds: draft.acceptedEvidenceKinds.filter((kind) => connector.supportedEvidenceKinds.includes(kind)),
    },
    // El vínculo histórico ya no se elige aquí; se reenvía tal cual para no borrarlo al configurar.
    accreditationBindingId: draft.legacyBindingId || null,
  }
}

/** Los recordatorios tal como se guardan: sin lo que sólo existe mientras se escribe. */
function savedReminders(rules: ReminderDraft[]) {
  return rules.map((rule) => {
    const saved = { ...rule }
    delete saved.pending
    return saved
  })
}

export function PdtpActivityCreator({
  mode,
  programId,
  programs = [],
  responsibleCatalog,
  catalogActivities,
  generalViewCode = "pdtp_general",
  programYear,
  programPeriodStart,
  programPeriodEnd,
  connectors = DEFAULT_CONNECTORS,
  programWorksites = NO_WORKSITES,
  canLinkAllWorksites = true,
  capabilities = NO_CAPABILITIES,
  populationHints,
  initialCatalogActivityId,
  initialActivity,
  canCreateCatalogActivity = false,
  focusSection,
  onSaved,
  onCancel,
  hideHeader = false,
  returnTo: returnToProp,
}: PdtpActivityCreatorProps) {
  const router = useRouter()
  const op = useOperation()
  const editing = mode === "edit"
  const [selectedProgramId, setSelectedProgramId] = React.useState(programId ?? programs[0]?.id ?? "")
  const selectedProgram = programs.find((program) => program.id === selectedProgramId)
  const effectiveProgramId = programId ?? selectedProgramId
  const storageKey = `pdtp-builder:${effectiveProgramId || "sin-programa"}:activity-draft:${mode}`
  const defaultYear = programYear ?? selectedProgram?.year ?? (programPeriodStart ? Number(programPeriodStart.slice(0, 4)) : codeYear())
  const defaultStartDate = programPeriodStart ?? selectedProgram?.periodStart ?? `${defaultYear}-01-01`
  const defaultEndDate = programPeriodEnd ?? selectedProgram?.periodEnd ?? `${defaultYear}-12-31`
  // Una identidad de catálogo nueva se crea con los permisos actuales
  // (`admin:pdtp_catalog`, que el servidor vuelve a exigir): desde Administración
  // o al planificar en el editor del programa, escribiendo la actividad libre.
  const allowNewCatalogActivity = (mode === "admin_create_and_add" || mode === "annual_add") && canCreateCatalogActivity
  // En Administración se parte escribiendo una actividad nueva; al planificar
  // el programa, reutilizando el catálogo (se puede cambiar a «Escribir una nueva»).
  const initialSourceKind: Draft["sourceKind"] = mode === "admin_create_and_add" && allowNewCatalogActivity ? "new" : "catalog"
  const [draft, setDraft] = React.useState<Draft>(() => ({
    ...draftFromInitial(initialActivity, {
      startDate: defaultStartDate,
      endDate: defaultEndDate,
      sourceKind: initialSourceKind,
    }),
    catalogActivityId: initialActivity?.catalogActivityId ?? initialCatalogActivityId ?? "",
    // Al editar, el título es el de la revisión adoptada; la descripción y la guía, los propios de la actividad anual.
    ...(initialActivity ? { title: initialActivity.title ?? catalogActivities.find((activity) => activity.id === initialActivity.catalogActivityId)?.title ?? "" } : {}),
  }))
  /** El formulario recién abierto: con esto y nada más, no hay borrador que guardar ni que recuperar. */
  const blankDefaults = React.useMemo(
    () => ({ startDate: defaultStartDate, endDate: defaultEndDate, catalogActivityId: initialCatalogActivityId ?? "" }),
    [defaultStartDate, defaultEndDate, initialCatalogActivityId],
  )
  /** Lo que el formulario cambió en «¿Qué se exige?» porque el calendario ya no lo permite. */
  const [measurementNotice, setMeasurementNotice] = React.useState<string | null>(null)
  // Una meta de personas ya guardada no se cambia sola aunque el calendario no la mida.
  const keepCoverage = initialActivity?.measurement?.indicatorMode === "coverage"
  const idBase = React.useId()
  const [hydrated, setHydrated] = React.useState(editing)
  // Se abrió con lo que la persona había dejado a medias: se le dice y puede descartarlo.
  const [recovered, setRecovered] = React.useState(false)
  const [attempted, setAttempted] = React.useState(false)
  // Los errores del servidor describen lo que se envió: en cuanto la persona edita, dejan de valer y se retiran.
  const [serverErrorsStale, setServerErrorsStale] = React.useState(false)
  // Cada vez que sube, el foco va al primer control con error (ver `focus.ts`).
  const [focusRequest, setFocusRequest] = React.useState(0)
  const formRef = React.useRef<HTMLFormElement>(null)
  const [accreditationNotices, setAccreditationNotices] = React.useState<string[]>([])
  // Adonde vuelve quien crea el instrumento en otro submódulo: sólo se conoce en el navegador.
  const [browserReturnTo, setBrowserReturnTo] = React.useState<string | null>(null)
  const returnTo = returnToProp ?? browserReturnTo
  const accreditationRef = React.useRef<HTMLElement>(null)

  React.useEffect(() => {
    setBrowserReturnTo(`${window.location.pathname}${window.location.search}`)
  }, [])

  React.useEffect(() => {
    if (focusSection === "accreditation") accreditationRef.current?.scrollIntoView?.({ block: "start" })
  }, [focusSection])

  React.useEffect(() => {
    if (focusRequest > 0) focusFirstInvalid(formRef.current)
  }, [focusRequest])

  React.useEffect(() => {
    if (editing) return
    try {
      const saved = window.localStorage.getItem(storageKey)
      if (saved) {
        const parsed = sanitizeStoredDraft(JSON.parse(saved) as Partial<Draft>)
        if (!parsed) {
          setHydrated(true)
          return
        }
        const legacyOffset = (parsed as Partial<Draft> & { reminderOffset?: unknown }).reminderOffset
        const storedRules = Array.isArray(parsed.reminderRules)
          ? parsed.reminderRules.filter((rule): rule is ReminderDraft => Boolean(rule && typeof rule === "object"
            && typeof (rule as ReminderDraft).offsetValue === "number"
            && ((rule as ReminderDraft).offsetUnit === "hour" || (rule as ReminderDraft).offsetUnit === "day")))
          : typeof legacyOffset === "number" && Number.isFinite(legacyOffset)
            ? [{ offsetValue: legacyOffset, offsetUnit: "day" as const }]
            : EMPTY_DRAFT.reminderRules
        const scheduleMode = parsed.scheduleMode ?? EMPTY_DRAFT.scheduleMode
        const measurement = reconcileMeasurementForSchedule(parsed.measurement ?? EMPTY_DRAFT.measurement, scheduleMode)
        if (parsed.measurement?.mode === "coverage" && measurement.mode !== "coverage") setMeasurementNotice(MEASUREMENT_CHANGED_NOTICE)
        const restored: Draft = {
          ...EMPTY_DRAFT,
          ...parsed,
          reminderRules: storedRules,
          measurement,
          catalogActivityId: initialCatalogActivityId || parsed.catalogActivityId || "",
          // Quien abre el formulario desde una actividad del catálogo parte de ella, aunque el borrador fuera de una nueva.
          ...(initialCatalogActivityId ? { sourceKind: "catalog" as const } : {}),
          startDate: parsed.startDate || defaultStartDate,
          endDate: parsed.endDate || defaultEndDate,
        }
        setRecovered(!isBlankDraft(restored, blankDefaults))
        setDraft(restored)
      }
    } catch {
      // Un borrador local corrupto o storage deshabilitado no bloquea el formulario.
    }
    setHydrated(true)
  }, [blankDefaults, defaultEndDate, defaultStartDate, initialCatalogActivityId, initialSourceKind, editing, storageKey])

  React.useEffect(() => {
    if (!hydrated || editing) return
    try {
      if (isBlankDraft(draft, blankDefaults)) window.localStorage.removeItem(storageKey)
      else window.localStorage.setItem(storageKey, JSON.stringify(draft))
    } catch { /* almacenamiento opcional */ }
  }, [draft, hydrated, editing, storageKey, blankDefaults])

  /** «Empezar de cero»: descarta lo recuperado y vuelve al formulario en blanco. */
  function startOver() {
    setDraft({ ...EMPTY_DRAFT, sourceKind: initialSourceKind, startDate: defaultStartDate, endDate: defaultEndDate })
    setRecovered(false)
    setAttempted(false)
    setAccreditationNotices([])
    setMeasurementNotice(null)
    edited()
  }

  function edited() {
    op.setMessage("")
    setServerErrorsStale(true)
  }

  function selectProgram(nextProgramId: string) {
    const nextProgram = programs.find((program) => program.id === nextProgramId)
    setSelectedProgramId(nextProgramId)
    if (!nextProgram) return
    setDraft((current) => ({
      ...current,
      startDate: nextProgram.periodStart ?? `${nextProgram.year}-01-01`,
      endDate: nextProgram.periodEnd ?? `${nextProgram.year}-12-31`,
      // La fecha que puso el formulario sigue al programa; la elegida por la persona se conserva sólo si cabe en él.
      oneTimeDate: !current.oneTimeDate ? ""
        : current.autoDeadline ? nextProgram.periodEnd ?? `${nextProgram.year}-12-31`
          : current.oneTimeDate >= (nextProgram.periodStart ?? `${nextProgram.year}-01-01`) && current.oneTimeDate <= (nextProgram.periodEnd ?? `${nextProgram.year}-12-31`)
            ? current.oneTimeDate
            : "",
    }))
    edited()
  }

  function patch<K extends keyof Draft>(key: K, value: Draft[K]) {
    setDraft((current) => ({ ...current, [key]: value }))
    edited()
  }

  /**
   * Al editar, una descripción o una guía que se completaron solas (iguales al
   * título) siguen a lo que se corrige arriba: si no, la falta corregida en el
   * título seguía escrita debajo. Lo que tiene texto propio no se toca.
   */
  function patchText(key: "title" | "description", value: string) {
    setDraft((current) => {
      const next = { ...current, [key]: value }
      if (!saved) return next
      if (key === "title" && saved.description === saved.title && current.description === current.title) next.description = value
      if (saved.executionGuidance === saved.description && current.executionGuidance === current.description) next.executionGuidance = next.description
      return next
    })
    edited()
  }

  /** Un cambio del calendario: la forma de medir que no le corresponda pasa a la propia del calendario. */
  function patchCalendar(change: Partial<Draft>) {
    if (change.scheduleMode) {
      const converts = draft.measurement.mode === "coverage" && change.scheduleMode !== "scheduled" && !keepCoverage
      setMeasurementNotice(converts ? MEASUREMENT_CHANGED_NOTICE : null)
    }
    setDraft((current) => {
      const next = { ...current, ...change, autoDeadline: false }
      // La descripción que venía del nombre de un evento deja de valer al elegir otro.
      if ((change.triggerConnectorKey || change.triggerEventKey)
        && connectors.some((connector) => connector.supportedEvents.some((item) => item.label === current.triggerDescription.trim()))) {
        next.triggerDescription = ""
      }
      return { ...next, measurement: reconcileMeasurementForSchedule(next.measurement, next.scheduleMode, keepCoverage) }
    })
    edited()
  }

  // Los campos del calendario son un subconjunto del borrador, con los mismos tipos.
  function patchSchedule<K extends keyof ScheduleFields>(key: K, value: ScheduleFields[K]) {
    patchCalendar({ [key]: value })
  }

  function chooseSchedule(choice: ScheduleChoice) {
    patchCalendar({
      ...scheduleChoicePatch(choice),
      // «Una fecha límite» propone el último día del programa.
      ...(choice === "deadline" && !draft.oneTimeDate ? { oneTimeDate: defaultEndDate } : {}),
    })
  }

  function patchMeasurement(change: Partial<MeasurementDraft>) {
    const becomesPeopleGoal = change.mode === "coverage" && draft.measurement.mode !== "coverage"
    // Con semanas marcadas el plazo ya existe: proponer una fecha las borraría al guardar.
    const goal = becomesPeopleGoal && !plannedInGrid ? scheduleForPeopleGoal(draft, defaultEndDate) : null
    setDraft((current) => {
      const next = { ...current, ...(goal?.patch ? { ...goal.patch, autoDeadline: true } : {}) }
      // Si la fecha la puso el formulario y la meta de personas se deja, «¿Para cuándo?» vuelve a quedar sin contestar.
      if (change.mode !== undefined && change.mode !== "coverage" && next.autoDeadline) {
        Object.assign(next, { autoDeadline: false, scheduleTouched: false, scheduleMode: "scheduled", scheduleKind: "recurring", oneTimeDate: "" })
      }
      return { ...next, measurement: { ...next.measurement, ...change } }
    })
    if (change.mode !== undefined) setMeasurementNotice(null)
    edited()
  }

  function patchMoreOptions<K extends keyof MoreOptionsValue>(key: K, value: MoreOptionsValue[K]) {
    setDraft((current) => ({ ...current, [key]: value }))
    edited()
  }

  const recurrenceRule: PdtpRecurrenceRule = {
    frequency: compatibilityFrequency(draft.recurrenceUnit, draft.recurrenceEvery),
    // La regla antigua admite hasta 52; el calendario nuevo, hasta 366.
    interval: draft.recurrenceUnit === "month" || draft.recurrenceUnit === "year" ? Math.min(draft.recurrenceEvery, 52) : draft.interval,
    plannedQuantity: draft.plannedQuantity,
    weekOfMonth: draft.weekOfMonth,
  }
  const selectedCatalogActivity = catalogActivities.find((activity) => activity.id === draft.catalogActivityId)
  // Sin respuesta no hay destino: nada se da por elegido en silencio.
  const selectedDestination = connectors.find((connector) => connector.key === draft.destinationConnectorKey)
  const acceptedEvidenceKinds = selectedDestination?.supportedEvidenceKinds ?? []
  const destinationCanConfigure = selectedDestination?.canConfigure !== false

  React.useEffect(() => {
    if (!selectedDestination) return
    setDraft((current) => ({
      ...current,
      completionPolicy: selectedDestination.supportedCompletionPolicies.includes(current.completionPolicy)
        ? current.completionPolicy
        : (selectedDestination.supportedCompletionPolicies[0] ?? "manual_confirmed"),
      acceptedEvidenceKinds: current.acceptedEvidenceKinds.filter((kind) => selectedDestination.supportedEvidenceKinds.includes(kind)),
    }))
  }, [selectedDestination])

  /* ── Cómo se acredita ─────────────────────────────────────────────────── */

  const savedConfig = initialActivity?.executionConfig ?? null
  const savedAccreditation = { mode: savedConfig?.accreditationMode ?? null, completionEventKey: savedConfig?.completionEventKey ?? null }
  const historical = editing && savedAccreditation.mode === null
  const canLinkNow = programWorksites.length > 0 && destinationCanConfigure
  const choiceOptions = selectedDestination
    ? accreditationChoiceOptions(selectedDestination, { editing, canLinkNow, historical })
    : []
  // Lo que el submódulo elegido admite: lo demás no se arrastra en silencio (ver `selectDestination`).
  const accreditation = selectedDestination
    ? reconcileAccreditationForConnector(
      { choice: draft.accreditationChoice, eventKey: draft.completionEventKey, instrument: draft.instrument },
      selectedDestination,
      { editing, canLinkNow, historical },
    ).draft
    : { choice: draft.accreditationChoice, eventKey: draft.completionEventKey, instrument: draft.instrument }
  const linkScope = draft.linkScope && programWorksites.some((worksite) => worksite.id === draft.linkScope)
    ? draft.linkScope
    : canLinkAllWorksites ? "" : programWorksites[0]?.id ?? ""
  const accreditationInput: AccreditationInputDraft = {
    ...accreditation,
    connectorKey: selectedDestination?.key ?? draft.destinationConnectorKey,
    worksiteId: linkScope || null,
  }
  const accreditationErrors = selectedDestination ? validateAccreditationDraft(accreditation, selectedDestination) : {}

  function selectDestination(connectorKey: string) {
    const connector = connectors.find((item) => item.key === connectorKey)
    if (!connector) return
    const { draft: next, notices } = reconcileAccreditationForConnector(
      { choice: draft.accreditationChoice, eventKey: draft.completionEventKey, instrument: draft.instrument },
      connector,
      { editing, canLinkNow: programWorksites.length > 0 && connector.canConfigure !== false, historical },
    )
    setDraft((current) => ({
      ...current,
      destinationConnectorKey: connectorKey,
      accreditationChoice: next.choice,
      completionEventKey: next.eventKey,
      instrument: next.instrument,
    }))
    setAccreditationNotices(notices)
    edited()
  }

  function changeAccreditation(change: Partial<{ choice: PdtpAccreditationChoice; eventKey: string; instrument: PdtpInstrumentSummary | null; linkScope: string }>) {
    setDraft((current) => ({
      ...current,
      ...(change.choice !== undefined ? { accreditationChoice: change.choice } : {}),
      ...(change.eventKey !== undefined ? { completionEventKey: change.eventKey } : {}),
      ...(change.instrument !== undefined ? { instrument: change.instrument } : {}),
      ...(change.linkScope !== undefined ? { linkScope: change.linkScope } : {}),
    }))
    setAccreditationNotices([])
    edited()
  }

  /* ── Qué se toca al editar ────────────────────────────────────────────── */

  // Lo guardado, leído como borrador: al editar sólo viaja lo que difiera de esto.
  const saved = initialActivity
    ? {
        ...draftFromInitial(initialActivity, { startDate: defaultStartDate, endDate: defaultEndDate, sourceKind: "catalog" }),
        title: initialActivity.title ?? catalogActivities.find((activity) => activity.id === initialActivity.catalogActivityId)?.title ?? "",
      }
    : null
  const changed = (read: (value: Draft) => unknown) => !saved || JSON.stringify(read(draft)) !== JSON.stringify(read(saved))
  // Contestar por primera vez también es un cambio, aunque la respuesta coincida con los valores de partida.
  const sendCalendar = !saved || draft.scheduleTouched !== saved.scheduleTouched
    || calendarKey(connectors, draft) !== calendarKey(connectors, saved)
  /** Se planifica en la grilla de semanas: sin contestar «¿Para cuándo?» eso se conserva. */
  const plannedInGrid = saved !== null && !saved.scheduleTouched
  const responsibleDirty = changed((value) => value.responsibleSlug)
  const configDirty = changed((value) => executionConfigOf(connectors, value))
  const remindersDirty = changed((value) => savedReminders(value.reminderRules)) || draft.reminderRules.some((rule) => rule.pending)
  const accreditationDirty = !saved || (
    accreditationChanged(savedAccreditation, accreditationInput)
    && changed((value) => [value.destinationConnectorKey, value.accreditationChoice, value.completionEventKey])
  )

  /* ── Cómo se mide ─────────────────────────────────────────────────────── */

  const savedMeasure = initialActivity ? savedMeasurementOf(initialActivity) : null
  const savedMeasurement = savedMeasure ? measurementDraftFromSaved(savedMeasure) : null
  const measurementErrors = validateMeasurementDraft(draft.measurement)
  const measurementDirty = savedMeasurement ? measurementChanged(savedMeasurement, draft.measurement) : true
  // Sólo se valida y se envía lo que la persona cambió: abrir «Configurar» no reescribe la medición.
  const visibleMeasurementErrors = attempted && measurementDirty ? measurementErrors : {}
  const visibleAccreditationErrors: AccreditationErrors = attempted && accreditationDirty ? accreditationErrors : {}

  /* ── Errores junto a su control ───────────────────────────────────────── */

  // Los del formulario (tras el primer intento) y los que devuelve el servidor por campo.
  const serverError = (field: string) => (serverErrorsStale ? undefined : op.fieldError(field))
  const accreditationErrorsShown: AccreditationErrors = {
    instrument: visibleAccreditationErrors.instrument ?? serverError("initialLink"),
    event: visibleAccreditationErrors.event ?? serverError("completionEventKey"),
  }
  const measurementErrorsShown: MeasurementErrors = {
    source: visibleMeasurementErrors.source ?? serverError("subjectSource"),
    capabilities: visibleMeasurementErrors.capabilities ?? serverError("subjectCapabilityCodes"),
    target: visibleMeasurementErrors.target ?? serverError("targetValue"),
  }
  // Un respaldo obligatorio sin ningún mecanismo lo rechazaría el servidor: se dice antes, junto a las casillas.
  const evidenceKindsError = configDirty && selectedDestination && draft.evidenceRequired && draft.acceptedEvidenceKinds.filter((kind) => acceptedEvidenceKinds.includes(kind)).length === 0
    ? "Selecciona al menos un mecanismo de evidencia."
    : undefined
  const reminderErrors = draft.reminderRules.map((rule) => {
    if (rule.pending && rule.offsetValue === 0) return CREATOR_ERRORS.reminderMissing
    return Number.isInteger(rule.offsetValue) && Math.abs(rule.offsetValue) <= 8760 ? undefined : CREATOR_ERRORS.reminderRange
  })
  const reminderInvalid = remindersDirty && reminderErrors.some(Boolean)
  const moreOptionsErrors: MoreOptionsErrors = {
    reminders: attempted && remindersDirty ? reminderErrors : [serverError("offsetValue")],
    completionPolicy: serverError("completionPolicy"),
    acceptedKinds: (attempted ? evidenceKindsError : undefined) ?? serverError("acceptedKinds"),
    evidenceRequirement: serverError("evidenceRequirement"),
    audienceRoles: serverError("audienceRoles"),
    notes: serverError("notes"),
  }
  // Lo que el servidor objetó y no tiene un control propio en pantalla no se pierde: va en el aviso.
  const unmappedServerErrors = serverErrorsStale
    ? []
    : Object.entries(op.fieldErrors).filter(([field]) => !MAPPED_FIELD_ERRORS.has(field)).flatMap(([, messages]) => messages)

  /* ── Las cuatro preguntas ─────────────────────────────────────────────── */

  const scheduleChoice = scheduleChoiceOf(draft)
  // El texto se corrige aquí mismo sólo con permiso, sobre una actividad vigente del catálogo y sin una versión más nueva esperando.
  const correctable = editing && canCreateCatalogActivity && Boolean(initialActivity?.catalogActivityId)
    && Boolean(selectedCatalogActivity) && selectedCatalogActivity!.status !== "retired"
  const newerText = correctable && initialActivity!.catalogRevision != null && selectedCatalogActivity!.currentRevision > initialActivity!.catalogRevision
  const editableText = correctable && !newerText
  const writingText = editableText || (!editing && draft.sourceKind === "new")
  const textChanged = editableText && changed((value) => [value.title, value.description, value.executionGuidance])
  // Sin destino no se puede guardar un calendario nuevo. Sin tocarlo, una actividad que nunca tuvo destino no necesita uno.
  const proofRequired = !editing || Boolean(savedConfig) || sendCalendar

  const questionErrors = {
    activity: editing || draft.sourceKind !== "catalog" ? undefined
      : !selectedCatalogActivity ? CREATOR_ERRORS.activity
        : selectedCatalogActivity.inProgram ? CREATOR_ERRORS.activityInProgram : undefined,
    title: !writingText ? undefined : !draft.title.trim() ? CREATOR_ERRORS.title : editableText && draft.title.trim().length < 3 ? ACTIVITY_ERROR_MIN.title : undefined,
    description: editableText && draft.description.trim().length < 3 ? ACTIVITY_ERROR_MIN.description : undefined,
    guidance: editableText && draft.executionGuidance.trim().length < 2 ? ACTIVITY_ERROR_MIN.guidance : undefined,
    responsible: draft.responsibleSlug.trim() || !responsibleDirty ? undefined : CREATOR_ERRORS.responsible,
    proof: proofRequired && !selectedDestination ? CREATOR_ERRORS.proof : undefined,
  }
  const scheduleDefinition = scheduleDefinitionOf(draft)
  const occurrences = scheduleChoice === "repeat"
    ? (() => {
        try {
          return expandPdtpScheduleDefinition(scheduleDefinition, { startDate: defaultStartDate, endDate: defaultEndDate }).length
        } catch {
          return null
        }
      })()
    : null
  // El formulario no usa la validación del navegador: estos son los límites que aplica el servidor.
  const whole = (value: number, max: number) => Number.isInteger(value) && value >= 1 && value <= max
  const dueValue = draft.dueUnit === "day" ? draft.dueDays : draft.dueHours
  const repeating = scheduleChoice === "repeat"
  const hasRange = Boolean(draft.startDate && draft.endDate)
  const everyValid = whole(draft.recurrenceEvery, 366)
  const calendarErrors: ScheduleErrors = {
    choice: scheduleChoice === null ? CREATOR_ERRORS.schedule : undefined,
    deadline: scheduleChoice === "deadline" && !draft.oneTimeDate ? CREATOR_ERRORS.deadline : undefined,
    range: repeating && !hasRange ? CREATOR_ERRORS.range : undefined,
    event: scheduleChoice === "event" && (!draft.triggerConnectorKey || !draft.triggerEventKey) ? CREATOR_ERRORS.event : undefined,
    due: (scheduleChoice === "event" || scheduleChoice === "on_demand") && !whole(dueValue, draft.dueUnit === "day" ? 3650 : 8760)
      ? draft.dueUnit === "day" ? CREATOR_ERRORS.dueDays : CREATOR_ERRORS.dueHours
      : undefined,
    every: repeating && !everyValid ? CREATOR_ERRORS.every : undefined,
    dayOfMonth: repeating && (draft.recurrenceUnit === "month" || draft.recurrenceUnit === "year") && !whole(draft.dayOfMonth, 31)
      ? CREATOR_ERRORS.dayOfMonth
      : undefined,
    quantity: repeating && !(draft.plannedQuantity >= 0.25 && draft.plannedQuantity <= 100000) ? CREATOR_ERRORS.quantity : undefined,
    empty: repeating && hasRange && everyValid && occurrences === 0 ? CREATOR_ERRORS.empty : undefined,
  }
  // Un calendario que no se va a enviar no bloquea el guardado.
  const scheduleErrors: ScheduleErrors = sendCalendar ? calendarErrors : {}
  const local = attempted ? scheduleErrors : {}
  const scheduleErrorsShown: ScheduleErrors = {
    ...local,
    deadline: local.deadline ?? serverError("date"),
    range: local.range ?? serverError("startDate") ?? serverError("endDate"),
    due: local.due ?? serverError("dueValue") ?? serverError("dueDays") ?? serverError("dueHours"),
    every: local.every ?? serverError("every") ?? serverError("interval"),
    dayOfMonth: local.dayOfMonth ?? serverError("dayOfMonth"),
    quantity: local.quantity ?? serverError("plannedQuantity"),
  }
  const shown = (message: string | undefined) => (attempted ? message : undefined)
  const activityError = shown(questionErrors.activity)
  const responsibleError = shown(questionErrors.responsible)
  const proofError = shown(questionErrors.proof)

  // El selector del catálogo no recibe atributos: el rótulo y el error se enlazan a su botón.
  const pickerRef = React.useRef<HTMLDivElement>(null)
  React.useEffect(() => {
    const trigger = pickerRef.current?.querySelector<HTMLElement>('[aria-haspopup="listbox"]')
    if (!trigger) return
    const label = pickerRef.current?.querySelector<HTMLElement>(":scope > div > span")
    if (label) {
      label.id = `${idBase}-activity-label`
      trigger.id = `${idBase}-activity-trigger`
      // Se nombra a sí mismo después del rótulo para seguir diciendo qué está elegido.
      trigger.setAttribute("aria-labelledby", `${label.id} ${trigger.id}`)
    }
    if (activityError) {
      trigger.setAttribute("aria-describedby", `${idBase}-activity-error`)
      trigger.setAttribute("aria-invalid", "true")
    } else {
      trigger.removeAttribute("aria-describedby")
      trigger.removeAttribute("aria-invalid")
    }
  })

  /* ── Vista previa ─────────────────────────────────────────────────────── */

  const capabilityNameByCode = new Map(capabilities.map((capability) => [capability.code, capability.name]))
  const namesFor = (codes: readonly string[]) => codes.map((code) => capabilityNameByCode.get(code) ?? code)
  const scopeWorksiteIds = linkScope && accreditation.choice === "link_now" ? [linkScope] : programWorksites.map((worksite) => worksite.id)
  const population = knownPopulation(populationHints, draft.measurement.subjectSource, draft.measurement.capabilityCodes, scopeWorksiteIds)
  const eventLabelOf = (connector: CreatorConnectorOption | undefined, eventKey: string) =>
    (connector?.completionEvents ?? connector?.supportedEvents)?.find((event) => event.key === eventKey)?.label ?? null
  const currentEventLabel = accreditation.choice === "native_event" ? eventLabelOf(selectedDestination, accreditation.eventKey) : null
  const instrumentSummary = accreditation.instrument
  const preview = describeAccreditationPreview({
    connectorLabel: selectedDestination?.label ?? "el submódulo",
    kinds: selectedDestination?.instrumentKinds,
    scheduleMode: draft.scheduleMode,
    deadline: scheduleChoice === "deadline" ? draft.oneTimeDate || null : null,
    choice: accreditation.choice,
    instrument: instrumentSummary
      ? { name: instrumentSummary.name, kindLabel: instrumentSummary.kindLabel, eventLabel: instrumentSummary.eventLabel, sourceType: instrumentSummary.ref.sourceType }
      : null,
    eventLabel: currentEventLabel,
    scopeWorksiteName: linkScope ? programWorksites.find((worksite) => worksite.id === linkScope)?.name ?? null : null,
    measurement: draft.measurement,
    capabilityNames: namesFor(draft.measurement.capabilityCodes),
    population,
    singleWorksite: scopeWorksiteIds.length === 1,
  })
  const changes = editing && savedMeasurement
    ? (() => {
        const savedConnectorKey = savedConfig?.destinationConnectorKey
        const savedConnector = connectors.find((connector) => connector.key === savedConnectorKey)
        const savedEventKey = eventKeyFromCompletionKey(savedConfig?.completionEventKey)
        const before: AccreditationSnapshot = {
          mode: savedAccreditation.mode,
          eventLabel: savedAccreditation.mode === "native_event" ? eventLabelOf(savedConnector, savedEventKey) : null,
          measurement: savedMeasurement,
          capabilityNames: namesFor(savedMeasurement.capabilityCodes),
        }
        const after: AccreditationSnapshot = {
          mode: choiceToMode(accreditation.choice),
          eventLabel: currentEventLabel,
          // Un modo anterior que no se tocó no se compara con nada: sigue siendo el guardado.
          measurement: measurementDirty ? draft.measurement : savedMeasurement,
          capabilityNames: namesFor((measurementDirty ? draft.measurement : savedMeasurement).capabilityCodes),
        }
        return describeAccreditationChanges(before, after)
      })()
    : undefined

  /* ── Resumen ──────────────────────────────────────────────────────────── */

  const eventLabel = eventLabelFor(connectors, draft)
  const scheduleComplete = !Object.values(calendarErrors).some(Boolean) && !(repeating && occurrences === null)
  // Quién responde hoy, con el nombre que tiene guardado aunque ya no esté activo.
  const savedSlug = saved?.responsibleSlug ?? ""
  const savedOption = responsibleCatalog.find((option) => option.slug === savedSlug)
  const savedName = initialActivity?.responsibleDisplay || savedOption?.displayName
  const responsibleName = !responsibleDirty && savedName
    ? savedName
    : responsibleCatalog.find((option) => option.slug === draft.responsibleSlug)?.displayName ?? draft.responsibleSlug
  const responsibleOptions = [
    ...(savedSlug && !savedOption ? [{ slug: savedSlug, label: `${savedName ?? "Responsable anterior"} (ya no está activo)`, disabled: true }] : []),
    ...responsibleCatalog.map((option) => ({ slug: option.slug, label: option.slug === savedSlug && savedName ? savedName : option.displayName, disabled: false })),
  ]
  const measured = selectedDestination || editing
  const summary = describePdtpActivitySummary({
    responsible: responsibleName,
    when: scheduleComplete ? describePdtpWhen(scheduleDefinition, { eventLabel, occurrences }) : null,
    goal: measured
      ? describePdtpGoal({
          indicatorMode: draft.measurement.mode === "legacy" ? "legacy" : draft.measurement.mode,
          targetValue: parseTargetPercent(draft.measurement.targetPercent),
          subjectSource: draft.measurement.subjectSource,
          capabilityNames: namesFor(draft.measurement.capabilityCodes),
        })
      : null,
  })

  const unanswered = [
    questionErrors.activity || (writingText && !draft.title.trim()) ? "qué hay que hacer" : null,
    questionErrors.responsible ? "quién responde" : null,
    scheduleChoice === null && !plannedInGrid ? "para cuándo" : null,
    questionErrors.proof ? "cómo sabremos que se cumplió" : null,
  ].filter((part): part is string => Boolean(part))
  const missing: string[] = []
  if (unanswered.length > 0) {
    missing.push(`Falta contestar ${unanswered.length === 1 ? unanswered[0] : `${unanswered.slice(0, -1).join(", ")} y ${unanswered[unanswered.length - 1]}`}.`)
  }
  // Una respuesta a medias no es una pregunta sin contestar: se dice qué le falta. Tras intentar guardar lo dice el propio campo.
  if (scheduleChoice !== null && !attempted) missing.push(...Object.values(scheduleErrors).filter((message): message is string => Boolean(message)).slice(0, 1))
  if (measured && measurementDirty && !attempted && Object.keys(measurementErrors).length > 0) missing.push("Falta decir qué personas y qué meta.")
  if (selectedDestination?.instrumentKinds?.length && !accreditation.instrument && (accreditation.choice === "link_later" || accreditation.choice === "link_now")) {
    const noun = instrumentNoun(selectedDestination.instrumentKinds)
    const article = /a$/i.test(noun.split(" ")[0]!) ? "la" : "el"
    missing.push(`Falta elegir ${article} ${noun}${accreditation.choice === "link_later" ? "; puedes hacerlo después" : ""}.`)
  }

  const explanations = [
    scheduleChoice === "repeat" && occurrences === null ? "Define un inicio y fin válidos para previsualizar las fechas." : null,
    scheduleChoice === "on_demand" ? "Se mide sólo cuando haya casos reales." : null,
    scheduleChoice === "event" && scheduleComplete ? `Cada vez que ocurra habrá que hacerla, con plazo de ${dueValue} ${pluralize(dueValue, draft.dueUnit === "day" ? "día" : "hora")}.` : null,
    selectedDestination ? preview.accreditation : null,
    selectedDestination ? preview.measurement : null,
  ].filter((line): line is string => Boolean(line))

  function submit(event: React.FormEvent<HTMLFormElement>) {
    // Un envío que nace en un diálogo hijo (el selector de instrumentos) sube por el árbol de React hasta aquí: no es de este formulario.
    if (event.target !== event.currentTarget) return
    event.preventDefault()
    const fail = (text: string) => op.setMessage(text, "error")
    if (!effectiveProgramId) return fail("Selecciona un programa anual editable.")
    if (editing && !initialActivity) return fail("No se encontró la actividad que quieres editar.")
    if (selectedDestination && !destinationCanConfigure) return fail(`No tienes permiso para configurar ${selectedDestination.label}. Pídeselo a quien lo administra o elige otra forma.`)
    setAttempted(true)
    const invalid = [...Object.values(questionErrors), ...Object.values(scheduleErrors)].some(Boolean)
      || (accreditationDirty && Object.keys(accreditationErrors).length > 0)
      || (measured && measurementDirty && Object.keys(measurementErrors).length > 0)
      || Boolean(evidenceKindsError)
      || reminderInvalid
    if (invalid) {
      fail("Revisa los campos marcados.")
      setFocusRequest((request) => request + 1)
      return
    }

    const executionConfig = executionConfigOf(connectors, draft)
    // Al crear siempre se declara cómo se acredita y cómo se mide; al editar, sólo lo que cambió (ausente = se conserva).
    const accreditationPayload = !selectedDestination || !accreditationDirty
      ? null
      : buildAccreditationInput(accreditationInput)
    const measurementPayload = editing ? (measurementDirty ? buildMeasurementInput(draft.measurement) : null) : buildMeasurementInput(draft.measurement)
    const audienceRoles = draft.audienceRoles.split(",").map((role) => role.trim()).filter(Boolean)
    const triggerType = draft.scheduleMode === "triggered" ? draft.triggerType || "evento_operacional" : null
    const triggerDescription = draft.scheduleMode === "triggered" ? draft.triggerDescription.trim() || eventLabel || draft.triggerEventKey : null
    const evidenceRequirement = draft.evidenceRequirement || null
    const reminderRules = savedReminders(draft.reminderRules)
    const savedTitle = (writingText ? draft.title.trim() : initialActivity?.title || selectedCatalogActivity?.title) || `Actividad N°${initialActivity?.n ?? ""}`

    op.run(async (): Promise<OperationResult> => {
      if (editing) {
        // Sólo viaja lo que la persona cambió: lo ausente se conserva tal cual en el servidor.
        return updatePdtpActivityAction({
          activityId: initialActivity!.id,
          ...(responsibleDirty
            ? {
                responsibleSlugs: [draft.responsibleSlug],
                responsibleDisplay: responsibleCatalog.find((option) => option.slug === draft.responsibleSlug)?.displayName ?? draft.responsibleSlug,
              }
            : {}),
          ...(changed((value) => value.audienceRoles) ? { audienceRoles } : {}),
          ...(sendCalendar
            ? {
                scheduleMode: draft.scheduleMode,
                recurrenceRule: draft.scheduleMode === "scheduled" ? recurrenceRule : null,
                scheduleDefinition,
                triggerType,
                triggerDescription,
                dueDays: draft.scheduleMode === "scheduled" || draft.dueUnit === "hour" ? null : draft.dueDays,
                dueHours: draft.scheduleMode === "scheduled" || draft.dueUnit === "day" ? null : draft.dueHours,
              }
            : {}),
          ...(configDirty && executionConfig ? { executionConfig } : {}),
          ...(remindersDirty ? { reminderRules } : {}),
          ...(changed((value) => value.evidenceRequirement) ? { evidenceRequirement } : {}),
          ...(changed((value) => value.notes) ? { notes: draft.notes } : {}),
          ...(accreditationPayload ? { accreditation: accreditationPayload } : {}),
          ...(measurementPayload ? { measurement: measurementPayload } : {}),
          ...(textChanged
            ? { text: { title: draft.title.trim(), description: draft.description.trim(), executionGuidance: draft.executionGuidance.trim() } }
            : {}),
        })
      }
      // Lo que quede vacío lo completa el servidor: código desde el título, descripción y guía desde lo anterior.
      const code = draft.code.trim()
      const description = draft.description.trim()
      const executionGuidance = draft.executionGuidance.trim()
      return savePdtpProgramActivityAction({
        programId: effectiveProgramId,
        sheetCode: generalViewCode,
        source: draft.sourceKind === "new"
          ? {
            kind: "new" as const,
            title: draft.title.trim(),
            ...(code ? { code } : {}),
            ...(description ? { description } : {}),
            ...(executionGuidance ? { executionGuidance } : {}),
          }
          : { kind: "catalog" as const, catalogActivityId: selectedCatalogActivity!.id },
        responsibleSlug: draft.responsibleSlug,
        audienceRoles,
        scheduleMode: draft.scheduleMode,
        recurrenceRule: draft.scheduleMode === "scheduled" ? recurrenceRule : null,
        scheduleDefinition,
        executionConfig,
        reminderRules,
        triggerType,
        triggerDescription,
        evidenceRequirement,
        notes: draft.notes,
        ...(accreditationPayload ? { accreditation: accreditationPayload } : {}),
        ...(measurementPayload ? { measurement: measurementPayload } : {}),
      })
    }, (result) => {
      try { window.localStorage.removeItem(storageKey) } catch { /* almacenamiento opcional */ }
      if (!editing) {
        setDraft({ ...EMPTY_DRAFT, sourceKind: initialSourceKind, startDate: defaultStartDate, endDate: defaultEndDate })
      }
      setRecovered(false)
      setAttempted(false)
      setAccreditationNotices([])
      setMeasurementNotice(null)
      // Si el diálogo que lo contiene se cierra, la persona sale de la vista: aviso. Si se queda, el botón confirma.
      if (onSaved) {
        const where = editing ? `quedó actualizada en el programa ${defaultYear}` : `quedó en el programa ${defaultYear}`
        toast.success(`“${savedTitle}” ${where}.`, summary ? { description: `${summary}.` } : undefined)
      }
      router.refresh()
      const createdId = result.data?.annualActivityId
      onSaved?.({ activityId: editing ? initialActivity!.id : typeof createdId === "string" ? createdId : null, title: savedTitle })
    }, () => {
      // Lo que devolvió el servidor es nuevo: se muestra y el foco va al primer campo objetado.
      setServerErrorsStale(false)
      setFocusRequest((request) => request + 1)
    })
  }

  const moreOptions: MoreOptionsValue = {
    completionPolicy: draft.completionPolicy,
    evidenceRequired: draft.evidenceRequired,
    acceptedEvidenceKinds: draft.acceptedEvidenceKinds,
    evidenceRequirement: draft.evidenceRequirement,
    reminderRules: draft.reminderRules,
    audienceRoles: draft.audienceRoles,
    notes: draft.notes,
  }

  const scheduleNotice = draft.autoDeadline && draft.measurement.mode === "coverage" && scheduleChoice === "deadline" && draft.oneTimeDate
    ? peopleGoalNotice(draft.oneTimeDate)
    : null
  const policies = selectedDestination?.supportedCompletionPolicies ?? []
  const scopeName = linkScope && accreditation.choice === "link_now" ? programWorksites.find((worksite) => worksite.id === linkScope)?.name : null
  const detailsSummary = [
    !editing && draft.sourceKind === "new" && draft.code.trim() ? `código ${draft.code.trim()}` : null,
    scheduleChoice === "repeat" && draft.plannedQuantity !== 1 ? `${draft.plannedQuantity} por fecha` : null,
    scopeName ? `sólo en ${scopeName}` : null,
    measured && draft.measurement.mode === "coverage" && !draft.measurement.countDistinct ? "suma las ejecuciones" : null,
    ...summarizeMoreOptions(moreOptions, policies),
  ].filter(Boolean).join(" · ")

  const questionLevel = hideHeader ? "h3" : "h4"
  const whatId = `${idBase}-what`
  const whoId = `${idBase}-who`
  const whenId = `${idBase}-when`
  const proofId = `${idBase}-proof`
  const accreditationValue = { choice: accreditation.choice, eventKey: accreditation.eventKey, instrument: accreditation.instrument, linkScope }

  const guidanceField = writingText && (
    <Field
      label="Guía de ejecución"
      htmlFor="pdtp-creator-guidance"
      required={editableText}
      error={shown(questionErrors.guidance) ?? serverError("executionGuidance")}
      helper={editableText ? undefined : "Si la dejas vacía, se usa lo que escribiste arriba."}
    >
      <Textarea id="pdtp-creator-guidance" value={draft.executionGuidance} onChange={(event) => patch("executionGuidance", event.target.value)} rows={2} maxLength={2000} />
    </Field>
  )

  return (
    <form ref={formRef} onSubmit={submit} noValidate className={cn(!hideHeader && cn(cardSurface(), "p-4 md:p-5"), "min-w-0 space-y-6")}>
      {!hideHeader && (
        <div>
          <h3 className="text-base font-semibold text-[var(--color-text)]">
            {editing ? "Editar actividad preventiva" : mode === "admin_create_and_add" ? "Publicar y agregar actividad" : "Agregar actividad al programa"}
          </h3>
          <p className="mt-1 text-sm text-[var(--color-text-muted)]">
            {editing ? "Lo que no toques se conserva; el historial no cambia." : "Contesta cuatro preguntas. Lo demás ya viene puesto."}
          </p>
        </div>
      )}

      {recovered && (
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-[var(--color-text-muted)]">
          Recuperamos lo que habías dejado a medias.
          <Button type="button" variant="secondary" size="sm" onClick={startOver}>Empezar de cero</Button>
        </p>
      )}

      <FieldGroup className="gap-6">
        {mode === "admin_create_and_add" && programs.length > 0 && (
          <Field label="Programa anual" htmlFor="pdtp-creator-program" required>
            <Select value={selectedProgramId} onValueChange={selectProgram}>
              <SelectTrigger id="pdtp-creator-program"><SelectValue placeholder="Selecciona un programa borrador" /></SelectTrigger>
              <SelectContent>{programs.map((program) => <SelectItem key={program.id} value={program.id}>{program.title} · {program.year} · v{program.version}</SelectItem>)}</SelectContent>
            </Select>
          </Field>
        )}

        <QuestionBlock number={1} question={CREATOR_QUESTIONS.what} level={questionLevel} headingId={whatId}>
          {/* El editor del programa también ofrece escribir una actividad nueva a quien tiene `admin:pdtp_catalog`. */}
          {allowNewCatalogActivity && !editing && (
            <div className="grid grid-cols-2 gap-1 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-2)] p-1 sm:inline-grid">
              {(["catalog", "new"] as const).map((kind) => (
                <Button
                  key={kind}
                  type="button"
                  size="sm"
                  variant={draft.sourceKind === kind ? "primary" : "ghost"}
                  aria-pressed={draft.sourceKind === kind}
                  className="h-auto min-h-8 whitespace-normal pointer-coarse:min-h-11"
                  onClick={() => patch("sourceKind", kind)}
                >
                  {CREATOR_SOURCE_LABELS[kind]}
                </Button>
              ))}
            </div>
          )}

          {writingText ? (
            <div className="space-y-4">
              <Field
                label="Título"
                htmlFor="pdtp-creator-title"
                required
                error={shown(questionErrors.title) ?? serverError("title")}
                helper={editableText ? "Al guardar se corrige en este programa. Otros programas conservan su texto." : undefined}
              >
                <Input id="pdtp-creator-title" value={draft.title} onChange={(event) => patchText("title", event.target.value)} maxLength={80} />
              </Field>
              <Field
                label={editableText ? "En qué consiste" : "En qué consiste (opcional)"}
                htmlFor="pdtp-creator-description"
                required={editableText}
                error={shown(questionErrors.description) ?? serverError("description")}
              >
                <Textarea id="pdtp-creator-description" value={draft.description} onChange={(event) => patchText("description", event.target.value)} rows={2} maxLength={4000} />
              </Field>
            </div>
          ) : editing && initialActivity ? (
            <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-2)] p-3 text-sm">
              <p className="font-semibold text-[var(--color-text)]">{initialActivity.title || selectedCatalogActivity?.title || `Actividad N°${initialActivity.n}`}</p>
              <p className="mt-1 text-[var(--color-text-muted)]">{initialActivity.activity}</p>
              <p className="mt-2 text-xs text-[var(--color-text-subtle)]"><span className="font-semibold">Guía:</span> {initialActivity.program}</p>
              {newerText && (
                <p className="mt-2 text-xs font-medium text-[var(--color-text)]">Hay un texto nuevo en el catálogo: elige «Usar el texto nuevo» en el menú de la actividad para corregirlo.</p>
              )}
            </div>
          ) : (
            <div ref={pickerRef} data-invalid={activityError ? "true" : undefined}>
              <PdtpActivityPicker
                label="Actividad preventiva"
                options={catalogActivities}
                value={draft.catalogActivityId}
                onChange={(value) => patch("catalogActivityId", value)}
                showCode={false}
                className={activityError ? "[&_[aria-haspopup=listbox]]:border-[var(--color-danger)]" : undefined}
              />
              <QuestionError id={`${idBase}-activity-error`} message={activityError} />
              {selectedCatalogActivity && (
                <div className="mt-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-2)] p-3 text-sm">
                  <p className="font-semibold text-[var(--color-text)]">{selectedCatalogActivity.title}</p>
                  <p className="mt-1 text-[var(--color-text-muted)]">{selectedCatalogActivity.description}</p>
                  <p className="mt-2 text-xs text-[var(--color-text-subtle)]"><span className="font-semibold">Guía:</span> {selectedCatalogActivity.executionGuidance}</p>
                </div>
              )}
            </div>
          )}
        </QuestionBlock>

        <QuestionBlock number={2} question={CREATOR_QUESTIONS.who} level={questionLevel} headingId={whoId}>
          <div>
            {responsibleCatalog.length > 0 ? (
              <Select value={draft.responsibleSlug} onValueChange={(value) => { if (value) patch("responsibleSlug", value) }}>
                <SelectTrigger id="guided-responsible" aria-labelledby={whoId} aria-invalid={responsibleError ? true : undefined} aria-describedby={responsibleError ? `${idBase}-who-error` : undefined}>
                  <SelectValue placeholder={(!responsibleDirty && savedName) || "Elige un responsable"} />
                </SelectTrigger>
                <SelectContent>{responsibleOptions.map((option) => <SelectItem key={option.slug} value={option.slug} disabled={option.disabled}>{option.label}</SelectItem>)}</SelectContent>
              </Select>
            ) : (
              <Input id="guided-responsible" aria-labelledby={whoId} aria-describedby={responsibleError ? `${idBase}-who-error` : undefined} error={Boolean(responsibleError)} value={draft.responsibleSlug} onChange={(event) => patch("responsibleSlug", event.target.value)} placeholder="Rol o equipo responsable" />
            )}
            <QuestionError id={`${idBase}-who-error`} message={responsibleError} />
          </div>
        </QuestionBlock>

        <QuestionBlock number={3} question={CREATOR_QUESTIONS.when} level={questionLevel} headingId={whenId}>
          <ScheduleSection
            labelledBy={whenId}
            value={draft}
            onChange={patchSchedule}
            onChoose={chooseSchedule}
            connectors={connectors}
            programPeriodStart={defaultStartDate}
            programPeriodEnd={defaultEndDate}
            errors={scheduleErrorsShown}
            notice={!plannedInGrid ? undefined
              : sendCalendar
                ? "Al guardar, esto reemplaza las semanas marcadas que tenga esta actividad."
                : "Hoy se planifica con las semanas marcadas en el editor. Si no eliges nada, se conserva."}
          />
        </QuestionBlock>

        <QuestionBlock number={4} question={CREATOR_QUESTIONS.proof} level={questionLevel} headingId={proofId}>
          <div>
            <Select value={selectedDestination?.key ?? ""} onValueChange={(value) => { if (value) selectDestination(value) }}>
              <SelectTrigger id="guided-destination" aria-labelledby={proofId} aria-invalid={proofError ? true : undefined} aria-describedby={proofError ? `${idBase}-proof-error` : undefined}>
                <SelectValue placeholder="Elige cómo se comprobará" />
              </SelectTrigger>
              <SelectContent>
                {connectors.map((connector) => (
                  <SelectItem key={connector.key} value={connector.key} disabled={connector.canConfigure === false}>
                    {proofLabel(connector)}{connector.canConfigure === false ? " (sin permiso)" : ""}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <QuestionError id={`${idBase}-proof-error`} message={proofError} />
          </div>
          {!destinationCanConfigure && selectedDestination && (
            <Callout tone="warning" className="text-xs">
              No tienes permiso para configurar {selectedDestination.label}. Pídeselo a quien lo administra o elige otra forma.
            </Callout>
          )}

          {selectedDestination && (
            <AccreditationSection
              editing={editing}
              connector={selectedDestination}
              options={choiceOptions}
              value={accreditationValue}
              onChange={changeAccreditation}
              worksites={programWorksites}
              canLinkAllWorksites={canLinkAllWorksites}
              notices={accreditationNotices}
              errors={accreditationErrorsShown}
              returnTo={returnTo}
              programYear={defaultYear}
              activityId={initialActivity?.id}
              savedConnector={connectors.find((connector) => connector.key === savedConfig?.destinationConnectorKey)}
              savedWasInstrument={savedAccreditation.mode === "instrument"}
              onLinksChanged={() => router.refresh()}
              sectionRef={accreditationRef}
            />
          )}

          {measured && (
            <MeasurementSection
              editing={editing}
              scheduleMode={draft.scheduleMode}
              value={draft.measurement}
              onChange={patchMeasurement}
              capabilities={capabilities}
              savedSubjectSource={savedMeasure?.subjectSource}
              savedMode={savedMeasure?.indicatorMode}
              errors={measurementErrorsShown}
              repeats={draft.measurement.mode === "coverage" && scheduleChoice === "repeat"}
              onUseDeadline={() => chooseSchedule("deadline")}
              unmeasured={draft.measurement.mode === "coverage" && draft.scheduleMode !== "scheduled" && draft.measurement.subjectSource !== FLOW_SUBJECT_SOURCE}
            />
          )}
          {/* Donde la persona acaba de elegir: el calendario está más arriba y ahí no lo vería. */}
          {measurementNotice && <Callout tone="info" role="status" className="text-xs">{measurementNotice}</Callout>}
          {scheduleNotice && (
            <Callout tone="info" role="status" className="space-y-2 text-xs">
              <p>{scheduleNotice}</p>
              <Button type="button" variant="secondary" size="sm" onClick={() => document.getElementById("guided-one-time-date")?.focus()}>Cambiar la fecha</Button>
            </Callout>
          )}
        </QuestionBlock>
      </FieldGroup>

      <details className="rounded-lg border border-[var(--color-border)] px-3">
        <summary className="flex min-h-11 cursor-pointer flex-wrap items-center gap-x-2 py-2 text-sm font-medium text-[var(--color-text)]">
          {CREATOR_QUESTIONS.details}
          <span className="min-w-0 text-xs font-normal text-[var(--color-text-muted)]">{detailsSummary}</span>
        </summary>
        <div className="space-y-5 pb-3 pt-2">
          <ScheduleDetails
            value={draft}
            onChange={patchSchedule}
            programPeriodStart={defaultStartDate}
            programPeriodEnd={defaultEndDate}
            errors={scheduleErrorsShown}
          />
          {selectedDestination && (
            <AccreditationDetails value={accreditationValue} onChange={changeAccreditation} worksites={programWorksites} canLinkAllWorksites={canLinkAllWorksites} />
          )}
          {measured && <MeasurementDetails value={draft.measurement} onChange={patchMeasurement} />}
          {!editing && draft.sourceKind === "new" && (
            <Field label="Código de catálogo (opcional)" htmlFor="pdtp-creator-code" error={serverError("code")} helper="Si lo dejas vacío, se genera solo a partir del título.">
              <Input id="pdtp-creator-code" value={draft.code} onChange={(event) => patch("code", event.target.value.toUpperCase())} maxLength={120} />
            </Field>
          )}
          {guidanceField}
          <MoreOptionsSection
            value={moreOptions}
            onChange={patchMoreOptions}
            policies={policies}
            evidenceKinds={acceptedEvidenceKinds}
            errors={moreOptionsErrors}
          />
        </div>
      </details>

      <ActivityPreview explanations={explanations} changes={changes} />

      {/* En el diálogo, el pie queda siempre a la vista: qué falló y «Guardar» no se buscan bajando. */}
      <div className={cn("space-y-3 border-t border-[var(--color-border)] pt-4", hideHeader && "sticky -bottom-6 z-10 -mx-6 -mb-6 bg-[var(--color-surface)] px-6 pb-4")}>
        {op.message && (
          <Callout tone={op.messageTone === "success" ? "success" : "danger"} role={op.messageTone === "success" ? "status" : "alert"} className="text-sm">
            <p>{op.message}</p>
            {unmappedServerErrors.length > 0 && (
              <ul className="mt-1 list-disc pl-4">
                {unmappedServerErrors.map((message) => <li key={message}>{message}</li>)}
              </ul>
            )}
          </Callout>
        )}
        <div className="flex flex-wrap items-center justify-end gap-x-4 gap-y-2">
          {/* Sin nada contestado no hay qué resumir: las preguntas ya están a la vista. */}
          {summary && <ActivitySummary summary={summary} missing={missing} />}
          <div className="ml-auto flex flex-wrap justify-end gap-2">
            {onCancel && <Button type="button" variant="secondary" onClick={onCancel}>Cancelar</Button>}
            <Button type="submit" loading={op.pending} done={!onSaved && op.justSucceeded} disabled={!destinationCanConfigure}>Guardar actividad</Button>
          </div>
        </div>
      </div>
    </form>
  )
}
