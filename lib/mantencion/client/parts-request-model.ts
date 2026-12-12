import type { MantCatalog, PartsNoteDestination, SyncPartsNote } from "../contracts"

/**
 * El pedido de repuestos del teléfono y cómo se arma el envío que se encola. Con destino «faena» (desde una OT, ADR 0001
 * D35) o «taller» (2026-12-11: insumos del taller desde el inicio, sin OT, a una faena de su alcance). El servidor vuelve
 * a validar todo.
 */

/** Faenas a las que puede pedir insumos de taller: las del catálogo (ya recortadas a su alcance). */
export function requestWorksites(catalog: MantCatalog | null | undefined): Array<{ id: string; name: string }> {
  return catalog?.worksites ?? []
}

/** ¿Se ofrece «Pedir insumos para el taller»? La plataforma lo dice (`mant:np:create`); un catálogo antiguo no lo dice y se oculta. */
export function canRequestWorkshopSupplies(catalog: MantCatalog | null | undefined): boolean {
  return catalog?.user.canRequestParts === true && requestWorksites(catalog).length > 0
}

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
  /** Sin él: `faena` con OT, `taller` sin OT. */
  destination?: PartsNoteDestination
  /** «El equipo está detenido esperando esto» (con OT). */
  equipmentStopped: boolean
  /** Urgencia fijada por quien pide (sin OT). Con OT no viaja: manda `equipmentStopped`, como siempre. */
  urgent?: boolean
  notes: string
  lines: PartsNoteLineInput[]
}

/**
 * El pedido tal como se valida con `partsNoteSchema` y se encola. Con OT es el de siempre (sin `worksiteId` ni `urgent`) más
 * su destino; sin OT (taller) lleva la faena y la urgencia, y cada línea su cargo sólo si lo eligió. Una línea con repuesto del
 * catálogo lleva su `productId` y su unidad; la de texto libre, `productId: null` y «unidad» (el servidor valida el id).
 */
export function partsNoteInput(input: PartsNoteInput): Record<string, unknown> {
  const free = !input.workOrderId
  return {
    id: input.id,
    destination: input.destination ?? (free ? "taller" : "faena"),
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
