import { civilDaysBetween } from "@/lib/expiry"
import { formatDate, todayInChile } from "@/lib/utils"

/**
 * Cuándo llega lo que falta de una nota de pedido (M13), dicho igual en el teléfono del mecánico («Mis notas»), en la ficha de la nota
 * y en la fila de seguimiento de «Mis pendientes» de la jefatura. Módulo puro (sin React ni base de datos): la fecha sale de las OC
 * vivas que compran las líneas (`loadEstimatedDelivery`, `parts-notes/overview.ts`) y aquí sólo se convierte en la frase.
 */

/**
 * Cuándo llega lo que falta: «Llega el 18-12-2026», «Llega hoy» o, si la fecha ya pasó, «Se esperaba el 10-12-2026». Nunca
 * promete lo que no sabe: sin fecha de compra devuelve `null` y la tarjeta no dice nada.
 */
export function deliveryText(estimatedDelivery: string | null, now: number): string | null {
  if (!estimatedDelivery) return null
  const days = civilDaysBetween(todayInChile(new Date(now)), estimatedDelivery)
  if (Number.isNaN(days)) return null
  if (days === 0) return "Llega hoy"
  return days > 0 ? `Llega el ${formatDate(estimatedDelivery)}` : `Se esperaba el ${formatDate(estimatedDelivery)}`
}

/** Lo que se dice mientras una nota espera su compra y ninguna OC trae fecha: no es un silencio, es «todavía no se sabe». */
export const NO_DELIVERY_DATE_TEXT = "Sin fecha de llegada todavía"

/** Estados en que la nota espera que llegue algo comprado: ahí quien la sigue quiere saber cuándo. */
const WAITING_FOR_ARRIVAL: ReadonlySet<string> = new Set(["en_compra", "recibida_parcial"])

/**
 * La línea de llegada de una nota en curso: la fecha de `deliveryText` si la compra emitida trae una; con la nota en compra (o con
 * una parte ya llegada) y sin fecha, «Sin fecha de llegada todavía», para que se sepa que no es que no se muestre sino que todavía
 * no se la han dado. En los demás estados (pedido, aceptada, en espera…) nada que decir: aún no se compra.
 */
export function noteDeliveryText(note: { state: string; estimatedDelivery: string | null }, now: number): string | null {
  return deliveryText(note.estimatedDelivery, now) ?? (WAITING_FOR_ARRIVAL.has(note.state) ? NO_DELIVERY_DATE_TEXT : null)
}
