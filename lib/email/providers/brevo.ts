/**
 * Adaptador de Brevo (API transaccional v3), proveedor principal de correo.
 *
 * Va con `fetch` directo, sin SDK: son dos llamadas al mismo endpoint y así no
 * sumamos una dependencia ni su ciclo de actualizaciones. El contrato (ids,
 * remitente, tipos de resultado) vive en `./types`; este módulo no toca BD,
 * llavero ni variables de entorno: la clave llega por parámetro.
 *
 * Nunca lanza: toda falla vuelve como `{ ok: false, kind, reason }` para que la
 * fachada pase al proveedor de respaldo. El `reason` jamás lleva la clave.
 */
import {
  EMAIL_FROM_ADDRESS,
  EMAIL_FROM_NAME,
  type EmailAttachment,
  type EmailProviderAdapter,
  type OutboundEmail,
  type ProviderFailureKind,
  type ProviderSendResult,
} from "./types"

const BREVO_ENDPOINT = "https://api.brevo.com/v3/smtp/email"
/** Un envío colgado bloquearía la acción que lo pidió: mejor fallar y probar el respaldo. */
const REQUEST_TIMEOUT_MS = 15_000
/** Recorte del mensaje de Brevo en el `reason`, que termina en logs y pantallas. */
const MAX_DETAIL_LENGTH = 300

interface BrevoRecipient {
  email: string
}

interface BrevoAttachment {
  /** Base64 del archivo. */
  content: string
  name: string
}

interface BrevoMessageVersion {
  to: BrevoRecipient[]
  subject: string
  htmlContent: string
  textContent?: string
}

interface BrevoSendBody {
  sender: { email: string; name: string }
  to?: BrevoRecipient[]
  subject: string
  htmlContent: string
  textContent?: string
  attachment?: BrevoAttachment[]
  messageVersions?: BrevoMessageVersion[]
}

/* ── Contenido ──────────────────────────────────────────────────────────────── */

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
}

/**
 * Texto plano de respaldo. La referencia de la API (`POST /v3/smtp/email`) lista
 * `htmlContent` y `textContent` como campos independientes y la guía de envío
 * dice «elige un tipo de cuerpo»: mandamos ambos para que el correo lleve la
 * alternativa en texto. Si Brevo llegara a rechazar el par, este es el único
 * punto a cambiar (devolver `{}`) y el envío de prueba de la UI lo delata.
 */
function textField(text: string): { textContent?: string } {
  return text.trim() ? { textContent: text } : {}
}

/**
 * Brevo no admite imágenes inline por CID: los adjuntos con `contentId` no se
 * mandan como adjunto. Si traen `publicUrl`, el `cid:` del HTML se cambia por esa
 * URL; si no, se quita la `<img>` para no dejar un ícono de imagen rota. El resto
 * de los adjuntos va en base64.
 */
function prepareContent(message: OutboundEmail): { html: string; attachments: BrevoAttachment[] } {
  let html = message.html
  const attachments: BrevoAttachment[] = []

  for (const attachment of message.attachments ?? []) {
    if (attachment.contentId) {
      html = resolveInlineImage(html, attachment)
      continue
    }
    attachments.push({ content: attachment.content.toString("base64"), name: attachment.filename })
  }

  return { html, attachments }
}

function resolveInlineImage(html: string, attachment: EmailAttachment): string {
  const id = escapeRegExp(attachment.contentId as string)

  if (attachment.publicUrl) {
    const url = attachment.publicUrl
    // El lookahead evita que `cid:logo` pise a `cid:logo-oscuro`. El reemplazo va
    // como función para que un `$&` dentro de la URL no se interprete.
    return html.replace(new RegExp(`cid:${id}(?![\\w@.\\-])`, "gi"), () => url)
  }

  // `\ssrc` (y no `\bsrc`) para no tocar `data-src="cid:..."`.
  const imgWithCid = new RegExp(
    `<img(?=\\s)[^>]*?\\ssrc\\s*=\\s*(?:"cid:${id}"|'cid:${id}'|cid:${id}(?=[\\s/>]))[^>]*>`,
    "gi",
  )
  return html.replace(imgWithCid, "")
}

/* ── Errores ────────────────────────────────────────────────────────────────── */

function failureKind(status: number): ProviderFailureKind {
  // 402: cuenta sin activar o sin créditos; como la clave inválida, se arregla en la cuenta.
  if (status === 401 || status === 402 || status === 403) return "config"
  if (status === 429 || status >= 500) return "transient"
  return "rejected"
}

/** Quita la clave de cualquier texto que vaya a un `reason` (p. ej. un mensaje que la repita). */
function redact(text: string, apiKey: string): string {
  return apiKey ? text.split(apiKey).join("[clave]") : text
}

/** `message` del cuerpo de error de Brevo (`{ code, message }`), si el cuerpo es JSON. */
async function readBrevoMessage(response: Response): Promise<string | null> {
  try {
    const parsed: unknown = JSON.parse(await response.text())
    const message = (parsed as { message?: unknown } | null)?.message
    if (typeof message !== "string" || !message.trim()) return null
    const clean = message.trim()
    return clean.length > MAX_DETAIL_LENGTH ? `${clean.slice(0, MAX_DETAIL_LENGTH)}…` : clean
  } catch {
    // Cuerpo vacío o que no es JSON (p. ej. la página de un proxy): sólo el status.
    return null
  }
}

function describeStatus(status: number, kind: ProviderFailureKind): string {
  if (kind === "config") return `Brevo no aceptó la clave de API (${status})`
  if (kind === "transient") return `Brevo no pudo procesar el envío ahora (${status})`
  return `Brevo rechazó el envío (${status})`
}

function describeNetworkError(error: unknown): string {
  const name = (error as { name?: unknown } | null)?.name
  if (name === "TimeoutError" || name === "AbortError") {
    return `Brevo no respondió en ${REQUEST_TIMEOUT_MS / 1000} s (tiempo de espera agotado)`
  }
  const detail = error instanceof Error && error.message ? `: ${error.message}` : ""
  return `No se pudo conectar con Brevo${detail}`
}

/* ── Envío ──────────────────────────────────────────────────────────────────── */

async function post(apiKey: string, body: BrevoSendBody): Promise<ProviderSendResult> {
  let response: Response
  try {
    response = await fetch(BREVO_ENDPOINT, {
      method: "POST",
      headers: {
        "api-key": apiKey,
        "content-type": "application/json",
        accept: "application/json",
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    })
  } catch (error) {
    return { ok: false, kind: "transient", reason: redact(describeNetworkError(error), apiKey) }
  }

  if (response.ok) return { ok: true }

  const kind = failureKind(response.status)
  const detail = await readBrevoMessage(response)
  const base = describeStatus(response.status, kind)
  return { ok: false, kind, reason: redact(detail ? `${base}: ${detail}` : base, apiKey) }
}

const SENDER = { email: EMAIL_FROM_ADDRESS, name: EMAIL_FROM_NAME }

export const brevoProvider: EmailProviderAdapter = {
  id: "brevo",

  async send(apiKey, message) {
    const { html, attachments } = prepareContent(message)
    return post(apiKey, {
      sender: SENDER,
      to: [{ email: message.to }],
      subject: message.subject,
      htmlContent: html,
      ...textField(message.text),
      ...(attachments.length ? { attachment: attachments } : {}),
    })
  },

  async sendBatch(apiKey, messages) {
    const first = messages[0]
    if (!first) return { ok: true }

    // Brevo exige `subject` y `htmlContent` globales para poder personalizarlos por
    // versión; toman los del primer mensaje y cada versión los pisa con los suyos.
    // El `to` exterior se omite: con `messageVersions` Brevo lo ignora.
    // Los adjuntos no viajan en el lote: sólo lo usan las notificaciones de texto,
    // y un adjunto global llegaría a todos los destinatarios por igual.
    return post(apiKey, {
      sender: SENDER,
      subject: first.subject,
      htmlContent: first.html,
      // Sin `textContent` global: una versión sin texto propio heredaría el del
      // primer mensaje, que es de OTRO destinatario. Con `htmlContent` global
      // presente, Brevo acepta `textContent` por versión.
      messageVersions: messages.map((m) => ({
        to: [{ email: m.to }],
        subject: m.subject,
        htmlContent: m.html,
        ...textField(m.text),
      })),
    })
  },
}
