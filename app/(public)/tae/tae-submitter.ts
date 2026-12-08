"use client"

import {
  countTaeQueue,
  enqueueTaeSubmission,
  getFailedTaeSubmissions,
  getPendingTaeSubmissions,
  getTaeAccessToken,
  getTaeSubmission,
  registerTaeBackgroundSync,
  updateTaeSubmission,
  type QueuedTaeEvidence,
} from "@/lib/pwa/tae-offline-queue"
import { getOrCreateDeviceId, sendHeartbeat, type QueueSnapshot } from "@/lib/pwa/heartbeat"
import { TAE_REQUEST_TIMEOUT_MS } from "@/components/combustibles/field-load/request-timeout"
import type { FieldLoadEnqueuer, FieldLoadSubmitter, SubmitOutcome } from "@/components/combustibles/field-load/types"

/**
 * Tiempo máximo de una llamada de red desde terreno (auditoría 2026-12-03,
 * UIUX-10). Con las barras de señal «colgadas» —hay cobertura pero no pasa
 * tráfico— un `fetch` puede quedarse minutos sin responder y el formulario queda
 * bloqueado sin salida. Pasado este plazo la carga se encola y se reintenta sola.
 */

export const TAE_TIMEOUT_MESSAGE = "La conexión no respondió a tiempo; la carga se reintentará sola."

/**
 * Ritmo de subida más lento que se le tolera a la señal de una faena: ~32 kbit/s,
 * un EDGE o GPRS débil (revisión 2026-12-08, M5). El plazo fijo de 20 s cubría
 * también la subida de las fotos: una carga con 3 o 4 fotos (1–2 MB) no alcanzaba
 * a subir con señal débil, se cortaba, volvía a la cola y el reintento de cada
 * 45 s la cortaba igual, sin terminar nunca.
 */
const SLOWEST_UPLOAD_BYTES_PER_SECOND = 4 * 1024

/**
 * Tope del plazo: alcanza para ~2,3 MB al ritmo mínimo. Más allá, con la señal
 * colgada, la carga quedaría «Enviando…» indefinidamente; igual hay salida
 * («Guardar y enviar después») y el reintento de la cola sigue solo.
 */
const MAX_SUBMIT_TIMEOUT_MS = 10 * 60_000

/**
 * Plazo de un envío según lo que hay que subir: los 20 s de siempre para que el
 * servidor conteste, más lo que tarda el cuerpo al ritmo más lento tolerado. Un
 * cuerpo sin fotos conserva el plazo corto (UIUX-10: la señal colgada se detecta
 * pronto). Reintentar tras un corte no duplica: la carga lleva su
 * `clientSubmissionId` y el servidor devuelve la que ya registró.
 */
export function taeSubmitTimeoutMs(bodyBytes: number): number {
  const uploadMs = Math.ceil((Math.max(0, bodyBytes) / SLOWEST_UPLOAD_BYTES_PER_SECOND) * 1000)
  return Math.min(TAE_REQUEST_TIMEOUT_MS + uploadMs, MAX_SUBMIT_TIMEOUT_MS)
}

export class TaeSubmissionError extends Error {
  constructor(message: string, readonly retryable: boolean, readonly field?: string) {
    super(message)
    this.name = "TaeSubmissionError"
  }
}

function isQuotaExceeded(error: unknown) {
  return error instanceof DOMException && error.name === "QuotaExceededError"
}

/** El corte lo puso el navegador por tiempo o por red, no el servidor: no es un rechazo. */
export function isTaeAbortError(error: unknown): boolean {
  if (typeof error !== "object" || error === null || !("name" in error)) return false
  const name = (error as { name: unknown }).name
  return name === "TimeoutError" || name === "AbortError"
}

/**
 * Las cargas encoladas antes de este cambio traían `loadedAt` (hora del
 * dispositivo). Ahora el servidor sella la hora y solo acepta la del
 * dispositivo si el envío declara `offline: true`: se traduce el formato
 * antiguo para que una carga pendiente no pierda la hora real en que se hizo.
 */
export function normalizeQueuedPayload(payload: Record<string, unknown>): Record<string, unknown> {
  if (payload.offline !== undefined || typeof payload.loadedAt !== "string") return payload
  const { loadedAt, ...rest } = payload
  return { ...rest, offline: true, capturedAt: loadedAt }
}

/**
 * Avisa a TI cómo está la cola de TAE de este teléfono. En segundo plano y sin
 * lanzar nunca (ver `lib/pwa/heartbeat.ts`). `force` es sólo para la apertura.
 *
 * `failed` ya significa «el servidor lo rechazó»: `sendQueued` devuelve a
 * `pending` todo error de red, así que aquí no hay que separar nada.
 */
export async function reportTaeHeartbeat(force: boolean): Promise<void> {
  try {
    const [counts, pending, failed, accessToken] = await Promise.all([
      countTaeQueue(), getPendingTaeSubmissions(), getFailedTaeSubmissions(), getTaeAccessToken(),
    ])
    const unsent = [...pending, ...failed]
    let lastAttemptAt: string | null = null
    let lastError: { at: string; message: string } | null = null
    for (const item of unsent) {
      if (item.attempts > 0 && (lastAttemptAt === null || item.updatedAt > lastAttemptAt)) lastAttemptAt = item.updatedAt
      if (item.lastError && (lastError === null || item.updatedAt > lastError.at)) lastError = { at: item.updatedAt, message: item.lastError }
    }
    const snapshot: QueueSnapshot = {
      pending: counts.pending + counts.syncing,
      failed: counts.failed,
      oldestPendingAt: pending.length > 0 ? pending.reduce((oldest, item) => (item.createdAt < oldest ? item.createdAt : oldest), pending[0]!.createdAt) : null,
      lastAttemptAt,
      lastError: lastError?.message ?? null,
    }
    await sendHeartbeat("tae", getOrCreateDeviceId("tae"), snapshot, { linkToken: accessToken ?? undefined }, { force })
  } catch {
    // El aviso nunca puede romper el envío.
  }
}

export async function sendQueued(item: { id: string; accessToken: string; payload: Record<string, unknown>; evidence: QueuedTaeEvidence[]; attempts: number }) {
  try {
    return await sendQueuedAttempt(item)
  } finally {
    // Éxito o fallo, el estado de la cola cambió: aviso no forzado (con freno).
    void reportTaeHeartbeat(false)
  }
}

async function sendQueuedAttempt(item: { id: string; accessToken: string; payload: Record<string, unknown>; evidence: QueuedTaeEvidence[]; attempts: number }) {
  await updateTaeSubmission(item.id, { status: "syncing", attempts: item.attempts + 1 })
  const form = new FormData()
  const payloadJson = JSON.stringify(normalizeQueuedPayload(item.payload))
  form.set("accessToken", item.accessToken)
  form.set("payload", payloadJson)
  let bodyBytes = payloadJson.length + item.accessToken.length
  for (const evidence of item.evidence) {
    form.set(evidence.kind, new File([evidence.blob], evidence.fileName, { type: evidence.blob.type }))
    bodyBytes += evidence.blob.size
  }
  try {
    const response = await fetch("/api/tae/submit", { method: "POST", body: form, signal: AbortSignal.timeout(taeSubmitTimeoutMs(bodyBytes)) })
    if (!response.ok) {
      const body = await response.json().catch(() => ({})) as { message?: string; field?: string }
      const retryable = response.status === 408 || response.status === 429 || response.status >= 500
      const message = body.message ?? "No se pudo sincronizar"
      await updateTaeSubmission(item.id, { status: retryable ? "pending" : "failed", lastError: message, lastErrorField: body.field })
      throw new TaeSubmissionError(message, retryable, body.field)
    }
    const body = await response.json() as { ok: boolean; message?: string; data?: { publicResultToken: string } }
    if (!body.ok || !body.data?.publicResultToken) {
      const message = body.message ?? "No se pudo sincronizar"
      await updateTaeSubmission(item.id, { status: "failed", lastError: message })
      throw new TaeSubmissionError(message, false)
    }
    await updateTaeSubmission(item.id, { status: "synced", publicResultToken: body.data.publicResultToken, syncedAt: new Date().toISOString() })
    return body.data.publicResultToken
  } catch (error) {
    // Un corte por tiempo es un error de red: la carga no se pierde, vuelve a la
    // cola con su hora de captura y se reintenta sola (UIUX-10).
    if (error instanceof TaeSubmissionError) throw error
    await updateTaeSubmission(item.id, {
      status: "pending",
      lastError: isTaeAbortError(error) ? TAE_TIMEOUT_MESSAGE : error instanceof Error ? error.message : "Sin conexión",
    })
    throw error
  }
}

/**
 * Guarda la carga en el teléfono sin intentar el envío. Es la salida que ofrece
 * «Guardar y enviar después»: nunca hay un estado sin botón que hacer.
 */
async function enqueuePublic(
  accessToken: string,
  refreshQueue: () => Promise<void>,
  payload: Record<string, unknown>,
  evidence: QueuedTaeEvidence[],
  /** Hora en que el operador mandó la carga, no la de cuando el envío se rindió (M5: el plazo ahora puede durar minutos). */
  capturedAt: string,
): Promise<SubmitOutcome> {
  // La misma carga ya está en la cola: «Guardar y enviar después» mientras el
  // envío directo seguía en vuelo, y ese envío acaba de rendirse (M6). Pisarla
  // le cambiaría la hora y los intentos, y la devolvería a «pendiente» aunque
  // la cola ya la estuviera subiendo.
  const queued = await getTaeSubmission(String(payload.clientSubmissionId)).catch(() => null)
  if (queued) {
    await refreshQueue()
    return { kind: "queued" }
  }
  // No se puede afirmar «guardado» si el navegador no logró escribir las
  // fotos: QuotaExceededError bloquea con un mensaje explícito (decisión de Fase 0).
  try {
    await enqueueTaeSubmission(accessToken, { ...payload, offline: true, capturedAt }, evidence)
    void registerTaeBackgroundSync()
  } catch (error) {
    return { kind: "failed", message: isQuotaExceeded(error)
      ? "No hay espacio en este teléfono para guardar las fotos. Libera espacio e inténtalo de nuevo."
      : "No se pudo guardar la carga en este teléfono. Inténtalo nuevamente." }
  }
  await refreshQueue()
  return { kind: "queued" }
}

/**
 * Envío de la PWA pública. En línea va directo; sin señal, o si el servidor no
 * responde, la carga queda en la cola del dispositivo con la hora de captura
 * (`offline: true`, S-5) y se reenvía sola. Un rechazo del servidor NO se
 * encola: vuelve al formulario con el motivo para corregirlo.
 */
export function createPublicSubmitter(accessToken: string, refreshQueue: () => Promise<void>): FieldLoadSubmitter {
  return async (payload, evidence) => {
    const capturedAt = new Date().toISOString()
    if (!navigator.onLine) return enqueuePublic(accessToken, refreshQueue, payload, evidence, capturedAt)
    try {
      const token = await sendQueued({ id: String(payload.clientSubmissionId), accessToken, payload, evidence, attempts: 0 })
      return { kind: "sent", href: `/tae/resultado/${token}` }
    } catch (error) {
      if (error instanceof TaeSubmissionError && !error.retryable) return { kind: "rejected", message: error.message, field: error.field }
      return enqueuePublic(accessToken, refreshQueue, payload, evidence, capturedAt)
    }
  }
}

/**
 * Encola sin enviar. Lo usa «Guardar y enviar después» del paso final: con la
 * señal colgada el operador deja la carga a salvo en vez de esperar a un envío
 * que puede no terminar nunca (UIUX-10).
 */
export function createPublicEnqueuer(accessToken: string, refreshQueue: () => Promise<void>): FieldLoadEnqueuer {
  return async (payload, evidence) => enqueuePublic(accessToken, refreshQueue, payload, evidence, new Date().toISOString())
}
