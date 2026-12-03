import type { EquipmentHistoryEntry } from "@/lib/services/mantencion/equipment-history"
import type { EquipmentInsurance } from "@/lib/services/mantencion/equipment-life"
import type { EquipmentParts } from "@/lib/services/mantencion/equipment-parts"
import type { EquipmentTelematics } from "@/lib/services/mantencion/equipment-telematics"
import type { VehiclePurchaseRecord } from "@/lib/services/vehicle-purchase-history"
import type { MantGpsReadingSource } from "@/lib/mantencion/gps-estimate"
import type { MantEquipmentFeature } from "@/lib/mantencion/features"
import type { MantEquipmentState, MantEquipmentStatus, MantPreventiveSummary, MantUnit } from "@/lib/mantencion/types"
import type { EquipmentLifeData } from "./equipment-life-section"
import type { EquipmentFormCatalogs } from "./equipment-form-types"
import type { EquipmentPlanFormValues } from "./equipment-plan-form"
import type { PriorPreventiveValues } from "./equipment-prior-preventive-fields"

/** Lo que la ficha en modo lectura muestra del equipo, ya resuelto en el servidor. */
export interface EquipmentDetailData {
  vehicleId: string
  code: string
  plate: string
  noPlate: boolean
  typeName: string
  unit: MantUnit
  brandName: string
  model: string | null
  year: number | null
  worksiteName: string
  schedule: { id: string; name: string } | null
  retired: boolean
  retiredReason: string | null
  initialReading: { value: number; date: string } | null
  status: {
    state: MantEquipmentState
    currentReading: { value: number; date: string } | null
    nextReading: number | null
    remaining: number | null
    nextIntervalValue: number | null
    lastPreventive: MantPreventiveSummary | null
    /** La cadena de hitos no está resuelta (UI-PAN-6): la próxima sale de la regla anterior y la tarjeta lo dice. */
    milestoneUnresolved?: boolean
  }
  /** Correctiva abierta con el equipo en taller: ingreso, días detenido y fecha de la última novedad (`YYYY-MM-DD`). */
  workshop: { entryDate: string | null; daysStopped: number | null; stale: boolean; lastActivityDate: string } | null
  /** Estimación GPS, separada del estado oficial; `null` si no hay lectura más nueva. */
  gpsStatus: MantEquipmentStatus | null
  gpsReadingAt: string | null
  /** Fuente de la estimación (GPS o horómetro de Cat vía VisionLink); ausente = GPS. */
  gpsReadingSource?: MantGpsReadingSource | null
  /**
   * La preventiva anterior a la plataforma que jefatura declaró, guardada en el plan del equipo, aunque
   * ya mande una firmada más nueva. `null` = ninguna declarada. Nunca se muestra como un registro firmado.
   */
  priorPreventive?: PriorPreventiveView | null
  recordCount: number
  /** Hoja de vida: historial completo de mantenciones dentro del alcance de lectura. */
  life: EquipmentLifeData
  insurance: EquipmentInsurance
  /** `flota:view`: habilita el enlace a la ficha de flota y a los documentos de seguro. */
  canViewFleet: boolean
  history: EquipmentHistoryEntry[]
  /** Repuestos y servicios comprados para el equipo. `null` = sin capacidad de verlos: la tarjeta no se dibuja. */
  purchases: VehiclePurchaseRecord[] | null
  /** Características guardadas del equipo (matrices de pautas, 2026-12). Ausente = ninguna. */
  features?: MantEquipmentFeature[]
  /**
   * Qué puede hacer quien mira con ellos: abrir la solicitud, abrir la OC, abrir la ficha del repuesto
   * de catálogo (`repuestos:catalog`) y pedir repuestos (`null` = no puede).
   */
  purchaseLinks: { canOpenRequests: boolean; canOpenOrders: boolean; canOpenSpareParts: boolean; newRequestHref: string | null }
  /** Notas de pedido y repuestos usados en sus mantenciones. Ausente o `null`: la tarjeta no se dibuja. */
  parts?: EquipmentPartsData | null
  /**
   * Fallas y estado del equipo que informa Cat (VisionLink). Ausente o `null` (el equipo no es Cat, no tiene serie o la
   * lectura falló): la tarjeta no se dibuja.
   */
  telematics?: EquipmentTelematics | null
}

/**
 * Notas de pedido y repuestos usados del equipo (`loadEquipmentParts`), con lo que quien mira puede abrir. Cada lista en
 * `null` = sin permiso para verla: su sección no se dibuja.
 */
export interface EquipmentPartsData extends EquipmentParts {
  /** Abrir el detalle de la nota (`mant:np:view_worksite` o `mant:np:manage`: lo que exige esa pantalla). */
  canOpenNotes: boolean
  /** Abrir la orden de trabajo de la nota. */
  canOpenWorkOrders: boolean
}

/** La preventiva declarada, con quién la declaró (nombre del usuario) y por qué vía. */
export interface PriorPreventiveView {
  date: string
  reading: number
  intervalValue: number
  /** Hito que cubrió (UI-PAN-6); `null` = por confirmar. */
  milestone: number | null
  /** Número de orden de trabajo o de factura. */
  evidence: string
  declaredByName: string | null
  source: string | null
}

/**
 * Lo que hace falta para «Editar plan de mantención» (pauta, lectura inicial y baja): sólo se carga si la
 * persona puede administrar equipos. La identidad se edita en «Editar vehículo» (paso 4b).
 */
export interface EquipmentEditData {
  schedules: EquipmentFormCatalogs["schedules"]
  initial: EquipmentPlanFormValues
  /** Intervalos de cada pauta (por id), para elegir el servicio de la preventiva declarada. */
  scheduleIntervals?: Record<string, number[]>
  /** Cuáles de esas pautas son cíclicas (por id): decide qué servicio le toca a cada hito (UI-PAN-6). */
  scheduleCyclic?: Record<string, boolean>
  /** `profileUpdatedAt` al abrir la ficha: viaja al servidor para no pisar una edición concurrente. */
  expectedUpdatedAt?: string
  /** Características guardadas del equipo: la sección «Características» del formulario las marca. */
  features?: MantEquipmentFeature[]
  /** Características que usa cada pauta publicada (por id): la sección sólo muestra las de la pauta elegida. */
  scheduleFeatures?: Record<string, MantEquipmentFeature[]>
  /** La preventiva declarada guardada, ya como texto de formulario; vacía si no hay. */
  priorPreventive?: PriorPreventiveValues
}
