/**
 * Cantidades de stock en centésimas (ADR 0001, NP-2).
 *
 * El saldo (`worksite_stock.quantity`) y su kardex son `numeric(12,2)`: una
 * cantidad tiene como máximo dos decimales y el motor compara enteros de
 * centésimas, no floats. Un `real` (float4) no distingue centésimas por encima de
 * 131.072 unidades y, al mezclarse con un double, da 0,699999988 por 0,7.
 *
 * Este módulo es el único lugar que convierte esas cantidades: quien lee una
 * cantidad de stock por SQL crudo (un `sum(...)`, un `::float8`) la pasa por
 * `normalizeStockQuantity`, y quien compara la pasa a centésimas con `toCents`.
 */

/** Centésimas por unidad: la escala de `numeric(12,2)`. */
export const STOCK_CENTS_PER_UNIT = 100

/** Tolerancia, en centésimas, para ruido de punto flotante al escalar un decimal. */
const CENTS_EPSILON = 1e-6

/** Cantidad en centésimas enteras, para comparar sin deriva de punto flotante. Vacío o nulo vale 0. */
export function toCents(quantity: number | string | null | undefined): number {
  if (quantity === null || quantity === undefined || quantity === "") return 0
  return Math.round(Number(quantity) * STOCK_CENTS_PER_UNIT)
}

/** Centésimas enteras de vuelta a unidades. */
export function fromCents(cents: number): number {
  return cents / STOCK_CENTS_PER_UNIT
}

/** Redondea a centésimas (la escala de `numeric(12,2)`). */
export function roundQty(quantity: number): number {
  return fromCents(toCents(quantity))
}

/** `true` si la cantidad tiene como máximo dos decimales (no hay nada que redondear al guardarla). */
export function isWholeCents(quantity: number): boolean {
  const scaled = Number(quantity) * STOCK_CENTS_PER_UNIT
  return Number.isFinite(scaled) && Math.abs(scaled - Math.round(scaled)) < CENTS_EPSILON
}

/** Rechaza una cantidad con más de dos decimales en vez de redondearla en silencio al guardarla. */
export function assertCentesimas(quantity: number, label = "La cantidad"): void {
  if (!Number.isFinite(quantity) || !isWholeCents(quantity)) {
    throw new Error(`${label} admite como máximo dos decimales.`)
  }
}

/**
 * Número de una cantidad de stock leída por SQL crudo. `numeric` llega como texto
 * («0.70»); un valor que no es número se rechaza, no se convierte en 0.
 */
export function normalizeStockQuantity(raw: unknown): number {
  if (raw === null || raw === undefined || raw === "") return 0
  const value = typeof raw === "number" ? raw : Number(raw)
  if (!Number.isFinite(value)) throw new Error("Una cantidad de stock no es numérica")
  return roundQty(value)
}
