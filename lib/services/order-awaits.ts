import { inArray, sql, type SQL } from "drizzle-orm"
import { dispatchGuides, purchaseOrders } from "@/db/schema"
import type { OcActiveGuideStatus } from "@/lib/work-queue-builders"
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
 *
 * Quién ve cada espera lo decide el permiso de la etapa (`orderAwaitsReceptionForSql`): la cola de Mis pendientes y la
 * insignia arman su filtro con las mismas piezas, así que a quien sólo recibe en faena ninguna de las dos le cuenta la OC
 * que aún debe llegar a la oficina (`receiving:register_office`).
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

/**
 * Guía de despacho «viva» de una OC: la que todavía tiene un paso pendiente.
 * Es la misma definición que usan la bandeja de Recepción y el detalle de la OC (`OcActiveGuideStatus`).
 *
 * Una OC vía oficina con guía viva no se recibe en faena por el formulario genérico: `registerReceipt` lo rechaza
 * («La recepción final debe cotejarse con la guía …»). La cola mandaba igual ahí, y en ese formulario el botón
 * «Registrar recepción en faena» no podía guardar nunca (OC-2026-0065, 2026-11-20; ese día eran 19 de las 22 OC por
 * recibir en faena).
 */
export const LIVE_GUIDE_STATUSES = ["draft", "dispatched", "partially_received"] as const satisfies readonly OcActiveGuideStatus[]
/** Despachada o con llegada parcial: lo que falta es confirmar en faena. */
export const GUIDE_STATUSES_TO_CONFIRM = ["dispatched", "partially_received"] as const satisfies readonly OcActiveGuideStatus[]

/** Id de la primera guía de la OC en esos estados, o NULL si no hay. */
export function liveGuideIdSql(statuses: readonly OcActiveGuideStatus[]): SQL {
  return sql`(
    SELECT ${dispatchGuides.id} FROM ${dispatchGuides}
    WHERE ${dispatchGuides.purchaseOrderId} = ${purchaseOrders.id}
      AND ${inArray(dispatchGuides.status, [...statuses])}
    ORDER BY ${dispatchGuides.createdAt}, ${dispatchGuides.id}
    LIMIT 1
  )`
}

/** Recepción en faena por el formulario: directo a faena, o vía oficina sin guía viva (con guía se resuelve en la guía). */
export const orderAwaitsFaenaFormSql = sql`(
  ${orderAwaitsDirectFaenaSql}
  OR (${orderAwaitsViaOfficeFaenaSql} AND ${liveGuideIdSql(LIVE_GUIDE_STATUSES)} IS NULL)
)`

/** Vía oficina con una guía despachada o con llegada parcial: falta confirmar su llegada a faena. */
export const orderAwaitsGuideConfirmSql = sql`(${orderAwaitsViaOfficeFaenaSql} AND ${liveGuideIdSql(GUIDE_STATUSES_TO_CONFIRM)} IS NOT NULL)`

/** Vía oficina con la guía todavía en borrador: falta completar el despacho. */
export const orderAwaitsGuideDispatchSql = sql`(${orderAwaitsViaOfficeFaenaSql} AND ${liveGuideIdSql(["draft"])} IS NOT NULL)`

/** Los permisos de etapa que deciden qué espera de recepción le toca a una persona. */
export interface ReceptionGrants {
  /** `receiving:register_office`: la llegada a la oficina. */
  office: boolean
  /** `receiving:register_faena`: la recepción en faena por el formulario. */
  faena: boolean
  /** `warehouse:receive_guide`: confirmar la llegada de una guía. */
  receiveGuide: boolean
  /** `warehouse:dispatch_guide`: completar el despacho de una guía en borrador. */
  dispatchGuide: boolean
}

export function receptionGrantsOf(permissions: readonly string[]): ReceptionGrants {
  return {
    office: permissions.includes("receiving:register_office"),
    faena: permissions.includes("receiving:register_faena"),
    receiveGuide: permissions.includes("warehouse:receive_guide"),
    dispatchGuide: permissions.includes("warehouse:dispatch_guide"),
  }
}

/**
 * Las OC con una espera de recepción que esta persona puede resolver: la unión de las ramas de recepción de la cola de
 * Mis pendientes (una por permiso de etapa). Es lo que cuenta la insignia «Recepción»: sin permisos de etapa no cuenta
 * nada, y quien no registra la llegada a oficina no ve la OC vía oficina que aún no llega. Para quien tiene todos los
 * permisos es `orderAwaitsReceptionSql`.
 */
export function orderAwaitsReceptionForSql(grants: ReceptionGrants): SQL {
  const stages: SQL[] = []
  if (grants.office) stages.push(orderAwaitsOfficeArrivalSql)
  if (grants.faena) stages.push(orderAwaitsFaenaFormSql)
  if (grants.receiveGuide) stages.push(orderAwaitsGuideConfirmSql)
  if (grants.dispatchGuide) stages.push(orderAwaitsGuideDispatchSql)
  return stages.length === 0 ? sql`false` : sql`(${sql.join(stages, sql` OR `)})`
}
