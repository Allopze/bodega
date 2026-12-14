import type { CatalogMechanicRequest } from "../../contracts"
import { newRequestItem } from "../queue"
import type { QueueRequestItem } from "../types"
import { UUID } from "./fixtures"

/** Un pedido de OT («Avisar a mi jefatura») listo para la cola: el id de la cola es el del pedido; `n` ordena por hora de creación. */
export function requestItem(n: number, overrides: { vehicleId?: string; text?: string; authorUserId?: string; createdAt?: string; equipmentCode?: string; equipmentPlate?: string } = {}): QueueRequestItem {
  const createdAt = overrides.createdAt ?? `2026-10-28T15:0${n}:00.000Z`
  const text = overrides.text ?? "Se cortó una manguera del turbo"
  return newRequestItem({
    authorUserId: overrides.authorUserId ?? "u-1",
    payload: { kind: "work_order", id: UUID(1000 + n), deviceId: UUID(900), appVersion: "test", createdAt, vehicleId: overrides.vehicleId ?? "veh-1", text },
    summary: { equipmentCode: overrides.equipmentCode ?? "KA-140", equipmentPlate: overrides.equipmentPlate ?? "SGCP-84", text },
  }, createdAt)
}

/** Un pedido de OT como lo baja el catálogo (`ownRequests`): su OT sigue «por asignar». */
export function ownRequest(overrides: Partial<CatalogMechanicRequest> = {}): CatalogMechanicRequest {
  return {
    id: UUID(1001), kind: "work_order", createdAt: "2026-10-28T15:01:00.000Z", text: "Se cortó una manguera del turbo",
    workOrderId: "ot-req-1", workOrderFolio: "OT-BIO-0010", vehicleId: "veh-1", equipmentCode: "KA-140", equipmentPlate: "SGCP-84",
    ...overrides,
  }
}
