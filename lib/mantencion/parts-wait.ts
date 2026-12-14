import { daysBetween } from "./readings"

/**
 * Qué espera una OT que está «esperando repuestos» (M4, auditoría de fricción ronda 4). La lista de órdenes sólo decía «Esperando
 * repuesto»: la jefatura no sabía si lo pedido estaba por comprar, ya en compra o si había llegado una parte, mientras la nota de
 * pedido decía «En gestión» y Compras otra cosa. Módulo PURO (sin base de datos ni React): lo lee el servicio que arma la lista, la
 * ficha y la tabla.
 *
 * La etapa es la de la línea MENOS avanzada de las pendientes —la que sostiene la espera—, y «pedido hace N días» cuenta desde la
 * solicitud más antigua que sigue pendiente (día civil de Chile): es la espera real, no la de la última compra.
 */

export const PARTS_WAIT_STAGES = ["pedido", "en_compra", "llego_parte"] as const
export type PartsWaitStage = (typeof PARTS_WAIT_STAGES)[number]

export interface PartsWait {
  stage: PartsWaitStage
  /** Día civil de Chile (`YYYY-MM-DD`) de la solicitud más antigua que sigue pendiente. */
  since: string
}

/** El número de cada etapa: el SQL toma el mínimo y la etapa se lee de aquí. */
export const PARTS_WAIT_RANK: Record<PartsWaitStage, number> = { pedido: 1, en_compra: 2, llego_parte: 3 }

export const PARTS_WAIT_STAGE_TEXT: Record<PartsWaitStage, string> = {
  pedido: "Pedido",
  en_compra: "En compra",
  llego_parte: "Llegó una parte",
}

/** «hoy», «ayer», «hace 6 días». */
function ageText(days: number): string {
  if (days <= 0) return "hoy"
  if (days === 1) return "ayer"
  return `hace ${days} días`
}

/**
 * La segunda línea de «Esperando repuestos»: «Pedido hace 6 días», «En compra · pedido hace 6 días», «Llegó una parte · pedido hace
 * 6 días». Un reloj adelantado no deja «hace -1 días» (cuenta como hoy).
 */
export function partsWaitText(wait: PartsWait, today: string): string {
  const age = ageText(daysBetween(wait.since, today))
  return wait.stage === "pedido" ? `Pedido ${age}` : `${PARTS_WAIT_STAGE_TEXT[wait.stage]} · pedido ${age}`
}
