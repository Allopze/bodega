/**
 * Contrato común de los proveedores de correo saliente (Brevo y Resend).
 *
 * La fachada `lib/email/smtp.ts` recorre la cadena principal → secundario y
 * usa estos adaptadores; los ajustes (`lib/services/email-delivery-settings.ts`)
 * deciden el orden y entregan la clave de cada uno. Este módulo no toca BD, red
 * ni llavero: lo importan el cliente (rótulos) y el servidor por igual.
 */

export const EMAIL_PROVIDER_IDS = ["brevo", "resend"] as const
export type EmailProviderId = typeof EMAIL_PROVIDER_IDS[number]

export const EMAIL_PROVIDER_LABELS: Record<EmailProviderId, string> = {
  brevo: "Brevo",
  resend: "Resend",
}

export function isEmailProviderId(value: unknown): value is EmailProviderId {
  return typeof value === "string" && (EMAIL_PROVIDER_IDS as readonly string[]).includes(value)
}

/** Remitente fijo: el dominio está verificado en ambos proveedores. */
export const EMAIL_FROM_ADDRESS = "plataforma@portalchome.cl"
export const EMAIL_FROM_NAME = "Plataforma Chome"
export const EMAIL_FROM_DISPLAY = `${EMAIL_FROM_NAME} <${EMAIL_FROM_ADDRESS}>`

/** Tope de mensajes por llamada de lote: el router trocea antes de llamar al adaptador. */
export const EMAIL_BATCH_CHUNK_SIZE = 100

export interface EmailAttachment {
  filename: string
  content: Buffer
  /**
   * Imagen inline referenciada en el HTML como `cid:<contentId>`. Brevo no admite
   * CID por API: ahí se reemplaza por `publicUrl` (o se quita el `<img>` si no hay).
   */
  contentId?: string
  /** URL absoluta y pública de la misma imagen, para proveedores sin CID. */
  publicUrl?: string
}

export interface OutboundEmail {
  to: string
  subject: string
  text: string
  html: string
  attachments?: EmailAttachment[]
}

/**
 * `config`: clave inválida o sin permiso (401/403). `transient`: red, timeout,
 * 429 o 5xx. `rejected`: el proveedor rechazó el mensaje (400/422).
 * La fachada pasa al siguiente proveedor con cualquiera de los tres.
 */
export type ProviderFailureKind = "config" | "transient" | "rejected"

export type ProviderSendResult =
  | { ok: true }
  | { ok: false; reason: string; kind: ProviderFailureKind }

export interface EmailProviderAdapter {
  id: EmailProviderId
  /** Nunca lanza: toda falla vuelve como `{ ok: false }`. El motivo jamás incluye la clave. */
  send(apiKey: string, message: OutboundEmail): Promise<ProviderSendResult>
  /** Recibe a lo más `EMAIL_BATCH_CHUNK_SIZE` mensajes. Nunca lanza. */
  sendBatch(apiKey: string, messages: OutboundEmail[]): Promise<ProviderSendResult>
}

/* ── Configuración vigente (la produce email-delivery-settings) ─────────────── */

/** `none` apaga el secundario. */
export type SecondaryProviderChoice = EmailProviderId | "none"

export interface EmailProviderRuntime {
  /** Hay una clave vigente (guardada o del `.env`). */
  configured: boolean
  /** Hay una clave guardada que este servidor no puede abrir. */
  unreadable: boolean
}

export interface EmailDeliveryConfig {
  primary: EmailProviderId
  secondary: SecondaryProviderChoice
  /**
   * Cadena efectiva en orden: principal y luego secundario, sólo los que tienen
   * clave. Vacía si ninguno está configurado. Sólo para uso del servidor.
   */
  chain: Array<{ id: EmailProviderId; apiKey: string }>
  /** Clave por proveedor (`""` si no hay), para la prueba directa. Sólo servidor. */
  apiKeys: Record<EmailProviderId, string>
  providers: Record<EmailProviderId, EmailProviderRuntime>
}
