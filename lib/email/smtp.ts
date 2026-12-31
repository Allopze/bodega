/**
 * Fachada del correo saliente: Brevo como proveedor principal y Resend de
 * respaldo automático.
 *
 * Cada envío recorre la cadena que entrega `readEmailDeliveryConfig()` (principal
 * y luego secundario, sólo los que tienen clave): el primero que acepta el
 * mensaje lo manda; si uno falla, se registra y se prueba el siguiente. Qué
 * proveedor va primero y con qué clave se administra desde Administración ›
 * Correo, con `BREVO_API_KEY`, `RESEND_API_KEY`, `EMAIL_PROVIDER_PRIMARY` y
 * `EMAIL_PROVIDER_SECONDARY` del entorno como respaldo (ver
 * `lib/services/email-delivery-settings.ts`). La conversación con cada API vive
 * en `lib/email/providers/*`; acá sólo se decide el orden y se junta el motivo.
 *
 * Todos los envíos son un no-op con motivo cuando el interruptor global de
 * correos (system_settings: emails_enabled) está apagado o no hay ningún
 * proveedor con clave.
 */
import { brevoProvider } from "@/lib/email/providers/brevo"
import { resendProvider } from "@/lib/email/providers/resend"
import {
  EMAIL_BATCH_CHUNK_SIZE,
  EMAIL_PROVIDER_LABELS,
  type EmailDeliveryConfig,
  type EmailProviderAdapter,
  type EmailProviderId,
  type OutboundEmail,
  type ProviderSendResult,
} from "@/lib/email/providers/types"
import { logger } from "@/lib/logger"
import { readEmailDeliveryConfig } from "@/lib/services/email-delivery-settings"
import { renderTemplate } from "@/lib/services/email-templates"
import { getEmailsEnabled } from "@/lib/services/system-settings"

const ADAPTERS: Record<EmailProviderId, EmailProviderAdapter> = {
  brevo: brevoProvider,
  resend: resendProvider,
}

const REASON_SEPARATOR = " · "

export function getAppBaseUrl() {
  return (
    process.env.APP_URL ??
    process.env.AUTH_URL ??
    process.env.NEXTAUTH_URL ??
    "http://localhost:3001"
  ).replace(/\/$/, "")
}

type InvitationEmailInput = {
  to: string
  inviteUrl: string
  invitedByName?: string | null
}

export type SendResult =
  | {
      sent: true
      /** Quién lo mandó. Opcional: los envíos antiguos sólo informaban `sent`. */
      provider?: EmailProviderId
      /** Presente sólo si salió por un respaldo: el primer proveedor que falló y por qué. */
      fallbackFrom?: { provider: EmailProviderId; reason: string }
    }
  | { sent: false; reason: string }

export type BatchSendResult =
  | { sent: true; count: number }
  | {
      sent: false
      reason: string
      /** Cuántos correos de todos modos salieron en los lotes que no fallaron. */
      delivered?: number
    }

/* ── Motivos legibles ───────────────────────────────────────────────────────── */

function keyringReason(id: EmailProviderId): string {
  return `La clave de ${EMAIL_PROVIDER_LABELS[id]} guardada no se puede abrir con el llavero de este servidor`
}

/**
 * Por qué la cadena quedó vacía. Si el principal o el secundario elegidos tienen
 * una clave guardada que este servidor no abre, eso es lo accionable (hay que
 * volver a guardarla); si no, simplemente no hay nada configurado.
 */
function emptyChainReason(config: EmailDeliveryConfig): string {
  const chosen: EmailProviderId[] = [config.primary]
  if (config.secondary !== "none") chosen.push(config.secondary)
  const unreadable = chosen.filter((id) => config.providers[id].unreadable)
  if (unreadable.length > 0) return unreadable.map(keyringReason).join(REASON_SEPARATOR)
  // «no configurado» a propósito: `isEmailDisabledReason` (fleet-daily-report.ts) lo
  // lee para tratar la corrida como DESACTIVADA y no como fallida (503).
  return "Correo no configurado: ningún proveedor tiene clave (Brevo ni Resend)"
}

/* ── Envío por la cadena ────────────────────────────────────────────────────── */

/**
 * Llama al adaptador sin dejar que una excepción rompa el respaldo: los
 * adaptadores prometen no lanzar, pero un error suyo no debe impedir que el
 * mensaje se pruebe por el otro proveedor. El texto de la excepción no se
 * propaga (podría arrastrar datos del request); queda en el log, que lo enmascara.
 */
async function callAdapter(
  id: EmailProviderId,
  call: (adapter: EmailProviderAdapter) => Promise<ProviderSendResult>,
): Promise<ProviderSendResult> {
  try {
    return await call(ADAPTERS[id])
  } catch (error) {
    logger.error(`[email] El adaptador de ${EMAIL_PROVIDER_LABELS[id]} lanzó una excepción`, error)
    return { ok: false, kind: "transient", reason: "Error inesperado del proveedor" }
  }
}

/**
 * Recorre la cadena hasta que un proveedor acepta. `call` hace el envío concreto
 * (un mensaje o un trozo de lote) con la clave que le toca a cada proveedor.
 */
async function deliverThroughChain(
  config: EmailDeliveryConfig,
  call: (adapter: EmailProviderAdapter, apiKey: string) => Promise<ProviderSendResult>,
): Promise<SendResult> {
  if (config.chain.length === 0) return { sent: false, reason: emptyChainReason(config) }

  const failures: Array<{ provider: EmailProviderId; reason: string }> = []
  for (const { id, apiKey } of config.chain) {
    const result = await callAdapter(id, (adapter) => call(adapter, apiKey))
    if (result.ok) {
      const [first] = failures
      return { sent: true, provider: id, ...(first ? { fallbackFrom: first } : {}) }
    }
    // Nunca va la clave: los adaptadores la excluyen del motivo.
    logger.warn(`[email] Falló el envío por ${EMAIL_PROVIDER_LABELS[id]}`, {
      provider: id,
      kind: result.kind,
      reason: result.reason,
    })
    failures.push({ provider: id, reason: result.reason })
  }

  return {
    sent: false,
    reason: failures.map((f) => `${EMAIL_PROVIDER_LABELS[f.provider]}: ${f.reason}`).join(REASON_SEPARATOR),
  }
}

/** Interruptor global + configuración vigente, o el motivo por el que no se envía. */
async function prepare(): Promise<{ ok: true; config: EmailDeliveryConfig } | { ok: false; reason: string }> {
  if (!(await getEmailsEnabled())) return { ok: false, reason: "Envío de correos desactivado" }
  return { ok: true, config: await readEmailDeliveryConfig() }
}

/* ── API pública ────────────────────────────────────────────────────────────── */

export async function sendInvitationEmail(input: InvitationEmailInput): Promise<SendResult> {
  const { to, inviteUrl, invitedByName } = input

  const rendered = await renderTemplate("invitation", {
    sender_name: invitedByName ?? "",
    app_name:    "Plataforma Chome",
    invite_url:  inviteUrl,
  })

  const byLine = invitedByName
    ? `${invitedByName} te ha invitado a Plataforma Chome.`
    : "Has sido invitado a Plataforma Chome."
  const text = `${byLine}\n\nAccede aquí: ${inviteUrl}\n\nSi no esperabas esta invitación, ignora este correo.`

  return sendEmail({
    to,
    subject: rendered.subject,
    text,
    html:    rendered.html,
  })
}

/** Invitación al portal: quien la recibe es de otra empresa y no conoce la plataforma. */
export async function sendClientInvitationEmail(input: InvitationEmailInput & { clientName: string }): Promise<SendResult> {
  const { to, inviteUrl, invitedByName, clientName } = input
  const rendered = await renderTemplate("client_invitation", {
    sender_name: invitedByName ?? "",
    client_name: clientName,
    app_name:    "Chome",
    invite_url:  inviteUrl,
  })
  const text = `${invitedByName ? `${invitedByName} te dio` : "Chome te dio"} acceso al portal de Chome para ${clientName}.\n\n`
    + `Ahí ves los equipos que trabajan en tus contratos, sus documentos y mantenciones, y los informes que Chome publique.\n\n`
    + `Crea tu contraseña aquí: ${inviteUrl}\n\nSi no esperabas este correo, ignóralo.`

  return sendEmail({ to, subject: rendered.subject, text, html: rendered.html })
}

export async function sendEmail(message: OutboundEmail): Promise<SendResult> {
  const gate = await prepare()
  if (!gate.ok) return { sent: false, reason: gate.reason }

  return deliverThroughChain(gate.config, (adapter, apiKey) => adapter.send(apiKey, message))
}

/**
 * Lote de correos distintos. Se trocea en `EMAIL_BATCH_CHUNK_SIZE` (el tope por
 * llamada de ambos proveedores) y cada trozo recorre la cadena por separado: si
 * Brevo rechaza el segundo trozo, sólo ése pasa a Resend en vez de repetir los
 * que ya salieron.
 */
export async function sendBatchEmails(messages: OutboundEmail[]): Promise<BatchSendResult> {
  if (messages.length === 0) return { sent: true, count: 0 }

  const gate = await prepare()
  if (!gate.ok) return { sent: false, reason: gate.reason }

  const chunks: OutboundEmail[][] = []
  for (let i = 0; i < messages.length; i += EMAIL_BATCH_CHUNK_SIZE) {
    chunks.push(messages.slice(i, i + EMAIL_BATCH_CHUNK_SIZE))
  }

  let delivered = 0
  let failedChunks = 0
  const reasons = new Set<string>()
  for (const chunk of chunks) {
    const result = await deliverThroughChain(gate.config, (adapter, apiKey) => adapter.sendBatch(apiKey, chunk))
    if (result.sent) {
      delivered += chunk.length
    } else {
      failedChunks += 1
      reasons.add(result.reason)
    }
  }

  if (failedChunks === 0) return { sent: true, count: messages.length }

  // Los trozos que salieron no se deshacen: quien lea el motivo debe saber que
  // reintentar el lote completo duplicaría esos correos.
  const summary =
    `${failedChunks} de ${chunks.length} lotes no se pudieron enviar ` +
    `(${delivered} de ${messages.length} correos sí salieron)`
  return { sent: false, reason: `${summary}: ${[...reasons].join(REASON_SEPARATOR)}`, delivered }
}

/**
 * Envío directo por UN proveedor, sin respaldo: la prueba desde Administración
 * debe decir si ESE proveedor funciona, no si el correo llegó por otro. Respeta
 * el interruptor global y usa la clave vigente aunque el proveedor no esté en la
 * cadena (por ejemplo, uno recién guardado que aún no es principal ni secundario).
 */
export async function sendViaProvider(id: EmailProviderId, message: OutboundEmail): Promise<SendResult> {
  const gate = await prepare()
  if (!gate.ok) return { sent: false, reason: gate.reason }

  const apiKey = gate.config.apiKeys[id]
  if (!apiKey) {
    return {
      sent: false,
      reason: gate.config.providers[id].unreadable
        ? keyringReason(id)
        : `Clave de ${EMAIL_PROVIDER_LABELS[id]} no configurada`,
    }
  }

  const result = await callAdapter(id, (adapter) => adapter.send(apiKey, message))
  if (result.ok) return { sent: true, provider: id }
  logger.warn(`[email] Falló el envío de prueba por ${EMAIL_PROVIDER_LABELS[id]}`, {
    provider: id,
    kind: result.kind,
    reason: result.reason,
  })
  return { sent: false, reason: result.reason }
}
