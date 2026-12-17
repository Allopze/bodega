import type { MantEquipmentFeature } from "../features"
import type { MantEquipmentState, MantPreventiveSummary, MantRecordStatus, MantReview, MantScheduleSnapshot, MantUnit } from "../types"
import type { CatalogCostCenter, CatalogPartsNote, CatalogSparePart } from "./catalog-parts"
import type { CatalogWorkOrder } from "./catalog-work-orders"
import type { CorrectionSeed } from "./correction-seeds"
import type { CatalogMechanicRequest } from "./requests"

// ── Catálogo: GET /api/mantencion/sync/catalogo[?alcance=todos] (ETag) ──────

export interface CatalogEquipment {
  id: string
  code: string
  plate: string
  noPlate: boolean
  typeName: string
  unit: MantUnit
  brandId: string
  brandName: string
  model: string | null
  worksiteId: string
  worksiteName: string
  scheduleId: string | null
  /**
   * Pautas que el equipo puede usar (2026-12): la suya y las de su tipo que tienen otros equipos activos, de su unidad. Es la
   * misma regla que el servidor aplica al registrar y al terminar la OT. Opcional: un catálogo anterior al formato 12 no la trae
   * y la app sólo ofrece la pauta propia.
   */
  allowedScheduleIds?: string[]
  /**
   * Características del equipo (2026-12): deciden qué puntos de la pauta le tocan. Opcional: un catálogo anterior al formato 11
   * no lo trae y la app lo toma como `[]`.
   */
  features?: MantEquipmentFeature[]
  /** Lecturas vigentes recientes (hasta 12) + la inicial, para validar sin señal (regla 2). */
  readings: Array<{ value: number; date: string; source: string }>
  initialReading: { value: number; date: string } | null
  state: MantEquipmentState
  nextReading: number | null
  remaining: number | null
  nextIntervalValue: number | null
  lastPreventive: MantPreventiveSummary | null
  /**
   * Preventivas vigentes recientes (hasta 5), para el aviso de duplicado (regla 7). `milestone` es el
   * hito que cubrió (UI-PAN-6); ausente o `null` = sin hito (catálogo anterior o por confirmar).
   */
  recentPreventives: Array<{ id: string; folio: string | null; reading: number; date: string; intervalValue: number; milestone?: number | null }>
  /**
   * Cadena de hitos del equipo (UI-PAN-6): el mayor hito cubierto y si la cadena está sin resolver (su
   * preventiva más reciente está por confirmar: `nextReading` sale de la regla vieja). Opcional: un
   * catálogo guardado antes del formato 10 no lo trae y la app lo toma como «sin dato».
   */
  milestone?: { covered: number | null; unresolved: boolean }
  /**
   * Correctiva abierta con el equipo en taller (regla 11). `recordId` es el id de la OT
   * cuando el equipo lo detuvo una orden de trabajo; `workOrderId` viene fijo en ese caso
   * (el id para abrir la OT) y `null` cuando el taller es de una correctiva.
   */
  workshop: { recordId: string; workOrderId: string | null; folio: string | null; entryDate: string | null; lastActivityDate: string; stale: boolean; daysStopped: number | null } | null
}

export interface CatalogOwnRecord {
  id: string
  folio: string | null
  kind: "P" | "C"
  equipmentCode: string
  equipmentPlate: string
  workDate: string
  receivedAt: string
  status: MantRecordStatus
  review: MantReview
  intervalValue: number | null
  unit: MantUnit
  /** La OT a la que se imputó el registro, si la tiene: «Crear registro corregido» la lleva a la corrección (UI-APP-11). Opcional: los catálogos guardados antes no la traen. */
  workOrderId?: string | null
}

export interface CatalogObservation {
  id: string
  recordId: string
  folio: string | null
  equipmentCode: string
  text: string
  by: string
  createdAt: string
  response: string | null
}

export interface MantCatalog {
  /** Igual al ETag de la respuesta. */
  version: string
  generatedAt: string
  /** `canRequestParts`: puede pedir repuestos sin OT (`mant:np:create`); un catálogo antiguo no lo trae y la app lo da por falso. */
  /**
   * `canAdjustMilestone`: puede decidir un salto de hito (`mant:schedules:manage`, UI-PAN-6); un catálogo antiguo no lo trae y
   * la app lo da por falso. El control real es del servidor.
   */
  user: { id: string; name: string; worksiteIds: string[]; canRequestParts?: boolean; canAdjustMilestone?: boolean }
  worksites: Array<{ id: string; name: string }>
  /** `alcance=mias` (por defecto): equipos activos de sus faenas, completos. */
  equipment: CatalogEquipment[]
  schedules: MantScheduleSnapshot[]
  brands: Array<{ id: string; name: string }>
  /** Talleres EXTERNOS activos (la correctiva «hecha por un externo» y el ingreso externo). Nunca trae los propios. */
  workshops: Array<{ id: string; name: string }>
  /**
   * Talleres PROPIOS activos (2026-12-17), con su faena (null = taller suelto): el ingreso «Propio» de una OT. Opcional:
   * catálogos de formato < 18 no lo traen y la app ofrece sólo «Sin taller (en la faena)».
   */
  ownWorkshops?: Array<{ id: string; name: string; worksiteId: string | null; worksiteName: string | null }>
  drivers: Array<{ id: string; name: string }>
  workTypes: Array<{ id: string; name: string }>
  oils: Array<{ id: string; name: string }>
  /** Personas que pueden figurar como «otro mecánico» (tienen la app y comparten faena). */
  mechanics: Array<{ id: string; name: string }>
  myRecords: CatalogOwnRecord[]
  observations: CatalogObservation[]
  /**
   * OT asignadas a mí (abiertas y las cerradas de los últimos 7 días). Opcional:
   * un catálogo guardado antes de 2026-11 no lo trae y la app lo toma como `[]`.
   */
  workOrders?: CatalogWorkOrder[]
  /**
   * Mis notas de pedido, con y sin OT: las abiertas y las cerradas, rechazadas o anuladas de los últimos 30 días, SÓLO las que
   * pidió quien descarga (`requested_by_user_id`). Opcional: catálogos de formato < 7 no lo traen.
   */
  ownPartsNotes?: CatalogPartsNote[]
  /** Centros de costo activos de sus faenas. Opcional, como `ownPartsNotes`. */
  costCenters?: CatalogCostCenter[]
  /**
   * Repuestos activos del catálogo, para buscarlos al pedir (con o sin OT). Sólo con `mant:np:create`; opcional: catálogos
   * de formato < 8 no lo traen y la app ofrece sólo texto libre.
   */
  spareParts?: CatalogSparePart[]
  /**
   * Los repuestos que ya se compraron para cada equipo que tiene una OT en la que quien descarga puede pedir repuestos (asignada o en
   * taller): `vehicleId` → ids de `spareParts`, por nombre. Es lo que la app ofrece primero en «Pedir repuestos» («Para este
   * equipo»): la misma regla de «se compró para este equipo» del buscador de la web. Sólo con `mant:np:create` y sólo de esos equipos
   * (no viaja un mapa de toda la flota); opcional: catálogos de formato < 17 no lo traen y la lista parte vacía, como siempre.
   */
  equipmentSpareParts?: Record<string, string[]>
  /**
   * Mis pedidos a la jefatura que siguen abiertos: las OT que pedí y siguen «por asignar» («Esperando OT») y las correcciones que
   * pedí y nadie ha resuelto. Sólo con `mant:ot:execute`. Opcional: catálogos de formato < 13 no lo traen y la app lo lee como `[]`.
   */
  ownRequests?: CatalogMechanicRequest[]
  /**
   * Los datos de mis registros que la jefatura anuló en los últimos 14 días y todavía no tienen su corrección (MEC-COR-3, D28): el
   * registro nuevo parte precargado y sólo cambia lo que estaba mal. Sin fotos. Sólo con `mant:ot:execute`; opcional: catálogos de
   * formato < 15 no lo traen y la corrección parte como siempre, de cero.
   */
  correctionSeeds?: CorrectionSeed[]
}

/** `alcance=todos`: el resto de los equipos activos, en versión liviana (sin historial). */
export type CatalogOtherEquipment = Omit<CatalogEquipment, "recentPreventives" | "workshop"> & { recentPreventives: []; workshop: null }

export interface MantCatalogOthers {
  version: string
  equipment: CatalogOtherEquipment[]
}
