import type { MantEquipmentFeature, MantFeaturesAlert } from "@/lib/mantencion/features"
import type { MilestoneReviewCode } from "@/lib/mantencion/milestones"
import type { PreventiveRef } from "@/lib/mantencion/status"
import type { MantExecutorKind, MantItemValue, MantPhotoKind } from "@/lib/mantencion/types"
import type { SyncWarning } from "@/lib/mantencion/contracts"
import type { MantViewer } from "./access"
import type { VehicleContext } from "./records-create-context"

/**
 * Tipos compartidos de la creación de un registro (validación e inserción).
 */

/**
 * Un RECHAZO definitivo del envío. 422 = el registro no cumple una regla
 * (queda «Rechazado» en el teléfono con el motivo, nunca se pierde); 409 = faltan
 * fotos (la app las vuelve a subir) o el identificador pertenece a otra persona.
 */
export interface RecordFailure {
  ok: false
  status: 409 | 422
  code: "rejected" | "invalid" | "missing_photos"
  message: string
  field?: string
}

export const reject = (message: string, field?: string): RecordFailure => ({ ok: false, status: 422, code: "rejected", message, field })
export const invalid = (message: string, field?: string): RecordFailure => ({ ok: false, status: 422, code: "invalid", message, field })

export type Validated<T> = { ok: true; value: T } | RecordFailure

export interface Author {
  userId: string
  name: string
  viewer: MantViewer
}

export interface PlanItem {
  itemKey: string
  groupName: string
  itemName: string
  /** Detalle del punto con que se firma (2026-12); `null` = sin detalle. */
  itemDetail: string | null
  sortOrder: number
  value: MantItemValue
  reason: string | null
  manufacturerWarning: boolean
}

/** El hito que se guarda con la preventiva (`mant_record_milestones`). */
export interface MilestonePlan {
  basis: "pendiente" | "salto" | "ancla" | "repetida" | "por_confirmar"
  covered: number | null
  due: number | null
  reviewCode: MilestoneReviewCode | null
  /** Motivo del salto (≥ 10 caracteres). */
  reason: string | null
  decidedBy: string | null
}

export interface PreventivePlan {
  scheduleId: string
  scheduleVersion: number
  scheduleName: string
  intervalValue: number
  suggestedIntervalValue: number
  manualScheduleReason: string | null
  notes: string
  items: PlanItem[]
  duplicateOf: PreventiveRef | null
  milestone: MilestonePlan
  /** Características con que se armó el checklist (2026-12): se guardan tal cual en el registro. */
  checklistFeatures: MantEquipmentFeature[]
  /** Aviso de características que ve jefatura (`features_outdated` o `features_missing`); null = ninguno. */
  featuresAlert: MantFeaturesAlert | null
}

export interface CorrectiveJobPlan {
  workTypeId: string
  /** Snapshot del nombre del tipo. */
  workTypeName: string
  hours: number
  noParts: boolean
  parts: Array<{ quantity: number; description: string }>
}

export interface CorrectivePlan {
  /** Nombres (snapshot), no ids: un catálogo editado después no cambia el documento firmado. */
  workTypes: string[]
  oils: string[]
  /** Un evento por componente (`mant_record_oil_changes`): litros nulos si el teléfono no los mandó (versión anterior). */
  oilChanges: Array<{ oilId: string; component: string; liters: number | null }>
  description: string
  /** Verdadero sólo si ningún trabajo usó repuestos. */
  noParts: boolean
  /** Total: suma de las horas de los trabajos. */
  hours: number
  jobs: CorrectiveJobPlan[]
  inWorkshop: boolean
  entryDate: string | null
  workshopReason: string | null
  workOrder: string | null
  drivers: Array<{ id: string; name: string }>
}

/** Todo lo que `createRecord` inserta, ya validado y con los snapshots resueltos. */
export interface RecordPlan {
  vehicle: VehicleContext
  outOfWorksite: boolean
  readingJumpAlert: boolean
  executor: { kind: MantExecutorKind; userId: string | null; workshopId: string | null; name: string }
  preventive: PreventivePlan | null
  corrective: CorrectivePlan | null
  /** Fotos en el orden del envío. */
  photos: Array<{ id: string; kind: MantPhotoKind }>
  warnings: SyncWarning[]
}
