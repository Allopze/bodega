import type { SystemMark } from "@/components/fleet/equipment-stage"
import type { EquipmentSystem } from "@/lib/mantencion/equipment-systems"
import type { EquipmentOpenOrder } from "@/lib/services/mantencion/equipment-open-orders"
import { formatDate } from "@/lib/utils"

/** Reglas del Resumen con el camión (2026-12-31). Puro: lo que se pinta sobre el equipo y cómo se dice. */

/**
 * Qué partes se marcan: las que tienen una reparación abierta. Roja si esa falla deja el equipo detenido; si dos órdenes tocan la misma
 * parte, manda la que lo detiene. Una mantención pedida no es una falla y no se pinta.
 */
export function marksOf(orders: readonly EquipmentOpenOrder[]): Map<EquipmentSystem, SystemMark> {
  const marks = new Map<EquipmentSystem, SystemMark>()
  for (const order of orders) {
    if (!order.repair) continue
    const mark: SystemMark = order.canKeepWorking === false ? "stopped" : "working"
    for (const system of order.systems) if (mark === "stopped" || !marks.has(system)) marks.set(system, mark)
  }
  return marks
}

/**
 * El rótulo del ámbar en la leyenda. Sólo promete que el equipo puede seguir trabajando si alguien lo respondió en todas esas órdenes; las
 * que llegan del teléfono o de un hallazgo nacen sin respuesta.
 */
export function workingLegend(orders: readonly EquipmentOpenOrder[]): string {
  const amber = orders.filter((order) => order.repair && order.systems.length > 0 && order.canKeepWorking !== false)
  return amber.every((order) => order.canKeepWorking === true) ? "Puede seguir trabajando" : "Con falla"
}

/** Cuándo vuelve a trabajar: la entrega más lejana de las órdenes que hoy lo tienen en taller. `null` si no está en taller o nadie estimó. */
export function returnToWork(orders: readonly EquipmentOpenOrder[], today: string): { date: string; overdue: boolean } | null {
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
