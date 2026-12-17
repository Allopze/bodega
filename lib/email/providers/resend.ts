/**
 * Adaptador de Resend para la cadena de correo saliente.
 *
 * Aquí vive sólo lo que antes estaba en `lib/email/smtp.ts` y es propio de
 * Resend: crear el cliente con la clave que entrega la fachada, mapear el
 * mensaje y traducir el `{ data, error }` del SDK a un `ProviderSendResult`.
 * No lee la BD ni el `.env`: la clave llega por parámetro y la precedencia
 * (guardada en la plataforma o del entorno) la decide `email-delivery-settings`.
 */
import { Resend, type ErrorResponse } from "resend"
import {
  EMAIL_FROM_DISPLAY,
  type EmailAttachment,
  type EmailProviderAdapter,
  type OutboundEmail,
  type ProviderFailureKind,
  type ProviderSendResult,
} from "./types"

/** Mapea a lo que el SDK espera; `publicUrl` se ignora porque Resend sí admite `cid:`. */
function toResendAttachment(attachment: EmailAttachment) {
  return {
    filename: attachment.filename,
    content: attachment.content,
    ...(attachment.contentId ? { contentId: attachment.contentId } : {}),
  }
}

/**
 * Nombres de error del SDK (`RESEND_ERROR_CODE_KEY` en `resend/dist/index.d.cts`)
 * que dicen "esta clave no sirve": faltante, inválida o sin permiso de envío.
 */
const CONFIG_ERROR_NAMES = new Set(["missing_api_key", "invalid_api_key", "restricted_api_key"])

/**
 * Nombres que no son culpa del mensaje: límite de ritmo o de cuota, y los
 * fallos del propio Resend. `application_error` también es lo que el SDK
 * devuelve cuando la red falla (statusCode null) o la respuesta no es JSON.
 */
const TRANSIENT_ERROR_NAMES = new Set([
  "rate_limit_exceeded",
  "daily_quota_exceeded",
  "monthly_quota_exceeded",
  "application_error",
  "internal_server_error",
])

/**
 * Clasifica el error del SDK. Primero el nombre (más específico que el HTTP:
 * `application_error` puede venir con un 4xx de un proxy y sigue siendo
 * reintentable) y después el código de estado.
 *
 * Un 401/403 es `config` aunque se llame `validation_error`: Resend responde
 * así cuando el dominio del remitente no está verificado, y eso se arregla en
 * la cuenta, no reescribiendo el mensaje.
 */
function classifyError(error: Pick<ErrorResponse, "name" | "statusCode">): ProviderFailureKind {
  if (CONFIG_ERROR_NAMES.has(error.name)) return "config"
  if (TRANSIENT_ERROR_NAMES.has(error.name)) return "transient"

  const status = error.statusCode
  // Sin código HTTP no hubo respuesta del proveedor: es un corte de red.
  if (status == null) return "transient"
  if (status === 401 || status === 403) return "config"
  if (status === 429 || status >= 500) return "transient"
  return "rejected"
}

/** El motivo jamás debe llevar la clave, ni siquiera si el proveedor la repite en su mensaje. */
function redact(reason: string, apiKey: string): string {
  return apiKey ? reason.split(apiKey).join("***") : reason
}

function failure(reason: string, kind: ProviderFailureKind, apiKey: string): ProviderSendResult {
  return { ok: false, reason: redact(reason, apiKey), kind }
}

function fromSdkError(error: ErrorResponse, apiKey: string): ProviderSendResult {
  // La UI muestra `error.message` tal cual; el nombre sólo respalda un mensaje vacío.
  const reason = error.message || error.name || "Resend rechazó el envío"
  return failure(reason, classifyError(error), apiKey)
}

/** Lo que lance el SDK (red, fetch, mocks) cuenta como transitorio: nunca propagamos la excepción. */
function fromThrown(err: unknown, apiKey: string): ProviderSendResult {
  const reason = err instanceof Error && err.message ? err.message : "No se pudo contactar a Resend"
  return failure(reason, "transient", apiKey)
}

/**
 * `new Resend("")` no falla por sí solo: cae a `process.env.RESEND_API_KEY` y
 * lanza si tampoco está. La fachada ya resolvió la precedencia, así que una
 * clave vacía aquí es una configuración incompleta y no debe leer el entorno.
 */
function missingKey(apiKey: string): ProviderSendResult | null {
  return apiKey.trim() ? null : failure("Clave de Resend no configurada", "config", apiKey)
}

export const resendProvider: EmailProviderAdapter = {
  id: "resend",

  async send(apiKey, message: OutboundEmail) {
    const blocked = missingKey(apiKey)
    if (blocked) return blocked

    try {
      const resend = new Resend(apiKey)
      const { error } = await resend.emails.send({
        from: EMAIL_FROM_DISPLAY,
        to: message.to,
        subject: message.subject,
        text: message.text,
        html: message.html,
        ...(message.attachments?.length
          ? { attachments: message.attachments.map(toResendAttachment) }
          : {}),
      })
      if (error) return fromSdkError(error, apiKey)
      return { ok: true }
    } catch (err) {
      return fromThrown(err, apiKey)
    }
  },

  async sendBatch(apiKey, messages: OutboundEmail[]) {
    // Sin mensajes no hay nada que enviar ni motivo para exigir clave.
    if (messages.length === 0) return { ok: true }

    const blocked = missingKey(apiKey)
    if (blocked) return blocked

    try {
      const resend = new Resend(apiKey)
      // La API de lotes de Resend no admite adjuntos, por eso no se mapean aquí.
      const { error } = await resend.batch.send(
        messages.map((m) => ({
          from: EMAIL_FROM_DISPLAY,
          to: m.to,
          subject: m.subject,
          text: m.text,
          html: m.html,
        })),
      )
      if (error) return fromSdkError(error, apiKey)
      return { ok: true }
    } catch (err) {
      return fromThrown(err, apiKey)
    }
  },
}
