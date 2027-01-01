import type { FichaFuelSummary } from "@/lib/services/vehicle-ficha-summary"
import { formatQty } from "@/lib/utils"

/** Lo pendiente del vehículo con la definición del Panel operacional: cargas y pedidos por decidir; los casos, aparte. */
export function fuelPendingText(pending: FichaFuelSummary["pending"]): string {
  const toDecide = pending.carga + pending.pedido
  const parts = [
    toDecide > 0 ? `${formatQty(toDecide)} por decidir` : null,
    pending.caso > 0 ? `${formatQty(pending.caso)} ${pending.caso === 1 ? "caso" : "casos"} en seguimiento` : null,
  ].filter(Boolean)
  return parts.length > 0 ? parts.join(" · ") : "nada pendiente"
}
