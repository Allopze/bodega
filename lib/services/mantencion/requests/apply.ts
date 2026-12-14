import type { SyncMechanicRequest } from "@/lib/mantencion/contracts"
import type { SyncContext } from "../sync-auth"
import type { MechanicRequestOutcome } from "./common"
import { createWorkOrderRequest } from "./work-order"

/**
 * `POST /api/mantencion/sync/solicitudes`: un pedido del mecánico a su jefatura, idempotente por `id`. Despacha según su
 * clase; cada una valida permiso y alcance en el servidor y deja su rastro. Hoy una clase: pedir una OT («Avisar a mi jefatura»).
 */
export function applyMechanicRequest(payload: SyncMechanicRequest, context: SyncContext): Promise<MechanicRequestOutcome> {
  return createWorkOrderRequest(payload, context)
}

export type { MechanicRequestOutcome } from "./common"
