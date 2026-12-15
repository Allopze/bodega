import type { CorrectionTarget, MantCatalog, SyncCorrectionRequest, SyncMechanicRequest, SyncWorkOrderRequest } from "../contracts"
import { mechanicRequestSchema } from "../contracts"
import { appliesOver } from "./ot-model"
import { SYNC_LABEL } from "./sync-labels"
import type { QueueItem, QueueRequestItem, QueueStatus } from "./types"

/**
 * Los pedidos del mecánico a su jefatura, tal como los ve él (`mant_mechanic_requests`).
 *
 * «Avisar a mi jefatura»: los pedidos de OT. Lo que el servidor dijo en el catálogo
 * (`ownRequests`: los que siguen «por asignar») más lo que el teléfono aún no envió. Todo puro, sin red ni IndexedDB, y en
 * palabras del taller: un pedido es «Por enviar» mientras sólo está en el teléfono y «Esperando OT» desde que la plataforma
 * lo tiene y la jefatura todavía no asigna la orden. Al asignarse, la OT aparece en «Órdenes de trabajo» y el pedido deja de
 * listarse.
 *
 * Reglas (las mismas de toda vista que mezcla cola y catálogo, `appliesOver`):
 *  - Un pedido del teléfono cuenta mientras no esté en el catálogo: pendiente o enviándose, siempre; enviado, sólo mientras el
 *    catálogo guardado sea más viejo que el envío; rechazado por el servidor no se lista aquí (se lee como «Rechazado», con su
 *    motivo, en el inicio, hasta que el mecánico lo descarta).
 *  - Si el catálogo ya trae el pedido (mismo id), manda el catálogo.
 *
 * «Pedir corrección» (MEC-COR-1): `correctionStateFor` dice, para un registro, el ingreso de una OT o una nota, si ya se pidió corregir y en
 * qué va: «Por enviar» mientras sólo está en el teléfono, «Corrección pedida» cuando el servidor lo tiene y sigue abierto. Cuando la
 * jefatura lo resuelve (el registro se revisa o se anula, el ingreso se corrige, la nota se resuelve) deja de estar abierto y se
 * puede pedir de nuevo.
 */

export type RequestedOrderState = "por_enviar" | "enviando" | "falta_entrar" | "esperando_ot" | "ya_pedida"

export interface RequestedOrder {
  /** El id del pedido: el del teléfono, el mismo que guarda el servidor. */
  id: string
  equipmentCode: string
  equipmentPlate: string
  /** La línea que escribió el mecánico. */
  text: string
  state: RequestedOrderState
  /** «Por enviar», «Enviando…», «Falta entrar» o «Esperando OT». */
  label: string
  /** Una frase que dice qué pasa y qué hace la persona; nunca sólo el estado. */
  detail: string
  /** `OT-BIO-0007` cuando el servidor ya la creó. */
  folio: string | null
  /** El equipo del pedido: con él la hoja de «Avisar a mi jefatura» sabe si ya hay uno esperando (F95). */
  vehicleId: string | null
  createdAt: string
}

const LABEL: Record<RequestedOrderState, string> = {
  por_enviar: SYNC_LABEL.pending,
  enviando: SYNC_LABEL.sending,
  falta_entrar: SYNC_LABEL.needsLogin,
  esperando_ot: "Esperando OT",
  ya_pedida: "Ya estaba pedida",
}

const DETAIL: Record<RequestedOrderState, string> = {
  por_enviar: "Guardado en el teléfono. Se envía solo cuando haya señal.",
  enviando: "Se está enviando a la jefatura.",
  falta_entrar: "Entra de nuevo para enviarlo.",
  esperando_ot: "Tu jefatura ya sabe. Cuando te asigne la OT te aparece en «Órdenes de trabajo».",
  ya_pedida: "Ya habías pedido esta OT: no se creó otra. Tu jefatura ya la tiene; cuando te la asigne te aparece en «Órdenes de trabajo».",
}

/** Un pedido enviado es «Esperando OT» (la plataforma ya lo tiene). `rejected` no llega aquí: se filtra antes y se lee como «Rechazado». */
const STATE_OF: Record<QueueStatus, RequestedOrderState> = {
  pending: "por_enviar",
  sending: "enviando",
  needs_login: "falta_entrar",
  sent: "esperando_ot",
  rejected: "por_enviar",
}

/** Un pedido de OT de la cola (no una corrección). */
function isWorkOrderRequest(item: QueueItem): item is QueueRequestItem & { payload: SyncWorkOrderRequest } {
  return item.type === "request" && item.payload.kind === "work_order"
}

/** Una corrección de la cola. */
function isCorrectionRequest(item: QueueItem): item is QueueRequestItem & { payload: SyncCorrectionRequest } {
  return item.type === "request" && item.payload.kind === "correction"
}

/**
 * Mis pedidos de OT que esperan: del más nuevo al más viejo. Primero lo que sigue sólo en el teléfono.
 *
 * Un pedido que el servidor ya tenía (F95: «ya estaba pedida», no creó otra OT) no suma una fila más si esa OT ya se lista: le
 * pone su frase a la que ya está. Si no se lista (la pidió desde otro teléfono y este catálogo aún no la trae), aparece sola como
 * «Ya estaba pedida».
 */
export function buildRequestedOrders(catalog: MantCatalog | null | undefined, queue: readonly QueueItem[], userId: string): RequestedOrder[] {
  const known = (catalog?.ownRequests ?? []).filter((request) => request.kind === "work_order")
  const knownIds = new Set(known.map((request) => request.id))
  const phone = queue
    .filter(isWorkOrderRequest)
    .filter((item) => item.authorUserId === userId && item.status !== "rejected" && !knownIds.has(item.id) && appliesOver(item, catalog?.generatedAt))
    .map((item): RequestedOrder => {
      const already = item.status === "sent" ? item.alreadyRequested ?? null : null
      const state: RequestedOrderState = already ? "ya_pedida" : STATE_OF[item.status]
      return {
        id: item.id, equipmentCode: item.summary.equipmentCode ?? "Equipo", equipmentPlate: item.summary.equipmentPlate ?? item.summary.equipmentCode ?? "", text: item.summary.text,
        state, label: LABEL[state], detail: DETAIL[state], folio: already?.workOrderFolio ?? null, vehicleId: item.payload.vehicleId, createdAt: item.payload.createdAt,
      }
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  const server = known
    .map((request): RequestedOrder => ({
      id: request.id, equipmentCode: request.equipmentCode ?? "Equipo", equipmentPlate: request.equipmentPlate ?? request.equipmentCode ?? "",
      text: request.text, state: "esperando_ot", label: LABEL.esperando_ot, detail: DETAIL.esperando_ot, folio: request.workOrderFolio, vehicleId: request.vehicleId, createdAt: request.createdAt,
    }))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))

  // «Ya estaba pedida»: una sola fila por OT. Si la plataforma ya la lista, la frase va en esa fila.
  const listed = new Map(server.map((order) => [order.folio, order]))
  const standalone: RequestedOrder[] = []
  for (const order of phone) {
    if (order.state !== "ya_pedida") { standalone.push(order); continue }
    const original = order.folio ? listed.get(order.folio) : undefined
    if (original) original.detail = DETAIL.ya_pedida
    else if (!standalone.some((other) => other.state === "ya_pedida" && other.folio === order.folio)) standalone.push(order)
  }
  return [...standalone, ...server]
}

/**
 * El pedido de OT de este equipo que ya espera, si lo hay (F95): el que el servidor tiene «por asignar» (catálogo) o el que sigue
 * en la cola del teléfono sin enviar o recién enviado. La hoja de «Avisar a mi jefatura» lo dice antes de crear otro. Un «ya
 * estaba pedida» no cuenta: apunta a la misma OT que ya se lista.
 */
export function waitingOrderFor(catalog: MantCatalog | null | undefined, queue: readonly QueueItem[], userId: string, vehicleId: string): RequestedOrder | null {
  return buildRequestedOrders(catalog, queue, userId).find((order) => order.vehicleId === vehicleId && order.state !== "ya_pedida") ?? null
}

/** Lo que `RequestSheet` arma al enviar: el pedido con su clave de idempotencia, ya validado con el esquema del servidor. */
export interface WorkOrderRequestInput {
  /** Se genera una vez al enviar y viaja igual en cada reintento. */
  id: string
  deviceId: string
  appVersion: string
  createdAt: string
  vehicleId: string
  text: string
  /** «Pedir otra igual» (F95): el mecánico eligió a propósito pedir otra OT para un equipo que ya tiene una esperando. */
  allowDuplicate?: boolean
}

/** El pedido tal como lo espera el servidor, para validarlo con su MISMO esquema antes de encolarlo. */
export function workOrderRequestInput({ allowDuplicate, ...input }: WorkOrderRequestInput): SyncMechanicRequest {
  // La marca viaja sólo cuando se eligió: un pedido normal queda igual que antes.
  return { kind: "work_order", ...input, ...(allowDuplicate ? { allowDuplicate: true } : {}) }
}

/** Valida el pedido con el esquema del servidor: el primer problema en español, o el pedido ya limpio. */
export function parseWorkOrderRequest(input: WorkOrderRequestInput): { ok: true; payload: SyncMechanicRequest } | { ok: false; message: string; field: "vehicleId" | "text" } {
  const parsed = mechanicRequestSchema.safeParse(workOrderRequestInput(input))
  if (parsed.success) return { ok: true, payload: parsed.data }
  const issue = parsed.error.issues[0]
  return { ok: false, message: issue?.message ?? "Revisa lo que escribiste.", field: issue?.path[0] === "vehicleId" ? "vehicleId" : "text" }
}

// ── Pedir corrección ─────────────────────────────────────────────────────────────────────────────────────────────────

/** Qué se puede decir hoy de pedir corregir algo: ya se puede pedir, está en el teléfono o la jefatura ya lo tiene. */
export type CorrectionState =
  | { kind: "available" }
  /** Sólo en el teléfono: `label` es «Por enviar», «Enviando…» o «Falta entrar». */
  | { kind: "pending"; label: string; detail: string }
  /** La plataforma lo tiene y sigue abierto: «Corrección pedida». */
  | { kind: "requested"; createdAt: string }

/**
 * El estado de «Pedir corrección» de un destino (el registro, la OT del ingreso o la nota), para quien tiene la cuenta `userId`.
 * Primero lo que está en el teléfono (un pedido guardado cuenta aunque el catálogo no lo traiga todavía), después lo que el catálogo
 * dice que sigue abierto. Un pedido rechazado por el servidor no cuenta: se lee como «Rechazado» y se puede pedir de nuevo.
 */
export function correctionStateFor(catalog: MantCatalog | null | undefined, queue: readonly QueueItem[], userId: string, target: { type: CorrectionTarget; id: string }): CorrectionState {
  const sameTarget = (candidate: { type: CorrectionTarget; id: string }) => candidate.type === target.type && candidate.id === target.id
  const known = (catalog?.ownRequests ?? []).filter((request) => request.kind === "correction" && request.target && sameTarget(request.target))
  const knownIds = new Set(known.map((request) => request.id))
  const mine = queue.filter(isCorrectionRequest).filter((item) => item.authorUserId === userId && sameTarget(item.payload.target) && item.status !== "rejected")
  for (const item of mine) {
    if (knownIds.has(item.id)) continue
    // Enviado pero el catálogo guardado es más viejo que el envío: el servidor ya lo tiene, aunque el catálogo aún no lo traiga.
    if (item.status === "sent") {
      if (appliesOver(item, catalog?.generatedAt)) return { kind: "requested", createdAt: item.payload.createdAt }
      continue
    }
    const state = STATE_OF[item.status]
    return { kind: "pending", label: LABEL[state], detail: DETAIL[state] }
  }
  const latest = [...known].sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0]
  return latest ? { kind: "requested", createdAt: latest.createdAt } : { kind: "available" }
}

export interface CorrectionRequestInput {
  /** Se genera una vez al enviar y viaja igual en cada reintento. */
  id: string
  deviceId: string
  appVersion: string
  createdAt: string
  target: { type: CorrectionTarget; id: string }
  text: string
}

/** Valida la corrección con el esquema del servidor: el primer problema en español, o el pedido ya limpio. */
export function parseCorrectionRequest(input: CorrectionRequestInput): { ok: true; payload: SyncMechanicRequest } | { ok: false; message: string } {
  const parsed = mechanicRequestSchema.safeParse({ kind: "correction", ...input })
  if (parsed.success) return { ok: true, payload: parsed.data }
  return { ok: false, message: parsed.error.issues[0]?.message ?? "Revisa lo que escribiste." }
}
