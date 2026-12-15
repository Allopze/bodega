import { and, asc, eq, inArray, ne } from "drizzle-orm"
import { db } from "@/db"
import {
  dispatchGuideItems,
  dispatchGuides,
  mantPartsNoteItems,
  mantPartsNotes,
  mantWorkOrders,
  purchaseOrderItems,
  purchaseOrders,
  purchaseRequestItems,
  purchaseRequests,
  suppliers,
  worksites,
} from "@/db/schema"
import { authorAppHref } from "@/lib/services/mantencion/parts-notes/notifications"
import { getUserIdsWithPermission, getUserIdsWithPermissionForWorksite, notifyManyUser } from "@/lib/services/notifications"
import { notifyHandoff } from "@/lib/services/notification-handoff"
import { resolveWorksiteOwners } from "@/lib/services/notification-owners"
import { countOf, formatDate, pluralize } from "@/lib/utils"

/**
 * Avisos de la compra (F16): al emitir la OC y al despachar la guía. Se llaman DESPUÉS del commit
 * (`notifyAfterCommit` en quien llama): las notificaciones escriben por el `db` global y, dentro de
 * una transacción, sobrevivirían a un rollback.
 *
 * Quién recibe qué:
 * - `oc_sent` («OC lista para recepción»): a quien la recibe, nunca a quien la emitió. Una OC por la
 *   oficina avisa a la oficina (`receiving:register_office`). Una OC directo a faena ya NO avisa a la oficina,
 *   que no tiene nada que hacer, ni a todos los que tienen `receiving:register_faena` en la faena (F93: en
 *   producción son entre 10 y 17 personas, con roles de prevención y de terreno que no reciben repuestos).
 *   Avisa a quien espera la compra (ver `receiversOfOrder`) y, si la faena tiene uno solo, a su dueño de
 *   recepción. El resto la ve en «Mis pendientes», que conserva la fila de recepción de siempre.
 * - `oc_created` («ya se compró»): a quien pidió (la solicitud) y al autor de la nota de pedido que la originó.
 * - `dispatch_done` («va en camino»): a los mismos, más a quienes confirman la llegada en la faena de destino.
 */

/** A quien pidió lo que lleva la OC o la guía: la solicitud y, si nació de una nota de pedido, el autor de la nota. */
interface Stakeholder {
  requestId: string
  requestCode: string
  requesterId: string
  noteId: string | null
  noteCode: string | null
  /** Null: nota importada (sin usuario en la plataforma) o ítem que no viene de una nota. */
  noteAuthorId: string | null
  /** La OT de la nota: adónde abre en la app el aviso a su autor (F3). Null: sin nota o nota sin OT. */
  noteWorkOrderId: string | null
  /** El mecánico asignado a la OT de la nota. Null: sin nota, nota sin OT (pedido de taller) u OT todavía sin asignar. */
  workOrderMechanicId: string | null
  /** Cuántas líneas de la OC o de la guía son de esta solicitud. */
  lines: number
}

async function stakeholdersOfOrderItems(orderItemIds: readonly string[]): Promise<Stakeholder[]> {
  if (orderItemIds.length === 0) return []
  const rows = await db
    .select({
      requestId: purchaseRequests.id,
      requestCode: purchaseRequests.code,
      requesterId: purchaseRequests.requesterId,
      noteId: mantPartsNotes.id,
      noteCode: mantPartsNotes.code,
      noteAuthorId: mantPartsNotes.requestedByUserId,
      noteWorkOrderId: mantPartsNotes.workOrderId,
      workOrderMechanicId: mantWorkOrders.assignedToUserId,
    })
    .from(purchaseOrderItems)
    .innerJoin(purchaseRequestItems, eq(purchaseRequestItems.id, purchaseOrderItems.requestItemId))
    .innerJoin(purchaseRequests, eq(purchaseRequests.id, purchaseRequestItems.requestId))
    .leftJoin(mantPartsNoteItems, eq(mantPartsNoteItems.id, purchaseRequestItems.partsNoteItemId))
    .leftJoin(mantPartsNotes, eq(mantPartsNotes.id, mantPartsNoteItems.noteId))
    .leftJoin(mantWorkOrders, eq(mantWorkOrders.id, mantPartsNotes.workOrderId))
    .where(inArray(purchaseOrderItems.id, [...orderItemIds]))
    .orderBy(asc(purchaseRequests.code), asc(purchaseOrderItems.sortOrder), asc(purchaseOrderItems.id))

  const byKey = new Map<string, Stakeholder>()
  for (const row of rows) {
    const key = `${row.requestId}:${row.noteId ?? ""}`
    const existing = byKey.get(key)
    if (existing) existing.lines += 1
    else byKey.set(key, { ...row, lines: 1 })
  }
  return [...byKey.values()]
}

interface TrackingNotice {
  type: "oc_created" | "dispatch_done"
  /** Parte de la clave de deduplicación: una OC o una guía. */
  dedupeScope: string
  requestTitle: (stakeholder: Stakeholder) => string
  noteTitle: (stakeholder: Stakeholder) => string
  body: (stakeholder: Stakeholder) => string
}

/**
 * Un aviso a quien pidió (solicitud) y otro al autor de la nota de pedido, sin el actor y sin repetir a nadie dentro de
 * la misma solicitud (quien pidió la solicitud y es además el autor de la nota recibe sólo el de la solicitud).
 */
async function notifyStakeholders(stakeholders: readonly Stakeholder[], actorUserId: string, notice: TrackingNotice): Promise<void> {
  for (const stakeholder of stakeholders) {
    const base = { type: notice.type, entityType: "purchase_request", entityId: stakeholder.requestId, body: notice.body(stakeholder) }
    if (stakeholder.requesterId !== actorUserId) {
      await notifyManyUser([stakeholder.requesterId], {
        ...base,
        title: notice.requestTitle(stakeholder),
        entityHref: `/solicitudes/${stakeholder.requestId}`,
        dedupeKey: `${notice.dedupeScope}:solicitud:${stakeholder.requestId}`,
      })
    }
    const authorId = stakeholder.noteAuthorId
    if (stakeholder.noteId && authorId && authorId !== actorUserId && authorId !== stakeholder.requesterId) {
      // Quien tiene la app conectada lo abre ahí (F3): su OT si es suya, y si no «Mis notas»; el resto, en la página de PC.
      await notifyHandoff([authorId], {
        ...base,
        title: notice.noteTitle(stakeholder),
        entityType: "mant_parts_note",
        entityId: stakeholder.noteId,
        entityHref: `/mantencion/notas-pedido/${stakeholder.noteId}`,
        dedupeKey: `${notice.dedupeScope}:nota:${stakeholder.noteId}`,
        appHref: await authorAppHref(stakeholder.noteWorkOrderId, authorId),
      })
    }
  }
}

export interface OrderIssuedNotice {
  orderId: string
  /** Quien emite: nunca se avisa a sí mismo. */
  actorUserId: string
  /** Lo que consta del envío al proveedor (el resultado de `issueAndSendOrder`). */
  dispatch: { hasDispatchEvidence: boolean; evidence: string | null; sentTo: string | null }
}

/*
 * OC-002 (auditoría 2026-09-14): el aviso afirmaba a Recepción que los ítems iban «enviados al proveedor» aunque la
 * plataforma no despacha nada y nadie hubiera dejado constancia. El cuerpo dice exactamente lo que consta. Se sigue
 * notificando: no avisar hasta el acuse es una decisión de producto (ver `issueAndSendOrder`), no una corrección.
 */
function dispatchTagOf(dispatch: OrderIssuedNotice["dispatch"], supplierName: string, itemCount: number): string {
  const issued = pluralize(itemCount, "emitido", "emitidos")
  const supplierTag = supplierName ? ` ${supplierName}` : ""
  if (dispatch.hasDispatchEvidence) return `${issued} para${supplierTag} · constancia de envío declarada: ${dispatch.evidence}`
  if (dispatch.sentTo) return `${issued} para${supplierTag} (${dispatch.sentTo}); envío manual sin constancia registrada`
  return `${issued} sin constancia de envío${supplierTag ? ` a${supplierTag}` : ""}`
}

/**
 * Quienes esperan lo que lleva la OC: quien pidió cada solicitud y, si la línea viene de una nota de pedido, el autor de la
 * nota y el mecánico de su OT. Sólo los que pueden registrar la recepción en esa faena: el aviso lleva a ese formulario, y a
 * quien no puede abrirlo ya le llega «ya se compró» con el enlace a su solicitud o a su nota.
 */
async function requestersWaitingOnOrder(stakeholders: readonly Stakeholder[], worksiteId: string): Promise<Set<string>> {
  const waiting = new Set<string>()
  for (const stakeholder of stakeholders) {
    for (const userId of [stakeholder.requesterId, stakeholder.noteAuthorId, stakeholder.workOrderMechanicId]) {
      if (userId) waiting.add(userId)
    }
  }
  if (waiting.size === 0) return waiting
  const receivers = new Set(await getUserIdsWithPermissionForWorksite("receiving:register_faena", worksiteId))
  return new Set([...waiting].filter((userId) => receivers.has(userId)))
}

/**
 * Quienes reciben la OC. Por la oficina: todos los que registran llegada a oficina (es el reparto de siempre, sin quien emite).
 *
 * Directo a faena (F93): ya no son todos los titulares de `receiving:register_faena` de la faena. Son
 *  1. quienes esperan la compra (`requestersWaitingOnOrder`), y
 *  2. el dueño de recepción de la faena, si lo hay: el único titular del nivel que corresponde (locales de la faena, o
 *     el global si no hay local). Si hay varios no se elige a dedo y ninguno recibe el aviso: la fila de «Mis pendientes»
 *     sigue siendo de todos ellos, que es lo que ya los cubre.
 * Sin quien emite en ninguno de los dos, y ANTES de elegir nivel en el segundo: si era el único local, el aviso sube al
 * siguiente en vez de perderse.
 */
async function receiversOfOrder(
  order: { worksiteId: string; deliveryMode: string },
  actorUserId: string,
  stakeholders: readonly Stakeholder[],
): Promise<string[]> {
  if (order.deliveryMode === "directo_faena") {
    const [waiting, owners] = await Promise.all([
      requestersWaitingOnOrder(stakeholders, order.worksiteId),
      resolveWorksiteOwners("receive_faena", order.worksiteId, { excludeBeforeLevel: [actorUserId] }),
    ])
    const faenaOwner = owners.length === 1 ? owners : []
    return [...new Set([...waiting, ...faenaOwner])].filter((id) => id !== actorUserId)
  }
  const holders = await getUserIdsWithPermission("receiving:register_office")
  return holders.filter((id) => id !== actorUserId)
}

/** Al emitir la OC: «lista para recepción» a quien la recibe y «ya se compró» a quien pidió. */
export async function notifyOrderIssued(notice: OrderIssuedNotice): Promise<void> {
  const [order] = await db
    .select({
      code: purchaseOrders.code,
      worksiteId: purchaseOrders.worksiteId,
      worksiteName: worksites.name,
      deliveryMode: purchaseOrders.deliveryMode,
      estimatedDelivery: purchaseOrders.estimatedDelivery,
      supplierName: suppliers.name,
    })
    .from(purchaseOrders)
    .innerJoin(worksites, eq(worksites.id, purchaseOrders.worksiteId))
    .innerJoin(suppliers, eq(suppliers.id, purchaseOrders.supplierId))
    .where(eq(purchaseOrders.id, notice.orderId))
  if (!order) return
  const items = await db
    .select({ id: purchaseOrderItems.id })
    .from(purchaseOrderItems)
    .where(and(eq(purchaseOrderItems.purchaseOrderId, notice.orderId), ne(purchaseOrderItems.status, "cancelled")))

  const stakeholders = await stakeholdersOfOrderItems(items.map((item) => item.id))
  const receivers = await receiversOfOrder(order, notice.actorUserId, stakeholders)
  if (receivers.length > 0) {
    await notifyManyUser(receivers, {
      type: "oc_sent",
      title: `OC lista para recepción: ${order.code}`,
      body: `${order.worksiteName} · ${countOf(items.length, "ítem")} ${dispatchTagOf(notice.dispatch, order.supplierName, items.length)}.`,
      entityType: "purchase_order",
      entityId: notice.orderId,
      entityHref: `/recepcion/nueva?oc=${notice.orderId}`,
      dedupeKey: `oc-sent:${notice.orderId}`,
    })
  }

  const arrival = order.estimatedDelivery ? ` Llega el ${formatDate(order.estimatedDelivery)}.` : ""
  await notifyStakeholders(stakeholders, notice.actorUserId, {
    type: "oc_created",
    dedupeScope: `oc-created:${notice.orderId}`,
    requestTitle: (s) => `Tu pedido ${s.requestCode} ya se compró`,
    noteTitle: (s) => `Se compró lo que pediste en ${s.noteCode}`,
    body: (s) => `${countOf(s.lines, "ítem")} de ${s.requestCode} en ${order.code} (${order.supplierName}).${arrival}`,
  })
}

export interface GuideDispatchedNotice {
  guideId: string
  /** Quien despacha: nunca se avisa a sí mismo. */
  actorUserId: string
}

/** Al despachar la guía: «va en camino» a quien pidió y «confirma la llegada» a quienes reciben en la faena de destino. */
export async function notifyGuideDispatched(notice: GuideDispatchedNotice): Promise<void> {
  const [guide] = await db
    .select({
      code: dispatchGuides.code,
      destinationWorksiteId: dispatchGuides.destinationWorksiteId,
      destinationName: worksites.name,
    })
    .from(dispatchGuides)
    .innerJoin(worksites, eq(worksites.id, dispatchGuides.destinationWorksiteId))
    .where(eq(dispatchGuides.id, notice.guideId))
  if (!guide) return

  const receivers = await resolveWorksiteOwners("receive_guide", guide.destinationWorksiteId, { excludeBeforeLevel: [notice.actorUserId] })
  if (receivers.length > 0) {
    await notifyManyUser(receivers, {
      type: "dispatch_done",
      title: `Guía ${guide.code} en camino a ${guide.destinationName}`,
      body: "Confirma la llegada cuando la recibas en la faena.",
      entityType: "dispatch_guide",
      entityId: notice.guideId,
      entityHref: `/bodega/guias/${notice.guideId}`,
      dedupeKey: `dispatch-done:${notice.guideId}:recibir`,
    })
  }

  const lines = await db
    .select({ orderItemId: dispatchGuideItems.purchaseOrderItemId })
    .from(dispatchGuideItems)
    .where(eq(dispatchGuideItems.guideId, notice.guideId))
  const orderItemIds = lines.flatMap((line) => (line.orderItemId ? [line.orderItemId] : []))
  const stakeholders = await stakeholdersOfOrderItems(orderItemIds)
  await notifyStakeholders(stakeholders, notice.actorUserId, {
    type: "dispatch_done",
    dedupeScope: `dispatch-done:${notice.guideId}`,
    requestTitle: (s) => `Tu pedido ${s.requestCode} va en camino`,
    noteTitle: (s) => `Lo que pediste en ${s.noteCode} va en camino`,
    body: (s) => `${countOf(s.lines, "ítem")} de ${s.requestCode} salió de la oficina en la guía ${guide.code} hacia ${guide.destinationName}.`,
  })
}
