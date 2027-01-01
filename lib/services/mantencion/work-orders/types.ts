import type { ActionType, ActionTypeOrUnknown, Specialty } from "@/lib/mantencion/action-type"
import type { EquipmentSystem } from "@/lib/mantencion/equipment-systems"
import type { PendingNoteLine } from "@/lib/mantencion/parts-notes-closure"
import type { PartsWait } from "@/lib/mantencion/parts-wait"
import type { MantUnit } from "@/lib/mantencion/types"
import type { OwnWorkshopOption } from "@/lib/mantencion/workshops"
import type {
  OtEventType,
  OtItemDone,
  OtItemKind,
  OtItemOrigin,
  OtStatus,
  OtTransition,
  OtWorkshopKind,
} from "@/lib/mantencion/work-order-states"

/**
 * Contrato compartido de los servicios de OT (fase 0, 2026-11-02). Lo
 * implementa `lib/services/mantencion/work-orders/*` (L1) y lo consumen la
 * jefatura (L3), las inspecciones (L5) y las métricas (L4). No cambiar sin
 * coordinar.
 */

/** Quién actúa: el mismo `MantViewer` del módulo más su nombre para los snapshots. */
export interface WorkOrderActor {
  userId: string
  name: string
  permissions: readonly string[]
  worksiteIds: readonly string[]
  isGlobal: boolean
  /** Sólo operaciones del teléfono. */
  deviceId?: string | null
}

/** Resultado uniforme de las acciones (patrón `MantActionResult`). */
export type WorkOrderResult<T = { id: string; version: number; status: OtStatus }> =
  | { ok: true; value: T }
  | { ok: false; message: string; field?: string; code?: "not_found" | "forbidden" | "conflict" | "invalid" }

export interface WorkOrderListRow {
  id: string
  folio: string
  status: OtStatus
  vehicleId: string
  equipmentCode: string
  equipmentPlate: string
  equipmentType: string
  /** Faena de IMPUTACIÓN de la OT: no cambia con un traslado (horas, Panel y métricas la usan). */
  worksiteId: string
  worksiteName: string
  /**
   * Faena ACTUAL del equipo (`fuel_vehicles.worksite_id`). Tras un traslado difiere de `worksiteId`: la OT
   * sigue al equipo, y la recepción y la conformidad las da esta faena.
   */
  equipmentWorksiteId: string
  equipmentWorksiteName: string
  repair: boolean
  maintenance: boolean
  /** Tipo de acción declarado; null = no declarado. Para la columna «Tipo de acción» (UI-OT-13). */
  actionType?: ActionType | null
  requestDate: string
  requesterName: string
  assignedToUserId: string | null
  assignedToName: string | null
  workshopEntryAt: string | null
  estimatedDeliveryDate: string | null
  workshopExitAt: string | null
  /** Entrega estimada ya pasada y la OT sigue en taller. */
  estimateOverdue: boolean
  /** Días desde el ingreso hasta la salida (o hasta hoy). */
  daysInWorkshop: number | null
  rejectionCount: number
  /**
   * OT abierta con alguna línea de repuesto pedida que todavía no llegó a faena.
   * Una OT cerrada o anulada nunca espera repuesto (el equipo ya salió). La misma
   * regla en la lista, el panel y el tile de Control operacional: ver
   * `partsPendingExistsSql` en `parts-requests.ts`.
   */
  waitingParts: boolean
  /**
   * Qué espera la OT cuando `waitingParts` (M4): la etapa de la línea menos avanzada y desde cuándo se pidió. Lo trae la lista y el
   * detalle; `null` si no espera. Opcional sólo para quien arma filas a mano.
   */
  partsWait?: PartsWait | null
  createdAt: string
  /**
   * Versión de la OT, para asignar desde la lista con el mismo bloqueo optimista que la ficha. La lista siempre la trae;
   * es opcional sólo porque el detalle la declara aparte.
   */
  version?: number
  /**
   * Lo que hay que resolver, para «Por asignar»: la descripción de la reparación; si no hay (una mantención), los trabajos
   * pedidos; si tampoco, las observaciones. `null` si la OT no dice nada.
   */
  problem?: string | null
  /** El equipo está detenido según Flota (`operational_status` en mantención o fuera de servicio). */
  equipmentStopped?: boolean
  /** «Por asignar»: la preventiva del equipo está vencida (estado de Equipos, `loadFleet`). */
  equipmentOverdue?: boolean
  /** «Por asignar»: el equipo tiene una nota de pedido abierta, urgente o con el equipo detenido. */
  equipmentUrgentNote?: boolean
}

export interface WorkOrderItemDetail {
  id: string
  kind: OtItemKind
  origin: OtItemOrigin
  description: string
  sortOrder: number
  done: OtItemDone | null
  note: string | null
  markedByName: string | null
  markedAt: string | null
}

export interface WorkOrderEventDetail {
  id: string
  type: OtEventType
  fromStatus: OtStatus | null
  toStatus: OtStatus | null
  reason: string | null
  changeSet: Record<string, unknown> | null
  actorName: string
  createdAt: string
}

/**
 * Una línea de repuesto pedida para la OT: el ítem de la solicitud con su OC
 * activa (si ya existe) y lo recibido en faena. La OT no lleva repuestos en su
 * documento: esto sólo la informa de lo que otras solicitudes y compras guardaron.
 */
export interface WorkOrderPartsRequest {
  requestId: string
  requestCode: string
  requestStatus: string
  itemId: string
  /**
   * Línea de nota de pedido de la que nació esta compra (`purchase_request_items.parts_note_item_id`); `null` = compra directa.
   * Es el `id` de las líneas del resumen de notas, así que la OT puede mostrar cada compra una sola vez (SIM-OT-6).
   */
  partsNoteItemId: string | null
  /** Código de la nota de esa línea (NP-xxxx); `null` si la compra es directa. */
  partsNoteCode: string | null
  description: string
  /**
   * Producto de catálogo de la línea (el del ítem de solicitud, también cuando
   * Compras lo catalogó al armar la OC, o en su defecto el de la línea de OC
   * viva); `null` = texto libre. La ficha del repuesto sólo existe cuando
   * `isSparePart`.
   */
  productId: string | null
  sku: string | null
  /** N° de parte del fabricante (repuestos de catálogo). */
  partNumber: string | null
  isSparePart: boolean
  quantity: number
  unitOfMeasure: string
  /** Estado crudo del ítem; la pantalla muestra `itemStatusLabel`. */
  itemStatus: string
  itemStatusLabel: string
  orderId: string | null
  orderCode: string | null
  orderStatus: string | null
  /** Entrega estimada de la OC (YYYY-MM-DD); null sin OC activa o sin fecha. */
  estimatedDelivery: string | null
  /** Recibido en faena de esa línea; 0 sin OC activa. */
  quantityReceived: number
  requestedAt: string
}

/** Un repuesto que el mecánico declaró usar en un registro enlazado a la OT (`mant_record_parts`). */
export interface WorkOrderPartUsed {
  recordId: string
  recordFolio: string | null
  quantity: number
  description: string
}

/** La pauta que hizo la preventiva y la que tocaba (sugerida). La desviación lleva motivo. */
export interface WorkOrderSchedule {
  scheduleId: string
  scheduleName: string | null
  interval: number
  suggestedScheduleId: string | null
  suggestedScheduleName: string | null
  suggestedInterval: number
  deviationReason: string | null
}

export interface WorkOrderDetail extends WorkOrderListRow {
  version: number
  unit: MantUnit
  repairDescription: string | null
  observations: string | null
  /** Trinorma R4. Lo declarado; null en las OT anteriores. */
  actionType: ActionType | null
  /** Lo que se muestra: el declarado o el que dicen las casillas; «sin_clasificar» = «No informado». */
  effectiveActionType: ActionTypeOrUnknown
  specialties: Specialty[]
  /** Partes del equipo que afecta, en el orden del catálogo. Vacío = no se informó. */
  affectedSystems: EquipmentSystem[]
  /** El equipo usa orugas: su parte «neumáticos» se llama «Orugas». */
  equipmentTracked: boolean
  /** «¿Puede seguir trabajando?»: `false` = la falla deja el equipo detenido; null = no se preguntó o no es una reparación. */
  canKeepWorking: boolean | null
  laborHours: number | null
  /** Faena donde se ejecutó, si no fue la del equipo (la de imputación es `worksiteId`). */
  executionWorksiteId: string | null
  executionWorksiteName: string | null
  workPerformed: string | null
  /** Trinorma (2026-12): diagnóstico de la falla. Lo exige el cierre de una correctiva (ver `closureBlockers`). */
  diagnosis: string | null
  /** Pauta y servicio de la preventiva, fijados al terminar; null si todavía no hay. */
  schedule: WorkOrderSchedule | null
  /** Las reglas de cierre le aplican (la OT nació con ellas y es preventiva o correctiva). */
  closureRules: boolean
  /** Lo que falta para cerrar, en frases para el usuario. Vacío = completa o no le aplican las reglas. */
  closureBlockers: string[]
  /**
   * Líneas de notas de pedido sin recibir que el cierre va a rechazar (F36): la misma consulta que la aserción del servidor
   * (`pendingPartsNotesBlockers`). Sólo se leen con el trabajo terminado (`trabajo_terminado` y `recepcionada`); vacío en otro caso.
   */
  pendingNotes?: PendingNoteLine[]
  /**
   * Cuántas son. `pendingNotes` trae el detalle (código de la nota y descripción de la línea) sólo a quien ve las notas de pedido
   * (`PARTS_NOTES_VIEW_PERMISSIONS`); a los demás les llega vacío y esta cuenta.
   */
  pendingNotesCount?: number
  /** Días calendario entre el ingreso y la salida del taller; null mientras falte alguno de los dos. */
  daysStopped: number | null
  requestedByUserId: string
  requestedByName: string
  assignedByName: string | null
  assignedAt: string | null
  entry: {
    workshopKind: OtWorkshopKind
    workshopId: string | null
    workshopName: string | null
    workshopManagerName: string | null
    operatorDriverId: string | null
    operatorName: string | null
    entryAt: string
    odometer: number | null
    hourmeter: number | null
    estimatedDeliveryDate: string
    startedByName: string | null
  } | null
  exit: { exitAt: string; finishedByName: string | null } | null
  reception: { receivedAt: string; receiverName: string; recordedByName: string | null; recordedAt: string } | null
  faenaReception: { receivedAt: string; receiverName: string; recordedByName: string | null; closedAt: string } | null
  voided: { at: string; byName: string | null; reason: string } | null
  items: WorkOrderItemDetail[]
  events: WorkOrderEventDetail[]
  linkedRecords: Array<{ id: string; folio: string | null; kind: "P" | "C"; workDate: string; signedAt: string; status: "vigente" | "anulado"; canOpen: boolean }>
  inspectionFinding: { id: string; runId: string; capaActionId: string | null } | null
  /** Solicitudes de compra de esta OT (las vinculadas a ella), la más reciente primero. */
  partsRequests: WorkOrderPartsRequest[]
  /** Lo que los registros vigentes enlazados declararon usar, vía `loadWorkOrderLinkedWork`. */
  partsUsed: WorkOrderPartUsed[]
  /** Lo que los registros vigentes enlazados dicen del trabajo (descripciones unidas y horas sumadas): precarga «Registrar salida» (SIM-OT-5). */
  linkedWorkSummary: { workPerformed: string | null; laborHours: number | null }
  /** Transiciones que el usuario que mira puede ejecutar ahora (la UI sólo las refleja). */
  allowedTransitions: OtTransition[]
  canEditRequest: boolean
  /**
   * «Corregir tipo de acción»: la jefatura, en cualquier estado salvo anulada, y sólo cuando NO
   * aplica «Editar orden» (`canEditRequest`), para no ofrecer dos puertas al mismo cambio.
   */
  canReclassify: boolean
  canEditExecution: boolean
  /** Quien mira puede registrar desde la ficha la correctiva o preventiva enlazada (`canRegisterWorkOrderRecord`). */
  canRegisterRecord: boolean
  /**
   * En taller y todavía sin el trabajo que exige «terminar»: ningún registro
   * vigente enlazado desde la última devolución. La ficha lo usa para poner
   * «Registrar trabajo» como la acción de la etapa.
   */
  needsLinkedRecord: boolean
}

/**
 * Alta desde otro módulo (hallazgo de inspección) dentro de SU transacción. No
 * valida permisos de OT: el llamador ya validó los suyos. Devuelve el id y el
 * folio; las notificaciones las dispara el llamador después del commit con
 * `notifyWorkOrderCreated`.
 */
export interface SystemWorkOrderInput {
  vehicleId: string
  inspectionFindingId: string | null
  repair: boolean
  maintenance: boolean
  repairDescription: string | null
  observations: string | null
  requesterName: string
  annexItems?: string[]
  maintenanceItems?: string[]
  /**
   * Idempotencia de quien pide la OT desde el teléfono (`mant_mechanic_requests.id`, MEC-OT-REQ): el mismo pedido enviado dos veces no
   * crea una segunda OT. Sin él (un hallazgo de inspección) la OT no lleva clave de cliente.
   */
  clientRequestId?: string | null
}

/**
 * Catálogos del formulario de «Ingreso a taller» en el PC (2026-12-17): los talleres EXTERNOS activos, los PROPIOS que se
 * ofrecen (activos y de una faena activa o sueltos), con su faena (para preseleccionar el de la faena y avisar si el elegido
 * es de otra), y los conductores/operadores.
 */
export interface WorkOrderEntryCatalogs {
  workshops: Array<{ id: string; name: string }>
  ownWorkshops: OwnWorkshopOption[]
  /**
   * El taller propio del ingreso que se corrige cuando YA NO se ofrece (no está en `ownWorkshops`), con su faena: el diálogo
   * lo muestra elegido, con el motivo, y avisa si es de otra faena. No se ofrece a otros ingresos. Ausente si no hay
   * corrección o si se sigue ofreciendo.
   */
  currentOwnWorkshop?: (OwnWorkshopOption & {
    /** Por qué ya no se ofrece: se desactivó o su faena cerró. Sin él, el diálogo dice «inactivo». */
    unavailable?: "inactivo" | "faena cerrada"
  }) | null
  drivers: Array<{ id: string; name: string }>
}
