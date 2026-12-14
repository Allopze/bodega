/**
 * Cómo se nombra una OC en las filas de «Mis pendientes» que ve quien recibe en faena (F45, SRE-8).
 *
 * Quien pidió «casco blanco y guantes» reconoce el producto y su solicitud, no el código de la orden: «Recibir
 * OC-2026-0094 en faena» le decía «¿es esto?». La fila dice qué llega («casco blanco y 2 ítems más»); el código de la
 * OC sigue en su segundo renglón (`code · proveedor`) y en el buscador, porque `code` viaja en la fila.
 *
 * Es una sola expresión SQL para la rama de la cola y para la proyección de una OC (`getOperationalDetailWorkItem`),
 * así los dos lados no se separan. Cuenta las líneas que aún esperan recepción EN FAENA (la vía directa, lo que falta
 * del total; vía oficina, lo que ya llegó a la oficina y falta llevar): una OC con la mitad recibida no dice «y 4
 * ítems más» por lo que ya está en bodega. Sin líneas pendientes devuelve NULL y quien la usa cae al código de la OC.
 *
 * La consulta debe traer `purchase_orders` en el FROM.
 */
import { sql, type SQL } from "drizzle-orm"
import { products, purchaseOrderItems, purchaseOrders } from "@/db/schema"

export const orderLinesToReceiveLabelSql: SQL<string | null> = sql`(
  SELECT CASE WHEN COUNT(*) = 0 THEN NULL ELSE CONCAT(
    (ARRAY_AGG(COALESCE(${products.name}, ${purchaseOrderItems.productNameFree}, 'ítem') ORDER BY ${purchaseOrderItems.sortOrder}, ${purchaseOrderItems.id}))[1],
    CASE COUNT(*) WHEN 1 THEN '' WHEN 2 THEN ' y 1 ítem más' ELSE CONCAT(' y ', COUNT(*) - 1, ' ítems más') END
  ) END
  FROM ${purchaseOrderItems}
  LEFT JOIN ${products} ON ${products.id} = ${purchaseOrderItems.productId}
  WHERE ${purchaseOrderItems.purchaseOrderId} = ${purchaseOrders.id}
    AND ${purchaseOrderItems.status} <> 'cancelled'
    AND (
      CASE WHEN ${purchaseOrders.deliveryMode} = 'directo_faena'
        THEN ${purchaseOrderItems.quantity}
        ELSE ${purchaseOrderItems.quantityOfficeReceived}
      END
    ) > ${purchaseOrderItems.quantityReceived} + 0.01
)`

/** `Recibir <qué llega> en faena`, o con el código de la OC cuando no hay líneas pendientes que nombrar. */
export function receiveInWorksiteTitleSql(orderCode: SQL): SQL {
  return sql`CONCAT('Recibir ', COALESCE(${orderLinesToReceiveLabelSql}, ${orderCode}), ' en faena')`
}
