import { canSync, getAccount } from "./accounts"
import { getPublishedVersion } from "./api"
import { SW_SCOPE } from "./pwa"

/**
 * Actualización automática de la app del mecánico.
 *
 * Una PWA instalada casi nunca se carga de cero: el sistema la deja suspendida y la retoma, así que un teléfono
 * podía pasar semanas con el código de un deploy anterior. Aquí la app abierta consulta qué versión publicó el
 * servidor (`GET /api/mantencion/sync/version`, con la credencial del dispositivo) y, si es otra, le pide al service
 * worker que guarde el HTML nuevo y recarga. Las reglas que no se negocian:
 *
 *  - **Nunca a mitad de algo.** Quien llama pasa `canReload`; se consulta justo antes de recargar y, si dice que no,
 *    no se recarga. El intento se libera para repetirlo cuando el mecánico vuelva al inicio.
 *  - **Nunca hacia algo peor.** El worker sólo da `ok` si guardó un HTML que trae la versión esperada. Una sesión
 *    vencida (redirección al login) o un servidor a medio deploy (HTML de la versión vieja) dan `false` y no se recarga.
 *  - **Nunca en bucle.** El intento se anota ANTES de descargar y la misma versión no se reintenta antes de
 *    `UPDATE_RETRY_MS`. Si no se puede anotar el freno, no se recarga.
 *  - **Nada se pierde.** Cola, borradores y fotos viven en IndexedDB, y lo que quedó «enviando» vuelve a pendiente al
 *    abrir (`resetInterruptedSending`): recargar es lo mismo que cerrar y abrir la app.
 *
 * La autorización sigue en el servidor: esta consulta y cada envío exigen la credencial del dispositivo.
 */

/** No se reintenta la misma versión antes de esto (freno contra un bucle de recargas). */
export const UPDATE_RETRY_MS = 10 * 60_000
/** Cuánto espera la app a que el worker guarde el HTML nuevo. El worker contesta antes (15 s). */
export const REFRESH_SHELL_TIMEOUT_MS = 20_000
/** `sessionStorage`: sobrevive a la recarga (justo lo que hace falta) y no a un arranque en frío, que ya trae lo nuevo. */
export const UPDATE_ATTEMPT_KEY = "mant-update-attempt"

/** La versión de desarrollo no se actualiza nunca: cambia en cada reinicio del servidor y no hay shell que renovar. */
const DEV_VERSION = "dev"

/**
 * ¿El servidor publica otro build que el que corre esta página? Cualquier diferencia cuenta (también volver a uno
 * anterior tras un rollback), salvo `dev` o una versión vacía.
 */
export function isOtherBuild(running: string, published: string | null | undefined): published is string {
  if (!running || !published) return false
  if (running === DEV_VERSION || published === DEV_VERSION) return false
  return running !== published
}

/**
 * La versión que el servidor publica ahora. `null` si no se pudo saber: sin señal, sin una credencial vigente en el
 * teléfono, el servidor caído o con el módulo apagado (401/403/429/5xx), un cuerpo que no es una versión, o más de 10 s.
 * Nunca lanza: una consulta fallida no es motivo para nada.
 */
export async function fetchPublishedVersion(userId: string, fetchImpl: typeof fetch = fetch, now = Date.now()): Promise<string | null> {
  try {
    if (typeof navigator !== "undefined" && navigator.onLine === false) return null
    const account = await getAccount(userId)
    if (!account || !canSync(account, now)) return null
    const result = await getPublishedVersion(account.token, fetchImpl)
    return result.kind === "ok" ? result.value : null
  } catch {
    return null
  }
}

interface Attempt { version: string; at: number }

function readAttempt(): Attempt | null {
  try {
    const raw = sessionStorage.getItem(UPDATE_ATTEMPT_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<Attempt> | null
    return typeof parsed?.version === "string" && typeof parsed.at === "number" && Number.isFinite(parsed.at)
      ? { version: parsed.version, at: parsed.at }
      : null
  } catch {
    return null
  }
}

/** Anota el intento. `false` si el teléfono no deja guardarlo: sin freno no se arriesga un bucle. */
function noteAttempt(version: string, now: number): boolean {
  try {
    sessionStorage.setItem(UPDATE_ATTEMPT_KEY, JSON.stringify({ version, at: now }))
    return true
  } catch {
    return false
  }
}

function clearAttempt(): void {
  try { sessionStorage.removeItem(UPDATE_ATTEMPT_KEY) } catch { /* nada que limpiar */ }
}

/** ¿Esta versión ya se intentó hace menos de `UPDATE_RETRY_MS`? Un reloj que saltó para atrás también frena. */
export function isRetryBraked(version: string, now = Date.now()): boolean {
  const last = readAttempt()
  return last !== null && last.version === version && Math.abs(now - last.at) < UPDATE_RETRY_MS
}

/**
 * Le pide al service worker activo que guarde el HTML de la app y confirme que trae `expected`. `true` sólo si el
 * worker confirmó. Sin worker activo (primera carga, desarrollo, navegador sin soporte), o si un worker anterior a
 * esta función no contesta, vence a los 20 s y da `false`.
 */
export async function refreshShell(expected: string, timeoutMs = REFRESH_SHELL_TIMEOUT_MS): Promise<boolean> {
  try {
    if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return false
    const worker = (await navigator.serviceWorker.getRegistration(SW_SCOPE))?.active
    if (!worker) return false
    return await new Promise<boolean>((resolve) => {
      const channel = new MessageChannel()
      const timer = setTimeout(() => finish(false), timeoutMs)
      function finish(ok: boolean) {
        clearTimeout(timer)
        channel.port1.close()
        resolve(ok)
      }
      channel.port1.onmessage = (event: MessageEvent) => finish((event.data as { ok?: unknown } | null)?.ok === true)
      worker.postMessage({ type: "refresh-shell", expected }, [channel.port2])
    })
  } catch {
    return false
  }
}

export type UpdateOutcome = "reloaded" | "braked" | "blocked" | "not-saved" | "no-brake"

export interface ApplyUpdateDeps {
  now?: number
  /** Pruebas: reemplaza la petición al worker. */
  refresh?: (expected: string) => Promise<boolean>
  /** Pruebas: reemplaza `window.location.reload()`. */
  reload?: () => void
}

/**
 * Aplica la actualización a `target` (la versión que publica el servidor):
 *
 *  1. Con el freno activo para esa versión, no hace nada.
 *  2. Si `canReload()` dice que no (registro abierto, diálogo, etc.), tampoco: no se descarga nada.
 *  3. Anota el intento ANTES de descargar (dos llamadas seguidas no pueden salir ambas) y pide al worker que guarde el
 *     HTML nuevo. Si no lo guardó (`false`), el intento queda anotado: el freno vale 10 min.
 *  4. Con el HTML guardado vuelve a preguntar `canReload()`: pasaron hasta 20 s y el mecánico pudo abrir un registro.
 *     Si ya no se puede, libera el intento para recargar en cuanto vuelva al inicio.
 *  5. Recarga.
 */
export async function applyUpdate(target: string, canReload: () => boolean, deps: ApplyUpdateDeps = {}): Promise<UpdateOutcome> {
  const now = deps.now ?? Date.now()
  if (isRetryBraked(target, now)) return "braked"
  if (!canReload()) return "blocked"
  if (!noteAttempt(target, now)) return "no-brake"
  const saved = await (deps.refresh ?? refreshShell)(target)
  if (!saved) return "not-saved"
  if (!canReload()) {
    clearAttempt()
    return "blocked"
  }
  ;(deps.reload ?? (() => window.location.reload()))()
  return "reloaded"
}
