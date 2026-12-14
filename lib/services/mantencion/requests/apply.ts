import type { SyncMechanicRequest } from "@/lib/mantencion/contracts"
import type { SyncContext } from "../sync-auth"
import type { MechanicRequestOutcome } from "./common"
import { createCorrectionRequest } from "./correction"
import { createWorkOrderRequest } from "./work-order"

/**
 * `POST /api/mantencion/sync/solicitudes`: un pedido del mecánico a su jefatura, idempotente por `id`. Despacha según su clase;
 * cada una valida permiso y alcance en el servidor y deja su rastro: pedir una OT («Avisar a mi jefatura») o pedir corregir lo que ya
 * envió («Pedir corrección»).
 */
export function applyMechanicRequest(payload: SyncMechanicRequest, context: SyncContext): Promise<MechanicRequestOutcome> {
  return payload.kind === "work_order" ? createWorkOrderRequest(payload, context) : createCorrectionRequest(payload, context)
}

export type { MechanicRequestOutcome } from "./common"
