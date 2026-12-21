import type { PdtpCompletionPolicy, PdtpEvidenceKind } from "@/lib/services/pdtp/connectors"
import type { PdtpInstrumentKind } from "@/lib/services/pdtp/instrument-links-contract"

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

export type ReminderDraft = { offsetValue: number; offsetUnit: "hour" | "day" }
