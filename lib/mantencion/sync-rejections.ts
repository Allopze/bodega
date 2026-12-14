/**
 * Envíos del teléfono que la plataforma no aceptó (MEC-REJ-1, F8). Módulo PURO, sin base de datos ni React: lo leen el servicio
 * que los guarda, las pantallas de la jefatura y las pruebas.
 *
 * Qué entra: lo que la app lee como «Rechazado» —un veredicto definitivo del servidor sobre el envío—. La regla es la de
 * `classifyStatus`/`isServerRejection` de `client/api.ts`, vista desde el servidor: un estado 4xx que no sea 401 ni 429 (credencial
 * y límite de uso: no dicen nada del envío) y un `code` de rechazo. El 409 `retry` de una foto que llegó alterada pide reenviar y
 * tampoco es un veredicto. Un 408, un 425 o un 5xx es la plataforma que no pudo: el teléfono reintenta solo.
 */

export const SYNC_REJECTION_KINDS = ["record", "work_order", "parts_note", "request", "workshop", "observation", "photo"] as const
export type SyncRejectionKind = (typeof SYNC_REJECTION_KINDS)[number]

/** Lo que cada envío es, en las palabras de quien lo manda. */
export const SYNC_REJECTION_KIND_LABEL: Record<SyncRejectionKind, string> = {
  record: "Registro de mantención",
  work_order: "Cambio en una orden de trabajo",
  parts_note: "Pedido de repuestos",
  request: "Aviso a la jefatura",
  workshop: "Estado del equipo en taller",
  observation: "Respuesta a una observación",
  photo: "Foto del registro",
}

/** Las operaciones de OT que manda el teléfono, como las llama la app. */
const OT_ACTION_LABEL: Record<string, string> = {
  take: "Tomar la OT",
  start: "Ingreso a taller",
  estimate: "Entrega estimada",
  items: "Marcas de ítems",
  finish: "Salida de taller",
}

const REQUEST_ACTION_LABEL: Record<string, string> = {
  work_order: "Pedir una OT",
  correction: "Pedir una corrección",
}

const WORKSHOP_ACTION_LABEL: Record<string, string> = {
  sigue: "Sigue en taller",
  salio: "Ya salió de taller",
}

/** «Salida de taller», «Pedir una OT», «Sigue en taller»; `null` si el envío no tiene una acción que decir. */
export function syncRejectionActionLabel(kind: SyncRejectionKind, action: string | null | undefined): string | null {
  if (!action) return null
  if (kind === "work_order") return OT_ACTION_LABEL[action] ?? null
  if (kind === "request") return REQUEST_ACTION_LABEL[action] ?? null
  if (kind === "workshop") return WORKSHOP_ACTION_LABEL[action] ?? null
  return null
}

/** «Cambio en una orden de trabajo · Salida de taller», o sólo lo primero. */
export function syncRejectionTitle(kind: SyncRejectionKind, action: string | null | undefined): string {
  const detail = syncRejectionActionLabel(kind, action)
  return detail ? `${SYNC_REJECTION_KIND_LABEL[kind]} · ${detail}` : SYNC_REJECTION_KIND_LABEL[kind]
}

/** Los `code` con que el servidor rechaza de forma definitiva (los mismos de `SERVER_REJECT_CODES` de la app). */
const REJECTION_CODES: ReadonlySet<string> = new Set(["rejected", "invalid", "missing_photos", "not_found"])

/** Los estados que se guardan: lo demás (401, 429, 408, 5xx) no dice nada del envío. */
const RECORDED_STATUSES: ReadonlySet<number> = new Set([403, 409, 413, 422])

/**
 * ¿Esta respuesta es un rechazo del envío que la jefatura debe poder ver? El 409 de «ya existe» de la idempotencia no llega aquí:
 * un reenvío que ya se había guardado contesta 200 con `duplicate: true`. El 409 que sí llega es un choque real (el id es de otra
 * persona, la OT ya no admite el cambio) y la app lo deja «Rechazado».
 */
export function isRecordableRejection(status: number, code: unknown): boolean {
  return RECORDED_STATUSES.has(status) && typeof code === "string" && REJECTION_CODES.has(code)
}

const asText = (value: unknown, max = 64): string | null => (typeof value === "string" && value.length > 0 && value.length <= max ? value : null)

/** Lo que se lee, sin confiar, del cuerpo de un envío: sólo para saber de qué trataba. */
export interface SyncPayloadPeek {
  operationId: string | null
  vehicleId: string | null
  workOrderId: string | null
  recordId: string | null
  noteId: string | null
  action: string | null
}

const asRecord = (value: unknown): Record<string, unknown> => (value && typeof value === "object" ? (value as Record<string, unknown>) : {})

/**
 * Los datos de un envío que se rechazó. El cuerpo puede ser cualquier cosa (no pasó la validación, o ni siquiera es JSON): se
 * mira por campos, sólo texto corto, y todo lo que se use después se vuelve a leer de la base (`resolveScope`).
 */
export function peekSyncPayload(kind: SyncRejectionKind, raw: unknown): SyncPayloadPeek {
  const body = asRecord(raw)
  const peek: SyncPayloadPeek = { operationId: asText(body.id), vehicleId: asText(body.vehicleId), workOrderId: asText(body.workOrderId), recordId: asText(body.recordId), noteId: null, action: null }
  if (kind === "work_order") peek.action = asText(body.action, 20)
  if (kind === "workshop") peek.action = asText(body.kind, 20)
  if (kind === "request") {
    peek.action = asText(body.kind, 20)
    // «Pedir corrección»: el destino dice qué se pide corregir; para el ingreso de una OT es el id de la OT.
    const target = asRecord(body.target)
    const targetId = asText(target.id)
    if (targetId && target.type === "entry") peek.workOrderId = targetId
    if (targetId && target.type === "record") peek.recordId = targetId
    if (targetId && target.type === "note") peek.noteId = targetId
  }
  if (kind === "observation") peek.operationId = asText(body.observationId)
  return peek
}

/** Una fila de la lista de la jefatura o de la OT. */
export interface SyncRejectionRow {
  id: string
  kind: SyncRejectionKind
  action: string | null
  /** «Cambio en una orden de trabajo · Salida de taller». */
  title: string
  message: string
  field: string | null
  attempts: number
  userId: string
  userName: string
  worksiteName: string | null
  vehicleId: string | null
  /** «KA-135 · Camión». */
  equipment: string | null
  workOrderId: string | null
  workOrderFolio: string | null
  createdAt: string
  lastRejectedAt: string
  reviewed: boolean
  reviewedAt: string | null
  reviewedByName: string | null
  /**
   * Quien mira puede marcarlo «Revisado»: tiene `mant:ot:manage` Y la faena de la fila es suya (o es un rol global). Ver una fila de otra
   * faena —por tener `mant:ot:view_all`— no da derecho a revisarla.
   */
  canReview: boolean
}
