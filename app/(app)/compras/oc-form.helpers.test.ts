/**
 * COT-001 (auditoría 2026-09-14): seleccionar una oferta aprobaba los ítems y
 * sólo transfería el proveedor. El importe adjudicado y el vínculo con el
 * documento no eran parte del modelo de Nueva OC, y como el precio inicial sale
 * de `product_suppliers`, un ítem libre llegaba en **$0**: una cotización de
 * $150.000 podía originar una OC de $0 sin vínculo ni alerta.
 *
 * La ficha admite dos salidas para una oferta multiítem —asignación por línea o
 * **total de referencia**— y excluye repartir el total implícitamente. Aquí se
 * implementa la segunda: se prefija sólo lo determinable.
 */
import { describe, expect, it } from "vitest"
import { formatCLP } from "@/lib/utils"
import {
  OC_DELIVERY_MECHANIC_HELPER, applyLinkedPart, applySuggestedPrices, awardedUnitPrice, canCatalogLine, deliveryHelper, itemSupplierId,
  missingSupplierText, ocSubmitLabel, priceHint,
  priceSourceLabel, sparePartDraftFromLine, sparePartTag, suggestedPrice, variantSiblingsToFollow,
} from "./oc-form.helpers"
import type { LinkedSparePart, PendingItemOption } from "./oc-form.types"

function item(overrides: Partial<PendingItemOption> = {}): PendingItemOption {
  return {
    id: "item-1", requestId: "req-1", requestCode: "SOL-1",
    worksiteId: "ws-1", worksiteName: "Faena", productName: "Bomba",
    productSku: null, productId: null, productNameFree: "Bomba a pedido",
    quantity: 1, unitOfMeasure: "unidad", urgency: "normal", notes: null,
    supplierPrices: {}, deliveryMode: "via_oficina", isService: false,
    ...overrides,
  }
}

describe("awardedUnitPrice", () => {
  it("una oferta de una sola línea sí determina su precio", () => {
    expect(awardedUnitPrice(item({
      awardedQuotationId: "q-1", awardedQuotationTotal: 150_000, awardedLineCount: 1,
    }))).toBe(150_000)
  })

  it("y lo divide por la cantidad, porque el precio de la OC es unitario", () => {
    expect(awardedUnitPrice(item({
      awardedQuotationId: "q-1", awardedQuotationTotal: 150_000, awardedLineCount: 1, quantity: 3,
    }))).toBe(50_000)
  })

  it("una oferta multiítem NO se reparte: sería inventar el dato", () => {
    expect(awardedUnitPrice(item({
      awardedQuotationId: "q-1", awardedQuotationTotal: 150_000, awardedLineCount: 3,
    }))).toBeUndefined()
  })

  it("sin adjudicación no hay nada que prefijar", () => {
    expect(awardedUnitPrice(item())).toBeUndefined()
    expect(awardedUnitPrice(item({ awardedQuotationId: "q-1" }))).toBeUndefined()
  })
})

describe("suggestedPrice", () => {
  it("el ítem libre ya no llega en cero cuando hubo oferta", () => {
    // Éste es el caso del hallazgo: sin `productId` no hay precio de catálogo.
    const conOferta = item({
      awardedQuotationId: "q-1", awardedQuotationTotal: 150_000, awardedLineCount: 1,
    })
    expect(suggestedPrice(conOferta, "")).toBe(150_000)
    expect(suggestedPrice(item(), "")).toBeUndefined()
  })

  it("la oferta manda sobre el precio de catálogo", () => {
    // Es el compromiso comercial que se acaba de tomar, no una referencia
    // histórica de otro proveedor.
    const conAmbos = item({
      productId: "prod-1", supplierPrices: { "sup-1": 90_000 },
      awardedQuotationId: "q-1", awardedQuotationTotal: 150_000, awardedLineCount: 1,
    })
    expect(suggestedPrice(conAmbos, "sup-1")).toBe(150_000)
  })

  it("sin oferta sigue mandando el catálogo", () => {
    expect(suggestedPrice(item({ supplierPrices: { "sup-1": 90_000 } }), "sup-1")).toBe(90_000)
  })
})

/**
 * Repuestos vinculados al equipo (2026-11-07): el solicitante declara un precio
 * unitario estimado y la OC lo prefija. El orden del precio sugerido es
 * adjudicada de una línea → estimado del solicitante → catálogo.
 */
describe("precio estimado del solicitante", () => {
  it("prefija el precio estimado cuando no hay adjudicación", () => {
    // Ítem libre de repuesto: sin `productId` no hay catálogo, antes llegaba en $0.
    expect(suggestedPrice(item({ estimatedUnitPrice: 20_000 }), "")).toBe(20_000)
    // Y no depende de que ya se haya elegido proveedor.
    expect(suggestedPrice(item({ estimatedUnitPrice: 20_000 }), "sup-1")).toBe(20_000)
  })

  it("la adjudicación de una línea gana sobre el estimado", () => {
    const conAmbos = item({
      estimatedUnitPrice: 20_000,
      awardedQuotationId: "q-1", awardedQuotationTotal: 150_000, awardedLineCount: 1,
    })
    expect(suggestedPrice(conAmbos, "")).toBe(150_000)
  })

  it("una adjudicación multiítem no se reparte: queda el estimado del solicitante", () => {
    const multi = item({
      estimatedUnitPrice: 20_000,
      awardedQuotationId: "q-1", awardedQuotationTotal: 300_000, awardedLineCount: 2,
    })
    expect(suggestedPrice(multi, "")).toBe(20_000)
  })

  it("el estimado manda sobre el precio de catálogo", () => {
    const conCatalogo = item({ productId: "prod-1", supplierPrices: { "sup-1": 90_000 }, estimatedUnitPrice: 20_000 })
    expect(suggestedPrice(conCatalogo, "sup-1")).toBe(20_000)
  })

  it("un estimado nulo o en cero no dice nada: sigue el catálogo", () => {
    const base = { productId: "prod-1", supplierPrices: { "sup-1": 90_000 } }
    expect(suggestedPrice(item({ ...base, estimatedUnitPrice: null }), "sup-1")).toBe(90_000)
    expect(suggestedPrice(item({ ...base, estimatedUnitPrice: 0 }), "sup-1")).toBe(90_000)
    expect(suggestedPrice(item({ estimatedUnitPrice: 0 }), "")).toBeUndefined()
  })

  it("applySuggestedPrices sigue el mismo orden: adjudicada → estimado → catálogo", () => {
    const items = [
      item({ id: "a", estimatedUnitPrice: 1_000, awardedQuotationId: "q-1", awardedQuotationTotal: 150_000, awardedLineCount: 1 }),
      item({ id: "b", estimatedUnitPrice: 2_000, productId: "p", supplierPrices: { "sup-1": 20_000 } }),
      item({ id: "c", productId: "p", supplierPrices: { "sup-1": 30_000 } }),
      item({ id: "d" }),
    ]
    expect(applySuggestedPrices(items, "sup-1", () => "sup-1")).toEqual({ a: 150_000, b: 2_000, c: 30_000 })
  })

  it("la pista dice que el precio lo estimó el solicitante", () => {
    expect(priceHint(item({ estimatedUnitPrice: 20_000 }), ""))
      .toBe(`Precio estimado por el solicitante: ${formatCLP(20_000)}`)
  })

  it("la pista de la adjudicación gana sobre la del estimado, y la del estimado sobre la de catálogo", () => {
    const adjudicada = item({
      estimatedUnitPrice: 20_000,
      awardedQuotationId: "q-1", awardedQuotationTotal: 150_000, awardedLineCount: 1,
    })
    expect(priceHint(adjudicada, "")).toContain("Oferta adjudicada")
    const conCatalogo = item({ productId: "p", supplierPrices: { "sup-1": 90_000 }, estimatedUnitPrice: 20_000 })
    expect(priceHint(conCatalogo, "sup-1")).toContain("Precio estimado por el solicitante")
  })

  it("la etiqueta bajo el campo nombra el origen del precio, no siempre «catálogo»", () => {
    expect(priceSourceLabel(item({ estimatedUnitPrice: 20_000 }), "")).toBe("estimado")
    expect(priceSourceLabel(item({ supplierPrices: { "sup-1": 20_000 } }), "sup-1")).toBe("catálogo")
    expect(priceSourceLabel(item({
      awardedQuotationId: "q-1", awardedQuotationTotal: 150_000, awardedLineCount: 1,
    }), "")).toBe("adjudicada")
    expect(priceSourceLabel(item(), "sup-1")).toBeNull()
  })
})

describe("applySuggestedPrices", () => {
  it("prefija lo adjudicado y lo de catálogo, y deja en blanco lo indeterminado", () => {
    const items = [
      item({ id: "a", awardedQuotationId: "q-1", awardedQuotationTotal: 150_000, awardedLineCount: 1 }),
      item({ id: "b", productId: "p", supplierPrices: { "sup-1": 20_000 } }),
      item({ id: "c", awardedQuotationId: "q-2", awardedQuotationTotal: 300_000, awardedLineCount: 2 }),
    ]
    const prices = applySuggestedPrices(items, "sup-1", () => "sup-1")
    expect(prices).toEqual({ a: 150_000, b: 20_000 })
    // La línea de la oferta multiítem queda sin precio: la reparte una persona.
    expect(prices.c).toBeUndefined()
  })
})

describe("priceHint", () => {
  it("con adjudicación de una línea muestra el importe adjudicado", () => {
    const hint = priceHint(item({
      awardedQuotationId: "q-1", awardedQuotationTotal: 150_000, awardedLineCount: 1,
    }), "")
    expect(hint).toContain("Oferta adjudicada")
  })

  it("con adjudicación multiítem muestra el total como contraste y pide repartirlo", () => {
    const hint = priceHint(item({
      awardedQuotationId: "q-1", awardedQuotationTotal: 300_000, awardedLineCount: 2,
    }), "")
    expect(hint).toContain("2 líneas")
    expect(hint).toContain("reparte el precio tú")
  })

  it("sin adjudicación sigue diciendo el precio de catálogo", () => {
    expect(priceHint(item({ supplierPrices: { "sup-1": 20_000 } }), "sup-1")).toContain("Precio catálogo")
    expect(priceHint(item(), "sup-1")).toBeNull()
  })
})

describe("ocSubmitLabel", () => {
  it("con una sola OC conserva «Crear OC (N ítems)»", () => {
    expect(ocSubmitLabel(1, 1)).toBe("Crear OC (1 ítem)")
    expect(ocSubmitLabel(5, 1)).toBe("Crear OC (5 ítems)")
    expect(ocSubmitLabel(3, 0)).toBe("Crear OC (3 ítems)")
  })

  it("con varios proveedores dice cuántas OC nacen y cuántos ítems llevan", () => {
    expect(ocSubmitLabel(5, 2)).toBe("Crear 2 OC · 5 ítems")
  })
})

/**
 * Catalogar al comprar (fase 2 del catálogo de repuestos, 2026-11-09): una línea
 * de repuesto pedida en texto libre se vincula a un repuesto del catálogo al
 * armar la OC. El precio del catálogo para el proveedor elegido entra como el
 * último escalón del precio sugerido.
 */
describe("canCatalogLine", () => {
  it("sólo las líneas de repuestos sin producto se pueden catalogar", () => {
    expect(canCatalogLine(item({ requestType: "repuestos" }))).toBe(true)
    expect(canCatalogLine(item({ requestType: "repuestos", productId: "p-1" }))).toBe(false)
    expect(canCatalogLine(item({ requestType: "repuestos", isService: true }))).toBe(false)
    expect(canCatalogLine(item({ requestType: "epp" }))).toBe(false)
    expect(canCatalogLine(item({ requestType: "servicios" }))).toBe(false)
    // Una página que no informa el tipo no ofrece catalogar a ciegas.
    expect(canCatalogLine(item())).toBe(false)
  })
})

describe("applyLinkedPart", () => {
  const part: LinkedSparePart = {
    id: "rpt-1", sku: "RPT-001", name: "Filtro de aire", partNumber: "AF-100", partBrand: "Donaldson",
    unitOfMeasure: "unidad", prices: { "sup-1": 21_000 },
  }

  it("sin vínculo devuelve la misma línea", () => {
    const line = item({ requestType: "repuestos" })
    expect(applyLinkedPart(line, undefined)).toBe(line)
  })

  it("con vínculo la línea pasa a ser el repuesto: producto, SKU, N° de parte y precios", () => {
    const linked = applyLinkedPart(item({ requestType: "repuestos", productNameFree: "Filtro aire camión" }), part)
    expect(linked).toMatchObject({
      productId: "rpt-1", productSku: "RPT-001", isSparePart: true, partNumber: "AF-100", supplierPrices: { "sup-1": 21_000 },
    })
    // La descripción que escribió quien pidió no se pisa.
    expect(linked.productNameFree).toBe("Filtro aire camión")
    expect(canCatalogLine(linked)).toBe(false)
    // Lo vinculó la hoja: la línea puede desvincularse.
    expect(linked.linkedFromSheet).toBe(true)
  })

  it("con `null` (desvinculada) la línea vuelve a texto libre, también si el servidor la trajo ya vinculada", () => {
    // Tras una recarga la línea llega con el producto del catálogo y su nombre.
    const fromServer = item({
      requestType: "repuestos", productId: "rpt-1", productSku: "RPT-001", productName: "Filtro de aire primario",
      productNameFree: "Filtro aire camión", isSparePart: true, partNumber: "AF-100",
      supplierPrices: { "sup-1": 21_000 }, linkedFromSheet: true,
    })
    const unlinked = applyLinkedPart(fromServer, null)
    expect(unlinked).toMatchObject({
      productId: null, productSku: null, productName: "Filtro aire camión", isSparePart: false,
      partNumber: null, supplierPrices: {}, linkedFromSheet: false,
    })
    // Y se puede volver a catalogar.
    expect(canCatalogLine(unlinked)).toBe(true)
  })

  it("el precio del catálogo para el proveedor elegido pasa a ser el sugerido", () => {
    const linked = applyLinkedPart(item({ requestType: "repuestos" }), part)
    expect(suggestedPrice(linked, "sup-1")).toBe(21_000)
    expect(priceHint(linked, "sup-1")).toContain("Precio catálogo")
    expect(priceSourceLabel(linked, "sup-1")).toBe("catálogo")
    // Otro proveedor sin precio: nada que sugerir.
    expect(suggestedPrice(linked, "sup-2")).toBeUndefined()
  })

  it("el estimado del solicitante y la adjudicación siguen mandando sobre el catálogo", () => {
    const withEstimate = applyLinkedPart(item({ requestType: "repuestos", estimatedUnitPrice: 18_000 }), part)
    expect(suggestedPrice(withEstimate, "sup-1")).toBe(18_000)
    const awarded = applyLinkedPart(item({
      requestType: "repuestos", estimatedUnitPrice: 18_000,
      awardedQuotationId: "q-1", awardedQuotationTotal: 40_000, awardedLineCount: 1,
    }), part)
    expect(suggestedPrice(awarded, "sup-1")).toBe(40_000)
  })

  it("al cambiar de proveedor se vuelve a sugerir con el precio de ese proveedor", () => {
    const linked = applyLinkedPart(item({ requestType: "repuestos" }), { ...part, prices: { "sup-1": 21_000, "sup-2": 19_500 } })
    expect(applySuggestedPrices([linked], "sup-2", () => "sup-2")).toEqual({ "item-1": 19_500 })
  })
})

describe("sparePartTag y borrador del alta", () => {
  it("nombra el repuesto por SKU y N° de parte", () => {
    expect(sparePartTag({ sku: "RPT-004", partNumber: "1R-0750" })).toBe("RPT-004 · N° 1R-0750")
    expect(sparePartTag({ sku: "RPT-004", partNumber: null })).toBe("RPT-004")
    expect(sparePartTag({ sku: null, partNumber: "1R-0750" })).toBe("N° 1R-0750")
    expect(sparePartTag({ sku: null, partNumber: null })).toBe("")
  })

  it("el alta parte del texto libre y del N° de parte que escribió quien pidió, sin marca", () => {
    expect(sparePartDraftFromLine(item({ productNameFree: "  Filtro de aceite ", requestedPartNumber: " 1R-0750 " })))
      .toEqual({ name: "Filtro de aceite", partNumber: "1R-0750" })
    expect(sparePartDraftFromLine(item({ productNameFree: null, productName: "Manguera" })))
      .toEqual({ name: "Manguera", partNumber: "" })
  })
})

describe("proveedor de la línea (F17)", () => {
  it("el sugerido por quien pidió manda, luego el «Proveedor por defecto» y al final el habitual del catálogo", () => {
    const line = item({ suggestedSupplierId: "sug", preferredSupplierId: "hab" })
    expect(itemSupplierId(line, "def")).toBe("sug")
    expect(itemSupplierId(item({ preferredSupplierId: "hab" }), "def")).toBe("def")
    expect(itemSupplierId(item({ preferredSupplierId: "hab" }), "")).toBe("hab")
    expect(itemSupplierId(item(), "")).toBe("")
  })

  it("«Falta: proveedor en N líneas» sólo cuando falta alguno, con el singular que corresponde", () => {
    expect(missingSupplierText(0)).toBeNull()
    expect(missingSupplierText(1)).toBe("Falta: proveedor en 1 línea")
    expect(missingSupplierText(3)).toBe("Falta: proveedor en 3 líneas")
  })
})

describe("deliveryHelper (M13)", () => {
  it("con una línea que viene de una nota de pedido o de una OT dice que el mecánico ve la fecha en su app", () => {
    expect(OC_DELIVERY_MECHANIC_HELPER).toBe("El mecánico ve esta fecha en su app.")
    expect(deliveryHelper([item(), item({ id: "item-2", forMechanic: true })])).toBe(OC_DELIVERY_MECHANIC_HELPER)
  })

  it("sin líneas de ese tipo (o sin líneas) no dice nada: la fecha sigue siendo opcional y sin obligar a nadie", () => {
    expect(deliveryHelper([item(), item({ id: "item-2", forMechanic: false })])).toBeUndefined()
    expect(deliveryHelper([])).toBeUndefined()
  })
})

describe("variantSiblingsToFollow", () => {
  // Buzo Tyvek en tallas M, L y XL a APRO, más una 3XL con precio propio y un
  // guante del mismo proveedor (2026-12-17, OC-2026-0073).
  const tallas = [
    item({ id: "m", productId: "tyvek-m", variantGroup: "fam-tyvek" }),
    item({ id: "l", productId: "tyvek-l", variantGroup: "fam-tyvek" }),
    item({ id: "xl", productId: "tyvek-xl", variantGroup: "fam-tyvek" }),
    item({ id: "3xl", productId: "tyvek-3xl", variantGroup: "fam-tyvek" }),
    item({ id: "guante", productId: "guante-m", variantGroup: "fam-guante" }),
  ]
  const prices: Record<string, number> = { m: 3790, l: 3790, xl: 3790, "3xl": 4500, guante: 3790 }
  const ctx = (selected: string[], suppliers: Record<string, string> = {}) => ({
    selected: new Set(selected),
    price: (i: PendingItemOption) => prices[i.id] ?? 0,
    supplierFor: (i: PendingItemOption) => suppliers[i.id] ?? "sup-apro",
  })

  it("lleva el precio a las otras tallas que iban con el mismo precio y proveedor", () => {
    const ids = variantSiblingsToFollow(tallas, tallas[0]!, ctx(["m", "l", "xl", "3xl", "guante"])).map((i) => i.id)
    expect(ids).toEqual(["l", "xl"])
  })

  it("no toca tallas no seleccionadas ni las de otro proveedor", () => {
    const ids = variantSiblingsToFollow(tallas, tallas[0]!, ctx(["m", "l", "xl"], { xl: "sup-treck" })).map((i) => i.id)
    expect(ids).toEqual(["l"])
  })

  it("una línea sin familia de variantes no arrastra a nadie", () => {
    const libre = item({ id: "libre", variantGroup: null })
    expect(variantSiblingsToFollow([libre, ...tallas], libre, ctx(["libre", "m", "l"]))).toEqual([])
  })
})
