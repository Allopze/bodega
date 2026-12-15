import { and, desc, eq, like } from "drizzle-orm"
import { db } from "@/db"
import { auditLog, users } from "@/db/schema"
import { recordAudit } from "@/lib/audit"
import { formatQty } from "@/lib/utils"
import { logger } from "@/lib/logger"
import { createNotifications } from "./notifications"
import { resolveWorksiteOwners } from "./notification-owners"
import { listStockCoverableRequestItems } from "./stock-cover-candidates"

/** El motivo con que el historial de la solicitud registra el pedido: también es la marca que lo hace idempotente. */
const ASKED_REASON = "Pidió entrega desde bodega"
/** Cuando el pedido no llegó a nadie, el mismo motivo lleva la razón: el seguimiento de la solicitud la lee de aquí. */
const NO_STOCK_SUFFIX = ", pero el stock ya no cubre ninguna línea completa"
const NO_RECIPIENTS_SUFFIX = ", pero nadie de la faena puede recibir el aviso"
/** El aviso a bodega lanzó: no cuenta como pedido (no es `ASKED_REASON` exacto), así que no bloquea el reintento. */
const NOTICE_FAILED_SUFFIX = ", pero el aviso a bodega falló"

/**
 * Qué pasó con el pedido, para quien lo pidió a mano (M23: el aprobador y Compras, que no pasan por el aviso del formulario):
 *  - `notified`: se avisó a `recipients` personas que entregan en la faena.
 *  - `already_asked`: la solicitud ya había pedido su entrega; no se vuelve a avisar.
 *  - `nothing_to_deliver`: el stock ya no cubre entera ninguna línea.
 *  - `no_recipients`: hay algo que entregar pero nadie más con `deliveries:create` en la faena a quien avisar.
 *  - `failed`: el aviso falló (queda en el log); la solicitud sigue su curso.
 */
export type WarehouseDeliveryRequestOutcome =
  | { kind: "notified"; recipients: number }
  | { kind: "already_asked" }
  | { kind: "nothing_to_deliver" }
  | { kind: "no_recipients" }
  | { kind: "failed" }

/**
 * SRE-4 (M23): «Pedir entrega a bodega».
 *
 * Quien pide EPP y se entera de que ya hay en la bodega de su faena no tenía a quién pedírselo:
 * el diálogo sólo le dejaba cancelar (y perder lo escrito) o seguir comprando. Con «Pedir entrega
 * a bodega» la solicitud se crea igual —es contra ella que se entrega y se cierra (SRE-2)— y quienes
 * entregan en esa faena (`deliveries:create`, `NOTICE_OWNER_RULES.deliveries_create`) reciben el
 * aviso con el enlace a Entregas ya apuntando a la solicitud.
 *
 * Qué se avisa se lee DESPUÉS de crear la solicitud y no del aviso de stock que vio la persona: es
 * lo que la bodega puede entregar completo ahora (la misma regla que ofrece Entregas). Si entre
 * medias el stock dejó de alcanzar, no hay nada que pedir y no se avisa; la solicitud sigue su
 * curso normal de aprobación y compra. Continuar con la compra sigue siendo posible sin motivo (D38).
 *
 * Llamar DESPUÉS del commit de la solicitud (`notifyAfterCommit`).
 */
export async function notifyWarehouseDeliveryRequest(args: {
  requestId: string
  requestCode: string
  worksiteId: string
  actorUserId: string
  actorName: string
}): Promise<WarehouseDeliveryRequestOutcome> {
  try {
    // Idempotente: una solicitud pide su entrega una sola vez. Repetir la llamada (un reintento, un
    // doble envío que llegó hasta aquí) no duplica el registro ni el aviso. Sólo cuenta un pedido que
    // de verdad avisó a alguien (razón exacta): si la primera vez no había a quién avisar o el stock
    // ya no alcanzaba, pedirlo de nuevo debe volver a intentarlo, no responder «ya se pidió».
    const [already] = await db
      .select({ id: auditLog.id })
      .from(auditLog)
      .where(and(
        eq(auditLog.entityType, "purchase_request"),
        eq(auditLog.entityId, args.requestId),
        eq(auditLog.reason, ASKED_REASON),
      ))
      .limit(1)
    if (already) return { kind: "already_asked" }

    const lines = await listStockCoverableRequestItems({ worksiteIds: [args.worksiteId] }, { requestId: args.requestId })
    const owners = lines.length === 0
      ? []
      : await resolveWorksiteOwners("deliveries_create", args.worksiteId, { exclude: [args.actorUserId] })

    // El pedido queda en el historial de la solicitud aunque nadie pueda recibir el aviso: es lo que
    // explica, después, por qué la solicitud se cerró con una entrega y no con una compra. El registro dice
    // lo que PASÓ con el aviso: con la razón exacta sólo si se envió (es la marca de idempotencia), y con
    // un sufijo si no había stock, no había a quién avisar o el aviso falló (esos no bloquean el reintento).
    const record = (reason: string) => recordAudit({
      userId: args.actorUserId,
      action: "update",
      entityType: "purchase_request",
      entityId: args.requestId,
      entityCode: args.requestCode,
      worksiteId: args.worksiteId,
      newState: {
        entregaPedidaABodega: true,
        lineasQueElStockCubre: lines.map((line) => ({ requestItemId: line.requestItemId, productId: line.productId, quantity: line.quantity })),
        avisados: reason === ASKED_REASON ? owners.length : 0,
      },
      reason,
    })
    if (lines.length === 0) {
      await record(`${ASKED_REASON}${NO_STOCK_SUFFIX}`)
      return { kind: "nothing_to_deliver" }
    }
    if (owners.length === 0) {
      await record(`${ASKED_REASON}${NO_RECIPIENTS_SUFFIX}`)
      return { kind: "no_recipients" }
    }

    const listed = lines.slice(0, 5).map((line) => `${formatQty(line.quantity, line.unitOfMeasure)} de «${line.productName}»`).join("; ")
    const more = lines.length > 5 ? `; y ${lines.length - 5} más` : ""
    try {
      // `createNotifications` lanza ante un error de base (`notifyManyUser` lo traga): hace falta saber si el aviso salió.
      await createNotifications(owners, {
        type: "request_stock_delivery_asked",
        title: `${args.requestCode}: piden una entrega desde bodega`,
        body: `${args.actorName} pide que entreguen lo que ya hay en la bodega: ${listed}${more}. Entrégalo contra la solicitud y se cierra sin comprar.`,
        entityType: "purchase_request",
        entityId: args.requestId,
        entityHref: `/entregas?${new URLSearchParams({ faena: args.worksiteId, solicitud: args.requestId, nueva: "1" }).toString()}`,
        dedupeKey: `stock-delivery-asked:${args.requestId}`,
      })
    } catch (noticeError) {
      logger.error("[notifyWarehouseDeliveryRequest] el aviso a bodega falló", noticeError)
      await record(`${ASKED_REASON}${NOTICE_FAILED_SUFFIX}`)
      return { kind: "failed" }
    }
    // Registrado después del aviso: un pedido «hecho» en el historial sin que el aviso saliera hacía que el seguimiento dijera «se pidió»
    // y que el reintento contestara «ya se pidió». Si el aviso salió y este registro falla, el reintento no duplica el aviso: lo frena su `dedupeKey`.
    await record(ASKED_REASON)
    return { kind: "notified", recipients: owners.length }
  } catch (error) {
    // El pedido es un aviso: la solicitud ya está creada y sigue su curso aunque éste falle.
    logger.error("[notifyWarehouseDeliveryRequest]", error)
    return { kind: "failed" }
  }
}

/**
 * Qué dejó el pedido de entrega a bodega en el historial de la solicitud (F110), para que su seguimiento lo diga:
 *  - `notified`: se avisó a quienes entregan en la faena.
 *  - `no_stock`: se pidió, pero el stock ya no cubría entera ninguna línea.
 *  - `no_recipients`: se pidió, pero nadie de la faena podía recibir el aviso (hay que avisar por fuera).
 *  - `notice_failed`: se pidió, pero el aviso falló (hay que avisar por fuera; pedirlo de nuevo lo reintenta).
 */
export interface WarehouseDeliveryAsk {
  status: "notified" | "no_stock" | "no_recipients" | "notice_failed"
  /** Quién lo pidió (nombre, o el correo si la cuenta ya no existe). */
  byName: string | null
  /** Cuándo quedó en el historial (instante con zona). */
  at: string
}

/**
 * El último pedido de entrega a bodega de la solicitud, leído de la auditoría que escribe `notifyWarehouseDeliveryRequest`
 * (la razón exacta `ASKED_REASON` y sus dos variantes). `null` si nadie lo pidió. Sirve igual al pedido desde el formulario
 * que al de Aprobaciones y Compras (M23): los dos pasan por el mismo aviso.
 */
export async function getWarehouseDeliveryAsk(requestId: string): Promise<WarehouseDeliveryAsk | null> {
  const [row] = await db
    .select({ reason: auditLog.reason, at: auditLog.createdAt, userName: users.name, userEmail: auditLog.userEmail })
    .from(auditLog)
    .leftJoin(users, eq(users.id, auditLog.userId))
    .where(and(
      eq(auditLog.entityType, "purchase_request"),
      eq(auditLog.entityId, requestId),
      like(auditLog.reason, `${ASKED_REASON}%`),
    ))
    .orderBy(desc(auditLog.createdAt))
    .limit(1)
  if (!row?.reason) return null
  const status = row.reason === ASKED_REASON ? "notified"
    : row.reason === `${ASKED_REASON}${NO_STOCK_SUFFIX}` ? "no_stock"
      : row.reason === `${ASKED_REASON}${NO_RECIPIENTS_SUFFIX}` ? "no_recipients"
        : row.reason === `${ASKED_REASON}${NOTICE_FAILED_SUFFIX}` ? "notice_failed"
          : null
  if (!status) return null
  return { status, byName: row.userName ?? row.userEmail ?? null, at: row.at }
}
