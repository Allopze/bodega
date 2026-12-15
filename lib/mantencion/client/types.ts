import type {
  AppHistory,
  CatalogOtherEquipment,
  MantCatalog,
  ObservationReply,
  SyncMechanicRequest,
  SyncPartsNote,
  SyncRecord,
  SyncWarning,
  WorkOrderOpRequest,
  WorkshopUpdatePayload,
} from "../contracts"
import type { MantPhotoKind, MantUnit } from "../types"

/** Una cuenta que ya entró en este dispositivo (D7/D8). La credencial es del autor, no de la sesión. */
export interface DeviceAccount {
  userId: string
  name: string
  email: string
  /** Credencial de dispositivo (Bearer). Es un secreto: nunca se muestra ni se registra. */
  token: string
  expiresAt: string
  /** PBKDF2-SHA256 del PIN de 4 dígitos; `null` hasta que lo define. */
  pin: { hash: string; salt: string; iterations: number } | null
  pinFailures: number
  pinLockedUntil: number | null
  /** `needs_login`: la credencial venció o la revocaron; hay que entrar de nuevo para enviar. */
  status: "ok" | "needs_login"
  lastUsedAt: string
}

export interface StoredOthers {
  /** Valor tal cual del encabezado ETag, para `If-None-Match`. */
  etag: string | null
  version: string
  equipment: CatalogOtherEquipment[]
  fetchedAt: string
}

export interface StoredCatalog {
  userId: string
  etag: string | null
  catalog: MantCatalog
  fetchedAt: string
  others: StoredOthers | null
}

/** Historial de mantenciones de la flota de una cuenta (`sync/historial`), con su ETag. */
export interface StoredHistory {
  userId: string
  etag: string | null
  data: AppHistory
  /** Última vez que la plataforma confirmó que esta copia está al día (200 o 304). */
  fetchedAt: string
}

/** Foto del historial ya vista, guardada para verla sin señal. */
export interface CachedPhoto {
  photoId: string
  blob: Blob
  size: number
  lastUsedAt: number
}

export type QueueStatus = "pending" | "sending" | "sent" | "rejected" | "needs_login"

interface QueueBase {
  id: string
  authorUserId: string
  status: QueueStatus
  attempts: number
  /** Epoch ms: no se reintenta antes de esta hora (backoff). */
  nextAttemptAt: number
  lastError: string | null
  createdAt: string
  updatedAt: string
  /** Hora del ENVÍO en el teléfono (reloj del teléfono). `pruneSent` la usa: no se mezcla con la del servidor. */
  sentAt: string | null
  /**
   * Hora de RECEPCIÓN del servidor, si la respuesta la trae (UI-APP-13). Se compara con el catálogo, que también la arma el
   * servidor; así un teléfono adelantado o atrasado no cambia qué cuenta como enviado. Sin ella vale `sentAt`.
   */
  receivedAt?: string | null
}

export interface RecordSummary {
  kind: "P" | "C"
  vehicleId: string
  equipmentCode: string
  equipmentPlate: string
  unit: MantUnit
  intervalValue: number | null
  /**
   * Hito que cubre la preventiva (UI-PAN-6). Ausente o `null` = sin hito (cola de la app anterior, o cadena sin resolver): el
   * estado local usa la regla vieja, marcado «por confirmar», hasta que el catálogo nuevo llegue.
   */
  milestone?: number | null
  workDate: string
  reading: number
  inWorkshop: boolean
  workshopEntryDate: string | null
}

export interface QueueRecordItem extends QueueBase {
  type: "record"
  payload: SyncRecord
  summary: RecordSummary
  /** Los ids de fotos que el registro necesita; las fotos viven en el almacén `photos`. */
  photoIds: string[]
  folio: string | null
  receivedAt: string | null
  warnings: SyncWarning[]
  /** Motivo del rechazo definitivo (409/422): el registro queda «Rechazado» y se puede corregir. */
  rejection: { message: string; field: string | null } | null
}

export interface QueueWorkshopItem extends QueueBase {
  type: "workshop"
  payload: WorkshopUpdatePayload
  summary: { vehicleId: string; equipmentCode: string; equipmentPlate: string }
}

export interface QueueReplyItem extends QueueBase {
  type: "reply"
  payload: ObservationReply
  summary: { folio: string | null; equipmentCode: string }
}

/** Una operación del mecánico sobre una OT (tomar, ingreso, fecha estimada, ítems, terminar). */
export interface QueueWorkOrderItem extends QueueBase {
  type: "ot"
  /** Puede ser un «take» viejo (retirado en 2026-11) que el teléfono todavía guarda; lo nuevo es `WorkOrderOpPayload`. */
  payload: WorkOrderOpRequest
  summary: { workOrderId: string; folio: string; equipmentCode: string; equipmentPlate: string }
}

/**
 * Una nota de pedido de repuestos, con OT o sin ella (ADR mantención 0001). El id de la cola es el de la NP
 * (`payload.id`, lo genera el teléfono): es la clave de idempotencia con la que llega al servidor.
 *
 * `summary` es lo que se dice de ella mientras no hay catálogo que la traiga: con OT, la OT y su equipo; sin OT, la faena
 * (`worksiteName`) y esos cuatro en `null`. Las notas guardadas antes de pedir sin OT traen sólo los cuatro con valor.
 */
export interface QueuePartsNoteItem extends QueueBase {
  type: "parts_note"
  payload: SyncPartsNote
  summary: {
    workOrderId: string | null
    folio: string | null
    equipmentCode: string | null
    equipmentPlate: string | null
    worksiteName?: string | null
  }
}

/**
 * Un pedido del mecánico a su jefatura (`mant_mechanic_requests`): «Avisar a mi jefatura», que pide una OT «por asignar», o «Pedir
 * corrección» de un registro, un ingreso o una nota que ya envió. El id de la cola es el del pedido (`payload.id`, lo genera el
 * teléfono): es la clave de idempotencia con la que llega al servidor.
 *
 * `summary` es lo que se dice de él mientras no hay catálogo que lo traiga: el equipo (si lo hay), la línea que escribió y, en una
 * corrección, el folio o el código de lo que se corrige («MC-BIO-0101», «NP-2026-0003», «OT-BIO-0007»).
 */
export interface QueueRequestItem extends QueueBase {
  type: "request"
  payload: SyncMechanicRequest
  summary: { equipmentCode: string | null; equipmentPlate: string | null; text: string; label?: string | null }
  /**
   * F95: el servidor no creó otra OT porque este mismo mecánico ya tenía una «por asignar» para el equipo; `workOrderFolio` es el
   * de esa. Sólo un pedido de OT enviado, y sólo si el servidor lo dijo.
   */
  alreadyRequested?: { workOrderFolio: string | null } | null
}

export type QueueItem = QueueRecordItem | QueueWorkshopItem | QueueReplyItem | QueueWorkOrderItem | QueuePartsNoteItem | QueueRequestItem

export interface StoredPhoto {
  id: string
  authorUserId: string
  kind: MantPhotoKind
  blob: Blob
  sha256: string
  width: number
  height: number
  stampedAt: string
  takenAtExif: string | null
  exif: Record<string, string> | null
  deviceId: string
  /** El servidor ya confirmó esta foto (PUT idempotente). No libera el Blob: eso sólo ocurre al confirmar el registro. */
  uploaded: boolean
  createdAt: string
}
