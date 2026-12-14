import { sql, type SQL } from "drizzle-orm"
import { mantMechanicRequests, mantPartsNoteItems, mantPartsNotes, mantRecords, mantWorkOrderEvents, mantWorkOrders } from "@/db/schema"

/**
 * ¿Qué pedidos de corrección siguen abiertos? Se DEDUCE del estado de lo que se pidió corregir, nunca de una marca guardada en
 * `mant_mechanic_requests` (que sólo se agrega): así nada que corregir la jefatura queda sin cerrar por olvido, y ninguna de las
 * acciones de jefatura (anular, revisar, corregir el ingreso, resolver las líneas) tiene que acordarse de cerrar un pedido.
 *
 * - `record`: mientras el registro siga vigente y sin revisar. Anularlo (para que el mecánico lo rehaga) o marcarlo revisado cierra
 *   el pedido: la ventana de la decisión D27 («hasta que el registro esté revisado»).
 * - `entry`: mientras la OT siga en taller y nadie haya corregido el ingreso después del pedido (`entry_updated`).
 * - `note`: mientras la nota siga abierta y le quede alguna línea por resolver: la jefatura ya decidió cuando resolvió las líneas, las
 *   rechazó, o la anuló.
 *
 * Es un predicado sobre `mant_mechanic_requests` sin alias: la cola de «Mis pendientes» y el catálogo de la app lo usan igual, y
 * la comprobación de «ya lo pediste» del servicio también (una sola definición de «abierto»).
 */

const request = mantMechanicRequests

export function openCorrectionRequestSql(): SQL {
  return sql`(
    ${request.kind} = 'correction' AND (
      (${request.targetType} = 'record' AND EXISTS (
        SELECT 1 FROM ${mantRecords} AS corr_rec
        WHERE corr_rec.id = ${request.targetId} AND corr_rec.status = 'vigente' AND corr_rec.review <> 'revisado'))
      OR (${request.targetType} = 'entry'
        AND EXISTS (SELECT 1 FROM ${mantWorkOrders} AS corr_ot WHERE corr_ot.id = ${request.workOrderId} AND corr_ot.status = 'en_ejecucion')
        AND NOT EXISTS (
          SELECT 1 FROM ${mantWorkOrderEvents} AS corr_ev
          WHERE corr_ev.work_order_id = ${request.workOrderId} AND corr_ev.type = 'entry_updated' AND corr_ev.created_at > ${request.createdAt}))
      OR (${request.targetType} = 'note' AND EXISTS (
        SELECT 1 FROM ${mantPartsNotes} AS corr_note
        WHERE corr_note.id = ${request.targetId} AND corr_note.status NOT IN ('cerrada', 'rechazada', 'anulada')
          AND EXISTS (SELECT 1 FROM ${mantPartsNoteItems} AS corr_item WHERE corr_item.note_id = corr_note.id AND corr_item.resolution = 'pendiente')))
    )
  )`
}
