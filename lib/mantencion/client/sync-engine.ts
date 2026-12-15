import { canSync, getAccount, markAccountNeedsLogin } from "./accounts"
import { postMechanicRequest, postObservationReply, postPartsNote, postRecord, postWorkOrderOp, postWorkshopUpdate, uploadPhoto, type ApiFailure } from "./api"
import { refreshCatalog } from "./catalog-sync"
import { emit } from "./events"
import { getPhotos, resetUploaded, setPhotoUploaded } from "./photo-store"
import {
  backoffMs, claimForSending, listQueue, markAuthorNeedsLogin, markNetworkRetry, markRecordSent, markRejected, markRetry,
  markSimpleSent, networkBackoffMs, pruneSent,
} from "./queue"
import { waitsForDependency } from "./queue-order"
import { reportReachable } from "./signal"
import type { DeviceAccount, QueueItem, QueueRecordItem } from "./types"

/**
 * Motor de sincronización. Un solo sincronizador a la vez (cerrojo en memoria y
 * `navigator.locks` entre pestañas). Cada elemento de la cola se envía con la
 * credencial de SU autor, en el orden en que se creó:
 *
 *   registro → sube cada foto (PUT idempotente) y luego el POST con su id;
 *   taller / respuesta / OT / nota de pedido / pedido a la jefatura → un POST (el de taller espera a que su registro llegue;
 *   los de OT, las notas de pedido y los registros enlazados a una OT guardan su orden: ver queue-order.ts).
 *
 * Lo que decide cada respuesta está en `lib/mantencion/contracts.ts`
 * (`SyncRecordResponse`): 401/403 pide entrar de nuevo; 409/422 es un rechazo
 * definitivo que se conserva; red, 408, 429 y 5xx reintentan con backoff.
 */

export interface SyncDeps {
  fetchImpl?: typeof fetch
  now?: () => number
  /** Pruebas: no refrescar el catálogo tras enviar. */
  skipCatalogRefresh?: boolean
}

export interface SyncReport {
  sent: number
  rejected: number
  retried: number
  /** Autores cuya credencial no sirve: sus elementos esperan que entren de nuevo. */
  needsLogin: string[]
  /**
   * Cuentas cuya credencial la plataforma revocó (401 `device_revoked`). Sólo esas dicen «Acceso revocado»; las demás cuentas de
   * este teléfono siguen por «Falta entrar» (UI-APP-34).
   */
  revokedUserIds: string[]
  /** Epoch ms del próximo intento que conviene programar; `null` si no hay ninguno con espera. */
  nextAttemptAt: number | null
  /** Otra sincronización ya estaba corriendo. */
  busy: boolean
  /** Si la pasada reventó (un error local, no del servidor): qué pasó. La pasada se reprograma (APP-10). */
  error?: string
}

type Outcome = "sent" | "rejected" | "retry" | "auth" | "revoked" | "network"

/** Un informe nuevo cada vez: los arreglos que llevan (`needsLogin`, `revokedUserIds`) no pueden compartirse entre pasadas. */
const emptyReport = (): SyncReport => ({ sent: 0, rejected: 0, retried: 0, needsLogin: [], revokedUserIds: [], nextAttemptAt: null, busy: false })

/** Espera antes de reintentar una pasada que reventó. Más que el backoff de un elemento: el fallo no es de red. */
export const FAILED_PASS_RETRY_MS = 30_000

/**
 * Fallas de red seguidas desde que hubo señal: escalan la espera (`networkBackoffMs`) sin contar intentos (APP4-3).
 * Vive en memoria: al recargar la página vuelve a empezar en 5 s. Lo pone en cero la plataforma cuando contesta
 * (cualquier respuesta del servidor) y el evento `online`.
 */
let networkFailures = 0

/** Vuelve la señal (evento `online`): la próxima falla de red espera 5 s otra vez. */
export function resetNetworkBackoff(): void {
  networkFailures = 0
}

let running: Promise<SyncReport> | null = null

export function runSync(deps: SyncDeps = {}): Promise<SyncReport> {
  if (running) return running
  running = withCrossTabLock(() => syncPass(deps))
    .catch((cause: unknown): SyncReport => failedPass(cause))
    .finally(() => { running = null; emit("queue") })
  return running
}

/**
 * Una pasada que reventó no se traga: el informe dice qué pasó y programa el próximo intento. Antes devolvía
 * un informe vacío sin `nextAttemptAt`, y la pasada fallida no quedaba registrada ni reprogramada (APP-10).
 */
function failedPass(cause: unknown): SyncReport {
  const message = cause instanceof Error && cause.message ? cause.message : "La sincronización falló."
  return { ...emptyReport(), error: message, nextAttemptAt: Date.now() + FAILED_PASS_RETRY_MS }
}

async function withCrossTabLock(work: () => Promise<SyncReport>): Promise<SyncReport> {
  const locks = typeof navigator === "undefined" ? undefined : navigator.locks
  if (!locks?.request) return work()
  const result = await locks.request("mant-sync", { ifAvailable: true }, async (lock) => (lock ? work() : null))
  return result ?? { ...emptyReport(), busy: true }
}

function failureMessage(failure: ApiFailure): string {
  return failure.message
}

function retryDelay(item: QueueItem, failure: ApiFailure | null, now: number): number {
  const wait = backoffMs(item.attempts - 1)
  const asked = failure?.kind === "retry" ? failure.retryAfterMs ?? 0 : 0
  return now + Math.max(wait, asked)
}

async function settleFailure(item: QueueItem, failure: ApiFailure, account: DeviceAccount, now: number): Promise<Outcome> {
  // Cualquier respuesta de la plataforma (aunque sea un rechazo o un 401) prueba que hay red: la escala de espera vuelve a empezar.
  if (!(failure.kind === "retry" && failure.network)) networkFailures = 0
  if (failure.kind === "forbidden") {
    // Falta un permiso de la cuenta, no venció la sesión: volver a entrar falla igual. Antes, lo que no era
    // registro ni nota de pedido esperaba a «entrar de nuevo», y al entrar volvía a dar el mismo 403 (APP-4,
    // informe 26-11). Ahora todo se rechaza a la vista con el motivo del servidor, y se puede descartar.
    await markRejected(item.id, failureMessage(failure), null)
    return "rejected"
  }
  if (failure.kind === "auth") {
    // Si otra pestaña o la renovación cambió la credencial durante la pasada, el 401 es de la vieja: la nueva
    // sigue sirviendo y el elemento se reintenta ya con ella (APPN-7).
    const current = await getAccount(account.userId)
    if (current && current.token !== account.token) {
      await markRetry(item.id, failureMessage(failure), now + 1_000)
      return "retry"
    }
    await markAccountNeedsLogin(account.userId)
    await markAuthorNeedsLogin(account.userId)
    return failure.code === "device_revoked" ? "revoked" : "auth"
  }
  if (failure.kind === "reject") {
    await markRejected(item.id, failureMessage(failure), failure.field)
    return "rejected"
  }
  reportReachable(!failure.network)
  if (failure.network) {
    // Sin señal no hay veredicto del servidor: no cuenta como intento. La espera crece (5 s, 15 s, 1 min, 5 min, tope 15 min)
    // y vuelve a 5 s al volver la señal (APP4-3).
    const wait = networkBackoffMs(networkFailures)
    networkFailures++
    await markNetworkRetry(item.id, failureMessage(failure), now + wait)
    return "network"
  }
  await markRetry(item.id, failureMessage(failure), retryDelay(item, failure, now))
  return "retry"
}

async function uploadMissingPhotos(item: QueueRecordItem, account: DeviceAccount, deps: SyncDeps): Promise<ApiFailure | "missing" | null> {
  const photos = await getPhotos(item.photoIds)
  for (const photo of photos) {
    if (!photo) return "missing"
    if (photo.uploaded) continue
    const result = await uploadPhoto(account.token, photo, deps.fetchImpl)
    if (result.kind !== "ok") return result
    await setPhotoUploaded(photo.id, true)
  }
  return null
}

async function sendRecord(item: QueueRecordItem, account: DeviceAccount, deps: SyncDeps, now: number): Promise<Outcome> {
  // Una vez por pasada se permite re-subir las fotos si el servidor dice que no las tiene (`missing_photos`).
  for (let round = 0; round < 2; round++) {
    const uploaded = await uploadMissingPhotos(item, account, deps)
    if (uploaded === "missing") {
      await markRejected(item.id, "Faltan fotos en el teléfono. Corrige el registro y vuelve a sacarlas.", "photos")
      return "rejected"
    }
    if (uploaded) {
      // Una foto que el servidor no acepta (formato, tamaño, huella) es un rechazo con su motivo, no un reintento.
      return settleFailure(item, uploaded, account, now)
    }
    const result = await postRecord(account.token, item.payload, deps.fetchImpl)
    if (result.kind === "ok") {
      reportReachable(true)
      networkFailures = 0
      await markRecordSent(item.id, result.value)
      return "sent"
    }
    if (result.kind === "reject" && result.code === "missing_photos") {
      await resetUploaded(item.photoIds)
      if (round === 0) continue
      // Segunda vez seguida: la causa es permanente (la foto es de otro autor o ya está
      // en otro registro). Reintentar cada 15 min no la arregla; queda «Por corregir»
      // para que el mecánico la revise o descarte el registro.
      await markRejected(item.id, result.message, "photos")
      return "rejected"
    }
    return settleFailure(item, result, account, now)
  }
  return "retry"
}

async function sendOne(item: QueueItem, account: DeviceAccount, deps: SyncDeps, now: number): Promise<Outcome> {
  if (item.type === "record") return sendRecord(item, account, deps, now)
  const result = item.type === "workshop"
    ? await postWorkshopUpdate(account.token, item.payload, deps.fetchImpl)
    : item.type === "ot"
      ? await postWorkOrderOp(account.token, item.payload, deps.fetchImpl)
      : item.type === "parts_note"
        ? await postPartsNote(account.token, item.payload, deps.fetchImpl)
        : item.type === "request"
          ? await postMechanicRequest(account.token, item.payload, deps.fetchImpl)
          : await postObservationReply(account.token, item.payload, deps.fetchImpl)
  if (result.kind === "ok") {
    reportReachable(true)
    networkFailures = 0
    // Un pedido de OT que el servidor ya tenía (F95) lo dice: la app lo muestra «Ya estaba pedida», no como una OT nueva.
    await markSimpleSent(item.id, result.receivedAt ?? null, item.type === "request" ? result.value?.alreadyRequested ?? null : null)
    return "sent"
  }
  return settleFailure(item, result, account, now)
}

async function syncPass(deps: SyncDeps): Promise<SyncReport> {
  const now = deps.now?.() ?? Date.now()
  const report: SyncReport = emptyReport()
  const queue = await listQueue()
  const blocked = new Set<string>()
  const sentBy = new Set<string>()

  for (const item of queue) {
    if (item.status !== "pending" || item.nextAttemptAt > now || blocked.has(item.authorUserId)) continue
    if (waitsForDependency(item, queue)) continue

    const account = await getAccount(item.authorUserId)
    if (!account || !canSync(account, now)) {
      await markAuthorNeedsLogin(item.authorUserId)
      if (account) await markAccountNeedsLogin(account.userId)
      blocked.add(item.authorUserId)
      report.needsLogin.push(item.authorUserId)
      continue
    }
    const claimed = await claimForSending(item.id)
    if (!claimed) continue

    // Un fallo inesperado (un error local, no del servidor) nunca deja el envío «enviando» ni lo descarta: reintenta con espera.
    const outcome = await sendOne(claimed, account, deps, now).catch(async (cause): Promise<Outcome> => {
      await markRetry(claimed.id, cause instanceof Error && cause.message ? cause.message : "No pudimos enviarlo. Se reintenta solo.", retryDelay(claimed, null, now))
      return "retry"
    })
    if (outcome === "sent") { report.sent++; sentBy.add(account.userId) }
    else if (outcome === "rejected") report.rejected++
    else if (outcome === "retry") report.retried++
    else if (outcome === "auth" || outcome === "revoked") {
      blocked.add(account.userId)
      report.needsLogin.push(account.userId)
      if (outcome === "revoked" && !report.revokedUserIds.includes(account.userId)) report.revokedUserIds.push(account.userId)
    }
    else if (outcome === "network") { report.retried++; break }
  }

  if (report.sent > 0) {
    await pruneSent(now)
    if (!deps.skipCatalogRefresh) await Promise.all([...sentBy].map((userId) => refreshCatalog(userId, { withOthers: false, fetchImpl: deps.fetchImpl })))
  }
  const remaining = (await listQueue()).filter((item) => item.status === "pending")
  const delayed = remaining.filter((item) => item.nextAttemptAt > now).map((item) => item.nextAttemptAt)
  // Si algo llegó, lo que quedaba esperándolo (una actualización de taller tras su registro, una operación de OT tras la anterior) sale enseguida.
  if (report.sent > 0 && remaining.length > 0) report.nextAttemptAt = now + 1_000
  else report.nextAttemptAt = delayed.length > 0 ? Math.min(...delayed) : null
  return report
}

export interface SyncLoop {
  /** Pide una pasada pronto (al guardar, al volver la señal…). */
  kick(): void
  stop(): void
}

const POLL_MS = 60_000

/**
 * Dispara la sincronización: al abrir, al volver la señal, al volver a la app,
 * cuando el service worker avisa y cada 60 s mientras haya algo pendiente. Entre
 * medio reprograma el próximo intento según el backoff de cada elemento.
 */
export function startSyncLoop(onReport?: (report: SyncReport) => void): SyncLoop {
  let stopped = false
  let timer: ReturnType<typeof setTimeout> | null = null

  const schedule = (report: SyncReport | null) => {
    if (stopped) return
    if (timer) clearTimeout(timer)
    const due = report?.nextAttemptAt != null ? Math.max(1_000, Math.min(report.nextAttemptAt - Date.now(), POLL_MS)) : POLL_MS
    timer = setTimeout(() => { void tick() }, due)
  }
  const tick = async () => {
    if (stopped) return
    if (typeof navigator !== "undefined" && navigator.onLine === false) { schedule(null); return }
    const queue = await listQueue().catch(() => [])
    if (!queue.some((item) => item.status === "pending")) { schedule(null); return }
    const report = await runSync()
    if (!report.busy) onReport?.(report)
    schedule(report)
  }
  const kick = () => { void tick() }
  const onOnline = () => { resetNetworkBackoff(); kick() }
  const onVisible = () => { if (document.visibilityState === "visible") kick() }
  const onMessage = (event: MessageEvent) => { if ((event.data as { type?: string } | null)?.type === "mant-sync") kick() }

  window.addEventListener("online", onOnline)
  document.addEventListener("visibilitychange", onVisible)
  navigator.serviceWorker?.addEventListener("message", onMessage)
  kick()

  return {
    kick,
    stop() {
      stopped = true
      if (timer) clearTimeout(timer)
      window.removeEventListener("online", onOnline)
      document.removeEventListener("visibilitychange", onVisible)
      navigator.serviceWorker?.removeEventListener("message", onMessage)
    },
  }
}

