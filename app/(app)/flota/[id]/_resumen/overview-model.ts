import type { SystemMark } from "@/components/fleet/equipment-stage"
import type { EquipmentSystem } from "@/lib/mantencion/equipment-systems"
import { isStillFailing, isStoppingEquipment } from "@/lib/mantencion/work-order-states"
import type { EquipmentOpenOrder } from "@/lib/services/mantencion/equipment-open-orders"
import { formatDate } from "@/lib/utils"

/** Reglas del Resumen con el camión (2026-12-31). Puro: lo que se pinta sobre el equipo y cómo se dice. */

/**
 * Qué partes se marcan: las que tienen una reparación por hacer o en taller. Roja si esa falla deja el equipo detenido; si dos órdenes
 * tocan la misma parte, manda la que lo detiene. No se pinta una mantención pedida (no es una falla) ni una reparación ya terminada que
 * espera que reciban el equipo (ya no falla).
 */
export function marksOf(orders: readonly EquipmentOpenOrder[]): Map<EquipmentSystem, SystemMark> {
  const marks = new Map<EquipmentSystem, SystemMark>()
  for (const order of orders) {
    if (!isStillFailing(order)) continue
    const mark: SystemMark = isStoppingEquipment(order) ? "stopped" : "working"
    for (const system of order.systems) if (mark === "stopped" || !marks.has(system)) marks.set(system, mark)
  }
  return marks
}

/**
 * El rótulo del ámbar en la leyenda. Sólo promete que el equipo puede seguir trabajando si alguien lo respondió en todas esas órdenes; las
 * que llegan del teléfono o de un hallazgo nacen sin respuesta.
 */
export function workingLegend(orders: readonly EquipmentOpenOrder[]): string {
  const amber = orders.filter((order) => isStillFailing(order) && order.systems.length > 0 && order.canKeepWorking !== false)
  return amber.every((order) => order.canKeepWorking === true) ? "Puede seguir trabajando" : "Con falla"
}

/**
 * Cuándo vuelve a trabajar: la entrega más lejana de las órdenes que hoy lo tienen en taller. `null` si no está en taller, si nadie estimó
 * o si otra falla que lo detiene todavía no entra: terminar lo que está en taller no lo echaría a andar.
 */
export function returnToWork(orders: readonly EquipmentOpenOrder[], today: string): { date: string; overdue: boolean } | null {
  if (orders.some((order) => isStoppingEquipment(order) && !order.inWorkshopSince)) return null
  const date = orders.flatMap((order) => (order.inWorkshopSince && order.estimatedDelivery ? [order.estimatedDelivery] : [])).sort().at(-1)
  return date ? { date, overdue: date < today } : null
}

/** «en taller desde el 14-12-2026» o «pedida el 11-12-2026». */
export function orderTiming(order: EquipmentOpenOrder): string {
  return order.inWorkshopSince ? `en taller desde el ${formatDate(order.inWorkshopSince)}` : `pedida el ${formatDate(order.requestDate)}`
}

const ORDER_OF: Record<EquipmentSystem, string> = {
  motor: "motor", transmision: "transmisión", frenos: "frenos", neumaticos: "neumáticos", hidraulico: "hidráulica", electrico: "electricidad",
}

/** «Crear orden de frenos». */
export function createOrderLabel(system: EquipmentSystem, tracked: boolean): string {
  return `Crear orden de ${system === "neumaticos" && tracked ? "orugas" : ORDER_OF[system]}`
}

export const capitalize = (text: string) => text.charAt(0).toLocaleUpperCase("es-CL") + text.slice(1)
