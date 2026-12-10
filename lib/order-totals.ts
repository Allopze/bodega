/**
 * Totales de una orden de compra.
 *
 * `unitPrice: null` es **costo pendiente** (un servicio cuyo precio aún no se
 * conoce), no un precio de $0. Esas líneas no entran en la suma —tratarlas como
 * cero daría un total matemáticamente falso— y se reportan aparte con
 * `pendingCostLines` para que la interfaz pueda decir "Total conocido: $X ·
 * 2 servicios con costo pendiente".
 *
 * El IVA entra como **parámetro**: la tasa depende de la fecha del documento
 * (`lib/settings/taxes.ts` › `getIvaAt`), así que una función pura no puede ir a
 * buscarla. Los llamadores de servidor pasan la tasa de la fecha del documento;
 * el cliente de la OC la recibe por props desde su page. Sin parámetro se usa
 * `TAX_RATE` (o 0,19), que es el comportamiento de siempre y lo que ven los
 * tests y las vistas previas que aún no conocen la fecha.
 */

export interface OrderTotalsOptions {
  /**
   * Tasa de IVA como factor (0,19 = 19 %). Omitirla mantiene el default
   * histórico (`TAX_RATE` del entorno, o 0,19).
   */
  taxRate?: number
}

/** Tasa de IVA por defecto cuando el llamador no conoce la fecha del documento. */
function defaultTaxRate(): number {
  const parsed = Number(process.env.TAX_RATE ?? 0.19)
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0.19
}

/** Tasa efectiva: la explícita si es válida, si no la del entorno. */
function resolveTaxRate(rate: number | undefined): number {
  return Number.isFinite(rate) && (rate as number) >= 0 ? (rate as number) : defaultTaxRate()
}

export function computeOrderTotals(
  items: { quantity: number; unitPrice: number | null; discount?: number }[],
  options?: OrderTotalsOptions,
) {
  // El neto es, por definición, la suma de los subtotales que se persisten e
  // imprimen por línea (purchase-orders-create.ts y -edit.ts los redondean).
  // Redondear acá la suma continua dejaba la columna de la OC impresa sin
  // cuadrar contra su propio Neto.
  const net = items.reduce((sum, i) => {
    if (i.unitPrice === null || i.unitPrice === undefined) return sum
    const line = Math.round(i.quantity * i.unitPrice * (1 - (i.discount ?? 0) / 100))
    return sum + line
  }, 0)
  const tax = Math.round(net * resolveTaxRate(options?.taxRate))
  const pendingCostLines = items.filter((i) => i.unitPrice === null || i.unitPrice === undefined).length
  return { netAmount: net, taxAmount: tax, totalAmount: Math.round(net + tax), pendingCostLines }
}

/** Subtotal de una línea; `null` mientras el costo siga pendiente. */
export function computeLineSubtotal(
  quantity: number,
  unitPrice: number | null,
  discount = 0,
): number | null {
  if (unitPrice === null || unitPrice === undefined) return null
  return Math.round(quantity * unitPrice * (1 - discount / 100))
}
