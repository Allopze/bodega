"use client"

import { cardSurface } from "@/components/ui/card"
import * as React from "react"
import { useRouter } from "next/navigation"
import { MetaBadge } from "@/components/states/state-badge"
import { Button } from "@/components/ui/button"
import { Callout } from "@/components/ui/callout"
import { Field, FieldGroup } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import { cn, codeYear, countOf, pluralize } from "@/lib/utils"
import { useOperation, type OperationResult } from "@/lib/hooks/use-operation"
import { toast } from "@/lib/toast"
import type { PdtpRecurrenceRule } from "@/lib/services/pdtp/recurrence"
import { expandPdtpScheduleDefinition } from "@/lib/services/pdtp/schedule-definition"
import { listCreatorConnectors } from "@/lib/prevention/pdtp/creator-connectors"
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
  knownPopulation,
  measurementChanged,
  measurementDraftFromSaved,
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
import { AccreditationSection } from "@/components/prevention/pdtp-activity-creator/accreditation-section"
import { MeasurementSection } from "@/components/prevention/pdtp-activity-creator/measurement-section"
import { MoreOptionsSection, type MoreOptionsErrors, type MoreOptionsValue } from "@/components/prevention/pdtp-activity-creator/more-options-section"
import { focusFirstInvalid } from "@/components/prevention/pdtp-activity-creator/focus"
import { ScheduleSection } from "@/components/prevention/pdtp-activity-creator/schedule-section"
import {
  EMPTY_DRAFT,
  compatibilityFrequency,
  draftFromInitial,
  sanitizeStoredDraft,
  savedMeasurementOf,
  type Draft,
  type PdtpActivityCreatorInitialValue,
} from "@/components/prevention/pdtp-activity-creator/draft"
import type { ScheduleMode, ScheduleValue } from "@/components/prevention/pdtp-activity-creator/schedule-section"
import { ActivityPreview } from "@/components/prevention/pdtp-activity-creator/preview-section"
import type {
  CreatorCapabilityOption,
  CreatorConnectorOption,
  CreatorWorksiteOption,
  ReminderDraft,
} from "@/components/prevention/pdtp-activity-creator/types"

export type { CreatorCapabilityOption, CreatorConnectorOption, CreatorWorksiteOption } from "@/components/prevention/pdtp-activity-creator/types"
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
  onSaved?: () => void
  onCancel?: () => void
}

const NO_WORKSITES: CreatorWorksiteOption[] = []
const NO_CAPABILITIES: CreatorCapabilityOption[] = []

/** Campos del servidor que el formulario pinta junto a su control; el resto se lista en el aviso. */
const MAPPED_FIELD_ERRORS = new Set([
  "code", "title", "description", "executionGuidance",
  "initialLink", "completionEventKey",
  "subjectSource", "subjectCapabilityCodes", "targetValue",
  "completionPolicy", "acceptedKinds", "evidenceRequirement", "audienceRoles", "notes",
])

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
}: PdtpActivityCreatorProps) {
  const router = useRouter()
  const op = useOperation()
  const editing = mode === "edit"
  const [selectedProgramId, setSelectedProgramId] = React.useState(programId ?? programs[0]?.id ?? "")
  const selectedProgram = programs.find((program) => program.id === selectedProgramId)
  const effectiveProgramId = programId ?? selectedProgramId
  const storageKey = `pdtp-builder:${effectiveProgramId || "sin-programa"}:activity-draft:${mode}`
  const defaultResponsibleSlug = responsibleCatalog[0]?.slug ?? ""
  const defaultYear = programYear ?? selectedProgram?.year ?? codeYear()
  const defaultStartDate = programPeriodStart ?? selectedProgram?.periodStart ?? `${defaultYear}-01-01`
  const defaultEndDate = programPeriodEnd ?? selectedProgram?.periodEnd ?? `${defaultYear}-12-31`
  // Una identidad de catálogo nueva se crea con los permisos actuales
  // (`admin:pdtp_catalog`, que el servidor vuelve a exigir): desde Administración
  // o al planificar en el editor del programa, escribiendo la actividad libre.
  const allowNewCatalogActivity = (mode === "admin_create_and_add" || mode === "annual_add") && canCreateCatalogActivity
  // En Administración se parte escribiendo una actividad nueva; al planificar
  // el programa, reutilizando el catálogo (se puede cambiar a «Crear nueva»).
  const initialSourceKind: Draft["sourceKind"] = mode === "admin_create_and_add" && allowNewCatalogActivity ? "new" : "catalog"
  const [draft, setDraft] = React.useState<Draft>(() => ({
    ...draftFromInitial(initialActivity, {
      responsibleSlug: defaultResponsibleSlug,
      startDate: defaultStartDate,
      endDate: defaultEndDate,
      sourceKind: initialSourceKind,
    }),
    catalogActivityId: initialActivity?.catalogActivityId ?? initialCatalogActivityId ?? "",
  }))
  const [hydrated, setHydrated] = React.useState(editing)
  const [attempted, setAttempted] = React.useState(false)
  // Los errores del servidor describen lo que se envió: en cuanto la persona edita, dejan de valer y se retiran.
  const [serverErrorsStale, setServerErrorsStale] = React.useState(false)
  // Cada vez que sube, el foco va al primer control con error (ver `focus.ts`).
  const [focusRequest, setFocusRequest] = React.useState(0)
  const formRef = React.useRef<HTMLFormElement>(null)
  const [accreditationNotices, setAccreditationNotices] = React.useState<string[]>([])
  // Adonde vuelve quien crea el instrumento en otro submódulo: sólo se conoce en el navegador.
  const [returnTo, setReturnTo] = React.useState<string | null>(null)
  const accreditationRef = React.useRef<HTMLElement>(null)

  React.useEffect(() => {
    setReturnTo(`${window.location.pathname}${window.location.search}`)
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
        const legacyOffset = (parsed as Partial<Draft> & { reminderOffset?: unknown }).reminderOffset
        const storedRules = Array.isArray(parsed.reminderRules)
          ? parsed.reminderRules.filter((rule): rule is ReminderDraft => Boolean(rule && typeof rule === "object"
            && typeof (rule as ReminderDraft).offsetValue === "number"
            && ((rule as ReminderDraft).offsetUnit === "hour" || (rule as ReminderDraft).offsetUnit === "day")))
          : typeof legacyOffset === "number" && Number.isFinite(legacyOffset)
            ? [{ offsetValue: legacyOffset, offsetUnit: "day" as const }]
            : EMPTY_DRAFT.reminderRules
        const scheduleMode = (parsed.scheduleMode ?? EMPTY_DRAFT.scheduleMode) as ScheduleMode
        setDraft({
          ...EMPTY_DRAFT,
          ...parsed,
          reminderRules: storedRules,
          measurement: reconcileMeasurementForSchedule(parsed.measurement ?? EMPTY_DRAFT.measurement, scheduleMode),
          catalogActivityId: initialCatalogActivityId || parsed.catalogActivityId || "",
          responsibleSlug: parsed.responsibleSlug || defaultResponsibleSlug,
          startDate: parsed.startDate || defaultStartDate,
          endDate: parsed.endDate || defaultEndDate,
        })
      }
    } catch {
      // Un borrador local corrupto o storage deshabilitado no bloquea el formulario.
    }
    setHydrated(true)
  }, [defaultEndDate, defaultResponsibleSlug, defaultStartDate, initialCatalogActivityId, initialSourceKind, editing, storageKey])

  React.useEffect(() => {
    if (!hydrated || editing) return
    try { window.localStorage.setItem(storageKey, JSON.stringify(draft)) } catch { /* almacenamiento opcional */ }
  }, [draft, hydrated, editing, storageKey])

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
      oneTimeDate: "",
    }))
    edited()
  }

  function patch<K extends keyof Draft>(key: K, value: Draft[K]) {
    setDraft((current) => ({
      ...current,
      [key]: value,
      // Una forma de medir que no corresponde al calendario nuevo pasa a la propia del calendario.
      ...(key === "scheduleMode" ? { measurement: reconcileMeasurementForSchedule(current.measurement, value as ScheduleMode) } : {}),
    }))
    edited()
  }

  // Los campos del calendario son un subconjunto del borrador, con los mismos tipos.
  function patchSchedule<K extends keyof ScheduleValue>(key: K, value: ScheduleValue[K]) {
    patch(key, value as Draft[K])
  }

  function patchMeasurement(change: Partial<MeasurementDraft>) {
    setDraft((current) => ({ ...current, measurement: { ...current.measurement, ...change } }))
    edited()
  }

  function patchMoreOptions<K extends keyof MoreOptionsValue>(key: K, value: MoreOptionsValue[K]) {
    setDraft((current) => ({ ...current, [key]: value }))
    edited()
  }

  const recurrenceRule: PdtpRecurrenceRule = {
    frequency: compatibilityFrequency(draft.recurrenceUnit, draft.recurrenceEvery),
    interval: draft.recurrenceUnit === "month" || draft.recurrenceUnit === "year" ? draft.recurrenceEvery : draft.interval,
    plannedQuantity: draft.plannedQuantity,
    weekOfMonth: draft.weekOfMonth,
  }
  const selectedCatalogActivity = catalogActivities.find((activity) => activity.id === draft.catalogActivityId)
  const selectedDestination = connectors.find((connector) => connector.key === draft.destinationConnectorKey) ?? connectors[0]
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

  /* ── Cómo se mide ─────────────────────────────────────────────────────── */

  const savedMeasure = initialActivity ? savedMeasurementOf(initialActivity) : null
  const savedMeasurement = savedMeasure ? measurementDraftFromSaved(savedMeasure) : null
  const measurementErrors = validateMeasurementDraft(draft.measurement)
  const measurementDirty = savedMeasurement ? measurementChanged(savedMeasurement, draft.measurement) : true
  // Sólo se valida y se envía lo que la persona cambió: abrir «Configurar» no reescribe la medición.
  const visibleMeasurementErrors = attempted && measurementDirty ? measurementErrors : {}
  const visibleAccreditationErrors = attempted ? accreditationErrors : {}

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
  const evidenceKindsError = draft.evidenceRequired && draft.acceptedEvidenceKinds.filter((kind) => acceptedEvidenceKinds.includes(kind)).length === 0
    ? "Selecciona al menos un mecanismo de evidencia."
    : undefined
  const moreOptionsErrors: MoreOptionsErrors = {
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

  /* ── Vista previa de la recurrencia ───────────────────────────────────── */

  const recurrencePreview = draft.scheduleMode === "scheduled"
    ? draft.scheduleKind === "one_time"
      ? "Una ejecución en la fecha seleccionada."
      : (() => {
          try {
            const occurrences = expandPdtpScheduleDefinition({
              version: 1,
              kind: "recurring",
              startDate: draft.startDate,
              endDate: draft.endDate,
              every: draft.recurrenceEvery,
              unit: draft.recurrenceUnit,
              ...(draft.recurrenceUnit === "week" ? { weekdays: draft.weekdays } : {}),
              ...(draft.recurrenceUnit === "month" || draft.recurrenceUnit === "year" ? { dayOfMonth: draft.dayOfMonth } : {}),
              plannedQuantity: draft.plannedQuantity,
            }, { startDate: defaultStartDate, endDate: defaultEndDate })
            const unit = draft.recurrenceUnit === "day" ? "día" : draft.recurrenceUnit === "week" ? "semana" : draft.recurrenceUnit === "month" ? "mes" : "año"
            return `Cada ${draft.recurrenceEvery} ${pluralize(draft.recurrenceEvery, unit)}. Genera ${countOf(occurrences.length, "obligación", "obligaciones")} en el período del programa.`
          } catch {
            return "Define un inicio y fin válidos para previsualizar la recurrencia."
          }
        })()
    : draft.scheduleMode === "on_demand"
      ? "No genera una cuota semanal. Se mide solo cuando existan solicitudes o casos reales."
      : `Cada evento abre una obligación con plazo de ${draft.dueUnit === "day" ? draft.dueDays : draft.dueHours} ${pluralize(draft.dueUnit === "day" ? draft.dueDays : draft.dueHours, draft.dueUnit === "day" ? "día" : "hora")}.`

  function submit(event: React.FormEvent<HTMLFormElement>) {
    // Un envío que nace en un diálogo hijo (el selector de instrumentos) sube por el árbol de React hasta aquí: no es de este formulario.
    if (event.target !== event.currentTarget) return
    event.preventDefault()
    const fail = (text: string) => op.setMessage(text, "error")
    if (!effectiveProgramId) return fail("Selecciona un programa anual editable.")
    if (editing && !initialActivity) return fail("No se encontró la actividad que quieres editar.")
    if (!editing && draft.sourceKind === "catalog" && !selectedCatalogActivity) return fail("Selecciona una actividad del catálogo antes de guardar.")
    if (!editing && draft.sourceKind === "new" && (!draft.code.trim() || !draft.title.trim() || !draft.description.trim() || !draft.executionGuidance.trim())) {
      return fail("Completa código, título, descripción y guía de ejecución.")
    }
    if (!draft.responsibleSlug) return fail("Selecciona el responsable antes de guardar.")
    if (draft.scheduleMode === "triggered" && !draft.triggerDescription.trim()) return fail("Describe el evento que debe generar la obligación.")
    if (draft.scheduleMode === "scheduled" && draft.scheduleKind === "one_time" && !draft.oneTimeDate) return fail("Selecciona la fecha de la actividad.")
    if (draft.scheduleMode === "scheduled" && draft.scheduleKind === "recurring" && (!draft.startDate || !draft.endDate)) return fail("Define el inicio y el fin de la recurrencia.")
    if (!selectedDestination) return fail("Selecciona el submódulo donde se ejecutará la actividad.")
    if (!destinationCanConfigure) return fail(`No tienes permiso para configurar ${selectedDestination.label}. Pídeselo a quien lo administra o elige otro submódulo.`)
    setAttempted(true)
    if (Object.keys(accreditationErrors).length > 0 || (measurementDirty && Object.keys(measurementErrors).length > 0) || evidenceKindsError) {
      fail("Revisa los campos marcados.")
      setFocusRequest((request) => request + 1)
      return
    }

    const responsible = responsibleCatalog.find((option) => option.slug === draft.responsibleSlug)
    const scheduleDefinition = draft.scheduleMode === "scheduled"
      ? draft.scheduleKind === "one_time"
        ? { version: 1 as const, kind: "one_time" as const, date: draft.oneTimeDate }
        : {
            version: 1 as const,
            kind: "recurring" as const,
            startDate: draft.startDate,
            endDate: draft.endDate,
            every: draft.recurrenceEvery,
            unit: draft.recurrenceUnit,
            ...(draft.recurrenceUnit === "week" ? { weekdays: draft.weekdays } : {}),
            ...(draft.recurrenceUnit === "month" || draft.recurrenceUnit === "year" ? { dayOfMonth: draft.dayOfMonth } : {}),
            plannedQuantity: draft.plannedQuantity,
          }
      : draft.scheduleMode === "triggered"
        ? {
            version: 1 as const,
            kind: "event" as const,
            triggerConnectorKey: draft.triggerConnectorKey,
            triggerEventKey: draft.triggerEventKey,
            dueValue: draft.dueUnit === "day" ? draft.dueDays : draft.dueHours,
            dueUnit: draft.dueUnit,
          }
        : { version: 1 as const, kind: "on_demand" as const, dueValue: draft.dueUnit === "day" ? draft.dueDays : draft.dueHours, dueUnit: draft.dueUnit }
    const executionConfig = {
      destinationConnectorKey: selectedDestination.key,
      completionPolicy: draft.completionPolicy,
      evidencePolicy: {
        required: draft.evidenceRequired,
        acceptedKinds: draft.acceptedEvidenceKinds.filter((kind) => acceptedEvidenceKinds.includes(kind)),
      },
      // El vínculo histórico ya no se elige aquí; se reenvía tal cual para no borrarlo al configurar.
      accreditationBindingId: draft.legacyBindingId || null,
    }
    // Al crear siempre se declara cómo se acredita y cómo se mide; al editar, sólo lo que cambió (ausente = se conserva).
    const accreditationPayload = editing
      ? (accreditationChanged(savedAccreditation, accreditationInput) ? buildAccreditationInput(accreditationInput) : null)
      : buildAccreditationInput(accreditationInput)
    const measurementPayload = editing ? (measurementDirty ? buildMeasurementInput(draft.measurement) : null) : buildMeasurementInput(draft.measurement)
    const audienceRoles = draft.audienceRoles.split(",").map((role) => role.trim()).filter(Boolean)
    const triggerType = draft.scheduleMode === "triggered" ? draft.triggerType || "evento_operacional" : null
    const triggerDescription = draft.scheduleMode === "triggered" ? draft.triggerDescription : null
    const evidenceRequirement = draft.evidenceRequirement || null

    op.run(async (): Promise<OperationResult> => {
      if (editing) {
        // Sólo se reenvía lo que esta pantalla edita: el texto de la actividad y su guía no se reemplazan por el del catálogo.
        const initialResponsibles = initialActivity!.responsibleSlugs
        const keepsResponsibles = initialResponsibles.length > 0 && draft.responsibleSlug === initialResponsibles[0]
        const responsibleSlugs = keepsResponsibles ? initialResponsibles : [draft.responsibleSlug]
        return updatePdtpActivityAction({
          activityId: initialActivity!.id,
          responsibleSlugs,
          responsibleDisplay: responsibleSlugs
            .map((slug) => responsibleCatalog.find((option) => option.slug === slug)?.displayName ?? slug)
            .join(", ") || responsible?.displayName || draft.responsibleSlug,
          audienceRoles,
          scheduleMode: draft.scheduleMode,
          recurrenceRule: draft.scheduleMode === "scheduled" ? recurrenceRule : null,
          scheduleDefinition,
          executionConfig,
          reminderRules: draft.reminderRules,
          triggerType,
          triggerDescription,
          dueDays: draft.scheduleMode === "scheduled" || draft.dueUnit === "hour" ? null : draft.dueDays,
          dueHours: draft.scheduleMode === "scheduled" || draft.dueUnit === "day" ? null : draft.dueHours,
          evidenceRequirement,
          notes: draft.notes,
          ...(accreditationPayload ? { accreditation: accreditationPayload } : {}),
          ...(measurementPayload ? { measurement: measurementPayload } : {}),
        })
      }
      return savePdtpProgramActivityAction({
        programId: effectiveProgramId,
        sheetCode: generalViewCode,
        source: draft.sourceKind === "new"
          ? {
            kind: "new" as const,
            code: draft.code,
            title: draft.title,
            description: draft.description,
            executionGuidance: draft.executionGuidance,
          }
          : { kind: "catalog" as const, catalogActivityId: selectedCatalogActivity!.id },
        responsibleSlug: draft.responsibleSlug,
        audienceRoles,
        scheduleMode: draft.scheduleMode,
        recurrenceRule: draft.scheduleMode === "scheduled" ? recurrenceRule : null,
        scheduleDefinition,
        executionConfig,
        reminderRules: draft.reminderRules,
        triggerType,
        triggerDescription,
        evidenceRequirement,
        notes: draft.notes,
        ...(accreditationPayload ? { accreditation: accreditationPayload } : {}),
        ...(measurementPayload ? { measurement: measurementPayload } : {}),
      })
    }, () => {
      try { window.localStorage.removeItem(storageKey) } catch { /* almacenamiento opcional */ }
      if (!editing) {
        setDraft({ ...EMPTY_DRAFT, sourceKind: initialSourceKind, responsibleSlug: defaultResponsibleSlug, startDate: defaultStartDate, endDate: defaultEndDate })
      }
      setAttempted(false)
      setAccreditationNotices([])
      // Si el diálogo que lo contiene se cierra, la persona sale de la vista: aviso. Si se queda, el botón confirma.
      if (onSaved) toast.success(editing ? "Actividad actualizada." : "Actividad creada e incorporada al programa.")
      router.refresh()
      onSaved?.()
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

  return (
    <form ref={formRef} onSubmit={submit} className={cn(cardSurface(), "space-y-5 p-4 md:p-5")}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-base font-semibold text-[var(--color-text)]">
            {editing ? "Editar actividad preventiva" : mode === "admin_create_and_add" ? "Publicar y agregar actividad" : "Agregar actividad al programa"}
          </h3>
          <p className="mt-1 text-sm text-[var(--color-text-muted)]">
            {editing ? "Actualiza la programación y las reglas de ejecución sin alterar el historial." : "Define la actividad y configura cómo se ejecutará en el programa anual."}
          </p>
        </div>
        <MetaBadge meta={{ label: editing ? "Configuración existente" : hydrated ? "Borrador local guardado" : "Preparando borrador", variant: "outline" }} />
      </div>

      <FieldGroup className="gap-4">
        {mode === "admin_create_and_add" && (
          <>
            {programs.length > 0 && (
              <Field label="Programa anual" htmlFor="pdtp-creator-program" required>
                <Select value={selectedProgramId} onValueChange={selectProgram}>
                  <SelectTrigger id="pdtp-creator-program"><SelectValue placeholder="Selecciona un programa borrador" /></SelectTrigger>
                  <SelectContent>{programs.map((program) => <SelectItem key={program.id} value={program.id}>{program.title} · {program.year} · v{program.version}</SelectItem>)}</SelectContent>
                </Select>
              </Field>
            )}
          </>
        )}
        {/* Fuera del bloque de Administración: el editor del programa también
            ofrece escribir una actividad nueva a quien tiene `admin:pdtp_catalog`. */}
        {allowNewCatalogActivity && !editing && <fieldset>
          <legend className="mb-2 text-sm font-medium text-[var(--color-text)]">Origen de la actividad</legend>
          <div className="inline-flex rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-2)] p-1">
            <Button type="button" size="sm" variant={draft.sourceKind === "catalog" ? "primary" : "ghost"} onClick={() => patch("sourceKind", "catalog")}>Usar existente</Button>
            <Button type="button" size="sm" variant={draft.sourceKind === "new" ? "primary" : "ghost"} onClick={() => patch("sourceKind", "new")}>Crear nueva</Button>
          </div>
        </fieldset>}

        {editing && initialActivity ? (
          <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-2)] p-3 text-sm">
            <p className="font-semibold text-[var(--color-text)]">{selectedCatalogActivity?.title ?? `Actividad N°${initialActivity.n}`}</p>
            <p className="mt-1 text-[var(--color-text-muted)]">{initialActivity.activity}</p>
            <p className="mt-2 text-xs text-[var(--color-text-subtle)]"><span className="font-semibold">Guía:</span> {initialActivity.program}</p>
          </div>
        ) : draft.sourceKind === "catalog" ? (
          <div>
            <PdtpActivityPicker
              label="Actividad preventiva"
              options={catalogActivities}
              value={draft.catalogActivityId}
              onChange={(value) => patch("catalogActivityId", value)}
            />
            {selectedCatalogActivity && (
              <div className="mt-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-2)] p-3 text-sm">
                <p className="font-semibold text-[var(--color-text)]">{selectedCatalogActivity.title}</p>
                <p className="mt-1 text-[var(--color-text-muted)]">{selectedCatalogActivity.description}</p>
                <p className="mt-2 text-xs text-[var(--color-text-subtle)]"><span className="font-semibold">Guía:</span> {selectedCatalogActivity.executionGuidance}</p>
              </div>
            )}
          </div>
        ) : (
          <div className="grid gap-4 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-2)] p-3">
            <Field label="Código de catálogo" htmlFor="pdtp-creator-code" required error={serverError("code")}>
              <Input id="pdtp-creator-code" value={draft.code} onChange={(event) => patch("code", event.target.value.toUpperCase())} maxLength={120} required />
            </Field>
            <Field label="Título" htmlFor="pdtp-creator-title" required error={serverError("title")}>
              <Input id="pdtp-creator-title" value={draft.title} onChange={(event) => patch("title", event.target.value)} maxLength={80} required />
            </Field>
            <Field label="Descripción" htmlFor="pdtp-creator-description" required error={serverError("description")}>
              <Textarea id="pdtp-creator-description" value={draft.description} onChange={(event) => patch("description", event.target.value)} rows={3} maxLength={4000} required />
            </Field>
            <Field label="Guía de ejecución" htmlFor="pdtp-creator-guidance" required error={serverError("executionGuidance")}>
              <Textarea id="pdtp-creator-guidance" value={draft.executionGuidance} onChange={(event) => patch("executionGuidance", event.target.value)} rows={2} maxLength={2000} required />
            </Field>
          </div>
        )}

        <Field label="Responsable principal" htmlFor="guided-responsible" required>
          {responsibleCatalog.length > 0 ? (
            <Select value={draft.responsibleSlug} onValueChange={(value) => patch("responsibleSlug", value)}>
              <SelectTrigger id="guided-responsible"><SelectValue placeholder="Selecciona un responsable" /></SelectTrigger>
              <SelectContent>{responsibleCatalog.map((option) => <SelectItem key={option.slug} value={option.slug}>{option.displayName}</SelectItem>)}</SelectContent>
            </Select>
          ) : (
            <Input id="guided-responsible" value={draft.responsibleSlug} onChange={(event) => patch("responsibleSlug", event.target.value)} placeholder="Rol o equipo responsable" required />
          )}
        </Field>

        <ScheduleSection
          value={draft}
          onChange={patchSchedule}
          connectors={connectors}
          programPeriodStart={programPeriodStart}
          programPeriodEnd={programPeriodEnd}
        />

        <section className="space-y-3 rounded-lg border border-[var(--color-border)] p-3" aria-labelledby="guided-execution-heading">
          <div>
            <h4 id="guided-execution-heading" className="text-sm font-semibold text-[var(--color-text)]">¿Dónde se ejecuta?</h4>
            <p className="mt-1 text-xs text-[var(--color-text-muted)]">La instancia aparecerá en Pendientes y abrirá el registro nativo del submódulo seleccionado.</p>
          </div>
          <Field label="Submódulo" htmlFor="guided-destination" required>
            <Select value={selectedDestination?.key ?? draft.destinationConnectorKey} onValueChange={selectDestination}>
              <SelectTrigger id="guided-destination"><SelectValue /></SelectTrigger>
              <SelectContent>
                {connectors.map((connector) => (
                  <SelectItem key={connector.key} value={connector.key} disabled={connector.canConfigure === false}>
                    {connector.label}{connector.canConfigure === false ? " (sin permiso)" : ""}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          {!destinationCanConfigure && selectedDestination && (
            <Callout tone="warning" className="text-xs">
              No tienes permiso para configurar {selectedDestination.label}. Pídeselo a quien lo administra o elige otro submódulo.
            </Callout>
          )}
        </section>

        {selectedDestination && (
          <AccreditationSection
            editing={editing}
            connector={selectedDestination}
            options={choiceOptions}
            value={{ choice: accreditation.choice, eventKey: accreditation.eventKey, instrument: accreditation.instrument, linkScope }}
            onChange={changeAccreditation}
            worksites={programWorksites}
            canLinkAllWorksites={canLinkAllWorksites}
            notices={accreditationNotices}
            errors={accreditationErrorsShown}
            returnTo={returnTo}
            activityId={initialActivity?.id}
            savedConnector={connectors.find((connector) => connector.key === savedConfig?.destinationConnectorKey)}
            savedWasInstrument={savedAccreditation.mode === "instrument"}
            onLinksChanged={() => router.refresh()}
            sectionRef={accreditationRef}
          />
        )}

        <MeasurementSection
          editing={editing}
          scheduleMode={draft.scheduleMode}
          value={draft.measurement}
          onChange={patchMeasurement}
          capabilities={capabilities}
          savedSubjectSource={savedMeasure?.subjectSource}
          savedMode={savedMeasure?.indicatorMode}
          errors={measurementErrorsShown}
        />

        <ActivityPreview
          schedule={recurrencePreview}
          accreditation={preview.accreditation}
          measurement={preview.measurement}
          changes={changes}
        />

        <MoreOptionsSection
          value={moreOptions}
          onChange={patchMoreOptions}
          policies={selectedDestination?.supportedCompletionPolicies ?? []}
          evidenceKinds={acceptedEvidenceKinds}
          errors={moreOptionsErrors}
        />
      </FieldGroup>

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

      <div className="flex justify-end gap-2 border-t border-[var(--color-border)] pt-4">
        {onCancel && <Button type="button" variant="secondary" onClick={onCancel}>Cancelar</Button>}
        <Button type="submit" loading={op.pending} done={!onSaved && op.justSucceeded} disabled={!destinationCanConfigure}>Guardar actividad</Button>
      </div>
    </form>
  )
}
