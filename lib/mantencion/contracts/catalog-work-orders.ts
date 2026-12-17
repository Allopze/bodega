import type { MantUnit } from "../types"
import type { OtItemDone, OtItemKind, OtItemOrigin, OtStatus } from "../work-order-states"
import type { CatalogPartsAvailable, CatalogPartsNote } from "./catalog-parts"
import type { WorkOrderEntryPayload } from "./work-order-sync"

// ── Catálogo: órdenes de trabajo ─────────────────────────────────────────────

export interface CatalogWorkOrderItem {
  id: string
  kind: OtItemKind
  origin: OtItemOrigin
  description: string
  done: OtItemDone | null
  note: string | null
}

export interface CatalogWorkOrder {
  id: string
  folio: string
  status: OtStatus
  vehicleId: string
  /** Resumen del equipo: la OT puede ser de un equipo que sólo está en el catálogo liviano. */
  equipmentCode: string
  equipmentPlate: string
  equipmentType: string
  unit: MantUnit
  /** Faena de imputación de la OT (horas, cargos). No cambia con un traslado del equipo. */
  worksiteId: string
  worksiteName: string
  /** Faena ACTUAL del equipo (`fuel_vehicles.worksite_id`): la que dice la app. Opcional: catálogos guardados antes no la traen. */
  currentWorksiteName?: string | null
  /** El equipo está hoy en una faena que no es del mecánico (sólo un aviso; puede trabajarla igual). Mide la faena ACTUAL (UI-APP-12). */
  outOfWorksite: boolean
  /**
   * Faena donde se ejecuta la OT si no es la de imputación (un taller de otra faena); null = la de imputación. El ingreso la usa
   * para preseleccionar el taller propio y avisar si el elegido es de otra faena (2026-12-17). Opcionales: formato < 18 no los trae.
   */
  executionWorksiteId?: string | null
  executionWorksiteName?: string | null
  repair: boolean
  maintenance: boolean
  requestDate: string
  requesterName: string
  repairDescription: string | null
  /** Tipo de acción (`preventiva`, `correctiva`, `predictiva`); nulo = no informado. Opcional: catálogos anteriores no lo traen. */
  actionType?: string | null
  /** Versión de las reglas de cierre con que nació la OT (1: una correctiva exige falla, diagnóstico y trabajo). Opcional. */
  closureRulesVersion?: number | null
  /** Diagnóstico y trabajo realizado ya guardados (de una salida anterior o de la jefatura). Opcionales, como `actionType`. */
  diagnosis?: string | null
  workPerformed?: string | null
  observations: string | null
  assignedToUserId: string | null
  assignedToName: string | null
  entry: (Omit<WorkOrderEntryPayload, "workshopId" | "operatorDriverId"> & { workshopName: string | null }) | null
  exitAt: string | null
  items: CatalogWorkOrderItem[]
  /** Último rechazo en recepción, para mostrar «Devuelta: <motivo>». */
  lastRejection: { count: number; reason: string; at: string } | null
  /** Notas de pedido de esta OT (ADR mantención 0001). Opcional: catálogos de formato < 6 no lo traen. */
  partsNotes?: CatalogPartsNote[]
  /** Repuestos reservados para esta OT y sin usar. Opcional, como `partsNotes`. */
  partsAvailable?: CatalogPartsAvailable[]
  /** Registros firmados enlazados (correctivas o preventivas) desde el último rechazo. */
  linkedRecords: Array<{ id: string; folio: string | null; kind: "P" | "C"; signedAt: string }>
}
