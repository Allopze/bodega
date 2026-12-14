import type { PartsNoteLineStage, PartsNoteStatus } from "./parts-notes"

export interface CatalogPartsNoteLine {
  id: string
  description: string
  quantity: number
  unit: string
  partNumber: string | null
  stage: PartsNoteLineStage
  /** Lo que llegó a la faena (o se apartó del stock) para esta línea. */
  arrived: number
  /** Lo ya usado de ese repuesto en la OT, hasta `arrived` («Usado 1 de 2»). */
  used: number
  rejectionReason: string | null
}

export interface CatalogPartsNote {
  id: string
  code: string
  status: PartsNoteStatus
  equipmentStopped: boolean
  createdAt: string
  lines: CatalogPartsNoteLine[]
  /** Desde cuándo está en este estado (el último evento de su historial): «En compra desde hace 3 días». Opcional: un catálogo guardado antes no lo trae. */
  statusSince?: string
  /** Fecha `YYYY-MM-DD` de la OC viva más próxima que compra lo que falta por llegar; `null` si no hay OC con fecha. */
  estimatedDelivery?: string | null
  // Lo que sigue lo trae el catálogo de las notas propias (`ownPartsNotes`, ADR 0001 2026-11-27); en las de una OT no viene.
  // Todo opcional: un catálogo guardado antes no lo trae y la app lo lee como «sin dato».
  /** Id con el que el teléfono la envió (`SyncPartsNote.id`): permite no listar dos veces la que ya está en el servidor. */
  clientOpId?: string | null
  urgent?: boolean
  /** Observación de quien la pidió. */
  notes?: string | null
  /** Motivo de «En espera» o de «Anulada». Una nota rechazada lleva el motivo en sus líneas. */
  statusReason?: string | null
  worksiteId?: string
  worksiteName?: string | null
  /** Con OT: la OT y su equipo. Sin OT, `null`. */
  workOrderId?: string | null
  workOrderFolio?: string | null
  equipmentCode?: string | null
  equipmentPlate?: string | null
  updatedAt?: string
}

/** Centro de costo de una faena del mecánico, para el cargo de una línea sin OT («Taller»…). */
export interface CatalogCostCenter {
  id: string
  name: string
  worksiteId: string
}

/**
 * Repuesto activo del catálogo para el buscador de «Pedir repuestos» (ADR mantención 0001, R15). Sólo identidad: sin
 * precios ni proveedores. Compacto a propósito (viaja entero en cada descarga del catálogo, y queda en el teléfono).
 */
export interface CatalogSparePart {
  id: string
  name: string
  sku: string
  /** N° de parte del fabricante; `null` si el repuesto no lo tiene. */
  partNumber: string | null
  /** Código de la unidad del catálogo de unidades (`unidad`, `litro`…). */
  unit: string
}

/** Repuesto reservado para la OT y todavía sin usar: el chip «Disponibles para esta OT». */
export interface CatalogPartsAvailable {
  allocationId: string
  productId: string
  name: string
  partNumber: string | null
  unit: string
  /** La unidad va entera (`requiresWholeQuantity`): el stepper avanza de a 1. */
  wholeOnly: boolean
  worksiteId: string
  worksiteName: string
  remaining: number
}
