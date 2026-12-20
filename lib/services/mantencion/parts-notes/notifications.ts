import { and, desc, eq, inArray, isNull } from "drizzle-orm"
import { db } from "@/db"
import { mantPartsNoteEvents, mantPartsNoteItems, mantPartsNotes, mantWorkOrders, purchaseRequestItems, purchaseRequests, worksites } from "@/db/schema"
import type { NotificationType } from "@/db/schema/audit"
import { mantAppNotesHref, mantAppOtHref } from "@/lib/mantencion/app-links"
import { otLabel } from "@/lib/mantencion/work-order-states"
import { notifyManyUser } from "@/lib/services/notification-create"
import { notifyHandoff } from "@/lib/services/notification-handoff"
import { resolveWorksiteOwners } from "@/lib/services/notification-owners"
import { countOf } from "@/lib/utils"

/**
 * Avisos de la nota de pedido (NP). Se envían DESPUÉS del commit
 * (`notifyAfterCommit` en quien llama): las notificaciones escriben por el `db`
 * global y, dentro de la transacción, sobrevivirían a un rollback.
 */
const NP_CREATED: NotificationType = "mant_np_created"
const NP_REJECTED: NotificationType = "mant_np_rejected"
const NP_ARRIVED: NotificationType = "mant_np_arrived"
const NP_STATUS: NotificationType = "mant_np_status"
const NP_REQUEST_CANCELLED: NotificationType = "mant_np_request_cancelled"

/**
 * Quienes resuelven (`np_manage`) y quienes aprueban (`np_approve`) NP en la faena, sin el actor: dueños de la faena según la regla
 * de cada permiso (`notification-owners.ts`), así que el administrador sólo entra si nadie más puede. Mismo reparto que la cola.
 */
async function recipientsOf(worksiteId: string, actorUserId: string): Promise<{ managers: string[]; approvers: string[] }> {
  const [managers, owners] = await Promise.all([
    resolveWorksiteOwners("np_manage", worksiteId, { exclude: [actorUserId] }),
    resolveWorksiteOwners("np_approve", worksiteId, { exclude: [actorUserId] }),
  ])
  return { managers, approvers: owners.filter((id) => !managers.includes(id)) }
}

/**
 * Adónde abre en la app del mecánico el aviso de una nota a su autor (F3). Una nota con OT abre esa OT sólo si el autor es quien
 * la ejecuta (`?ot=` sólo abre las OT asignadas a quien usa el teléfono: a otra persona le diría «Esa OT no está en tu lista»);
 * en cualquier otro caso, y siempre sin OT, abre «Mis notas», donde está toda nota propia, abierta o cerrada.
 */
export async function authorAppHref(workOrderId: string | null, authorUserId: string): Promise<string> {
  if (!workOrderId) return mantAppNotesHref()
  const [order] = await db.select({ assignedToUserId: mantWorkOrders.assignedToUserId }).from(mantWorkOrders).where(eq(mantWorkOrders.id, workOrderId)).limit(1)
  return order?.assignedToUserId === authorUserId ? mantAppOtHref(workOrderId) : mantAppNotesHref()
}

export interface PartsNoteCreatedNotice {
  noteId: string
  code: string
  /** Null: nota sin OT. */
  workOrderFolio: string | null
  worksiteId: string
  lineCount: number
  equipmentStopped: boolean
  /** Urgencia que fijó quien la pidió («urgente» si no hay equipo detenido). */
  urgent: boolean
  /** Equipo («KA-135 · Camión») para el título; sin OT, la faena. */
  equipment: string
  actorUserId: string
}

/**
 * Aviso a quienes resuelven y a quienes aprueban NP en la faena (F11): «NP-… · OT … · 2 repuestos · equipo detenido». Sin OT, dice
 * «sin OT». A quien sólo aprueba se le agrega «por aprobar»: es lo que le toca.
 */
export async function notifyPartsNoteCreated(notice: PartsNoteCreatedNotice): Promise<void> {
  const { managers, approvers } = await recipientsOf(notice.worksiteId, notice.actorUserId)
  if (managers.length + approvers.length === 0) return
  const urgency = notice.equipmentStopped ? "equipo detenido" : notice.urgent ? "urgente" : null
  const body = [notice.code, notice.workOrderFolio ? otLabel(notice.workOrderFolio) : "sin OT", countOf(notice.lineCount, "repuesto"), urgency]
    .filter(Boolean)
    .join(" · ")
  const base = {
    type: NP_CREATED,
    title: `Nota de pedido de ${notice.equipment}`,
    entityType: "mant_parts_note",
    entityId: notice.noteId,
    entityHref: `/mantencion/notas-pedido/${notice.noteId}`,
    dedupeKey: `mant-np:${notice.noteId}:created`,
  }
  if (managers.length > 0) await notifyManyUser(managers, { ...base, body })
  if (approvers.length > 0) await notifyManyUser(approvers, { ...base, body: `${body} · por aprobar` })
}

export interface PartsNoteRejectedNotice {
  noteId: string
  noteItemId: string
  code: string
  /** Null: nota sin OT (el enlace va a la propia nota). */
  workOrderId: string | null
  description: string
  reason: string
  /** Quien pidió: el autor de la NP. Null en las importadas: no hay a quién avisar en CHOME. */
  authorUserId: string | null
  actorUserId: string
  /** Clave de deduplicación propia. Sin ella, una por línea (`mant-np:{línea}:rejected`): un rechazo manual se avisa una sola vez. «No se consigue» la lleva por ítem de solicitud: tras reabrir y volver a comprar, un segundo rechazo vuelve a avisar. */
  dedupeKey?: string
}

/** Aviso al autor de la NP de que jefatura rechazó una línea: «Rechazado: {motivo}». */
export async function notifyPartsNoteItemRejected(notice: PartsNoteRejectedNotice): Promise<void> {
  if (!notice.authorUserId || notice.authorUserId === notice.actorUserId) return
  // Quien tiene la app conectada lo abre ahí (F3); el resto, en la página de PC.
  await notifyHandoff([notice.authorUserId], {
    type: NP_REJECTED,
    title: `Se rechazó un repuesto de ${notice.code}`,
    body: `${notice.description} · Rechazado: ${notice.reason}`,
    entityType: "mant_parts_note",
    entityId: notice.noteId,
    entityHref: notice.workOrderId ? `/mantencion/ot/${notice.workOrderId}` : `/mantencion/notas-pedido/${notice.noteId}`,
    dedupeKey: notice.dedupeKey ?? `mant-np:${notice.noteItemId}:rejected`,
    appHref: await authorAppHref(notice.workOrderId, notice.authorUserId),
  })
}

export interface PartsNoteArrivedNotice {
  /** Recepción (o cotejo de guía) que dejó las compras completas en la faena: parte de la clave de deduplicación. */
  receiptId: string
  /** Quien recibió: nunca se avisa a sí mismo. */
  actorUserId: string
  /** Ítems de solicitud (las compras) que esa recepción dejó completos en faena. */
  requestItemIds: readonly string[]
}

/**
 * Aviso al autor de una nota de pedido SIN OT de que lo que pidió llegó a la faena (la nota con OT lo recibe por el aviso de la
 * OT: `notifyWorkOrderPartsReceived`). Una notificación por nota y recepción: la clave `mant-np-arrived:{nota}:{recepción}` hace
 * que reintentar no la repita. Las notas importadas no tienen autor en la plataforma y no avisan; las anuladas tampoco.
 * Llamar DESPUÉS del commit (`notifyAfterCommit`).
 */
export async function notifyPartsNoteLinesArrived(notice: PartsNoteArrivedNotice): Promise<void> {
  if (notice.requestItemIds.length === 0) return
  const rows = await db
    .select({
      noteId: mantPartsNotes.id,
      code: mantPartsNotes.code,
      status: mantPartsNotes.status,
      authorId: mantPartsNotes.requestedByUserId,
      worksiteName: worksites.name,
      description: mantPartsNoteItems.description,
    })
    .from(purchaseRequestItems)
    .innerJoin(mantPartsNoteItems, eq(mantPartsNoteItems.id, purchaseRequestItems.partsNoteItemId))
    .innerJoin(mantPartsNotes, eq(mantPartsNotes.id, mantPartsNoteItems.noteId))
    .innerJoin(worksites, eq(worksites.id, mantPartsNotes.worksiteId))
    .where(and(inArray(purchaseRequestItems.id, [...notice.requestItemIds]), isNull(mantPartsNotes.workOrderId)))
    .orderBy(mantPartsNotes.code, mantPartsNoteItems.sortOrder)

  const byNote = new Map<string, { authorId: string; code: string; worksiteName: string; descriptions: string[] }>()
  for (const row of rows) {
    if (!row.authorId || row.authorId === notice.actorUserId || row.status === "anulada") continue
    const entry = byNote.get(row.noteId) ?? { authorId: row.authorId, code: row.code, worksiteName: row.worksiteName, descriptions: [] }
    entry.descriptions.push(row.description)
    byNote.set(row.noteId, entry)
  }
  for (const [noteId, entry] of byNote) {
    const what = entry.descriptions.length === 1 ? entry.descriptions[0]! : `${entry.descriptions[0]!} y ${entry.descriptions.length - 1} más`
    // Nota sin OT: quien tiene la app conectada la abre en «Mis notas» (F3); el resto, en la página de PC.
    await notifyHandoff([entry.authorId], {
      type: NP_ARRIVED,
      title: `${entry.descriptions.length === 1 ? "Llegó" : "Llegaron"} a faena: ${what} · ${entry.code}`,
      body: `${entry.worksiteName} · ${entry.descriptions.join("; ")}. Ya está en la bodega de la faena.`,
      entityType: "mant_parts_note",
      entityId: noteId,
      entityHref: `/mantencion/notas-pedido/${noteId}`,
      dedupeKey: `mant-np-arrived:${noteId}:${notice.receiptId}`,
      appHref: mantAppNotesHref(),
    })
  }
}

/**
 * Estados de la nota que el mecánico quiere saber sin preguntar: jefatura la aceptó, la dejó en espera (con su motivo), Compras la
 * tomó o se anuló (con su motivo). NO están «Rechazada» (la avisa `notifyPartsNoteItemRejected`, una vez por línea) ni «Llegó una
 * parte» / «Cerrada» (las avisa la llegada: `notifyPartsNoteLinesArrived` y el aviso de la OT).
 */
const STATUS_NOTICES: Partial<Record<string, (note: { code: string; reason: string | null }) => { title: string; body: string }>> = {
  aceptada: (note) => ({ title: `Jefatura aceptó tu nota ${note.code}`, body: "Los repuestos se van a resolver y comprar." }),
  en_espera: (note) => ({ title: `Tu nota ${note.code} quedó en espera`, body: `Motivo: ${note.reason ?? "sin motivo"}` }),
  en_compra: (note) => ({ title: `Tu nota ${note.code} está en compra`, body: "Se están comprando los repuestos. Te avisamos cuando lleguen a la faena." }),
  anulada: (note) => ({ title: `Se anuló tu nota ${note.code}`, body: `Motivo: ${note.reason ?? "sin motivo"}` }),
}
/** El aviso de un cambio de estado es de «ahora»: un cambio más viejo (un barrido, un reintento tardío) ya no se anuncia. */
const STATUS_NOTICE_FRESH_MS = 15 * 60_000

/**
 * Aviso al autor de la nota de que cambió de estado (M13): el ÚLTIMO evento de su historial (`mant_parts_note_events`), si es uno de
 * `STATUS_NOTICES`, reciente y no lo causó el propio autor. La fuente es el historial y no un parámetro de quien llama: así
 * el aviso dice lo que quedó escrito (estado y motivo) y reintentar no lo repite (`mant-np-status:{evento}`). Las notas importadas no
 * tienen autor en la plataforma y no avisan. Llamar DESPUÉS del commit (`notifyAfterCommit`).
 */
export async function notifyPartsNoteStatusChanged(noteIds: readonly string[], now: number = Date.now()): Promise<void> {
  for (const noteId of new Set(noteIds)) {
    const [note] = await db
      .select({ code: mantPartsNotes.code, status: mantPartsNotes.status, authorId: mantPartsNotes.requestedByUserId, workOrderId: mantPartsNotes.workOrderId })
      .from(mantPartsNotes)
      .where(eq(mantPartsNotes.id, noteId))
      .limit(1)
    const [event] = await db
      .select({ id: mantPartsNoteEvents.id, toStatus: mantPartsNoteEvents.toStatus, reason: mantPartsNoteEvents.reason, actorUserId: mantPartsNoteEvents.actorUserId, createdAt: mantPartsNoteEvents.createdAt })
      .from(mantPartsNoteEvents)
      .where(eq(mantPartsNoteEvents.noteId, noteId))
      .orderBy(desc(mantPartsNoteEvents.seq))
      .limit(1)
    if (!note?.authorId || !event || event.toStatus !== note.status) continue
    const text = STATUS_NOTICES[event.toStatus]
    if (!text || event.actorUserId === note.authorId) continue
    if (now - new Date(event.createdAt).getTime() > STATUS_NOTICE_FRESH_MS) continue
    // Quien tiene la app conectada lo abre ahí (F3): su OT o «Mis notas»; el resto, en la página de PC.
    await notifyHandoff([note.authorId], {
      type: NP_STATUS,
      ...text({ code: note.code, reason: event.reason }),
      entityType: "mant_parts_note",
      entityId: noteId,
      entityHref: note.workOrderId ? `/mantencion/ot/${note.workOrderId}` : `/mantencion/notas-pedido/${noteId}`,
      dedupeKey: `mant-np-status:${event.id}`,
      appHref: await authorAppHref(note.workOrderId, note.authorId),
    })
  }
}

export interface PartsNoteRequestCancelledNotice {
  /** La solicitud de compra que se canceló (ya cancelada: sus ítems conservan el vínculo con las líneas). */
  requestId: string
  /** Quien canceló: nunca se avisa a sí mismo. */
  actorUserId: string
  reason: string
  /** Quien canceló no resuelve notas: jefatura se entera de que las líneas vuelven a pendiente. */
  notifyManagers: boolean
}

/**
 * Aviso de que se canceló la solicitud que compraba líneas de notas de pedido (A7, D34): a quien pidió la solicitud, al autor de
 * cada nota («lo que pediste ya no se compra: motivo») y, si quien canceló no resuelve notas, a jefatura (las líneas vuelven a
 * pendiente y alguien tiene que decidir). Con el motivo en el texto. Una clave por solicitud y por nota. Llamar DESPUÉS del commit.
 */
export async function notifyPartsNoteRequestCancelled(notice: PartsNoteRequestCancelledNotice): Promise<void> {
  const [request] = await db
    .select({ code: purchaseRequests.code, requesterId: purchaseRequests.requesterId })
    .from(purchaseRequests)
    .where(eq(purchaseRequests.id, notice.requestId))
  if (!request) return
  const notes = await db
    .selectDistinct({
      noteId: mantPartsNotes.id,
      code: mantPartsNotes.code,
      authorId: mantPartsNotes.requestedByUserId,
      worksiteId: mantPartsNotes.worksiteId,
      workOrderId: mantPartsNotes.workOrderId,
    })
    .from(purchaseRequestItems)
    .innerJoin(mantPartsNoteItems, eq(mantPartsNoteItems.id, purchaseRequestItems.partsNoteItemId))
    .innerJoin(mantPartsNotes, eq(mantPartsNotes.id, mantPartsNoteItems.noteId))
    .where(eq(purchaseRequestItems.requestId, notice.requestId))
    .orderBy(mantPartsNotes.code)
  if (notes.length === 0) return

  const reasonText = notice.reason ? ` Motivo: ${notice.reason}` : ""
  for (const note of notes) {
    const base = {
      type: NP_REQUEST_CANCELLED,
      entityType: "mant_parts_note",
      entityId: note.noteId,
      entityHref: `/mantencion/notas-pedido/${note.noteId}`,
    }
    if (note.authorId && note.authorId !== notice.actorUserId) {
      // Quien tiene la app conectada lo abre ahí (F3): su OT o «Mis notas»; el resto, en la página de PC.
      await notifyHandoff([note.authorId], {
        ...base,
        title: `Se canceló la compra de lo que pediste en ${note.code}`,
        body: `La solicitud ${request.code} se canceló y sus líneas vuelven a pendiente.${reasonText}`,
        dedupeKey: `mant-np-request-cancelled:${notice.requestId}:${note.noteId}:autor`,
        appHref: await authorAppHref(note.workOrderId, note.authorId),
      })
    }
    if (notice.notifyManagers) {
      const managers = await resolveWorksiteOwners("np_manage", note.worksiteId, { excludeBeforeLevel: [notice.actorUserId] })
      const toManagers = managers.filter((id) => id !== note.authorId && id !== request.requesterId)
      if (toManagers.length > 0) {
        await notifyManyUser(toManagers, {
          ...base,
          title: `Se canceló la solicitud ${request.code} de ${note.code}`,
          body: `Sus líneas vuelven a pendiente: resuélvelas de nuevo.${reasonText}`,
          dedupeKey: `mant-np-request-cancelled:${notice.requestId}:${note.noteId}:jefatura`,
        })
      }
    }
  }
  const authors = new Set(notes.map((note) => note.authorId))
  if (request.requesterId !== notice.actorUserId && !authors.has(request.requesterId)) {
    await notifyManyUser([request.requesterId], {
      type: NP_REQUEST_CANCELLED,
      title: `Se canceló tu solicitud ${request.code}`,
      body: `Compraba lo que pidió ${notes.map((note) => note.code).join(", ")}.${reasonText}`,
      entityType: "purchase_request",
      entityId: notice.requestId,
      entityHref: `/solicitudes/${notice.requestId}`,
      dedupeKey: `mant-np-request-cancelled:${notice.requestId}:solicitante`,
    })
  }
}
