/**
 * Label functions and status constants for the work-queue module.
 */
import type { OperationalModule, WorkPriority } from "./work-queue.types"
import { REQUEST_STATE_META, ITEM_STATE_META } from "@/components/states/state-badge"
import { formatDate } from "./utils"

/** Rótulo visible de cada módulo de la cola operacional. */
export const OPERATIONAL_MODULE_LABELS: Record<OperationalModule, string> = {
  solicitudes:   "Solicitudes",
  aprobaciones:  "Aprobaciones",
  compras:       "Compras",
  recepciones:   "Recepciones",
  entregas:      "Entregas",
  pdtp:          "PDTP",
  capa:          "CAPA",
  inspecciones:  "Inspecciones",
  documentacion: "Documentación",
  ppa:           "PPA",
  sst:           "SST",
  cphs:          "Comité Paritario",
  // MIPER y su Programa de Trabajo: el rótulo nombra el
  // instrumento, no el flujo — la cola trae tanto la matriz esperando firma
  // como la ocurrencia del programa que debe trabajo.
  miper:         "MIPER",
  // Eventos y su RE-20: un paso pendiente por fila, a quien puede darlo.
  incidentes:    "Incidentes",
  // Permiso por aprobar y permiso por habilitar o reanudar: una fila por permiso, a quien puede darlo.
  permisos:      "Permisos de trabajo",
  // Casos Ley Karin y denuncias reservadas: sólo código, etapa y plazo; el relato no sale de su pantalla.
  casos_reservados: "Casos reservados",
  // Órdenes de trabajo, notas de pedido y registros por revisar de Mantención:
  // el rótulo nombra el módulo, igual que en el menú.
  mantencion:    "Mantención",
  // Vacaciones y permisos por resolver, a la jefatura directa o a quien la reemplaza.
  rrhh:          "Recursos Humanos",
}

export const STAGES = ["Solicitado", "Aprobación", "Compra", "Recepción", "Entrega"]
export const CLOSED_REQUEST_STATUSES = new Set(["closed", "cancelled", "rejected"])
export const ACTIVE_REQUEST_STATUSES = new Set([
  "draft", "submitted", "in_review", "partially_approved",
  "approved", "in_purchasing",
])
export const APPROVAL_ITEM_STATUSES = new Set(["requested"])
export const PURCHASE_ITEM_STATUSES = new Set(["approved", "pending_purchase"])
/** Ítem ya comprado que espera llegada — el par de item de una OC recibible. */
export const RECEIVE_ITEM_STATUSES = new Set(["purchased", "partially_office_received", "partially_received"])
export const DELIVERY_ITEM_STATUSES = new Set(["partially_received", "partially_delivered"])
export const OFFICE_RECEIVABLE_STATUSES = new Set(["sent", "partially_office_received"])
export const FAENA_RECEIVABLE_STATUSES = new Set(["partially_office_received", "office_received", "partially_received"])
export const DIRECT_FAENA_RECEIVABLE_STATUSES = new Set(["sent", "partially_received"])

/**
 * ¿La OC espera que alguien registre algo? (F41). Una sola definición de las dos etapas de la recepción, que leen la
 * cola de Mis pendientes, la insignia «Recepción» del menú (ambas por el fragmento SQL de
 * `lib/services/order-awaits.ts`, armado con estos mismos conjuntos), el CTA de la solicitud, el de la OC y la bandeja
 * de Recepción. Sin ella, cada pantalla ofrecía «Registrar recepción» con su propia idea de «recibible»: la solicitud
 * lo ofrecía con la OC recién enviada a la oficina, y el formulario no podía guardar nada.
 */
export interface OrderStageInput { status: string; deliveryMode: string }

/** Llegada a la oficina: sólo la vía oficina, y mientras falte algo por llegar. */
export function orderAwaitsOfficeArrival(order: OrderStageInput): boolean {
  return order.deliveryMode !== "directo_faena" && OFFICE_RECEIVABLE_STATUSES.has(order.status)
}

/**
 * Recepción en faena: en el despacho directo desde que se envía la OC; vía oficina, sólo después de que algo llegó a la
 * oficina. Con una guía de despacho viva la faena se resuelve en la guía (ver la cola), pero la espera sigue siendo ésta.
 */
export function orderAwaitsFaenaReceipt(order: OrderStageInput): boolean {
  return order.deliveryMode === "directo_faena"
    ? DIRECT_FAENA_RECEIVABLE_STATUSES.has(order.status)
    : FAENA_RECEIVABLE_STATUSES.has(order.status)
}

/** La OC tiene algún paso de recepción pendiente, sea de oficina o de faena. */
export function orderAwaitsReception(order: OrderStageInput): boolean {
  return orderAwaitsOfficeArrival(order) || orderAwaitsFaenaReceipt(order)
}

/**
 * Una OC vía oficina ya `partially_received` aún puede tener líneas rezagadas por llegar a la oficina:
 * `rollupOrderReceiptStatus` pasa a ese estado apenas UNA línea tiene algo recibido en faena, y `registerReceipt` sigue
 * aceptando la etapa de oficina en él. El estado solo no dice si queda saldo, así que los botones lo ofrecen y la página
 * del formulario decide con las cantidades (`stageHasPending`). La cola NO lo usa: no tiene cantidades y por eso su
 * tarea «Registrar llegada» sigue exigiendo `orderAwaitsOfficeArrival`.
 */
export function orderMayHaveLateOfficeArrival(order: OrderStageInput): boolean {
  return order.deliveryMode !== "directo_faena" && order.status === "partially_received"
}

/**
 * Lo que `receiving:register_office` / `register_faena` permiten hacer hoy con la OC: una etapa que espera (o, vía oficina
 * ya parcial en faena, una llegada rezagada a la oficina) y que esa persona puede registrar. Es la condición de todo
 * botón «Registrar recepción».
 */
export function orderRegistrableReception(
  order: OrderStageInput,
  can: { office: boolean; faena: boolean },
): { office: boolean; faena: boolean } {
  return {
    office: can.office && (orderAwaitsOfficeArrival(order) || orderMayHaveLateOfficeArrival(order)),
    faena: can.faena && orderAwaitsFaenaReceipt(order),
  }
}
/**
 * Unión de las tres anteriores: los estados de OC en que `/recepcion` acepta
 * registrar algo. Estaba escrita a mano en la lista, en el formulario y ahora
 * también en el CTA de la solicitud; una sola definición evita que un cuarto
 * consumidor ofrezca un enlace que el destino rechaza.
 */
export const RECEIVABLE_ORDER_STATUSES = [
  "sent", "partially_office_received", "office_received", "partially_received",
]

/**
 * OC cuya recepción en faena ya terminó. `received` se conserva para los
 * registros históricos anteriores al cierre automático; ambas se consultan en
 * Recepción y no deben volver a la bandeja de trabajo de Compras.
 */
export const COMPLETED_RECEIPT_ORDER_STATUSES = ["received", "closed"]

/**
 * Estados de OC en que ya se exige la factura: llegó mercadería, así que el
 * documento tributario debería existir. Antes de recibir nada, exigirla sería
 * ruido; una vez cerrada, la OC ya no admite trabajo pendiente. Compartido por
 * la cola operacional, su badge y el filtro del listado de compras para que las
 * tres cuenten lo mismo.
 */
export const INVOICE_DUE_ORDER_STATUSES = [
  "partially_office_received", "office_received", "partially_received", "received",
]

export const PRIORITY_RANK: Record<WorkPriority, number> = {
  critical: 0,
  high:     1,
  normal:   2,
  low:      3,
}

// Etiquetas leídas del vocabulario canónico de StateBadge — antes este archivo
// mantenía su propio diccionario y divergía del badge (mismo estado, dos textos
// distintos en pantalla). Una sola fuente de verdad.
export function requestStatusLabel(status: string): string {
  return REQUEST_STATE_META[status as keyof typeof REQUEST_STATE_META]?.label ?? status
}

export function itemStatusLabel(status: string): string {
  return ITEM_STATE_META[status as keyof typeof ITEM_STATE_META]?.label ?? status
}

export function itemStageLabel(status: string): string {
  if (["draft"].includes(status)) return "Solicitado"
  if (["requested", "rejected"].includes(status)) return "Aprobación"
  if (["approved", "pending_purchase", "in_purchase_order", "purchased"].includes(status)) return "Compra"
  if (["partially_office_received", "office_received", "partially_received", "received"].includes(status)) return "Recepción"
  if (["partially_delivered", "delivered"].includes(status)) return "Entrega"
  return "Solicitado"
}

export function requestNextAction(requestStatus: string, statuses: string[]): string {
  if (requestStatus === "cancelled") return "Solicitud cancelada."
  if (statuses.length === 0) return "Agrega ítems para enviar la solicitud."
  if (statuses.every((status) => status === "delivered")) return "Pedido entregado en faena."
  if (statuses.every((status) => status === "rejected")) return "Solicitud cerrada sin ítems aprobados."
  if (statuses.every((status) => ["received", "delivered", "rejected"].includes(status))) {
    // ADQ-08: una solicitud cerrada con todo recibido es una adquisición
    // terminada, no una etapa "en curso": el texto lo dice y el panel pinta la
    // etapa como completada. La entrega al trabajador es posterior y no es
    // requisito para cerrar (ver `deriveRequestStatus`).
    return requestStatus === "closed"
      ? "Adquisición cerrada: todo llegó a faena."
      : "La adquisición ya fue recibida en faena."
  }
  if (requestStatus === "closed") return "La solicitud ya no requiere acciones."
  if (statuses.some((status) => status === "draft")) return "Adjunta las cotizaciones y envía la solicitud a aprobación."
  if (statuses.some((status) => status === "requested")) {
    // Impersonal a propósito: la lista dice QUÉ falta, nunca quién ni qué rol lo hace.
    const pending = statuses.filter((status) => status === "requested").length
    return pending === 1 ? "Falta aprobar 1 ítem." : `Falta aprobar ${pending} ítems.`
  }
  // A-17: nombraban un módulo en lugar de un siguiente paso. Decisión de producto
  // (2026-10-05): "etapa + qué falta", sin personas ni roles. La plataforma no
  // envía las OC al proveedor: la acción es emitirla.
  // F42: «OC» sola no le dice nada a quien pide; la primera vez que aparece se
  // escribe completa. Sigue impersonal: dice qué falta, no quién lo hace.
  if (statuses.some((status) => ["approved", "pending_purchase"].includes(status))) return "Falta crear la orden de compra (OC)."
  if (statuses.some((status) => status === "in_purchase_order")) return "Falta emitir la orden de compra (OC)."
  // ADQ-10: vocabulario canónico (ver state-badge.tsx): "Pendiente de recepción".
  if (statuses.some((status) => ["purchased", "partially_received"].includes(status))) return "Falta que lleguen los ítems del proveedor."
  if (statuses.some((status) => ["partially_office_received", "office_received"].includes(status))) return "Falta despachar los ítems a faena."
  if (statuses.some((status) => ["partially_received", "partially_delivered"].includes(status))) return "Falta registrar la entrega al trabajador."
  return "Revisa el detalle para ver el siguiente paso."
}

export function requestCurrentStage(requestStatus: string, statuses: string[]): string {
  if (requestStatus === "draft") return "Solicitado"
  // `rejected` ya es terminal: no debe frenar otra línea que siguió a Compra
  // o Recepción. Si todos los ítems fueron rechazados, la solicitud sí termina
  // en Aprobación.
  if (statuses.some((status) => status === "requested")
    || (statuses.length > 0 && statuses.every((status) => status === "rejected"))) return "Aprobación"
  if (statuses.some((status) => ["approved", "pending_purchase", "in_purchase_order"].includes(status))) return "Compra"
  if (statuses.some((status) => ["purchased", "partially_office_received", "office_received", "partially_received", "received"].includes(status))) return "Recepción"
  if (statuses.some((status) => ["partially_delivered", "delivered"].includes(status))) return "Entrega"
  return requestStatus === "closed" ? "Entrega" : "Solicitado"
}

/**
 * Estados de ítem que `requestCurrentStage` agrupa en cada etapa. Sirven para
 * saber QUÉ ítems son los que esperan en la etapa actual de la solicitud (la
 * primera incompleta) y medir desde cuándo.
 */
export const STAGE_ITEM_STATUSES: Readonly<Record<string, readonly string[]>> = {
  "Aprobación": ["requested"],
  "Compra":     ["approved", "pending_purchase", "in_purchase_order"],
  "Recepción":  ["purchased", "partially_office_received", "office_received", "partially_received", "received"],
  "Entrega":    ["partially_delivered", "delivered"],
}

/**
 * Estados de ítem en los que ya hay una OC viva y la mercadería todavía no llegó
 * a faena: ahí tiene sentido anunciar la llegada estimada de la OC.
 */
export const ARRIVAL_PENDING_ITEM_STATUSES: readonly string[] = [
  "in_purchase_order", "purchased", "partially_office_received", "office_received", "partially_received",
]

/**
 * «En esta etapa desde el 05-12-2026 · llegada estimada 22-12-2026». Las fechas
 * llegan como día civil `YYYY-MM-DD`. `short` deja sólo día y mes, para celdas
 * de tabla. `null` si no hay nada que decir.
 */
export function formatStageNote(
  stageSince: string | null | undefined,
  estimatedArrival: string | null | undefined,
  variant: "long" | "short" = "long",
): string | null {
  const day = (plain: string) => (variant === "short" ? formatDate(plain).slice(0, 5) : formatDate(plain))
  const parts: string[] = []
  if (stageSince) parts.push(variant === "short" ? `Desde ${day(stageSince)}` : `En esta etapa desde el ${day(stageSince)}`)
  if (estimatedArrival) parts.push(variant === "short" ? `llega ${day(estimatedArrival)}` : `llegada estimada ${day(estimatedArrival)}`)
  return parts.length > 0 ? parts.join(" · ") : null
}
