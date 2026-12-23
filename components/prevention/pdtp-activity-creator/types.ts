import type { PdtpCompletionPolicy, PdtpEvidenceKind } from "@/lib/services/pdtp/connectors"
import type { PdtpInstrumentKind, PdtpInstrumentSummary } from "@/lib/services/pdtp/instrument-links-contract"
import type {
  AccreditationChoiceOption,
  AccreditationErrors,
  MeasurementDraft,
  MeasurementErrors,
  PdtpAccreditationChoice,
  PdtpScheduleModeKey,
} from "@/lib/prevention/pdtp/accreditation-preview"
import type { FrequencyUnit, ScheduleChoice } from "@/lib/prevention/pdtp/schedule-choice"

/** Un submódulo destino tal como lo necesita el formulario. */
export type CreatorConnectorOption = {
  key: string
  label: string
  moduleHref: string
  supportedEvents: Array<{ key: string; label: string }>
  /** Eventos que pueden acreditar solos («Usar evento del sistema»); por omisión, `supportedEvents`. */
  completionEvents?: Array<{ key: string; label: string }>
  supportedBindingSourceTypes: readonly string[]
  supportedCompletionPolicies: readonly PdtpCompletionPolicy[]
  supportedEvidenceKinds: readonly PdtpEvidenceKind[]
  /** Instrumentos que el destino permite vincular; ausente o vacío = ninguno. */
  instrumentKinds?: readonly PdtpInstrumentKind[]
  /**
   * `false` = quien edita no puede configurar este submódulo (el servidor lo
   * rechazaría): se ve, pero no se elige. Ausente = se supone que sí.
   */
  canConfigure?: boolean
}

export type CreatorWorksiteOption = { id: string; name: string }

export type CreatorCapabilityOption = { code: string; name: string }

export type ReminderDraft = {
  offsetValue: number
  offsetUnit: "hour" | "day"
  /** «Antes» o «después» elegido y todavía sin número; no se envía. */
  pending?: "before" | "after"
}

/** Lo que el formulario entrega al guardar: con qué nombre avisar y qué fila destacar. */
export type SavedActivity = { activityId: string | null; title: string }

/* ── Contrato de las secciones ─────────────────────────────────────────────
 * Cada pregunta tiene una parte a la vista (`…Section`) y otra que casi nunca se
 * cambia (`…Details`). El formulario reúne todas las `…Details` en un único
 * bloque plegado, «Ajustar detalles»: ninguna sección pliega nada por su cuenta.
 */

/** Los campos de «¿Para cuándo?»: un subconjunto del borrador, con los mismos nombres. */
export type ScheduleFields = {
  scheduleMode: PdtpScheduleModeKey
  scheduleKind: "one_time" | "recurring"
  /** `false` mientras no se contesta: ninguna respuesta aparece elegida. */
  scheduleTouched: boolean
  oneTimeDate: string
  startDate: string
  endDate: string
  recurrenceEvery: number
  recurrenceUnit: FrequencyUnit
  plannedQuantity: number
  dayOfMonth: number
  weekdays: number[]
  /** Vacíos hasta que la persona elige qué tiene que ocurrir. */
  triggerConnectorKey: string
  triggerEventKey: string
  triggerDescription: string
  dueUnit: "hour" | "day"
  dueDays: number
  dueHours: number
}

export type ScheduleErrors = { choice?: string; deadline?: string; range?: string; event?: string; due?: string; every?: string; quantity?: string; dayOfMonth?: string; empty?: string }

export type ScheduleDetailsProps = {
  value: ScheduleFields
  onChange: <K extends keyof ScheduleFields>(key: K, next: ScheduleFields[K]) => void
  programPeriodStart?: string | null
  programPeriodEnd?: string | null
  errors?: ScheduleErrors
}

export type ScheduleSectionProps = ScheduleDetailsProps & {
  /** Id del encabezado «¿Para cuándo?», que pinta el formulario. */
  labelledBy: string
  onChoose: (choice: ScheduleChoice) => void
  connectors: CreatorConnectorOption[]
  /** «Pusimos una fecha límite…»: lo que el formulario cambió por una meta de personas. */
  notice?: string | null
}

export type AccreditationValue = {
  choice: PdtpAccreditationChoice
  /** Clave del evento propio del destino (sin el conector). */
  eventKey: string
  instrument: PdtpInstrumentSummary | null
  /** `""` = todas las faenas. */
  linkScope: string
}

export type AccreditationDetailsProps = {
  value: AccreditationValue
  onChange: (patch: Partial<AccreditationValue>) => void
  worksites: CreatorWorksiteOption[]
  canLinkAllWorksites: boolean
}

export type AccreditationSectionProps = AccreditationDetailsProps & {
  editing: boolean
  connector: CreatorConnectorOption
  options: AccreditationChoiceOption[]
  notices: string[]
  errors: AccreditationErrors
  /** Ruta a la que vuelve quien crea el instrumento en otro submódulo. */
  returnTo: string | null
  /** Año del programa: el curso que se crea desde aquí nace en ese mismo año. */
  programYear?: number
  /** Al editar: la actividad cuyos vínculos se administran en el panel. */
  activityId?: string
  /** Al editar: el destino ya guardado; los vínculos de la actividad pertenecen a él. */
  savedConnector?: CreatorConnectorOption
  /** Al editar: la actividad ya se acredita con instrumentos (puede tener vínculos). */
  savedWasInstrument?: boolean
  onLinksChanged: () => void
  sectionRef?: React.Ref<HTMLElement>
}

export type MeasurementDetailsProps = {
  value: MeasurementDraft
  onChange: (patch: Partial<MeasurementDraft>) => void
}

export type MeasurementSectionProps = MeasurementDetailsProps & {
  editing: boolean
  scheduleMode: PdtpScheduleModeKey
  capabilities: CreatorCapabilityOption[]
  /** Población guardada, para seguir ofreciéndola aunque no sea de personas. */
  savedSubjectSource: string | null | undefined
  savedMode: string | null | undefined
  errors: MeasurementErrors
  /** La meta de personas se repite en cada fecha: avisa y ofrece «Usar una sola fecha límite». */
  repeats: boolean
  onUseDeadline: () => void
  /** Meta de personas guardada en un calendario sin fechas: así no se mide. */
  unmeasured?: boolean
}
