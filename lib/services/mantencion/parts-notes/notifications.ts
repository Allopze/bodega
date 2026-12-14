import { and, desc, eq, inArray, isNull } from "drizzle-orm"
import { db } from "@/db"
import { mantPartsNoteEvents, mantPartsNoteItems, mantPartsNotes, purchaseRequestItems, worksites } from "@/db/schema"
import type { NotificationType } from "@/db/schema/audit"
import { notifyManyUser } from "@/lib/services/notification-create"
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
  const body = [notice.code, notice.workOrderFolio ? `OT ${notice.workOrderFolio}` : "sin OT", countOf(notice.lineCount, "repuesto"), urgency]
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
}

/** Aviso al autor de la NP de que jefatura rechazó una línea: «Rechazado: {motivo}». */
export async function notifyPartsNoteItemRejected(notice: PartsNoteRejectedNotice): Promise<void> {
  if (!notice.authorUserId || notice.authorUserId === notice.actorUserId) return
  await notifyManyUser([notice.authorUserId], {
    type: NP_REJECTED,
    title: `Se rechazó un repuesto de ${notice.code}`,
    body: `${notice.description} · Rechazado: ${notice.reason}`,
    entityType: "mant_parts_note",
    entityId: notice.noteId,
    entityHref: notice.workOrderId ? `/mantencion/ot/${notice.workOrderId}` : `/mantencion/notas-pedido/${notice.noteId}`,
    dedupeKey: `mant-np:${notice.noteItemId}:rejected`,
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
    await notifyManyUser([entry.authorId], {
      type: NP_ARRIVED,
      title: `${entry.descriptions.length === 1 ? "Llegó" : "Llegaron"} a faena: ${what} · ${entry.code}`,
      body: `${entry.worksiteName} · ${entry.descriptions.join("; ")}. Ya está en la bodega de la faena.`,
      entityType: "mant_parts_note",
      entityId: noteId,
      entityHref: `/mantencion/notas-pedido/${noteId}`,
      dedupeKey: `mant-np-arrived:${noteId}:${notice.receiptId}`,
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
    await notifyManyUser([note.authorId], {
      type: NP_STATUS,
      ...text({ code: note.code, reason: event.reason }),
      entityType: "mant_parts_note",
      entityId: noteId,
      entityHref: note.workOrderId ? `/mantencion/ot/${note.workOrderId}` : `/mantencion/notas-pedido/${noteId}`,
      dedupeKey: `mant-np-status:${event.id}`,
    })
  }
}
