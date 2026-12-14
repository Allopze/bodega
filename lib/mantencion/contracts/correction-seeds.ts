import type { MantEquipmentFeature } from "../features"
import type { MantItemValue, MantRecordKind } from "../types"

// ── Catálogo: registro de corrección precargado (MEC-COR-3, A5, decisión D28) ─────────────────────────────────────

/**
 * Los datos de un registro que la jefatura anuló, para que el mecánico lo vuelva a hacer cambiando sólo lo que estaba mal
 * (`MantCatalog.correctionSeeds`). Un registro firmado no se edita (regla 13): corregirlo es anularlo y firmar uno nuevo, y hasta
 * ahora el nuevo partía de cero, con el checklist de 40 ítems o los trabajos y repuestos escritos de nuevo en una pantalla de teléfono.
 *
 * NO lleva fotos (D28): cada foto lleva el sello del equipo, la fecha y la hora en que se sacó, y reusarla daría por hecho un trabajo
 * que se fotografió antes del error. Tampoco la firma, el dispositivo, el folio ni la hora de recepción: el registro nuevo es otro
 * documento. Sólo lo que el mecánico declaró, con la forma de `SyncRecord` donde coincide para que el borrador lo arme con la misma
 * lógica que «Corregir y reenviar» (`draftFromRejected`).
 *
 * Viajan los registros PROPIOS (firmados o ejecutados por quien descarga) anulados en los últimos `CORRECTION_SEEDS_DAYS` días y
 * que todavía no tienen su corrección: pasado el plazo, o corregido, deja de viajar.
 */
export const CORRECTION_SEEDS_DAYS = 14

export interface CorrectionSeedPart {
  quantity: number
  description: string
  /** `stock` salió de la bodega de la faena; `externo` lo trajo otro; sin `source` es texto libre. El servidor vuelve a validarlo al firmar. */
  source?: "stock" | "externo"
  productId?: string | null
  allocationId?: string | null
}

export interface CorrectionSeedJob {
  workTypeId: string
  hours: number
  noParts: boolean
  parts: CorrectionSeedPart[]
}

export type CorrectionSeedExecutor = { kind: "yo" } | { kind: "otro_mecanico"; userId: string } | { kind: "externo"; workshopId: string }

export interface CorrectionSeed {
  /** El registro anulado que se corrige: viaja como `correctsRecordId` del nuevo. */
  recordId: string
  folio: string | null
  kind: MantRecordKind
  vehicleId: string
  /** La OT a la que daba el trabajo: el registro nuevo nace imputado a ella. */
  workOrderId: string | null
  voidedAt: string
  voidReason: string
  reading: number
  workDate: string
  /** Preventiva: la pauta, el servicio y el resultado de cada ítem. `null` en una correctiva. */
  preventive: {
    scheduleId: string
    scheduleVersion: number
    intervalValue: number
    suggestedIntervalValue: number
    manualScheduleReason: string | null
    milestone: number | null
    dueMilestone: number | null
    /** Las características con que se armó el checklist; `null` si el registro no las guardó. */
    features: MantEquipmentFeature[] | null
    items: Array<{ itemKey: string; value: MantItemValue; reason: string | null }>
    notes: string
  } | null
  /** Correctiva: los trabajos con sus repuestos, el aceite, quién lo hizo y el detalle. `null` en una preventiva. */
  corrective: {
    jobs: CorrectionSeedJob[]
    /** Un evento por componente cambiado, con sus litros (`null`: un registro de antes de pedirlos). */
    oilChanges: Array<{ oilId: string; liters: number | null }>
    executor: CorrectionSeedExecutor
    description: string
    inWorkshop: boolean
    workshopEntryDate: string | null
    workshopReason: string | null
    workOrder: string | null
  } | null
}
