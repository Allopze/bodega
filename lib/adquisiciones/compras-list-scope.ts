import { and, ilike, inArray, isNull, or, sql, type SQL } from "drizzle-orm"
import { purchaseOrders } from "@/db/schema"
import { COMPLETED_RECEIPT_ORDER_STATUSES } from "@/lib/work-queue-labels"
import { orderNeedsInvoiceWork } from "@/lib/services/operational-work-queue"
import { issuedOrderPredicate } from "@/lib/services/operational-period-metrics"
import {
  eqFilter, isIssuedView, parseListParams, periodSql, statusSql, withoutIssuedView, worksiteEqSql,
  type ListParams,
} from "@/lib/adquisiciones/list-query"
import type { ExportFilters } from "@/lib/reports/export-module/types"
import { escapeLikePattern } from "@/lib/utils"

/**
 * El recorte de la lista de Compras, en un solo sitio: lo usan la página
 * (`/compras`) y su exportación (`tipo=compras`).
 *
 * M10 (revisión UI/UX 2026-12-08), otra instancia del patrón P8 —«la
 * exportación no reproduce lo que la pantalla muestra»— que `REQ-003` ya
 * corrigió en Solicitudes (`solicitudes-filter.ts`). El exportador tenía su
 * propio WHERE: sin la bandeja (bajaba también las emitidas y las eliminadas),
 * sin la vista «OC emitidas» (la página le quitaba `status` y no le decía que
 * era esa vista), con la fecha de creación en vez de la de emisión, la búsqueda
 * sólo por código, y la página le mandaba `desde/hasta` cuando la ruta lee
 * `from/to`, así que el período nunca llegaba. Las dos consultas componen ahora
 * el predicado con estas funciones en vez de escribirlo cada una.
 */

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
 * La ventana y el alcance de la vista viven en `app/(app)/compras/issued-view.ts`;
 * acá queda el SQL porque este módulo ya depende de la base.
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

/* ── La lista completa ───────────────────────────────────────────────────────── */

/**
 * Código de la OC **o** nombre del proveedor. `EXISTS` en vez de `JOIN` para no
 * tocar la forma de la consulta que lo usa.
 */
export function comprasSearchSql(q: string): SQL | undefined {
  const term = q.trim()
  if (!term) return undefined
  const pattern = `%${escapeLikePattern(term)}%`
  return or(
    ilike(purchaseOrders.code, pattern),
    sql`EXISTS (SELECT 1 FROM suppliers s WHERE s.id = ${purchaseOrders.supplierId} AND s.name ILIKE ${pattern})`,
  )
}

/**
 * WHERE de la lista **sin** la pestaña de estado: lo que cuentan las pestañas
 * (cada una anuncia lo que entregaría al pulsarla). `scope` es el alcance de
 * faenas del rol, que cada llamador arma con su sesión.
 */
export function comprasListScopeWhere(params: ListParams, scope?: SQL): SQL | undefined {
  // Se aplica en SQL antes de contar y paginar, como el resto de los filtros:
  // filtrar la página ya traída dejaría el clásico "sin resultados" con la OC
  // buscada viviendo en otra página.
  const invoicePendingOnly = params.factura === "pendiente"
  const base = and(
    scope,
    comprasSearchSql(params.q),
    invoicePendingOnly ? orderNeedsInvoiceWork : undefined,
  )
  if (isIssuedView(params.estados)) return comprasIssuedListWhere(params, base)
  return and(
    base,
    comprasInboxSql({ invoicePendingOnly }),
    worksiteEqSql(purchaseOrders.worksiteId, params.faena),
    eqFilter(purchaseOrders.supplierId, params.proveedor),
    // El KPI "Inversión" del dashboard cuenta OC emitidas en su ventana; este
    // filtro es el destino equivalente: reproduce esa ventana en la lista.
    periodSql(purchaseOrders.issuedAt, params.desde, params.hasta),
  )
}

/** WHERE de las filas que la lista pinta: el de arriba más la pestaña de estado. */
export function comprasListWhere(params: ListParams, scope?: SQL): SQL | undefined {
  return and(
    comprasListScopeWhere(params, scope),
    statusSql(purchaseOrders.status, withoutIssuedView(params.estados)),
  )
}

/* ── Ida y vuelta con la exportación ─────────────────────────────────────────── */

/**
 * El enlace «Exportar Excel» de `/compras` con los filtros de la lista, en los
 * nombres que lee `/api/reportes/export` (`status`, `from`, `to`…). `estado`
 * viaja tal cual —también `emitidas`—: quitárselo exportaba otra población.
 */
export function comprasExportHref(params: ListParams): string {
  const out = new URLSearchParams({ tipo: "compras" })
  if (params.q) out.set("q", params.q)
  if (params.estados.length > 0) out.set("status", params.estados.join(","))
  if (params.faena) out.set("faena", params.faena)
  if (params.proveedor) out.set("proveedor", params.proveedor)
  if (params.factura === "pendiente") out.set("factura", "pendiente")
  if (params.desde) out.set("from", params.desde)
  if (params.hasta) out.set("to", params.hasta)
  return `/api/reportes/export?${out.toString()}`
}

/**
 * Lo inverso: los filtros que recibió el exportador, como los parámetros de la
 * lista. Pasa por `parseListParams` para validar las fechas igual que la página.
 */
export function comprasListParamsFromExport(filters: ExportFilters): ListParams {
  return parseListParams({
    q: filters.q,
    estado: filters.status,
    faena: filters.worksiteId,
    proveedor: filters.supplierId,
    factura: filters.invoicePending ? "pendiente" : undefined,
    desde: filters.fromDate,
    hasta: filters.toDate,
  })
}
