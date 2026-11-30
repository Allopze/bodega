/**
 * Cantidades de las notas de pedido, escritas a la chilena (ADR 0001, NP-1): «1.500» son mil quinientas, «1,5» es uno coma cinco.
 * Es el único parser de la web (nueva nota, bandeja, reservas, liberación) y de la app del mecánico (UI-NP-2): todos delegan en
 * `parseLocaleNumber`. Módulo puro, usable en el cliente.
 */
import { isWholeCents } from "@/lib/stock/quantity"
import { formatQty, requiresWholeQuantity } from "@/lib/utils"
import { parseLocaleNumber } from "./normalize"

/** El tope de una cantidad de nota (ADR 0001, NP-1). */
export const QUANTITY_MAX = 100_000

/** Qué le falta a un texto para ser la cantidad de una línea. */
export type QuantityIssue = "vacia" | "invalida" | "decimales" | "entera"

/**
 * La cantidad escrita, o `null` si no sirve: mayor que cero, hasta 100.000 y con como máximo dos decimales. «8.100» son ocho mil
 * cien; «1,5» y «1.5» valen lo mismo.
 */
export function parseQuantity(text: string): number | null {
  const value = parseLocaleNumber(text.trim())
  if (value === null || value === "invalid") return null
  return value > 0 && value <= QUANTITY_MAX && isWholeCents(value) ? value : null
}

/**
 * Por qué un texto no sirve como cantidad de una línea de esta unidad, o `null` si sirve. «entera» es una cantidad bien escrita
 * que la unidad no admite fraccionada (`requiresWholeQuantity`): «1,5 unidades». Una unidad sin nombre cuenta entera, como en el
 * resto de la plataforma.
 */
export function quantityIssue(text: string, unit?: string | null): QuantityIssue | null {
  const value = parseLocaleNumber(text.trim())
  if (value === null) return "vacia"
  if (value === "invalid" || value <= 0 || value > QUANTITY_MAX) return "invalida"
  if (!isWholeCents(value)) return "decimales"
  if (requiresWholeQuantity(unit) && !Number.isInteger(value)) return "entera"
  return null
}

/** La cantidad para leer en pantalla, con coma decimal y punto de miles, hasta dos decimales: «1,5», «1.500». */
export function formatQuantity(value: number): string {
  return formatQty(value, undefined, { maximumFractionDigits: 2 })
}

/** La vista previa de una cantidad con su unidad, concordada con el número: «1,5 litros», «1 litro», «2 unidades». */
export function quantityPreview(value: number, unit?: string | null): string {
  return formatQty(value, unit?.trim() || undefined, { maximumFractionDigits: 2 })
}
