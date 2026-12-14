import { and, asc, eq, inArray } from "drizzle-orm"
import type { Tx } from "@/db"
import { mantPartsNoteItems, mantPartsNotes, mantWorkOrders } from "@/db/schema"
import { closeRefusalMessage, type PendingNoteLine } from "@/lib/mantencion/parts-notes-closure"
import { refuse } from "../work-orders/core"
import { OPEN_NOTE_STATUSES } from "./status"

type Reader = Pick<Tx, "select">

/**
 * Regla de cierre de la OT (ADR 0001, D36, 2026-12-02): una OT no se cierra con notas de pedido pendientes de recepción.
 *
 * Pendiente de recepción = una línea de una nota ABIERTA de esa OT que todavía no llegó a la faena: `pendiente` (nadie la
 * ha resuelto) o `en_compra` (hay una compra viva). Una línea `desde_stock` ya está en la faena y su reserva vuelve a stock
 * libre al cerrar (D5), así que no cuenta. Tampoco cuentan las rechazadas, ni las notas cerradas, rechazadas o anuladas.
 *
 * Al cerrar NO se rechazan solas las líneas (D13 hacía eso y ya no aplica al cierre): el cierre falla y dice cuáles. Quien
 * cierra las resuelve antes, con motivo: rechaza la línea o anula la nota. Al ANULAR la OT sigue valiendo D13
 * (`rejectOpenLinesOfWorkOrderTx`, motivo «La orden de trabajo se anuló»).
 *
 * Lo llama la transición de cierre (`conformWorkOrder`) con la OT bloqueada `FOR UPDATE`. Quien toca una línea de la OT
 * toma antes `FOR SHARE` sobre ella (`lockWorkOrdersShare`) y un alta de NP exige la OT abierta: nadie puede colarse entre
 * esta lectura y el cierre.
 */

/**
 * Las líneas pendientes de recepción de esa OT (`PendingNoteLine`, con el código de su nota), en orden de nota y de línea. UNA
 * consulta: la usan el rechazo del cierre (`assertNoPendingPartsNotesTx`) y la ficha de la OT (`loadWorkOrderDetail`), así que
 * la pantalla dice exactamente lo que el servidor va a rechazar (F36).
 */
export async function pendingPartsNotesBlockers(client: Reader, workOrderId: string): Promise<PendingNoteLine[]> {
  return client
    .select({ code: mantPartsNotes.code, description: mantPartsNoteItems.description, resolution: mantPartsNoteItems.resolution })
    .from(mantPartsNoteItems)
    .innerJoin(mantPartsNotes, eq(mantPartsNotes.id, mantPartsNoteItems.noteId))
    .where(and(
      eq(mantPartsNotes.workOrderId, workOrderId),
      inArray(mantPartsNotes.status, [...OPEN_NOTE_STATUSES]),
      inArray(mantPartsNoteItems.resolution, ["pendiente", "en_compra"]),
    ))
    .orderBy(asc(mantPartsNotes.code), asc(mantPartsNoteItems.sortOrder))
}

export async function assertNoPendingPartsNotesTx(tx: Tx, workOrderId: string): Promise<void> {
  const pending = await pendingPartsNotesBlockers(tx, workOrderId)
  if (pending.length === 0) return

  const [ot] = await tx.select({ folio: mantWorkOrders.folio }).from(mantWorkOrders).where(eq(mantWorkOrders.id, workOrderId)).limit(1)
  refuse(closeRefusalMessage(ot?.folio ?? "", pending), "conflict")
}
