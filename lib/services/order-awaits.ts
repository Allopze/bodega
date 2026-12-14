import { inArray, sql } from "drizzle-orm"
import { purchaseOrders } from "@/db/schema"
import {
  DIRECT_FAENA_RECEIVABLE_STATUSES,
  FAENA_RECEIVABLE_STATUSES,
  OFFICE_RECEIVABLE_STATUSES,
} from "@/lib/work-queue-labels"

/**
 * El mismo `orderAwaits*` de `lib/work-queue-labels.ts`, escrito como fragmento SQL sobre `purchase_orders` (F41).
 *
 * Lo consumen la rama SQL de la cola de Mis pendientes y el contador «Recepción» del menú: ambos eligen la OC por el
 * mismo criterio de estado porque salen de los mismos conjuntos. Antes la insignia contaba «todo lo recibible» (los cuatro
 * estados, sin mirar la vía). La insignia no mira permisos de etapa ni guías vivas, que la cola sí aplica por fila: es el
 * techo de la lista, y para quien tiene todos los permisos coinciden (`order-awaits-parity-pglite.test.ts`).
 *
 * La consulta debe traer `purchase_orders` en el FROM.
 */
const statusIn = (statuses: ReadonlySet<string>) => inArray(purchaseOrders.status, [...statuses])

/** Llegada a la oficina pendiente (sólo vía oficina). */
export const orderAwaitsOfficeArrivalSql = sql`(${purchaseOrders.deliveryMode} <> 'directo_faena' AND ${statusIn(OFFICE_RECEIVABLE_STATUSES)})`

/** Despacho directo con recepción en faena pendiente. */
export const orderAwaitsDirectFaenaSql = sql`(${purchaseOrders.deliveryMode} = 'directo_faena' AND ${statusIn(DIRECT_FAENA_RECEIVABLE_STATUSES)})`

/** Vía oficina con algo ya en la oficina que falta llevar a faena. */
export const orderAwaitsViaOfficeFaenaSql = sql`(${purchaseOrders.deliveryMode} <> 'directo_faena' AND ${statusIn(FAENA_RECEIVABLE_STATUSES)})`

/** Recepción en faena pendiente, por cualquiera de las dos vías. */
export const orderAwaitsFaenaReceiptSql = sql`(${orderAwaitsDirectFaenaSql} OR ${orderAwaitsViaOfficeFaenaSql})`

/** Algún paso de recepción pendiente: lo que cuenta la insignia «Recepción». */
export const orderAwaitsReceptionSql = sql`(${orderAwaitsOfficeArrivalSql} OR ${orderAwaitsFaenaReceiptSql})`
