import type {
  AppHistory,
  DeviceCredentialResponse,
  MantCatalog,
  MantCatalogOthers,
  ObservationReply,
  SyncMechanicRequest,
  SyncPartsNote,
  SyncRecord,
  SyncAuthCode,
  SyncRecordResponse,
  SyncWarning,
  VoidOwnNote,
  WorkOrderOpRequest,
  WorkshopUpdatePayload,
} from "../contracts"
import { isSyncAuthCode } from "../contracts"
import type { StoredPhoto } from "./types"

/**
 * Cliente HTTP de la sincronización. Una sola regla de clasificación para toda
 * la app (ver el comentario de `SyncRecordResponse`):
 *  - 401 → la credencial venció o la revocaron: `auth` (hay que entrar de nuevo).
 *  - 403 → falta un permiso de la cuenta: `forbidden`. Entrar de nuevo no lo
 *    arregla, así que no se pide login y se muestra el motivo del servidor.
 *  - red caída, 408, 429, 5xx → `retry` (backoff).
 *  - un 4xx con el JSON del servidor (`{ ok: false, code }` con un `code` de
 *    `SERVER_REJECT_CODES`; 409/422 incluidos) → `reject`: rechazo definitivo; el
 *    registro queda «Rechazado» con su motivo y nunca se descarta.
 *  - cualquier OTRO 4xx (un 404 HTML al reemplazar el contenedor, un 400/413 de un
 *    proxy, un cuerpo que no es JSON) → `retry`: no lo dijo nuestro servidor, así
 *    que no es un veredicto sobre el registro y condenarlo lo dejaría «Rechazado»
 *    sin que nadie haya mirado su contenido (APPN-5).
 */

export type ApiFailure =
  /** `device_revoked` / `session_expired` del 401 de sincronización; `revoked` lo da el arranque (403 de `requestCredential`). */
  | { kind: "auth"; status: number; message: string; code?: SyncAuthCode | "revoked" | null }
  | { kind: "forbidden"; status: 403; message: string }
  | { kind: "retry"; message: string; retryAfterMs: number | null; network: boolean }
  | { kind: "reject"; status: number; code: string | null; field: string | null; message: string }
export type ApiResult<T> = { kind: "ok"; value: T; receivedAt?: string } | ApiFailure

type FetchFn = typeof fetch

const DEFAULT_TIMEOUT_MS = 45_000
const PHOTO_TIMEOUT_MS = 120_000

export const NETWORK_MESSAGE = "Sin señal o la plataforma no responde."

/**
 * Los `code` con que los handlers de `/api/mantencion/sync/**` rechazan de forma
 * definitiva (`SyncRecordResponse`, `SyncWorkshopResponse`, `SyncWorkOrderResponse`,
 * `PhotoOutcome` y el 404 `not_found` de la foto). Los demás (`unauthorized`,
 * `forbidden`, `rate_limited`, `error`, `retry`) tienen su propio camino por estado.
 */
export const SERVER_REJECT_CODES: ReadonlySet<string> = new Set(["rejected", "invalid", "missing_photos", "not_found"])

export const UNEXPECTED_MESSAGE = "La plataforma respondió algo inesperado."

/** ¿El cuerpo es el rechazo que arma nuestro servidor (`{ ok: false, code }` con un código conocido)? */
function isServerRejection(body: Record<string, unknown> | null): boolean {
  return body?.ok === false && typeof body.code === "string" && SERVER_REJECT_CODES.has(body.code)
}

export function classifyStatus(status: number): "auth" | "forbidden" | "retry" | "reject" {
  if (status === 401) return "auth"
  if (status === 403) return "forbidden"
  if (status === 408 || status === 425 || status === 429 || status >= 500) return "retry"
  return "reject"
}

async function readJson(response: Response): Promise<Record<string, unknown> | null> {
  try {
    const body: unknown = await response.json()
    return body && typeof body === "object" ? (body as Record<string, unknown>) : null
  } catch {
    return null
  }
}

function messageFrom(body: Record<string, unknown> | null, fallback: string): string {
  const text = body?.message ?? body?.error
  return typeof text === "string" && text.trim() ? text : fallback
}

function retryAfter(response: Response): number | null {
  const raw = response.headers.get("retry-after")
  if (!raw) return null
  const seconds = Number(raw)
  return Number.isFinite(seconds) && seconds > 0 ? Math.min(seconds, 3600) * 1000 : null
}

async function failureFrom(response: Response, fallback: string): Promise<ApiFailure> {
  const body = await readJson(response)
  const message = messageFrom(body, fallback)
  // `code: "retry"` (p. ej. una foto que llegó alterada: 409) pide reenviar, no rendirse. Un 4xx que no
  // trae el JSON de rechazo del servidor tampoco es un veredicto: se reintenta con el backoff de siempre.
  // Sólo bajan un rechazo a reintento; 401/403 conservan su camino.
  const byStatus = classifyStatus(response.status)
  if (byStatus === "reject" && body?.code !== "retry" && !isServerRejection(body)) {
    return { kind: "retry", message: `${UNEXPECTED_MESSAGE} (${response.status})`, retryAfterMs: retryAfter(response), network: false }
  }
  const kind = byStatus === "reject" && body?.code === "retry" ? "retry" : byStatus
  // `device_revoked` (401): jefatura revocó la credencial del teléfono. Se conserva el código para decir «Acceso revocado»
  // y no «sesión venció» (UI-APP-34). Un 401 sin código, o con otro, sigue siendo sesión vencida.
  if (kind === "auth") return { kind, status: response.status, message, code: isSyncAuthCode(body?.code) ? body.code : null }
  if (kind === "forbidden") return { kind, status: 403, message }
  if (kind === "retry") return { kind, message, retryAfterMs: retryAfter(response), network: false }
  return {
    kind,
    status: response.status,
    code: typeof body?.code === "string" ? body.code : null,
    field: typeof body?.field === "string" ? body.field : null,
    message,
  }
}

async function send(fetchImpl: FetchFn, url: string, init: RequestInit, timeoutMs: number): Promise<Response | ApiFailure> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    return await fetchImpl(url, { ...init, signal: controller.signal })
  } catch {
    return { kind: "retry", message: NETWORK_MESSAGE, retryAfterMs: null, network: true }
  } finally {
    clearTimeout(timer)
  }
}

function isFailure(value: Response | ApiFailure): value is ApiFailure {
  return !(value instanceof Response) && "kind" in value
}

function bearer(token: string): HeadersInit {
  return { Authorization: `Bearer ${token}` }
}

/** `POST /api/mantencion/dispositivo`: con la sesión de la plataforma (cookie), pide la credencial de este equipo. */
export async function requestCredential(deviceId: string, label: string, fetchImpl: FetchFn = fetch): Promise<ApiResult<DeviceCredentialResponse>> {
  const response = await send(fetchImpl, "/api/mantencion/dispositivo", {
    method: "POST",
    credentials: "same-origin",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ deviceId, label }),
  }, DEFAULT_TIMEOUT_MS)
  if (isFailure(response)) return response
  if (response.status === 401) return { kind: "auth", status: 401, message: "Tu sesión de la plataforma venció." }
  // Aquí el 403 viaja como `auth` a propósito: `bootstrap` lo usa para la pantalla «sin permiso»
  // (no hay app que abrir), que es distinto de un rechazo de envío durante el uso normal.
  if (response.status === 403) {
    // «revoked»: jefatura revocó un dispositivo después de que empezó esta sesión; hay que entrar de nuevo con contraseña.
    const body = await readJson(response)
    if (body?.code === "revoked") return { kind: "auth", status: 403, code: "revoked", message: messageFrom(body, "Tu acceso a la app fue revocado.") }
    return { kind: "auth", status: 403, message: "Tu cuenta no tiene permiso para usar la app de mantención." }
  }
  if (!response.ok) return failureFrom(response, "No pudimos preparar este teléfono.")
  const body = (await readJson(response)) as DeviceCredentialResponse | null
  if (!body?.token || !body.user?.id) return { kind: "retry", message: "La plataforma respondió algo inesperado.", retryAfterMs: null, network: false }
  return { kind: "ok", value: body }
}

export type CatalogFetch<T> = { notModified: true } | { notModified: false; etag: string | null; body: T }

async function getCatalog<T extends { version: string }>(token: string, etag: string | null, scope: "mias" | "todos", fetchImpl: FetchFn): Promise<ApiResult<CatalogFetch<T>>> {
  const headers: Record<string, string> = { ...(bearer(token) as Record<string, string>) }
  if (etag) headers["If-None-Match"] = etag
  const url = scope === "todos" ? "/api/mantencion/sync/catalogo?alcance=todos" : "/api/mantencion/sync/catalogo"
  const response = await send(fetchImpl, url, { method: "GET", headers, credentials: "omit" }, DEFAULT_TIMEOUT_MS)
  if (isFailure(response)) return response
  if (response.status === 304) return { kind: "ok", value: { notModified: true } }
  if (!response.ok) return failureFrom(response, "No pudimos actualizar los equipos.")
  const body = (await readJson(response)) as T | null
  if (!body?.version) return { kind: "retry", message: "La plataforma respondió algo inesperado.", retryAfterMs: null, network: false }
  return { kind: "ok", value: { notModified: false, etag: response.headers.get("etag") ?? `"${body.version}"`, body } }
}

export const fetchCatalog = (token: string, etag: string | null, fetchImpl: FetchFn = fetch) =>
  getCatalog<MantCatalog>(token, etag, "mias", fetchImpl)

export const fetchCatalogOthers = (token: string, etag: string | null, fetchImpl: FetchFn = fetch) =>
  getCatalog<MantCatalogOthers>(token, etag, "todos", fetchImpl)

/** `GET`: la versión de la app que el servidor tiene publicada (la consulta `app-update.ts`). */
export const VERSION_URL = "/api/mantencion/sync/version"
/** Diez segundos: es una consulta de un renglón; si no contesta, ya habrá otra ocasión. */
const VERSION_TIMEOUT_MS = 10_000
/** Un sha corto o la hora del build (ISO): letras, dígitos y `. : + - _`. Cualquier otra cosa no es una versión nuestra. */
const VERSION_SHAPE = /^[\w.:+-]{1,40}$/

/**
 * `GET /api/mantencion/sync/version` con la credencial del dispositivo. Sin caché (`no-store`): lo que importa es lo que
 * el servidor publica AHORA. Un cuerpo que no es `{ version: "<sha|hora>" }` es un reintento, no una versión.
 */
export async function getPublishedVersion(token: string, fetchImpl: FetchFn = fetch): Promise<ApiResult<string>> {
  const response = await send(fetchImpl, VERSION_URL, { method: "GET", headers: bearer(token), credentials: "omit", cache: "no-store" }, VERSION_TIMEOUT_MS)
  if (isFailure(response)) return response
  if (!response.ok) return failureFrom(response, "No pudimos consultar la versión de la app.")
  const version = (await readJson(response))?.version
  if (typeof version !== "string" || !VERSION_SHAPE.test(version)) {
    return { kind: "retry", message: UNEXPECTED_MESSAGE, retryAfterMs: null, network: false }
  }
  return { kind: "ok", value: version }
}

/** Rutas del historial de la flota: se centralizan aquí para ajustarlas en un solo lugar. */
export const HISTORY_URL = "/api/mantencion/sync/historial"
/** La miniatura (480 px): la galería del historial no necesita la original y así gasta menos datos y espacio. */
export const historyPhotoUrl = (photoId: string) => `/api/mantencion/sync/fotos/${encodeURIComponent(photoId)}?v=thumb`

/** `GET /api/mantencion/sync/historial`: 304 si el ETag sigue vigente. */
export async function getHistory(token: string, etag: string | null, fetchImpl: FetchFn = fetch): Promise<ApiResult<CatalogFetch<AppHistory>>> {
  const headers: Record<string, string> = { ...(bearer(token) as Record<string, string>) }
  if (etag) headers["If-None-Match"] = etag
  const response = await send(fetchImpl, HISTORY_URL, { method: "GET", headers, credentials: "omit" }, DEFAULT_TIMEOUT_MS)
  if (isFailure(response)) return response
  if (response.status === 304) return { kind: "ok", value: { notModified: true } }
  if (!response.ok) return failureFrom(response, "No pudimos actualizar el historial.")
  const body = (await readJson(response)) as AppHistory | null
  if (!body?.version || !body.byVehicle || typeof body.byVehicle !== "object") return { kind: "retry", message: "La plataforma respondió algo inesperado.", retryAfterMs: null, network: false }
  return { kind: "ok", value: { notModified: false, etag: response.headers.get("etag") ?? `"${body.version}"`, body } }
}

/** `GET /api/mantencion/sync/fotos/{id}`: la imagen de un registro del historial. */
export async function getPhoto(token: string, photoId: string, fetchImpl: FetchFn = fetch): Promise<ApiResult<Blob>> {
  const response = await send(fetchImpl, historyPhotoUrl(photoId), { method: "GET", headers: bearer(token), credentials: "omit" }, PHOTO_TIMEOUT_MS)
  if (isFailure(response)) return response
  if (!response.ok) return failureFrom(response, "No pudimos bajar la foto.")
  try {
    const blob = await response.blob()
    if (blob.size === 0) return { kind: "retry", message: "La plataforma respondió algo inesperado.", retryAfterMs: null, network: false }
    return { kind: "ok", value: blob }
  } catch {
    // Se cortó la descarga a medias: es falla de red.
    return { kind: "retry", message: NETWORK_MESSAGE, retryAfterMs: null, network: true }
  }
}

/** `PUT /api/mantencion/sync/fotos/{id}`: idempotente por id y sha256. */
export async function uploadPhoto(token: string, photo: StoredPhoto, fetchImpl: FetchFn = fetch): Promise<ApiResult<null>> {
  const form = new FormData()
  form.set("file", photo.blob, `${photo.id}.jpg`)
  form.set("meta", JSON.stringify({
    kind: photo.kind,
    sha256: photo.sha256,
    width: photo.width,
    height: photo.height,
    stampedAt: photo.stampedAt,
    takenAtExif: photo.takenAtExif,
    exif: photo.exif,
    deviceId: photo.deviceId,
  }))
  const response = await send(fetchImpl, `/api/mantencion/sync/fotos/${encodeURIComponent(photo.id)}`, {
    method: "PUT", headers: bearer(token), body: form, credentials: "omit",
  }, PHOTO_TIMEOUT_MS)
  if (isFailure(response)) return response
  if (response.ok) return { kind: "ok", value: null }
  return failureFrom(response, "La plataforma no aceptó la foto.")
}

export interface RecordAccepted {
  id: string
  folio: string
  receivedAt: string
  duplicate: boolean
  warnings: SyncWarning[]
}

/** `POST /api/mantencion/sync/registros`. 200 con el mismo folio si el registro ya existía. */
export async function postRecord(token: string, payload: SyncRecord, fetchImpl: FetchFn = fetch): Promise<ApiResult<RecordAccepted>> {
  const response = await send(fetchImpl, "/api/mantencion/sync/registros", {
    method: "POST", headers: { ...(bearer(token) as Record<string, string>), "content-type": "application/json" },
    body: JSON.stringify(payload), credentials: "omit",
  }, DEFAULT_TIMEOUT_MS)
  if (isFailure(response)) return response
  if (!response.ok) return failureFrom(response, "La plataforma rechazó el registro.")
  const body = (await readJson(response)) as SyncRecordResponse | null
  if (body && body.ok === true) {
    return { kind: "ok", value: { id: body.id, folio: body.folio, receivedAt: body.receivedAt, duplicate: body.duplicate, warnings: body.warnings ?? [] } }
  }
  if (body && body.ok === false) {
    const retryable = body.code === "rate_limited" || body.code === "error"
    return retryable
      ? { kind: "retry", message: body.message, retryAfterMs: null, network: false }
      : { kind: "reject", status: response.status, code: body.code, field: body.field ?? null, message: body.message }
  }
  return { kind: "retry", message: "La plataforma respondió algo inesperado.", retryAfterMs: null, network: false }
}

/**
 * `valueOf` lee del cuerpo `ok: true` lo que el llamador necesita aparte de la hora de recepción (hoy, sólo los pedidos a la
 * jefatura). Sin él, `value` es `null`.
 */
async function postSimple<T = null>(
  path: string, token: string, payload: unknown, fetchImpl: FetchFn, fallback: string, valueOf?: (body: Record<string, unknown>) => T,
): Promise<ApiResult<T>> {
  const response = await send(fetchImpl, path, {
    method: "POST", headers: { ...(bearer(token) as Record<string, string>), "content-type": "application/json" },
    body: JSON.stringify(payload), credentials: "omit",
  }, DEFAULT_TIMEOUT_MS)
  if (isFailure(response)) return response
  if (!response.ok) return failureFrom(response, fallback)
  // Un 2xx sólo es envío aceptado si trae la confirmación de NUESTRO servidor (`ok: true`; taller, OT, notas y
  // observaciones la mandan siempre). Un 200 de un proxy o de una página de error no aplicó nada: no se da por
  // enviado (APP-6, informe 26-11). Un `ok: false` con código de rechazo sí es un veredicto del servidor.
  const body = await readJson(response)
  // La hora de recepción del servidor, si la trae: `markSimpleSent` la guarda en `receivedAt` (UI-APP-13). Sin ella, `value` y nada más.
  if (body?.ok === true) {
    const value = (valueOf ? valueOf(body) : null) as T
    return typeof body.receivedAt === "string" ? { kind: "ok", value, receivedAt: body.receivedAt } : { kind: "ok", value }
  }
  if (isServerRejection(body)) {
    return { kind: "reject", status: response.status, code: String(body?.code), field: typeof body?.field === "string" ? body.field : null, message: messageFrom(body, fallback) }
  }
  return { kind: "retry", message: `${UNEXPECTED_MESSAGE} (${response.status})`, retryAfterMs: null, network: false }
}

/**
 * `POST /api/mantencion/sync/renovar` (M11): con la credencial viva y pocos días de vida, el servidor la renueva (mismo token) y
 * devuelve la fecha nueva. 401 `session_expired` / `device_revoked` si ya no vale; nunca renueva una revocada.
 */
export const postCredentialRenewal = (token: string, fetchImpl: FetchFn = fetch) =>
  postSimple<string | null>("/api/mantencion/sync/renovar", token, {}, fetchImpl, "No pudimos renovar el acceso de este teléfono.",
    (body) => (typeof body.expiresAt === "string" && !Number.isNaN(Date.parse(body.expiresAt)) ? body.expiresAt : null))

export const postWorkshopUpdate = (token: string, payload: WorkshopUpdatePayload, fetchImpl: FetchFn = fetch) =>
  postSimple("/api/mantencion/sync/taller", token, payload, fetchImpl, "La plataforma rechazó la actualización.")

export const postObservationReply = (token: string, payload: ObservationReply, fetchImpl: FetchFn = fetch) =>
  postSimple("/api/mantencion/sync/observaciones", token, payload, fetchImpl, "La plataforma rechazó la respuesta.")

/** `POST /api/mantencion/sync/ot`: 409/422 es un rechazo definitivo con su motivo (la OT ya no admite esa operación). */
export const postWorkOrderOp = (token: string, payload: WorkOrderOpRequest, fetchImpl: FetchFn = fetch) =>
  postSimple("/api/mantencion/sync/ot", token, payload, fetchImpl, "La plataforma rechazó la operación de la orden de trabajo.")

/**
 * `POST /api/mantencion/sync/notas-pedido`: 200 (también `duplicate`) la saca de la cola; 409/422 es un rechazo
 * definitivo con su motivo (la OT ya no admite pedidos).
 */
export const postPartsNote = (token: string, payload: SyncPartsNote, fetchImpl: FetchFn = fetch) =>
  postSimple("/api/mantencion/sync/notas-pedido", token, payload, fetchImpl, "La plataforma rechazó el pedido de repuestos.")

/**
 * Lo que el servidor cuenta de un pedido aceptado. `alreadyRequested` (F95): no creó otra OT porque la misma persona ya tenía una
 * «por asignar» para ese equipo; `workOrderFolio` es el de esa. `null` en un pedido normal o en una corrección.
 */
export interface MechanicRequestAccepted {
  alreadyRequested: { workOrderFolio: string | null } | null
}

/**
 * `POST /api/mantencion/sync/solicitudes`: un pedido a la jefatura («Avisar a mi jefatura»). 200 (también `duplicate` y
 * `alreadyRequested`) lo saca de la cola; 409/422 es un rechazo definitivo con su motivo (el equipo ya no está en su alcance, o dado de baja).
 */
export const postMechanicRequest = (token: string, payload: SyncMechanicRequest, fetchImpl: FetchFn = fetch) =>
  postSimple<MechanicRequestAccepted>("/api/mantencion/sync/solicitudes", token, payload, fetchImpl, "La plataforma rechazó el pedido a la jefatura.", (body) => ({
    alreadyRequested: body.alreadyRequested === true
      ? { workOrderFolio: typeof body.workOrderFolio === "string" ? body.workOrderFolio : null }
      : null,
  }))

/**
 * `POST /api/mantencion/sync/notas-pedido/anular`: anular el propio pedido mientras siga «Enviada» (MEC-COR-4). No va por la cola: es una
 * acción inmediata que depende del estado actual de la nota, así que 409/422 es un rechazo con su motivo y nada se reintenta solo.
 */
export const postVoidOwnNote = (token: string, payload: VoidOwnNote, fetchImpl: FetchFn = fetch) =>
  postSimple("/api/mantencion/sync/notas-pedido/anular", token, payload, fetchImpl, "La plataforma no pudo anular el pedido.")
