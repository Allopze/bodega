import { eq } from "drizzle-orm"
import type { Tx } from "@/db"
import { mantMechanicRequests } from "@/db/schema"
import type { SyncMechanicRequest, SyncMechanicRequestResponse } from "@/lib/mantencion/contracts"

/**
 * Lo común de los pedidos del mecánico (`mant_mechanic_requests`): el resultado que se devuelve al teléfono, el rechazo con
 * motivo y el reenvío idempotente. La PK de la tabla es el id que genera el teléfono: el mismo pedido enviado tres veces deja
 * UNA fila, y quien lo reenvía recibe siempre la misma respuesta. Un id que ya usó otra persona, o que se usó para otra
 * cosa, es un 409 y el pedido NO se da por aplicado (contestar 200 lo borraría de la cola del teléfono sin haberse guardado).
 */

export interface MechanicRequestOutcome {
  status: 200 | 403 | 409 | 422
  body: SyncMechanicRequestResponse
}

export const refuse = (status: 403 | 409 | 422, message: string, field?: string): MechanicRequestOutcome => ({
  status,
  body: { ok: false, code: status === 422 ? "invalid" : "rejected", message, ...(field ? { field } : {}) },
})

/** Un rechazo que sale de dentro de la transacción: la revierte y el llamador la traduce a su respuesta. */
export class RequestRefusal extends Error {
  constructor(readonly status: 403 | 409 | 422, message: string, readonly field?: string) {
    super(message)
    this.name = "RequestRefusal"
  }
}

export const refusalOutcome = (refusal: RequestRefusal): MechanicRequestOutcome => refuse(refusal.status, refusal.message, refusal.field)

export const toIso = (value: string) => new Date(value).toISOString()

export interface AppliedRequest {
  id: string
  kind: string
  requestedByUserId: string
  workOrderId: string | null
  vehicleId: string | null
  targetType: string | null
  targetId: string | null
  createdAt: string
}

/** La fila que ya usó este id (de cualquier persona y de cualquier clase: la PK es global). */
export async function findAppliedRequest(client: Pick<Tx, "select">, requestId: string): Promise<AppliedRequest | null> {
  const [row] = await client
    .select({
      id: mantMechanicRequests.id,
      kind: mantMechanicRequests.kind,
      requestedByUserId: mantMechanicRequests.requestedByUserId,
      workOrderId: mantMechanicRequests.workOrderId,
      vehicleId: mantMechanicRequests.vehicleId,
      targetType: mantMechanicRequests.targetType,
      targetId: mantMechanicRequests.targetId,
      createdAt: mantMechanicRequests.createdAt,
    })
    .from(mantMechanicRequests)
    .where(eq(mantMechanicRequests.id, requestId))
    .limit(1)
  return row ?? null
}

/** Mismo id: ¿es la misma persona pidiendo lo mismo? Si sí, es un reenvío; si no, un choque que no se da por aplicado. */
export function appliedConflict(applied: AppliedRequest, payload: SyncMechanicRequest, userId: string): string | null {
  if (applied.requestedByUserId !== userId) return "Ese identificador de solicitud ya pertenece a otra persona."
  const same = payload.kind === "work_order"
    ? applied.kind === "work_order" && applied.vehicleId === payload.vehicleId
    : applied.kind === "correction" && applied.targetType === payload.target.type && applied.targetId === payload.target.id
  return same ? null : "Ese identificador ya se usó en otro pedido."
}
