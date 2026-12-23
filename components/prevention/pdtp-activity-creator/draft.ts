import type { PdtpRecurrenceFrequency, PdtpRecurrenceRule } from "@/lib/services/pdtp/recurrence"
import type { PdtpScheduleDefinition } from "@/lib/services/pdtp/schedule-definition"
import type { PdtpCompletionPolicy, PdtpEvidenceKind } from "@/lib/services/pdtp/connectors"
import type { PdtpAccreditationMode, PdtpInstrumentSummary } from "@/lib/services/pdtp/instrument-links-contract"
import {
  emptyMeasurementDraft,
  eventKeyFromCompletionKey,
  measurementDraftFromSaved,
  modeToChoice,
  type MeasurementDraft,
  type MeasurementSaved,
  type PdtpAccreditationChoice,
  type PdtpScheduleModeKey as ScheduleMode,
} from "@/lib/prevention/pdtp/accreditation-preview"
import type { ReminderDraft } from "./types"

/**
 * El borrador del formulario de actividades y su conversión desde lo guardado
 * (al editar) o desde el almacenamiento local (al volver de otro submódulo).
 */

export type PdtpActivityCreatorInitialValue = {
  id: string
  n: number
  catalogActivityId: string | null
  activity: string
  program: string
  responsibleSlugs: string[]
  /** El título de la revisión adoptada; sin él, el del catálogo. */
  title?: string | null
  catalogRevision?: number | null
  /** Cómo se nombra hoy a quien responde, aunque ya no esté activo. */
  responsibleDisplay?: string | null
  audienceRoles: string[]
  scheduleMode: ScheduleMode
  recurrenceRule: PdtpRecurrenceRule | null
  scheduleDefinition: PdtpScheduleDefinition | null
  triggerType: string | null
  triggerDescription: string | null
  dueDays: number | null
  dueHours: number | null
  evidenceRequirement: string | null
  notes: string | null
  executionConfig: {
    destinationConnectorKey: string
    accreditationBindingId: string | null
    completionPolicy: PdtpCompletionPolicy
    evidenceRequired: boolean
    acceptedEvidenceKinds: PdtpEvidenceKind[]
    /** Cómo se acredita hoy; ausente o nulo = actividad anterior al modelo de vinculación. */
    accreditationMode?: PdtpAccreditationMode | null
    completionEventKey?: string | null
  } | null
  /** Cómo se mide hoy. Ausente = la forma propia del calendario. */
  measurement?: MeasurementSaved
  reminderRules: ReminderDraft[]
}

export type Draft = {
  sourceKind: "catalog" | "new"
  code: string
  title: string
  description: string
  executionGuidance: string
  catalogActivityId: string
  responsibleSlug: string
  audienceRoles: string
  scheduleMode: ScheduleMode
  /** `false` mientras nadie contesta «¿Para cuándo?». */
  scheduleTouched: boolean
  frequency: PdtpRecurrenceFrequency
  interval: number
  plannedQuantity: number
  weekOfMonth: number
  scheduleKind: "one_time" | "recurring"
  oneTimeDate: string
  /** La fecha límite la puso el formulario por una meta de personas y la persona no la ha tocado. */
  autoDeadline: boolean
  startDate: string
  endDate: string
  recurrenceUnit: "day" | "week" | "month" | "year"
  recurrenceEvery: number
  dayOfMonth: number
  weekdays: number[]
  triggerType: string
  triggerDescription: string
  triggerConnectorKey: string
  triggerEventKey: string
  dueUnit: "hour" | "day"
  dueDays: number
  dueHours: number
  destinationConnectorKey: string
  completionPolicy: PdtpCompletionPolicy
  evidenceRequired: boolean
  acceptedEvidenceKinds: PdtpEvidenceKind[]
  /** Vínculo histórico de la configuración (`accreditationBindingId`): ya no se elige aquí, se reenvía intacto. */
  legacyBindingId: string
  accreditationChoice: PdtpAccreditationChoice
  /** Evento propio del destino (sin el conector) para «Usar evento del sistema». */
  completionEventKey: string
  instrument: PdtpInstrumentSummary | null
  /** `""` = todas las faenas. */
  linkScope: string
  measurement: MeasurementDraft
  reminderRules: ReminderDraft[]
  evidenceRequirement: string
  notes: string
}

export const EMPTY_DRAFT: Draft = {
  sourceKind: "catalog",
  code: "",
  title: "",
  description: "",
  executionGuidance: "",
  catalogActivityId: "",
  responsibleSlug: "",
  audienceRoles: "",
  scheduleMode: "scheduled",
  scheduleTouched: false,
  frequency: "monthly",
  interval: 1,
  plannedQuantity: 1,
  weekOfMonth: 1,
  scheduleKind: "recurring",
  oneTimeDate: "",
  autoDeadline: false,
  startDate: "",
  endDate: "",
  recurrenceUnit: "month",
  recurrenceEvery: 1,
  dayOfMonth: 1,
  weekdays: [1],
  triggerType: "",
  triggerDescription: "",
  triggerConnectorKey: "",
  triggerEventKey: "",
  dueUnit: "day",
  dueDays: 5,
  dueHours: 24,
  destinationConnectorKey: "",
  completionPolicy: "source_completed",
  evidenceRequired: true,
  acceptedEvidenceKinds: ["generated_record", "file"],
  legacyBindingId: "",
  accreditationChoice: "link_later",
  completionEventKey: "",
  instrument: null,
  linkScope: "",
  measurement: emptyMeasurementDraft("scheduled"),
  reminderRules: [{ offsetValue: -5, offsetUnit: "day" }],
  evidenceRequirement: "Registro de ejecución y evidencia verificable",
  notes: "",
}

export function compatibilityFrequency(unit: Draft["recurrenceUnit"], every: number): PdtpRecurrenceFrequency {
  if (unit === "week") return "weekly"
  if (unit === "year") return "annual"
  if (unit === "month" && every === 3) return "quarterly"
  if (unit === "month" && every === 6) return "semiannual"
  if (unit === "month" && every === 12) return "annual"
  // La grilla histórica no puede expresar días civiles. La definición nueva
  // sí los conserva; esta proyección sólo mantiene consumidores antiguos
  // compatibles y nunca genera celdas para la actividad nueva.
  return "monthly"
}

export function savedMeasurementOf(initial: PdtpActivityCreatorInitialValue): MeasurementSaved {
  return initial.measurement ?? { indicatorMode: initial.scheduleMode === "scheduled" ? "planned_vs_completed" : "closed_on_time" }
}

export function draftFromInitial(
  initial: PdtpActivityCreatorInitialValue | undefined,
  defaults: { startDate: string; endDate: string; sourceKind: Draft["sourceKind"] },
): Draft {
  if (!initial) return {
    ...EMPTY_DRAFT,
    sourceKind: defaults.sourceKind,
    startDate: defaults.startDate,
    endDate: defaults.endDate,
  }

  const definition = initial.scheduleDefinition
  const recurrence = initial.recurrenceRule
  const config = initial.executionConfig
  const dueUnit: Draft["dueUnit"] = initial.dueHours != null || (definition?.kind === "event" || definition?.kind === "on_demand") && definition.dueUnit === "hour"
    ? "hour"
    : "day"
  return {
    ...EMPTY_DRAFT,
    sourceKind: "catalog",
    catalogActivityId: initial.catalogActivityId ?? "",
    title: initial.title ?? "",
    description: initial.activity,
    executionGuidance: initial.program,
    responsibleSlug: initial.responsibleSlugs[0] ?? "",
    audienceRoles: initial.audienceRoles.join(", "),
    scheduleMode: initial.scheduleMode,
    // Las actividades de la grilla de semanas no guardan «cada cuánto»: se abren sin contestar, para
    // no mostrar un «Se repite cada mes» que nadie eligió.
    scheduleTouched: !(initial.scheduleMode === "scheduled" && (!definition || definition.kind === "legacy_grid")),
    frequency: recurrence?.frequency ?? "monthly",
    interval: recurrence?.interval ?? 1,
    plannedQuantity: definition?.kind === "recurring" ? definition.plannedQuantity ?? 1 : recurrence?.plannedQuantity ?? 1,
    weekOfMonth: recurrence?.weekOfMonth ?? 1,
    scheduleKind: definition?.kind === "one_time" ? "one_time" : "recurring",
    oneTimeDate: definition?.kind === "one_time" ? definition.date : "",
    startDate: definition?.kind === "recurring" ? definition.startDate : defaults.startDate,
    endDate: definition?.kind === "recurring" ? definition.endDate : defaults.endDate,
    recurrenceUnit: definition?.kind === "recurring" ? definition.unit : "month",
    recurrenceEvery: definition?.kind === "recurring" ? definition.every : 1,
    dayOfMonth: definition?.kind === "recurring" ? definition.dayOfMonth ?? 1 : 1,
    weekdays: definition?.kind === "recurring" ? definition.weekdays ?? [1] : [1],
    triggerType: initial.triggerType ?? "",
    triggerDescription: initial.triggerDescription ?? "",
    // Una actividad por evento anterior, sin calendario propio, sigue mostrando el ingreso de trabajador como hasta ahora.
    triggerConnectorKey: definition?.kind === "event" ? definition.triggerConnectorKey : initial.scheduleMode === "triggered" ? "worker" : "",
    triggerEventKey: definition?.kind === "event" ? definition.triggerEventKey : initial.scheduleMode === "triggered" ? "worker_created" : "",
    dueUnit,
    dueDays: dueUnit === "day" ? initial.dueDays ?? ((definition?.kind === "event" || definition?.kind === "on_demand") ? definition.dueValue : 5) : 5,
    dueHours: dueUnit === "hour" ? initial.dueHours ?? ((definition?.kind === "event" || definition?.kind === "on_demand") ? definition.dueValue : 24) : 24,
    destinationConnectorKey: config?.destinationConnectorKey ?? EMPTY_DRAFT.destinationConnectorKey,
    completionPolicy: config?.completionPolicy ?? EMPTY_DRAFT.completionPolicy,
    evidenceRequired: config?.evidenceRequired ?? Boolean(initial.evidenceRequirement),
    acceptedEvidenceKinds: config?.acceptedEvidenceKinds ?? EMPTY_DRAFT.acceptedEvidenceKinds,
    legacyBindingId: config?.accreditationBindingId ?? "",
    accreditationChoice: modeToChoice(config?.accreditationMode ?? null, true),
    completionEventKey: eventKeyFromCompletionKey(config?.completionEventKey),
    instrument: null,
    linkScope: "",
    measurement: measurementDraftFromSaved(savedMeasurementOf(initial)),
    reminderRules: initial.reminderRules,
    evidenceRequirement: initial.evidenceRequirement ?? "",
    notes: initial.notes ?? "",
  }
}

/**
 * `true` si no hay nada contestado: el borrador es igual al formulario recién
 * abierto. Haber pasado de «Elegir una conocida» a «Escribir una nueva» sin
 * escribir no cuenta. Guardarlo hacía decir «Recuperamos lo que habías dejado a
 * medias» sobre un formulario en blanco.
 */
export function isBlankDraft(draft: Draft, defaults: Pick<Draft, "startDate" | "endDate" | "catalogActivityId">): boolean {
  const blank: Draft = { ...EMPTY_DRAFT, ...defaults, sourceKind: draft.sourceKind }
  // Tras «Empezar de cero» queda vacía aunque se haya abierto desde una actividad del catálogo.
  if (!draft.catalogActivityId) blank.catalogActivityId = ""
  return (Object.keys(blank) as Array<keyof Draft>).every((key) => JSON.stringify(draft[key]) === JSON.stringify(blank[key]))
}

/**
 * Un borrador local de una versión anterior (o dañado) se completa con lo propio
 * del formulario nuevo. La versión anterior guardaba el borrador con sólo abrir
 * el formulario, con responsable y destino elegidos solos: si no trae actividad
 * ni título, no hay nada escrito que recuperar (`null`).
 */
export function sanitizeStoredDraft(parsed: Partial<Draft>): Partial<Draft> | null {
  const previousVersion = typeof parsed.scheduleTouched !== "boolean"
  if (previousVersion && !parsed.catalogActivityId && !parsed.title?.trim()) return null
  const next: Partial<Draft> & Record<string, unknown> = { ...parsed }
  delete next.instrumentId
  // Su calendario estaba a la vista y contestado: cuenta como ya elegido.
  if (previousVersion) next.scheduleTouched = parsed.scheduleMode !== undefined || parsed.scheduleKind !== undefined
  if (next.code === "PDT-") next.code = ""
  const measurement = parsed.measurement
  next.measurement = measurement && typeof measurement === "object" && typeof (measurement as MeasurementDraft).mode === "string"
    ? { ...EMPTY_DRAFT.measurement, ...measurement }
    : EMPTY_DRAFT.measurement
  const instrument = parsed.instrument as PdtpInstrumentSummary | null | undefined
  next.instrument = instrument && typeof instrument === "object" && instrument.ref && typeof instrument.ref.sourceId === "string" ? instrument : null
  return next
}
