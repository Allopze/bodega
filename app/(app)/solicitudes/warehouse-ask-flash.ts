import type { WarehouseDeliveryRequestOutcome } from "@/lib/services/stock-delivery-request-notify"

/**
 * El aviso que ve quien pidió «Pedir entrega a bodega» desde el aviso de stock del formulario (F110).
 *
 * La acción crea la solicitud y redirige a su ficha: sin esta marca en la URL llegaba sin ninguna confirmación de lo que acababa de
 * pedir. La marca la decide el RESULTADO del aviso a bodega (no sólo que la persona lo pidiera), para no decir «se pidió» cuando no
 * había stock que entregar o nadie en la faena a quien avisar. El texto es el mismo en el servidor y en el cliente.
 */
export const WAREHOUSE_ASK_PARAM = "bodega"

export const WAREHOUSE_ASK_FLASH = {
  pedida: { tone: "success", message: "Se pidió a bodega que entregue lo que ya hay" },
  sin_stock: {
    tone: "warning",
    message: "La solicitud quedó creada, pero la bodega ya no tiene lo suficiente para entregarla completa. Sigue su curso de compra.",
  },
  sin_receptores: {
    tone: "warning",
    message: "La solicitud quedó creada, pero en la bodega de esta faena no hay a quién avisar. Avísale por fuera a quien entrega.",
  },
  fallo: {
    tone: "warning",
    message: "La solicitud quedó creada, pero no se pudo avisar a bodega. Avísale por fuera a quien entrega.",
  },
} as const

export type WarehouseAskFlash = keyof typeof WAREHOUSE_ASK_FLASH

/** Qué le dice la ficha a quien acaba de pedirlo, según lo que pasó con el aviso. */
export function warehouseAskFlashFor(outcome: WarehouseDeliveryRequestOutcome | undefined): WarehouseAskFlash {
  switch (outcome?.kind) {
    case "notified":
    case "already_asked":
      return "pedida"
    case "nothing_to_deliver":
      return "sin_stock"
    case "no_recipients":
      return "sin_receptores"
    default:
      return "fallo"
  }
}

/** La marca de la URL, sólo si es una de las conocidas: el valor llega del cliente. */
export function parseWarehouseAskFlash(value: string | string[] | undefined): WarehouseAskFlash | null {
  const raw = Array.isArray(value) ? value[0] : value
  return raw && Object.hasOwn(WAREHOUSE_ASK_FLASH, raw) ? (raw as WarehouseAskFlash) : null
}
