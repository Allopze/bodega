/**
 * Precio de un ítem con tallas: aplicar un cambio a toda la familia.
 *
 * Cada talla (o color) es un `products` propio, con su precio referencial y sus
 * precios por proveedor. Pero el precio casi nunca depende de la talla: cuando
 * APRO sube el Buzo Tyvek sube en todas. Editando una variante el cambio quedaba
 * sólo en ella y había que repetirlo talla por talla (2026-12-17, OC-2026-0073).
 *
 * Lo que se propaga es el CAMBIO, no el formulario entero: si quien edita no
 * tocó el precio, las otras tallas no se pisan aunque tengan otro (una 3XL más
 * cara se queda como está). Y un precio de proveedor sólo se aplica a las tallas
 * que ya se compran a ese proveedor: no se le inventan proveedores a una talla
 * que se compra a otro.
 */
import { and, eq, inArray, isNull, ne } from "drizzle-orm"
import type { Tx } from "@/db"
import { db } from "@/db"
import { productAttributes, productSuppliers, products } from "@/db/schema"
import { recordAudit } from "@/lib/audit"
import { compareVariantsForDisplay, resolveVariantAttributes, variantGroupKey } from "@/lib/products/variant-grouping"
import { setProductSupplierPriceTx } from "@/lib/services/product-supplier-prices"

type Reader = Pick<typeof db, "select">

/** Otra variante de la misma familia, tal como la muestra la ficha. */
export interface FamilyVariantSibling {
  id: string
  sku: string
  /** «Talla: XL» o, sin atributos que la identifiquen, el SKU. */
  label: string
  isActive: boolean
  /** Proveedores con los que ya tiene relación (con o sin precio). */
  supplierIds: string[]
}

/**
 * Ids de las otras variantes de la familia del producto, con la misma regla que
 * agrupa el catálogo (`variantGroupKey`): la familia EPP si la tiene, si no el
 * nombre normalizado. Los repuestos no tienen variantes y quedan fuera.
 */
export async function findVariantSiblingIds(
  client: Reader,
  product: { id: string; name: string; familyId: string | null },
): Promise<string[]> {
  if (product.familyId) {
    const rows = await client.select({ id: products.id }).from(products).where(and(
      eq(products.familyId, product.familyId),
      ne(products.id, product.id),
      eq(products.isSparePart, false),
    ))
    return rows.map((row) => row.id)
  }
  const key = variantGroupKey(product)
  const orphans = await client.select({ id: products.id, name: products.name, familyId: products.familyId })
    .from(products)
    .where(and(isNull(products.familyId), ne(products.id, product.id), eq(products.isSparePart, false)))
  return orphans.filter((row) => variantGroupKey(row) === key).map((row) => row.id)
}

/** Las otras variantes con su etiqueta y proveedores, para la ficha de edición. */
export async function getVariantSiblings(
  product: { id: string; name: string; familyId: string | null },
): Promise<FamilyVariantSibling[]> {
  const ids = await findVariantSiblingIds(db, product)
  if (ids.length === 0) return []
  const [rows, attributes, relations] = await Promise.all([
    db.select({ id: products.id, sku: products.sku, isActive: products.isActive }).from(products).where(inArray(products.id, ids)),
    db.select({ productId: productAttributes.productId, name: productAttributes.name, type: productAttributes.type, options: productAttributes.options })
      .from(productAttributes).where(inArray(productAttributes.productId, ids)),
    db.select({ productId: productSuppliers.productId, supplierId: productSuppliers.supplierId })
      .from(productSuppliers).where(inArray(productSuppliers.productId, ids)),
  ])
  // Activas primero y, dentro, por talla: el mismo orden que el catálogo.
  return rows
    .map((row) => ({ ...row, attributes: attributes.filter((a) => a.productId === row.id) }))
    .sort((a, b) => Number(b.isActive) - Number(a.isActive) || compareVariantsForDisplay(a, b))
    .map((row) => {
      const values = resolveVariantAttributes(row.attributes)
      return {
        id: row.id,
        sku: row.sku,
        label: values.length > 0 ? values.map((v) => `${v.name}: ${v.value}`).join(" · ") : row.sku,
        isActive: row.isActive,
        supplierIds: relations.filter((r) => r.productId === row.id).map((r) => r.supplierId),
      }
    })
}

function samePrice(left: number | null | undefined, right: number | null | undefined) {
  const norm = (value: number | null | undefined) => (value == null ? null : Math.round(value * 100) / 100)
  return norm(left) === norm(right)
}

export interface FamilyPriceChange {
  /** Variante editada: queda como fuente en el historial y la auditoría. */
  sourceProductId: string
  sourceSku: string
  siblingIds: string[]
  /** `undefined` = el precio referencial no cambió y no se propaga. */
  referencePrice?: number | null
  /** Precios de proveedor que cambiaron en la variante editada. */
  supplierPrices: { supplierId: string; unitPrice: number }[]
  userId: string
  userEmail?: string
}

export interface FamilyPriceResult {
  /** Variantes cuyo precio referencial se actualizó. */
  referenceUpdated: number
  /** Por proveedor: a cuántas variantes se aplicó y cuántas no se le compran. */
  suppliers: { supplierId: string; updated: number; withoutSupplier: number }[]
}

/**
 * Aplica a las otras variantes los cambios de precio de la editada. Debe correr
 * en la misma transacción que guarda la variante, con las hermanas ya
 * bloqueadas (`lockCatalogProductsForUpdateTx`).
 */
export async function applyPriceChangeToVariantsTx(tx: Tx, change: FamilyPriceChange): Promise<FamilyPriceResult> {
  const result: FamilyPriceResult = { referenceUpdated: 0, suppliers: [] }
  if (change.siblingIds.length === 0) return result
  const reason = `Precio aplicado a toda la familia desde ${change.sourceSku}.`

  if (change.referencePrice !== undefined) {
    const siblings = await tx.select({ id: products.id, sku: products.sku, referencePrice: products.referencePrice })
      .from(products).where(inArray(products.id, change.siblingIds))
    const toUpdate = siblings.filter((s) => !samePrice(s.referencePrice, change.referencePrice))
    if (toUpdate.length > 0) {
      await tx.update(products)
        .set({ referencePrice: change.referencePrice, updatedAt: new Date().toISOString() })
        .where(inArray(products.id, toUpdate.map((s) => s.id)))
      for (const sibling of toUpdate) {
        await recordAudit({
          userId: change.userId, userEmail: change.userEmail,
          action: "update", entityType: "product", entityId: sibling.id, entityCode: sibling.sku,
          oldState: { referencePrice: sibling.referencePrice },
          newState: { referencePrice: change.referencePrice },
          reason,
        }, tx)
      }
    }
    result.referenceUpdated = toUpdate.length
  }

  for (const { supplierId, unitPrice } of change.supplierPrices) {
    const relations = await tx.select({ productId: productSuppliers.productId })
      .from(productSuppliers)
      .where(and(eq(productSuppliers.supplierId, supplierId), inArray(productSuppliers.productId, change.siblingIds)))
    let updated = 0
    for (const { productId } of relations) {
      // Sin `isPreferred` ni `notes`: la talla conserva su proveedor habitual y
      // sus notas; sólo cambia el precio, con su fila de historial.
      const written = await setProductSupplierPriceTx(tx, {
        productId, supplierId, unitPrice,
        source: "product_form", sourceId: change.sourceProductId, userId: change.userId,
      })
      if (written.changed) updated += 1
    }
    result.suppliers.push({ supplierId, updated, withoutSupplier: change.siblingIds.length - relations.length })
  }

  return result
}

/** Precios del formulario que cambiaron respecto de lo guardado en la variante. */
export function changedSupplierPrices(
  before: ReadonlyArray<{ supplierId: string; unitPrice: number | null }>,
  after: ReadonlyArray<{ supplierId: string; unitPrice?: number | null }>,
): { supplierId: string; unitPrice: number }[] {
  return after.flatMap((row) => {
    if (row.unitPrice == null) return []
    const previous = before.find((b) => b.supplierId === row.supplierId)?.unitPrice ?? null
    return samePrice(previous, row.unitPrice) ? [] : [{ supplierId: row.supplierId, unitPrice: row.unitPrice }]
  })
}

export { samePrice as sameCatalogPrice }
