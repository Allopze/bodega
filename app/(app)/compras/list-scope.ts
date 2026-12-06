import { and, inArray, isNull, type SQL } from "drizzle-orm"
import { purchaseOrders } from "@/db/schema"
import { COMPLETED_RECEIPT_ORDER_STATUSES } from "@/lib/work-queue-labels"
import { orderNeedsInvoiceWork } from "@/lib/services/operational-work-queue"
import { issuedOrderPredicate } from "@/lib/services/operational-period-metrics"
import { eqFilter, periodSql, worksiteEqSql, type ListParams } from "@/lib/adquisiciones/list-query"

/**
 * Qué OC pertenecen a la bandeja de Compras.
 *
 * Compras conserva sólo el trabajo de abastecimiento (borradores) y su
 * historial de anuladas. Una OC emitida pasa a ser responsabilidad de
 * Recepción mientras tenga cualquier saldo físico pendiente; esos estados no
 * deben volver a aparecer en esta bandeja.
 *
 * **Eliminadas.** `deleteOrder` no borra la fila: le pone `deletedAt` y le muta
 * el código a `OC-…-DELETED-<id>` para liberar el UNIQUE. Sin este corte el
 * listado mostraba ese código interno en pantalla, lo contaba en "Todas" y
 * llenaba la tab "Anuladas" con eliminadas en vez de con las anuladas de verdad
 * (`cancelOrder` conserva el código y no marca `deletedAt`). Es el mismo corte
 * que DAT-16 le puso al export de gasto por faena por este mismo motivo; el
 * listado se había quedado sin él. Vive acá, y no inline en la página, para que
 * el próximo consumidor lo reutilice en vez de reinventarlo por tercera vez.
 *
 * **Factura pendiente.** Una OC cuya recepción ya terminó puede volver sólo
 * bajo `factura=pendiente`: recibir sin factura sigue siendo trabajo de
 * Compras. Las OC con recepción activa quedan fuera incluso en ese modo.
 *
 * El predicado vive aquí y no en el llamador para que ambos modos respeten la
 * misma frontera de módulo.
 */
export function comprasInboxSql({ invoicePendingOnly }: { invoicePendingOnly: boolean }) {
  return and(
    isNull(purchaseOrders.deletedAt),
    invoicePendingOnly
      ? and(
          inArray(purchaseOrders.status, COMPLETED_RECEIPT_ORDER_STATUSES),
          orderNeedsInvoiceWork,
        )
      : inArray(purchaseOrders.status, ["draft", "cancelled"]),
  )
}

/* ── Vista «OC emitidas» ─────────────────────────────────────────────────────── */

/**
 * El predicado de la vista **«OC emitidas»** (`?estado=emitidas`, UIUX-08,
 * ADQ-01). El rango está en la bandeja de Compras, que sólo admite
 * `draft`/`cancelled`; las cifras del tablero, Analítica y Reportes cuentan en
 * cambio OC `sent…closed` por su día de emisión, así que sus enlaces caían en
 * una lista vacía o en otra población.
 *
 * La ventana y el alcance de la vista viven en `issued-view.ts`; acá queda el
 * SQL porque este módulo ya depende de la base.
 *
 * OC emitidas en la ventana `[desde, hasta]` (fechas civiles, `hasta` INCLUSIVO
 * como en el resto de las listas).
 *
 * Usa `issuedOrderPredicate`, la definición única de «OC emitida» del
 * repositorio —fuera de borrador, sin anuladas, sin eliminadas, con fecha de
 * emisión— y la fecha `issuedAt`, no la de creación. Es el mismo predicado con
 * el que `getOperationalPeriodMetrics` cuenta `ordersIssued`, así que la cifra
 * y la lista sólo pueden diferir por ventana.
 */
export function comprasIssuedSql({ desde, hasta }: { desde: string; hasta: string }) {
  return and(issuedOrderPredicate(), periodSql(purchaseOrders.issuedAt, desde, hasta))
}

/**
 * WHERE de la vista de emitidas: alcance de faena del rol ∩ faena elegida ∩
 * proveedor ∩ ventana de emisión. Lo exporta para que la prueba de paridad
 * cuente exactamente lo que el destino lista, en vez de rearmar el predicado.
 */
export function comprasIssuedListWhere(params: ListParams, base?: SQL) {
  return and(
    base,
    comprasIssuedSql({ desde: params.desde, hasta: params.hasta }),
    worksiteEqSql(purchaseOrders.worksiteId, params.faena),
    eqFilter(purchaseOrders.supplierId, params.proveedor),
  )
}
