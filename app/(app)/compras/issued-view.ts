import { getOperationalCalendarBounds, type OperationalPeriodSpan } from "@/lib/services/operational-period-bounds"
import { addDaysToPlainDate } from "@/lib/utils"

/**
 * Destino de las cifras «OC emitidas» (UIUX-08, ADQ-01).
 *
 * El tablero, Analítica y Reportes cuentan OC `sent…closed` por su día de
 * emisión, pero sus enlaces caían en la bandeja de Compras, que sólo admite
 * `draft`/`cancelled`: la cifra decía tres y el destino mostraba cero, o dos
 * anuladas que la cifra no cuenta. La corrección vive en el destino —una vista
 * más de `/compras`, `?estado=emitidas`— y estos helpers son lo que cualquier
 * cifra usa para llegar a ella con SU ventana y SU faena.
 *
 * Módulo **puro** a propósito: no importa la base ni los servicios, así que lo
 * puede importar cualquier pantalla de servidor (y una prueba de paridad) sin
 * arrastrar `postgres`.
 */

/** Valor de `estado` que abre la vista de OC emitidas. Es una vista, no un estado de OC. */
export const ISSUED_VIEW_ESTADO = "emitidas"

/** `estado=emitidas` está activo. */
export function isIssuedView(estados: readonly string[]): boolean {
  return estados.includes(ISSUED_VIEW_ESTADO)
}

/**
 * Los estados que la lista debe aplicar. Con la vista abierta no se filtra por
 * `status`: `issuedOrderPredicate` ya acota, y un `estado` extra
 * (`emitidas,closed`) dejaría la selección vacía en vez de acotar.
 */
export function withoutIssuedView(estados: readonly string[]): string[] {
  return isIssuedView(estados) ? [] : [...estados]
}

/**
 * `/compras?estado=emitidas` con la ventana y el alcance que corresponden.
 *
 * `desde`/`hasta` se pasan explícitos cuando el llamador ya tiene su rango
 * inclusivo (Analítica, Reportes, los rankings de Finanzas). Con `period` se
 * derivan de `getOperationalCalendarBounds`: las ventanas del tablero son
 * `[inicio, fin)` y las listas toman `hasta` inclusivo, así que el fin se
 * convierte al último día del período. Pasar el fin exclusivo tal cual metía un
 * día de más —el primero del período siguiente— y separaba otra vez la cifra de
 * su destino por un off-by-one.
 */
export function issuedViewHref(input: {
  period?: OperationalPeriodSpan
  desde?: string
  hasta?: string
  faena?: string
  proveedor?: string
  now?: Date
} = {}): string {
  const bounds = input.period ? getOperationalCalendarBounds(input.now ?? new Date(), input.period) : null
  const desde = input.desde ?? bounds?.currentStartDay
  const hasta = input.hasta ?? (bounds ? addDaysToPlainDate(bounds.currentEndDay, -1) : undefined)
  const params = new URLSearchParams({ estado: ISSUED_VIEW_ESTADO })
  if (desde) params.set("desde", desde)
  if (hasta) params.set("hasta", hasta)
  if (input.faena) params.set("faena", input.faena)
  if (input.proveedor) params.set("proveedor", input.proveedor)
  return `/compras?${params.toString()}`
}
