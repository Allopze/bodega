import { and, asc, eq, inArray } from "drizzle-orm"
import type { Tx } from "@/db"
import { mantPartsNoteItems, mantPartsNotes, mantWorkOrders } from "@/db/schema"
import { refuse } from "../work-orders/core"
import { OPEN_NOTE_STATUSES } from "./status"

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

/** Hasta cuántas líneas se nombran en el mensaje; el resto se cuenta. */
const NAMED_LINES = 5

const RESOLUTION_WORD: Record<string, string> = { pendiente: "sin resolver", en_compra: "en compra" }

export async function assertNoPendingPartsNotesTx(tx: Tx, workOrderId: string): Promise<void> {
  const pending = await tx
    .select({ code: mantPartsNotes.code, description: mantPartsNoteItems.description, resolution: mantPartsNoteItems.resolution })
    .from(mantPartsNoteItems)
    .innerJoin(mantPartsNotes, eq(mantPartsNotes.id, mantPartsNoteItems.noteId))
    .where(and(
      eq(mantPartsNotes.workOrderId, workOrderId),
      inArray(mantPartsNotes.status, [...OPEN_NOTE_STATUSES]),
      inArray(mantPartsNoteItems.resolution, ["pendiente", "en_compra"]),
    ))
    .orderBy(asc(mantPartsNotes.code), asc(mantPartsNoteItems.sortOrder))
  if (pending.length === 0) return

  const [ot] = await tx.select({ folio: mantWorkOrders.folio }).from(mantWorkOrders).where(eq(mantWorkOrders.id, workOrderId)).limit(1)
  const named = pending.slice(0, NAMED_LINES).map((line) => `${line.code} «${line.description}», ${RESOLUTION_WORD[line.resolution] ?? line.resolution}`)
  const rest = pending.length - named.length
  const list = rest > 0 ? `${named.join("; ")}; y ${rest} más` : named.join("; ")
  const count = pending.length === 1 ? "1 línea de nota de pedido sin recibir" : `${pending.length} líneas de notas de pedido sin recibir`
  refuse(
    `No se puede cerrar la orden ${ot?.folio ?? ""}: tiene ${count} (${list}). Rechaza esas líneas o anula sus notas, con motivo, y luego cierra la orden.`,
    "conflict",
  )
}
