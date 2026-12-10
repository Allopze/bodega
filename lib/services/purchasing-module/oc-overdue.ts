/**
 * OC atrasada: la orden de compra cuya entrega prometida ya venció y sigue
 * abierta.
 *
 * Hasta hoy la fecha estimada de entrega era un dato que se guardaba al emitir
 * la OC y nadie volvía a mirar: el comprador se enteraba de que el proveedor se
 * había atrasado cuando alguien de la faena preguntaba por su repuesto. El job
 * recorre las OC no terminales con `estimated_delivery` vencida por más de
 * `purchasing.oc.overdue_days` y avisa a quienes tienen `purchasing:view` en la
 * faena de la orden.
 *
 * Dos decisiones:
 *
 *  - **No terminal** es todo lo que no sea `received`, `closed` o `cancelled`.
 *    Una OC parcialmente recibida sigue interesando: lo que falta es justamente
 *    lo atrasado. Una `draft` también entra —el borrador no se envió y su fecha
 *    estimada ya pasó; es trabajo del comprador, no del proveedor— y el texto
 *    del aviso dice el estado real.
 *  - **Una vez por OC y por día** (`dedupeKey = oc-overdue:<id>:<fecha>`): el
 *    job corre a diario y una OC de hace dos meses no puede llenar la campana
 *    todos los días con el mismo renglón. El índice único de `notifications` es
 *    (userId, dedupeKey), así que la clave alcanza para todos los destinatarios.
 */
import { and, asc, eq, isNotNull, isNull, lt, notInArray, sql } from "drizzle-orm"
import { db } from "@/db"
import { purchaseOrders, suppliers, worksites } from "@/db/schema"
import type { NotificationType } from "@/db/schema/audit"
import type { DB } from "@/db"
import { getOcOverdueDays } from "@/lib/settings/purchasing"
import { notifyManyUser } from "@/lib/services/notification-create"
import { getUserIdsWithPermissionForWorksite } from "@/lib/services/notification-targeting"
import { logger } from "@/lib/logger"
import { addDaysToPlainDate, formatCLP, todayInChile } from "@/lib/utils"

/** Los estados en que una OC ya no tiene nada pendiente que recordar. */
export const OC_TERMINAL_STATUSES = ["received", "closed", "cancelled"] as const

export const OC_OVERDUE_NOTIFICATION_TYPE: NotificationType = "purchase_order_overdue"

/** Permiso que abre una OC (y por lo tanto el que recibe su aviso de atraso). */
export const OC_OVERDUE_NOTIFICATION_PERMISSION = "purchasing:view"

/** Tope de OC por corrida: una fecha de entrega corrupta no puede barrer la tabla entera. */
export const OC_OVERDUE_MAX_ORDERS = 500

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/

export interface OverduePurchaseOrder {
  id: string
  code: string
  status: string
  worksiteId: string
  worksiteName: string
  supplierName: string
  /** `YYYY-MM-DD` prometido por el proveedor. */
  estimatedDelivery: string
  /** Días corridos desde la entrega prometida hasta hoy. */
  daysLate: number
  totalAmount: number
}

export interface OverdueQueryOptions {
  /** Día civil de Chile (`YYYY-MM-DD`). Default `todayInChile()`. */
  today?: string
  /** Días de gracia. Default: el ajuste `purchasing.oc.overdue_days`. */
  overdueDays?: number
  limit?: number
  client?: DB
}

function daysBetween(fromIsoDate: string, toIsoDate: string): number {
  return Math.round((Date.parse(`${toIsoDate}T00:00:00Z`) - Date.parse(`${fromIsoDate}T00:00:00Z`)) / 86_400_000)
}

/**
 * OC con entrega estimada anterior a `hoy - overdueDays` y estado no terminal.
 * Filtra en SQL: `estimated_delivery` es texto, así que la comparación de fechas
 * se apoya en el formato ISO y una guarda descarta fechas escritas a mano que
 * en texto compararían como «anteriores» sin serlo.
 */
export async function listOverduePurchaseOrders(options: OverdueQueryOptions = {}): Promise<OverduePurchaseOrder[]> {
  const today = options.today ?? todayInChile()
  const overdueDays = options.overdueDays ?? await getOcOverdueDays(options.client)
  const cutoff = addDaysToPlainDate(today, -overdueDays)
  const client = options.client ?? db

  const rows = await client
    .select({
      id: purchaseOrders.id,
      code: purchaseOrders.code,
      status: purchaseOrders.status,
      worksiteId: purchaseOrders.worksiteId,
      worksiteName: worksites.name,
      supplierName: suppliers.name,
      estimatedDelivery: purchaseOrders.estimatedDelivery,
      totalAmount: purchaseOrders.totalAmount,
    })
    .from(purchaseOrders)
    .innerJoin(worksites, eq(worksites.id, purchaseOrders.worksiteId))
    .innerJoin(suppliers, eq(suppliers.id, purchaseOrders.supplierId))
    .where(and(
      isNull(purchaseOrders.deletedAt),
      notInArray(purchaseOrders.status, [...OC_TERMINAL_STATUSES]),
      isNotNull(purchaseOrders.estimatedDelivery),
      // `estimated_delivery < hoy - overdueDays`: llega a la fecha de gracia.
      lt(purchaseOrders.estimatedDelivery, cutoff),
      sql`${purchaseOrders.estimatedDelivery} ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'`,
    ))
    .orderBy(asc(purchaseOrders.estimatedDelivery))
    .limit(options.limit ?? OC_OVERDUE_MAX_ORDERS)

  return rows.flatMap((row) => {
    const estimatedDelivery = row.estimatedDelivery
    if (!estimatedDelivery || !ISO_DATE.test(estimatedDelivery)) return []
    return [{
      id: row.id,
      code: row.code,
      status: row.status,
      worksiteId: row.worksiteId,
      worksiteName: row.worksiteName,
      supplierName: row.supplierName,
      estimatedDelivery,
      daysLate: daysBetween(estimatedDelivery, today),
      totalAmount: Number(row.totalAmount),
    }]
  })
}

export interface OcOverdueRunResult {
  today: string
  overdueDays: number
  /** OC atrasadas encontradas. */
  overdue: number
  /** Avisos creados (destinatario × OC); los ya enviados hoy no cuentan. */
  notified: number
  /** OC sin destinatarios en su faena: nadie con `purchasing:view`. */
  withoutRecipients: number
  /** La consulta llegó al tope de la corrida. */
  truncated: boolean
}

const STATUS_LABELS: Record<string, string> = {
  draft: "Borrador sin enviar",
  sent: "Enviada al proveedor",
  partially_office_received: "Recibida parcialmente en oficina",
  office_received: "Recibida en oficina, falta la faena",
  partially_received: "Recibida parcialmente en faena",
}

export function ocOverdueStatusLabel(status: string): string {
  return STATUS_LABELS[status] ?? status
}

/**
 * Barrido diario: busca y notifica. Idempotente por (OC, día): volver a correrlo
 * el mismo día no repite el aviso.
 */
export async function runPurchaseOrdersOverdue(
  options: { today?: string; client?: DB } = {},
): Promise<OcOverdueRunResult> {
  const today = options.today ?? todayInChile()
  const overdueDays = await getOcOverdueDays(options.client)
  const orders = await listOverduePurchaseOrders({ today, overdueDays, client: options.client })

  const recipientsByWorksite = new Map<string, string[]>()
  let notified = 0
  let withoutRecipients = 0

  for (const order of orders) {
    let recipients = recipientsByWorksite.get(order.worksiteId)
    if (!recipients) {
      recipients = await getUserIdsWithPermissionForWorksite(OC_OVERDUE_NOTIFICATION_PERMISSION, order.worksiteId)
      recipientsByWorksite.set(order.worksiteId, recipients)
    }
    if (recipients.length === 0) {
      withoutRecipients += 1
      continue
    }
    const days = order.daysLate === 1 ? "1 día" : `${order.daysLate} días`
    await notifyManyUser(recipients, {
      type: OC_OVERDUE_NOTIFICATION_TYPE,
      title: `OC atrasada: ${order.code}`,
      body: [
        order.supplierName,
        `entrega prometida ${order.estimatedDelivery} (hace ${days})`,
        formatCLP(order.totalAmount),
        order.worksiteName,
        ocOverdueStatusLabel(order.status),
      ].join(" · "),
      entityType: "purchase_order",
      entityId: order.id,
      entityHref: `/compras/${order.id}`,
      dedupeKey: `oc-overdue:${order.id}:${today}`,
    })
    notified += recipients.length
  }

  const truncated = orders.length >= OC_OVERDUE_MAX_ORDERS
  if (truncated) {
    logger.warn("[oc-overdue] la corrida llegó al tope de órdenes; quedan OC sin revisar", {
      limit: OC_OVERDUE_MAX_ORDERS,
    })
  }
  logger.info("[oc-overdue] corrida terminada", {
    today,
    overdueDays,
    overdue: orders.length,
    notified,
    withoutRecipients,
  })

  return { today, overdueDays, overdue: orders.length, notified, withoutRecipients, truncated }
}
