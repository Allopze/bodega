import { and, eq, inArray } from "drizzle-orm"
import type { DB } from "@/db"
import { products, worksiteStock } from "@/db/schema"
import { normalizeStockQuantity } from "@/lib/stock/quantity"

/**
 * Cualquier ejecutor que sepa `select`: la conexión o una transacción. La lectura no bloquea nada.
 */
export type StockGlanceReader = Pick<DB, "select">

export const stockGlanceKey = (worksiteId: string, productId: string): string => `${worksiteId}\u0000${productId}`

/**
 * SRE-4 / SRE-10 (M23, D38, D40): cuánto hay de un producto en la bodega de una faena, SÓLO COMO
 * DATO A LA VISTA.
 *
 * Es la lectura de quien mira el stock para decidir (el solicitante al elegir el producto, el
 * aprobador, Compras), no la de quien lo mueve: no toma ningún bloqueo, ni compartido ni de
 * escritura, así que no frena un movimiento de bodega ni espera uno. Por lo mismo no es una
 * garantía: el stock puede cambiar entre que se lee y que se decide. Lo que garantiza algo sigue
 * siendo `readEppStockAvailabilityForLockedWorksite` (el aviso al enviar, bajo la barrera de la
 * faena) y, al entregar, el propio motor de stock, que no deja el saldo en negativo.
 *
 * Devuelve SÓLO la cantidad agregada de la faena (D40): ni ubicación, ni kárdex, ni reservas, ni
 * valorización. Por eso no exige `warehouse:view_stock`: es el dato mínimo que evita comprar lo que
 * ya hay. Un servicio o un repuesto de catálogo no entra: el servicio no tiene existencias y el
 * repuesto está reservado para su OT, así que «cuánto hay» no responde a la pregunta de quien
 * compra. Para ellos (y para un producto sin fila de stock) la cantidad es 0.
 *
 * Quien llama decide a quién le muestra qué faenas: esto no autoriza (ver
 * `getStockGlanceAction` para el formulario de solicitudes; las pantallas de aprobación y compras
 * ya acotan sus filas por faena).
 */
export async function readStockGlance(
  reader: StockGlanceReader,
  pairs: ReadonlyArray<{ worksiteId: string; productId: string }>,
): Promise<Map<string, number>> {
  const wanted = new Map<string, { worksiteId: string; productId: string }>()
  for (const pair of pairs) {
    if (pair.worksiteId && pair.productId) wanted.set(stockGlanceKey(pair.worksiteId, pair.productId), pair)
  }
  const result = new Map<string, number>([...wanted.keys()].map((key) => [key, 0]))
  if (wanted.size === 0) return result

  const rows = await reader
    .select({
      worksiteId: worksiteStock.worksiteId,
      productId: worksiteStock.productId,
      quantity: worksiteStock.quantity,
    })
    .from(worksiteStock)
    .innerJoin(products, eq(products.id, worksiteStock.productId))
    .where(and(
      inArray(worksiteStock.worksiteId, [...new Set([...wanted.values()].map((pair) => pair.worksiteId))]),
      inArray(worksiteStock.productId, [...new Set([...wanted.values()].map((pair) => pair.productId))]),
      eq(products.isService, false),
      eq(products.isSparePart, false),
    ))

  for (const row of rows) {
    const key = stockGlanceKey(row.worksiteId, row.productId)
    // El producto cartesiano de las faenas y los productos pedidos trae filas que nadie pidió.
    if (wanted.has(key)) result.set(key, normalizeStockQuantity(row.quantity))
  }
  return result
}
