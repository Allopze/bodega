import type { SyncPartsNote } from "../contracts"

/**
 * El pedido de repuestos del teléfono y cómo se arma el envío que se encola. Desde 2026-12-02 (ADR 0001, D35) todo pedido
 * nace de una OT: la app ya no ofrece «Pedir repuestos» sin OT, así que aquí quedan sólo las piezas que siguen usándose
 * (el cargo de una línea de un pedido que ya existía, y el armado del payload). El servidor vuelve a validar todo.
 */

/**
 * Valor de la lista «Cargo» de una línea: `""` (sin cargo), `v:<equipo>` o `c:<centro de costo>`. Un solo campo porque
 * el servidor no admite los dos a la vez (CHECK de la línea).
 */
export const NO_CHARGE = ""
export const chargeOfVehicle = (id: string): string => `v:${id}`
export const chargeOfCostCenter = (id: string): string => `c:${id}`

/** El cargo de la línea como lo espera el servidor: sólo las claves que tienen valor (un pedido sin cargo queda como siempre). */
export function chargeFields(value: string): { chargeVehicleId?: string; chargeCostCenterId?: string } {
  if (value.startsWith("v:")) return { chargeVehicleId: value.slice(2) }
  if (value.startsWith("c:")) return { chargeCostCenterId: value.slice(2) }
  return {}
}

export interface PartsNoteLineInput {
  description: string
  quantity: number
  partNumber: string
  /** Repuesto del catálogo elegido en el buscador; sin él (texto libre) la línea viaja con `productId: null`. */
  productId?: string | null
  /** Unidad del repuesto elegido (código del catálogo de unidades); sin repuesto, «unidad». */
  unit?: string
  /** `""`, `v:<id>` o `c:<id>`: ver `chargeFields`. Opcional: sin él, la línea no lleva cargo. */
  charge?: string
}

export interface PartsNoteInput {
  /** Clave de idempotencia: se genera una vez al enviar y viaja igual en cada reintento. */
  id: string
  deviceId: string
  appVersion: string
  createdAt: string
  /** Con OT: la OT (la faena y el equipo salen de ella). Sin OT: la faena (sólo para los pedidos de antes). */
  workOrderId?: string | null
  worksiteId?: string | null
  /** «El equipo está detenido esperando esto» (con OT). */
  equipmentStopped: boolean
  /** Urgencia fijada por quien pide (sin OT). Con OT no viaja: manda `equipmentStopped`, como siempre. */
  urgent?: boolean
  notes: string
  lines: PartsNoteLineInput[]
}

/**
 * El pedido tal como se valida con `partsNoteSchema` y se encola. Con OT es EXACTAMENTE el de siempre (sin `worksiteId`
 * ni `urgent`); sin OT lleva la faena y la urgencia, y cada línea su cargo sólo si lo eligió. Una línea con repuesto del
 * catálogo lleva su `productId` y su unidad; la de texto libre, `productId: null` y «unidad» (el servidor valida el id).
 */
export function partsNoteInput(input: PartsNoteInput): Record<string, unknown> {
  const free = !input.workOrderId
  return {
    id: input.id,
    ...(free ? { worksiteId: input.worksiteId ?? null } : { workOrderId: input.workOrderId }),
    deviceId: input.deviceId,
    appVersion: input.appVersion.slice(0, 40),
    createdAt: input.createdAt,
    equipmentStopped: input.equipmentStopped,
    ...(free ? { urgent: input.urgent ?? false } : {}),
    notes: input.notes.trim() || null,
    lines: input.lines.map((line): SyncPartsNote["lines"][number] => ({
      description: line.description,
      quantity: line.quantity,
      unitOfMeasure: line.productId ? line.unit?.trim() || "unidad" : "unidad",
      partNumber: line.partNumber.trim() || null,
      productId: line.productId ?? null,
      ...chargeFields(line.charge ?? NO_CHARGE),
    })),
  }
}
