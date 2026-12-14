import { asc, eq } from "drizzle-orm"
import { db } from "@/db"
import { mantPartsNoteItems } from "@/db/schema"
import { NOTE_STATUS_TEXT } from "@/lib/mantencion/parts-note-status"
import type { MantViewer } from "../access"
import type { PartsActionResult, PartsNoteStatus } from "../parts/types"
import { NP_PERMISSIONS } from "./access"
import { guarded, loadNoteContext, lockWorkOrdersShare, NoteRefusal, NOT_FOUND_NOTE, requireReason } from "./context"
import { loadPurchases } from "./lines"
import { setNoteStatusTx } from "./set-status"
import { voidBlockerOf } from "./transitions"
import { writeTrail } from "./trail"

/**
 * El mecánico anula SU pedido de repuestos mientras siga «Enviada» (MEC-COR-4, A5): nadie lo aceptó ni resolvió todavía, así que
 * retirarlo no cambia nada de lo que otros ya hicieron. Una duplicada o equivocada se quita desde el teléfono, con su motivo, sin
 * esperar a que la jefatura la anule.
 *
 * NO relaja `voidPartsNote` (la anulación de la jefatura, que exige `mant:np:manage` y la faena en su alcance): es otra función, con su
 * propia guarda —el permiso de pedir repuestos (`mant:np:create`), ser quien pidió la nota y que siga «Enviada»— y sin dar al
 * mecánico ningún permiso nuevo. Pasada «Aceptada» (o cualquier otro estado), anular es de jefatura; lo que sí puede el mecánico
 * entonces es «Pedir corrección» (MEC-COR-1).
 *
 * Es el MISMO cambio de estado que la anulación de jefatura —`setNoteStatusTx`, que deja el evento del historial y quién y por qué
 * la anuló—, con el mismo orden de bloqueo (OT `FOR SHARE` → líneas `FOR NO KEY UPDATE` por id → fila de la nota) y el mismo rastro
 * (auditoría de la NP y, si tiene OT, el evento de la OT). Es idempotente: repetirlo con la nota ya anulada no escribe nada y contesta
 * que ya estaba anulada. Una nota ajena responde como si no existiera.
 */

/** Los estados desde los que anula el mecánico: sólo «Enviada», sin ninguna línea resuelta. */
export const OWN_VOID_FROM: readonly PartsNoteStatus[] = ["enviada"]

export async function voidOwnPartsNote(viewer: MantViewer, input: { noteId: string; reason: string }): Promise<PartsActionResult> {
  return guarded(async () => {
    if (!viewer.permissions.includes(NP_PERMISSIONS.create)) throw new NoteRefusal("No tienes permiso para anular pedidos de repuestos.")
    const reason = requireReason(input.reason, "de la anulación")
    const first = await loadNoteContext(db, input.noteId)
    // Una nota que no es suya responde igual que una que no existe: no se revela que está.
    if (!first || first.requestedByUserId !== viewer.userId) throw new NoteRefusal(NOT_FOUND_NOTE)

    return db.transaction(async (tx): Promise<PartsActionResult> => {
      await lockWorkOrdersShare(tx, [first.workOrderId])
      const items = await tx
        .select({ id: mantPartsNoteItems.id, description: mantPartsNoteItems.description, resolution: mantPartsNoteItems.resolution })
        .from(mantPartsNoteItems)
        .where(eq(mantPartsNoteItems.noteId, input.noteId))
        .orderBy(asc(mantPartsNoteItems.id))
        .for("no key update")
      const note = await loadNoteContext(tx, input.noteId, { lock: true })
      if (!note || note.requestedByUserId !== viewer.userId) throw new NoteRefusal(NOT_FOUND_NOTE)
      // Ya anulada (por el mecánico en un reintento, o por la jefatura): es lo que se pedía; no se escribe nada.
      if (note.status === "anulada") return { ok: true, message: `El pedido ${note.code} ya estaba anulado.` }
      const status = note.status as PartsNoteStatus
      if (!OWN_VOID_FROM.includes(status)) {
        const text = NOTE_STATUS_TEXT[status] ?? status
        throw new NoteRefusal(`El pedido ${note.code} ya está «${text}»: sólo se anula mientras está «${NOTE_STATUS_TEXT.enviada}». Pide la corrección a tu jefatura.`)
      }
      // Defensa: una nota «Enviada» no tiene líneas resueltas, pero si alguna reserva o compra existiera, no se anula a ciegas.
      const purchases = await loadPurchases(tx, items.map((item) => item.id))
      const blocker = voidBlockerOf({ code: note.code, workOrder: note.workOrderId ? { id: note.workOrderId, folio: note.workOrderFolio } : null, items, purchases })
      if (blocker) throw new NoteRefusal(blocker.reason)

      await setNoteStatusTx(tx, note.noteId, "anulada", { actorUserId: viewer.userId, reason })
      await writeTrail(tx, {
        workOrderId: note.workOrderId, worksiteId: note.worksiteId, noteId: note.noteId, code: note.code,
        actor: { userId: viewer.userId, email: viewer.email }, action: "cancel", reason,
        oldState: { status },
        changeSet: { status: "anulada", reason, byRequester: true },
      })
      return { ok: true, message: `Anulaste el pedido ${note.code}.` }
    })
  })
}
