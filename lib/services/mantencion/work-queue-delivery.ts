import { logger } from "@/lib/logger"
import { noteDeliveryText } from "@/lib/mantencion/parts-note-delivery"
import { loadEstimatedDeliveryByNote } from "./parts-notes/overview"

/**
 * Cuándo llega lo que espera la nota, en el subtítulo de la fila de seguimiento de «Mis pendientes» (M13, fuente 9 de
 * `work-queue-sources.ts`): «Llega el 18-12-2026» o «Sin fecha de llegada todavía». La fecha sale de las OC vivas que compran las
 * líneas (`loadEstimatedDeliveryByNote`, la misma cuenta que la app del mecánico y la ficha de la nota), que no se puede armar en la
 * unión SQL de la cola, así que se agrega acá a las filas de la página, como `resolvePdtpActivityTargets`: una consulta por página, y
 * sólo cuando hay filas de seguimiento.
 */

interface QueueRowLike {
  sourceType: string
  sourceId: string
  actionKey: string
  status: string
  subtitle: string
}

const isNoteFollowUp = (row: QueueRowLike) => row.sourceType === "mant_parts_note" && row.actionKey === "follow_up"

/**
 * Agrega la línea de llegada al subtítulo de cada fila de seguimiento de una nota. Si la lectura de las fechas falla, la fila sale
 * como antes: un dato de más nunca debe tumbar la cola entera.
 */
export async function withNoteDelivery<T extends QueueRowLike>(rows: T[], now: number = Date.now()): Promise<T[]> {
  const noteIds = [...new Set(rows.filter(isNoteFollowUp).map((row) => row.sourceId))]
  if (noteIds.length === 0) return rows
  let deliveries: Map<string, string>
  try {
    deliveries = await loadEstimatedDeliveryByNote(noteIds)
  } catch (error) {
    logger.warn("Operational queue could not read the estimated delivery of follow-up notes", {
      event: "operational_queue_note_delivery_failed",
      error: error instanceof Error ? error.message : String(error),
    })
    return rows
  }
  return rows.map((row) => {
    if (!isNoteFollowUp(row)) return row
    // El estado de la fila es el de la nota (`en_compra` o `recibida_parcial`): con ese estado y sin fecha dice «Sin fecha…».
    const text = noteDeliveryText({ state: row.status, estimatedDelivery: deliveries.get(row.sourceId) ?? null }, now)
    return text ? { ...row, subtitle: [row.subtitle, text].filter(Boolean).join(" · ") } : row
  })
}
