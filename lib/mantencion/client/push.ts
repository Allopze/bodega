/**
 * Avisos al teléfono (web push) de la app del mecánico: llamadas a `/api/mantencion/push` con la credencial de
 * dispositivo y la marca local de a nombre de quién quedó la suscripción de este teléfono.
 *
 * Las piezas del navegador (permiso, `pushManager`) son comunes con la plataforma y viven en `lib/push/client.ts`.
 */

import { bestEffort, browserSupportsPush, unsubscribeBrowser } from "@/lib/push/client"
import { SW_SCOPE } from "./pwa"

export const PUSH_URL = "/api/mantencion/push"
const TIMEOUT_MS = 20_000
/**
 * Marca local: de quién es la suscripción de ESTE teléfono. Un teléfono compartido queda con el último que activó los
 * avisos (el servidor reasigna), así que otra cuenta ve «Activar» aunque el navegador ya tenga una suscripción.
 */
const OWNER_KEY = "mant-push-owner"

export interface PushConfig { enabled: boolean; publicKey: string | null }

export type PushCall<T> =
  | { kind: "ok"; value: T }
  /** 401: la credencial venció o la revocaron; hay que entrar de nuevo. */
  | { kind: "auth"; message: string }
  | { kind: "error"; message: string }

const NETWORK = "Sin señal o la plataforma no responde."

async function call<T>(init: RequestInit, token: string, read: (body: Record<string, unknown> | null) => T | null, fetchImpl: typeof fetch): Promise<PushCall<T>> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS)
  try {
    const response = await fetchImpl(PUSH_URL, {
      ...init,
      headers: { ...(init.headers as Record<string, string> | undefined), Authorization: `Bearer ${token}` },
      credentials: "omit",
      signal: controller.signal,
    })
    let body: Record<string, unknown> | null = null
    try {
      const parsed: unknown = await response.json()
      body = parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : null
    } catch { body = null }
    if (response.status === 401) return { kind: "auth", message: typeof body?.message === "string" ? body.message : "La sesión venció. Entra de nuevo con señal." }
    if (!response.ok) return { kind: "error", message: typeof body?.message === "string" ? body.message : "No pudimos completar el cambio de avisos. Inténtalo de nuevo." }
    const value = read(body)
    return value === null ? { kind: "error", message: "La plataforma respondió algo inesperado." } : { kind: "ok", value }
  } catch {
    return { kind: "error", message: NETWORK }
  } finally {
    clearTimeout(timer)
  }
}

/** ¿El servidor puede enviar avisos al teléfono y con qué clave se suscribe? */
export function getPushConfig(token: string, fetchImpl: typeof fetch = fetch): Promise<PushCall<PushConfig>> {
  return call({ method: "GET", cache: "no-store" }, token, (body) => {
    if (typeof body?.enabled !== "boolean") return null
    return { enabled: body.enabled, publicKey: typeof body.publicKey === "string" ? body.publicKey : null }
  }, fetchImpl)
}

/** Alta de la suscripción de este teléfono (el servidor lo liga a la credencial). */
export function registerPush(token: string, subscription: unknown, fetchImpl: typeof fetch = fetch): Promise<PushCall<true>> {
  return call({ method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(subscription) }, token, (body) => (body?.ok === true ? true : null), fetchImpl)
}

/** Baja de la suscripción de este teléfono. */
export function unregisterPush(token: string, endpoint: string, fetchImpl: typeof fetch = fetch): Promise<PushCall<true>> {
  return call({ method: "DELETE", headers: { "content-type": "application/json" }, body: JSON.stringify({ endpoint }) }, token, (body) => (body?.ok === true ? true : null), fetchImpl)
}

export function readPushOwner(): string | null {
  try { return localStorage.getItem(OWNER_KEY) } catch { return null }
}
export function writePushOwner(userId: string): void {
  try { localStorage.setItem(OWNER_KEY, userId) } catch { /* sin almacenamiento: la marca no es esencial */ }
}
export function clearPushOwner(): void {
  try { localStorage.removeItem(OWNER_KEY) } catch { /* idem */ }
}

/** Cuánto se espera, como mucho, antes de seguir con el cambio de cuenta o la salida: la baja nunca los retrasa más. */
export const RELEASE_PUSH_TIMEOUT_MS = 2_500

/**
 * Al CAMBIAR DE CUENTA o salir de la app, este teléfono deja de recibir los avisos de quien se va. Sin esto, en un teléfono
 * compartido los avisos de A seguirían sonando cuando entra B: la suscripción es del teléfono, no de la cuenta activa.
 *
 * Primero se quita la suscripción del navegador (local, sin red: es la garantía; el servicio de push contesta 404/410 al
 * siguiente envío y el servidor borra la fila) y luego se avisa al servidor con la credencial de quien la activó (la marca
 * local; si no hay, la de `leavingUserId`). Quien entra tendrá que activar los suyos. Mejor esfuerzo, con tope de tiempo:
 * no lanza ni bloquea nada.
 */
export async function releaseMantPush(leavingUserId?: string | null, timeoutMs = RELEASE_PUSH_TIMEOUT_MS): Promise<void> {
  await bestEffort(async () => {
    if (!browserSupportsPush()) return
    const endpoint = await unsubscribeBrowser(await navigator.serviceWorker.getRegistration(SW_SCOPE))
    const owner = readPushOwner() ?? leavingUserId ?? null
    clearPushOwner()
    if (!endpoint || !owner) return
    // Import dinámico: las cuentas viven en IndexedDB y este módulo también se carga donde no hacen falta.
    const { getAccount } = await import("./accounts")
    const account = await getAccount(owner)
    if (account?.token) await unregisterPush(account.token, endpoint)
  }, timeoutMs)
}
