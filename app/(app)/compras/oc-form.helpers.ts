import { formatCLP } from "@/lib/utils"
import type { LinkedSparePart, PendingItemOption } from "./oc-form.types"

/**
 * El proveedor de una línea mientras nadie lo fije en ella: el que sugirió quien pidió, el «Proveedor por defecto» de la
 * orden y, al final, el habitual del catálogo del producto (F17). Es el orden con que el servidor resuelve el proveedor
 * de cada línea (`createOrderAction`: línea, sugerido, por defecto).
 */
export function itemSupplierId(
  item: PendingItemOption,
  nextSupplierId: string,
) {
  return item.suggestedSupplierId || nextSupplierId || item.preferredSupplierId || ""
}

/**
 * `COT-001`: el total adjudicado sólo es el precio de esta línea cuando la
 * oferta cubría **una sola**. Con varias, repartirlo sería inventar el dato.
 */
export function awardedUnitPrice(item: PendingItemOption): number | undefined {
  if (!item.awardedQuotationId || item.awardedQuotationTotal == null) return undefined
  if ((item.awardedLineCount ?? 0) !== 1) return undefined
  if (item.quantity <= 0) return undefined
  return item.awardedQuotationTotal / item.quantity
}

/**
 * Precio unitario que estimó el solicitante. Un 0 no cuenta: el campo admite
 * cero pero no informa nada, y prefijarlo convertiría el «costo pendiente» de
 * un servicio en una línea de $0.
 */
export function requesterEstimatedPrice(item: PendingItemOption): number | undefined {
  const estimated = item.estimatedUnitPrice
  return estimated != null && Number.isFinite(estimated) && estimated > 0 ? estimated : undefined
}

export function suggestedPrice(
  item: PendingItemOption,
  nextSupplierId: string,
) {
  // La oferta adjudicada manda sobre todo: es el compromiso comercial que se
  // acaba de tomar. Después viene lo que el solicitante estimó para ESTE ítem
  // —más específico que el precio de catálogo de un producto— y al final el
  // catálogo, que es una referencia histórica.
  const awarded = awardedUnitPrice(item)
  if (awarded !== undefined) return awarded
  const estimated = requesterEstimatedPrice(item)
  if (estimated !== undefined) return estimated
  return nextSupplierId ? item.supplierPrices[nextSupplierId] : undefined
}

export function applySuggestedPrices(
  items: PendingItemOption[],
  nextSupplierId: string,
  getSupplierId: (item: PendingItemOption) => string,
) {
  const next: Record<string, number> = {}
  for (const item of items) {
    const awarded = awardedUnitPrice(item)
    if (awarded !== undefined) { next[item.id] = awarded; continue }
    const estimated = requesterEstimatedPrice(item)
    if (estimated !== undefined) { next[item.id] = estimated; continue }
    const id   = getSupplierId(item)
    const price = id ? item.supplierPrices[id] : undefined
    if (price !== undefined) next[item.id] = price
  }
  return next
}

export function priceHint(item: PendingItemOption, nextSupplierId: string) {
  /*
   * COT-001: con una adjudicación detrás, la pista es esa y no el catálogo.
   * Cuando la oferta cubre varias líneas se muestra su total como contraste
   * —para que una diferencia material se vea— sin prefijar nada.
   */
  if (item.awardedQuotationId && item.awardedQuotationTotal != null) {
    return (item.awardedLineCount ?? 0) === 1
      ? `Oferta adjudicada: ${formatCLP(item.awardedQuotationTotal)}`
      : `Oferta adjudicada por ${formatCLP(item.awardedQuotationTotal)} en ${item.awardedLineCount} líneas: reparte el precio tú`
  }
  const estimated = requesterEstimatedPrice(item)
  if (estimated !== undefined) return `Precio estimado por el solicitante: ${formatCLP(estimated)}`
  const price = nextSupplierId ? item.supplierPrices[nextSupplierId] : undefined
  if (price === undefined) return null
  return `Precio catálogo: ${formatCLP(price)}`
}

/**
 * Rótulo corto bajo el campo de precio: de dónde salió lo que hay escrito. Sigue
 * las mismas ramas que `priceHint` para que ambos digan lo mismo; antes el
 * rótulo era siempre «catálogo», que con un estimado del solicitante mentiría.
 */
export function priceSourceLabel(
  item: PendingItemOption,
  nextSupplierId: string,
): "adjudicada" | "estimado" | "catálogo" | null {
  if (item.awardedQuotationId && item.awardedQuotationTotal != null) return "adjudicada"
  if (requesterEstimatedPrice(item) !== undefined) return "estimado"
  const price = nextSupplierId ? item.supplierPrices[nextSupplierId] : undefined
  return price === undefined ? null : "catálogo"
}

export function suggestedSupplierLabel(
  item: PendingItemOption,
  suppliers: { id: string; name: string }[],
) {
  const suggestedSupplier = item.suggestedSupplierId
    ? suppliers.find((s) => s.id === item.suggestedSupplierId)
    : null
  return suggestedSupplier ? suggestedSupplier.name : (item.supplierHint ?? null)
}

/**
 * F17: «Crear OC» no se puede enviar si alguna línea elegida no tiene proveedor (el servidor la rechaza con «Cada ítem debe
 * tener un proveedor asignado»). Dice cuántas faltan, como `lineNeedsCatalog` con el catálogo; sin faltantes, `null`.
 */
export function missingSupplierText(lineCount: number): string | null {
  return lineCount > 0 ? `Falta: proveedor en ${lineCount} ${lineCount === 1 ? "línea" : "líneas"}` : null
}

/**
 * El envío dice cuántas OC nacen, no sólo cuántos ítems entran: con ítems de
 * dos proveedores el botón anunciaba «Crear OC (5 ítems)» y el resumen de al
 * lado decía «2 OC». Con una sola OC se conserva el rótulo de siempre.
 */
export function ocSubmitLabel(itemCount: number, orderCount: number): string {
  const items = `${itemCount} ítem${itemCount !== 1 ? "s" : ""}`
  return orderCount > 1 ? `Crear ${orderCount} OC · ${items}` : `Crear OC (${items})`
}

/** Lo que «Entrega estimada» dice cuando la orden lleva repuestos que un mecánico espera (M13). */
export const OC_DELIVERY_MECHANIC_HELPER = "El mecánico ve esta fecha en su app."

/**
 * Ayuda de «Entrega estimada» (M13): si alguna línea de la orden viene de una nota de pedido o de una OT, el mecánico que la pidió
 * ve esa fecha («Llega el …») en su app, y sin ella sólo ve «Sin fecha de llegada todavía». La fecha NO es obligatoria: la ayuda
 * sólo dice para quién sirve. Sin líneas de ese tipo no hay nada que decir.
 */
export function deliveryHelper(items: readonly Pick<PendingItemOption, "forMechanic">[]): string | undefined {
  return items.some((item) => item.forMechanic === true) ? OC_DELIVERY_MECHANIC_HELPER : undefined
}

/* ── Catalogar al comprar ─────────────────────────────────────────────────────
 * Una línea de repuesto pedida en texto libre puede vincularse a un repuesto del
 * catálogo al armar la OC. El vínculo se guarda en el ítem de solicitud al elegirlo
 * en la hoja (sobrevive a una recarga); el estado del formulario sólo lo muestra
 * sin recargar. */

/** ¿Se puede catalogar esta línea? Repuestos pedidos en texto libre, sin producto. */
export function canCatalogLine(item: PendingItemOption): boolean {
  return item.requestType === "repuestos" && !item.productId && !item.isService
}

/** Línea que hay que catalogar antes de crear la OC: sin producto y la OC no podría emitirse así. */
export function lineNeedsCatalog(item: PendingItemOption): boolean {
  return item.requiresCatalog === true && canCatalogLine(item)
}

/**
 * La línea tal como queda con el repuesto vinculado: el producto, su SKU y N° de
 * parte, y el precio de catálogo por proveedor —que alimenta el último escalón
 * de `suggestedPrice`—. No toca la descripción que escribió quien pidió.
 *
 * `null` es el vínculo quitado desde la línea («Desvincular»): vuelve a texto libre,
 * también cuando el servidor la había traído ya vinculada (recarga de la página).
 */
export function applyLinkedPart(item: PendingItemOption, part: LinkedSparePart | null | undefined): PendingItemOption {
  if (part === undefined) return item
  if (part === null) {
    return {
      ...item,
      productId:       null,
      productSku:      null,
      productName:     item.productNameFree?.trim() || item.productName,
      isSparePart:     false,
      partNumber:      null,
      supplierPrices:  {},
      linkedFromSheet: false,
    }
  }
  return {
    ...item,
    productId:       part.id,
    productSku:      part.sku,
    isSparePart:     true,
    partNumber:      part.partNumber,
    supplierPrices:  part.prices,
    linkedFromSheet: true,
  }
}

/** «RPT-004 · N° 1R-0750»: cómo se nombra un repuesto vinculado junto a la línea. */
export function sparePartTag(part: { sku: string | null; partNumber: string | null }): string {
  return [part.sku, part.partNumber ? `N° ${part.partNumber}` : null].filter(Boolean).join(" · ")
}

/**
 * Lo que se precarga al crear el repuesto desde la línea: la descripción que
 * escribió quien pidió y su N° de parte. La marca NO se precarga: el atributo
 * «Marca» de la solicitud es la del equipo (Caterpillar, Volvo), no la del
 * fabricante del repuesto, y copiarla ensuciaría la clave de N° de parte + marca.
 */
export function sparePartDraftFromLine(item: PendingItemOption): { name: string; partNumber: string } {
  return {
    name: (item.productNameFree ?? item.productName).trim(),
    partNumber: (item.requestedPartNumber ?? "").trim(),
  }
}

/**
 * Las otras tallas del mismo ítem que deben seguir un cambio de precio de
 * `edited`: seleccionadas en la OC, de la misma familia de variantes, con el
 * mismo proveedor y con el mismo precio que tenía la editada antes del cambio.
 * Una talla con precio distinto se considera deliberada y no se toca.
 */
export function variantSiblingsToFollow(
  items: readonly PendingItemOption[],
  edited: PendingItemOption,
  ctx: {
    selected: ReadonlySet<string>
    price: (item: PendingItemOption) => number | null
    supplierFor: (item: PendingItemOption) => string
  },
): PendingItemOption[] {
  if (!edited.variantGroup || !ctx.selected.has(edited.id)) return []
  const previous = ctx.price(edited)
  const supplier = ctx.supplierFor(edited)
  return items.filter((item) => item.id !== edited.id
    && ctx.selected.has(item.id)
    && item.variantGroup === edited.variantGroup
    && item.unitOfMeasure === edited.unitOfMeasure
    && ctx.supplierFor(item) === supplier
    && ctx.price(item) === previous)
}
