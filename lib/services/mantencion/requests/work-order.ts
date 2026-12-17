import { and, desc, eq } from "drizzle-orm"
import { db, type Tx } from "@/db"
import { mantMechanicRequests, mantWorkOrders } from "@/db/schema"
import { isUniqueViolation } from "@/lib/action-error"
import { recordAudit } from "@/lib/audit"
import type { SyncWorkOrderRequest } from "@/lib/mantencion/contracts"
import { OT_PERMISSIONS } from "@/lib/mantencion/work-order-states"
import { isVehicleDecommissioned } from "@/lib/services/fleet-decommission"
import type { SyncContext } from "../sync-auth"
import { createWorkOrderWithClient } from "../work-orders/create"
import { lockVehicle } from "../work-orders/core"
import {
  appliedConflict, findAppliedRequest, refuse, refusalOutcome, RequestRefusal, toIso, type AppliedRequest, type MechanicRequestOutcome,
} from "./common"
import { dispatchRequestNotifications, type RequestNotificationPlan } from "./notifications"

/**
 * «Avisar a mi jefatura» (MEC-OT-REQ, M19, decisión D26): el mecánico no tiene `mant:ot:create`, así que cuando el equipo está
 * detenido y no tiene OT la pide desde el teléfono, con el equipo y una línea de texto, y sin señal también (la cola del
 * teléfono la envía cuando vuelve). La regla de Trinorma no cambia —todo registro nace de una OT—, sólo se abarata cómo
 * conseguirla.
 *
 * La OT nace «por asignar» (`solicitada`), a nombre de quien la pide, como una correctiva con su falla; la jefatura que asigna
 * la ve con un aviso; la OT queda a nombre de quien la pide (`mant_mechanic_requests.requested_by_user_id`) y la jefatura es quien
 * asigna: su diálogo de «Asignar» trae elegido a quien la pidió (`suggestedMechanicsForOrders`, D26 del 2026-12-14), que confirma con un
 * toque o cambia. La OT no nace asignada ni cambia de estado: «por asignar» y quién asigna se respetan. El pedido y la OT se
 * escriben en la MISMA transacción, y el aviso sale cuando ya se confirmó.
 *
 * Idempotente por `id` (la PK de `mant_mechanic_requests`, que además es la `client_request_id` de la OT): el mismo pedido enviado
 * tres veces deja UNA fila y UNA OT, y quien lo reenvía recibe siempre el mismo folio. Orden de bloqueo: equipo → OT (el de
 * `createWorkOrderWithClient`). Todo rechazo ocurre ANTES de escribir.
 *
 * Una OT por equipo y por persona mientras siga «por asignar» (F95): quien ya pidió una OT para ese equipo y espera que la asignen no
 * crea otra al volver a pedir (la hoja ya se lo advierte; esto cubre un pedido guardado sin señal antes de enterarse). El servidor contesta 200 con la
 * OT que ya estaba (`alreadyRequested`) y no escribe ni avisa de nuevo. La salida explícita es `allowDuplicate` («Pedir otra igual»).
 * Se mira con el equipo bloqueado, así dos pedidos simultáneos no se cruzan.
 */

const ORIGIN_NOTE = "Pedida desde la app del mecánico."

function appliedOutcome(payload: SyncWorkOrderRequest, applied: AppliedRequest, userId: string, folio: string | null): MechanicRequestOutcome {
  const conflict = appliedConflict(applied, payload, userId)
  if (conflict) return refuse(409, conflict)
  return {
    status: 200,
    body: {
      ok: true, id: payload.id, kind: "work_order", receivedAt: toIso(applied.createdAt), duplicate: true,
      ...(applied.workOrderId ? { workOrderId: applied.workOrderId } : {}), ...(folio ? { workOrderFolio: folio } : {}),
    },
  }
}

/** Lo que contesta el servidor cuando no crea otra OT: la que esta persona ya tenía «por asignar» para el equipo. */
function alreadyRequestedOutcome(payload: SyncWorkOrderRequest, existing: { workOrderId: string; folio: string }): MechanicRequestOutcome {
  return {
    status: 200,
    body: {
      ok: true, id: payload.id, kind: "work_order", receivedAt: new Date().toISOString(), duplicate: true, alreadyRequested: true,
      workOrderId: existing.workOrderId, workOrderFolio: existing.folio,
    },
  }
}

/**
 * La OT que `userId` ya pidió para el equipo y sigue «por asignar», si la hay: la misma definición de «esperando» que
 * `loadOwnRequests` (el catálogo que ve el teléfono). La más reciente, si por un pedido de antes hubiera más de una.
 */
async function findWaitingOwnOrder(tx: Tx, userId: string, vehicleId: string): Promise<{ workOrderId: string; folio: string } | null> {
  const [row] = await tx
    .select({ workOrderId: mantWorkOrders.id, folio: mantWorkOrders.folio })
    .from(mantMechanicRequests)
    .innerJoin(mantWorkOrders, eq(mantWorkOrders.id, mantMechanicRequests.workOrderId))
    .where(and(
      eq(mantMechanicRequests.kind, "work_order"),
      eq(mantMechanicRequests.requestedByUserId, userId),
      eq(mantMechanicRequests.vehicleId, vehicleId),
      eq(mantWorkOrders.status, "solicitada"),
    ))
    .orderBy(desc(mantMechanicRequests.createdAt), desc(mantMechanicRequests.id))
    .limit(1)
  return row ?? null
}

async function folioOf(client: Pick<Tx, "select">, workOrderId: string | null): Promise<string | null> {
  if (!workOrderId) return null
  const [row] = await client.select({ folio: mantWorkOrders.folio }).from(mantWorkOrders).where(eq(mantWorkOrders.id, workOrderId)).limit(1)
  return row?.folio ?? null
}

type Created = { outcome: MechanicRequestOutcome; plan?: RequestNotificationPlan }

async function createInTransaction(tx: Tx, payload: SyncWorkOrderRequest, context: SyncContext): Promise<Created> {
  const { viewer } = context
  // El equipo se bloquea ANTES de mirar si el pedido ya existía: dos envíos simultáneos del mismo pedido se serializan aquí y el
  // segundo ve al primero.
  const vehicle = await lockVehicle(tx, payload.vehicleId)
  const raced = await findAppliedRequest(tx, payload.id)
  if (raced) return { outcome: appliedOutcome(payload, raced, viewer.userId, await folioOf(tx, raced.workOrderId)) }

  if (!vehicle) throw new RequestRefusal(422, "Ese equipo no existe o no está en el módulo de mantención.", "vehicleId")
  if (!vehicle.isActive || (await isVehicleDecommissioned(tx, vehicle.vehicleId))) {
    throw new RequestRefusal(422, `El equipo ${vehicle.code} está dado de baja: no admite órdenes de trabajo.`, "vehicleId")
  }
  // El equipo puede ser de CUALQUIER faena (decisión del usuario, 2026-12-17): el mecánico atiende lo que le llega, aunque sea de
  // otra. La OT nace en la faena del equipo y el aviso va a quien asigna allí; quien la pidió viene elegido al asignar (los
  // asignables son de todas las faenas). El alta web de la administración de contrato sí sigue acotada a sus faenas.

  // Con el equipo bloqueado y el pedido ya validado: quien ya espera una OT para este equipo no crea otra salvo que lo pida a propósito.
  if (!payload.allowDuplicate) {
    const waiting = await findWaitingOwnOrder(tx, viewer.userId, vehicle.vehicleId)
    if (waiting) return { outcome: alreadyRequestedOutcome(payload, waiting) }
  }

  const order = await createWorkOrderWithClient(tx, {
    vehicleId: vehicle.vehicleId,
    inspectionFindingId: null,
    repair: true,
    maintenance: false,
    repairDescription: payload.text,
    observations: ORIGIN_NOTE,
    requesterName: context.userName,
    clientRequestId: payload.id,
  }, { userId: viewer.userId, name: context.userName })

  const [row] = await tx.insert(mantMechanicRequests).values({
    id: payload.id,
    kind: "work_order",
    requestedByUserId: viewer.userId,
    worksiteId: order.worksiteId,
    vehicleId: vehicle.vehicleId,
    workOrderId: order.id,
    text: payload.text,
    deviceId: context.deviceId,
  }).returning({ createdAt: mantMechanicRequests.createdAt })
  if (!row) throw new Error("No se pudo guardar el pedido de la orden de trabajo")

  await recordAudit({
    userId: viewer.userId,
    action: "create",
    entityType: "mant_mechanic_request",
    entityId: payload.id,
    entityCode: order.folio,
    worksiteId: order.worksiteId,
    newState: { kind: "work_order", vehicleId: vehicle.vehicleId, equipment: vehicle.code, workOrderId: order.id, workOrderFolio: order.folio, text: payload.text },
  }, tx)

  return {
    outcome: {
      status: 200,
      body: { ok: true, id: payload.id, kind: "work_order", receivedAt: toIso(row.createdAt), duplicate: false, workOrderId: order.id, workOrderFolio: order.folio },
    },
    plan: {
      event: "work_order_requested",
      requestId: payload.id,
      worksiteId: order.worksiteId,
      actorUserId: viewer.userId,
      actorName: context.userName,
      equipment: `${vehicle.code} · ${vehicle.typeName}`,
      text: payload.text,
      workOrder: { id: order.id, folio: order.folio },
    },
  }
}

export async function createWorkOrderRequest(payload: SyncWorkOrderRequest, context: SyncContext): Promise<MechanicRequestOutcome> {
  const { viewer } = context
  if (!viewer.permissions.includes(OT_PERMISSIONS.execute)) {
    return refuse(403, "Tu cuenta no puede pedir órdenes de trabajo desde la app. Habla con tu jefatura.")
  }

  // Reenvío habitual (se perdió la respuesta): se contesta sin abrir transacción ni bloquear nada.
  const already = await findAppliedRequest(db, payload.id)
  if (already) return appliedOutcome(payload, already, viewer.userId, await folioOf(db, already.workOrderId))

  let created: Created
  try {
    created = await db.transaction((tx) => createInTransaction(tx, payload, context))
  } catch (error) {
    if (error instanceof RequestRefusal) return refusalOutcome(error)
    // Carrera por la PK (o por el índice único de `client_request_id`): otro envío del mismo pedido confirmó primero.
    if (isUniqueViolation(error)) {
      const winner = await findAppliedRequest(db, payload.id)
      if (winner) return appliedOutcome(payload, winner, viewer.userId, await folioOf(db, winner.workOrderId))
    }
    throw error
  }
  if (created.plan) dispatchRequestNotifications([created.plan])
  return created.outcome
}
