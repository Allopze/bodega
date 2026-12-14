/**
 * Contrato de la sincronización entre la app del mecánico y el servidor
 * (§9 y §11). La app valida con estos mismos esquemas antes de encolar y el
 * servidor vuelve a validar al recibir: nunca confía en el cliente.
 *
 * Autenticación: todas las rutas `/api/mantencion/sync/*` exigen
 * `Authorization: Bearer <credencial de dispositivo>` (ver
 * `POST /api/mantencion/dispositivo`). La credencial identifica al autor; la
 * sesión del navegador no cuenta para estas rutas.
 *
 * Este archivo es el índice: cada esquema vive en `./contracts/<tema>.ts` y
 * aquí se reexporta exactamente lo que este archivo exportaba antes. Los
 * consumidores siguen importando desde `@/lib/mantencion/contracts`.
 */

// Credencial de dispositivo, fotos y constantes del registro desde el PC.
export {
  MANT_PHOTO_EXIF_MAX_KEYS,
  MANT_PHOTO_MAX_BYTES,
  MANT_WEB_APP_VERSION,
  MANT_WEB_DEVICE_ID,
  MANT_WEB_PHOTO_TYPES,
  deviceCredentialRequestSchema,
  photoMetaSchema,
  webMetaField,
  webPhotoField,
} from "./contracts/device-and-photos"
export type { DeviceCredentialRequest, DeviceCredentialResponse, PhotoMeta } from "./contracts/device-and-photos"

// Registros: POST /api/mantencion/sync/registros.
export {
  MANT_JOB_HOURS_MAX,
  MANT_MAX_JOBS,
  MANT_RECORD_RULES_VERSION,
  MANT_SIN_OT_MESSAGE,
  recordRulesAreCurrent,
  SYNC_AUTH_CODES,
  correctiveExecutorSchema,
  correctiveJobSchema,
  correctivePartSchema,
  correctiveRecordSchema,
  isSyncAuthCode,
  preventiveRecordSchema,
  syncRecordSchema,
} from "./contracts/records"
export type {
  SyncAuthCode,
  SyncCorrectiveJob,
  SyncCorrectivePart,
  SyncCorrectiveRecord,
  SyncPreventiveRecord,
  SyncRecord,
  SyncRecordResponse,
  SyncWarning,
  SyncWarningCode,
} from "./contracts/records"

// Taller y respuesta a observaciones.
export { observationReplySchema, workshopUpdateSchema } from "./contracts/workshop-observations"
export type { ObservationReply, SyncWorkshopResponse, WorkshopUpdatePayload } from "./contracts/workshop-observations"

// Órdenes de trabajo: POST /api/mantencion/sync/ot.
export { legacyTakeOpSchema, workOrderEntrySchema, workOrderOpRequestSchema, workOrderOpSchema } from "./contracts/work-order-sync"
export type {
  SyncWorkOrderResponse,
  WorkOrderEntryPayload,
  WorkOrderOpAction,
  WorkOrderOpPayload,
  WorkOrderOpRequest,
} from "./contracts/work-order-sync"

// Notas de pedido: POST /api/mantencion/sync/notas-pedido.
export {
  MANT_PARTS_NOTE_MAX_LINES,
  NOTE_NEEDS_WORK_ORDER,
  PARTS_NOTE_CLOSED_STATUSES,
  PARTS_NOTE_DESTINATIONS,
  PARTS_NOTE_DESTINATION_LABELS,
  PARTS_NOTE_STATUSES,
  isPartsNoteOpen,
  partsNoteLineSchema,
  partsNoteSchema,
} from "./contracts/parts-notes"
export type {
  PartsNoteDestination,
  PartsNoteLineStage,
  PartsNoteStatus,
  SyncPartsNote,
  SyncPartsNoteLine,
  SyncPartsNoteResponse,
} from "./contracts/parts-notes"

// Pedidos del mecánico a su jefatura (pedir una OT, pedir corregir algo ya enviado) y anular su propia nota:
// POST /api/mantencion/sync/solicitudes y POST /api/mantencion/sync/notas-pedido/anular.
export {
  CORRECTION_TARGETS,
  CORRECTION_TARGET_LABELS,
  MECHANIC_REQUEST_TEXT_MAX,
  MECHANIC_REQUEST_TEXT_MIN,
  mechanicRequestSchema,
  voidOwnNoteSchema,
} from "./contracts/requests"
export type {
  CatalogMechanicRequest,
  CorrectionTarget,
  SyncCorrectionRequest,
  SyncMechanicRequest,
  SyncMechanicRequestResponse,
  SyncVoidOwnNoteResponse,
  SyncWorkOrderRequest,
  VoidOwnNote,
} from "./contracts/requests"

// Catálogo: registro de corrección precargado con los datos del anulado (sin fotos).
export { CORRECTION_SEEDS_DAYS } from "./contracts/correction-seeds"
export type {
  CorrectionSeed,
  CorrectionSeedExecutor,
  CorrectionSeedJob,
  CorrectionSeedPart,
} from "./contracts/correction-seeds"

// Catálogo: notas de pedido y repuestos.
export type {
  CatalogCostCenter,
  CatalogPartsAvailable,
  CatalogPartsNote,
  CatalogPartsNoteLine,
  CatalogSparePart,
} from "./contracts/catalog-parts"

// Catálogo: órdenes de trabajo.
export type { CatalogWorkOrder, CatalogWorkOrderItem } from "./contracts/catalog-work-orders"

// Catálogo: GET /api/mantencion/sync/catalogo.
export type {
  CatalogEquipment,
  CatalogObservation,
  CatalogOtherEquipment,
  CatalogOwnRecord,
  MantCatalog,
  MantCatalogOthers,
} from "./contracts/catalog"

// Historial de la flota para la app: GET /api/mantencion/sync/historial.
export { HISTORY_PER_EQUIPMENT } from "./contracts/history"
export type { AppHistory, AppHistoryPhoto, AppHistoryRecord } from "./contracts/history"
