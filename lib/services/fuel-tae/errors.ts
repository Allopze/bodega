/**
 * Rechazo de negocio de una carga en terreno. Se responde 422 con un mensaje
 * pensado para el operador (qué pasó y cómo corregirlo), distinto de un 400 por
 * carga mal formada o de un acceso no autorizado.
 */
export type TaeRejectionCode =
  | "meter_regression"
  | "reading_required"
  | "over_capacity"
  | "invalid_liters"
  | "filler_seal"
  | "seal_reason_required"
  | "evidence_missing"
  | "invalid_time"
  | "invalid_medium"

export class TaeSubmissionRejected extends Error {
  readonly status = 422
  constructor(message: string, readonly code: TaeRejectionCode, readonly field?: string) {
    super(message)
    this.name = "TaeSubmissionRejected"
  }
}

/** Detecta el rechazo por forma, por si conviven dos copias del módulo. */
export function isTaeSubmissionRejected(error: unknown): error is TaeSubmissionRejected {
  return error instanceof Error && error.name === "TaeSubmissionRejected" && (error as { status?: unknown }).status === 422
}

/**
 * El `clientSubmissionId` ya pertenece a una carga de otra faena, punto o equipo.
 * Se responde 409 sin devolver nada de la carga ajena (ni su id ni su token de
 * resultado): sólo quien envió esa carga puede reintentarla con su misma clave.
 */
export class TaeSubmissionConflict extends Error {
  readonly status = 409
  readonly code = "client_submission_conflict" as const
  constructor() {
    super("Esta carga no se pudo registrar: la clave de envío ya se usó para otra carga. Vuelve a abrir el formulario e inténtalo de nuevo.")
    this.name = "TaeSubmissionConflict"
  }
}

export function isTaeSubmissionConflict(error: unknown): error is TaeSubmissionConflict {
  return error instanceof Error && error.name === "TaeSubmissionConflict" && (error as { status?: unknown }).status === 409
}

/**
 * El enlace TAE existió pero ya no vale: se revocó (p. ej. al desactivar su
 * punto) o venció. La carga que lo trae es legítima —se guardó en el teléfono
 * cuando el QR estaba vigente—, así que se responde 410 con qué hacer y no
 * cuenta como falla del origen: un teléfono que vacía su cola no debe agotar el
 * límite de su IP (revisión UI/UX 2026-12-08, M8). Un token que nunca existió
 * sigue siendo un error común y sí cuenta.
 */
export class TaeLinkUnavailable extends Error {
  readonly status = 410
  readonly code = "link_unavailable" as const
  constructor(readonly reason: "revoked" | "expired") {
    super("Este enlace TAE no está disponible")
    this.name = "TaeLinkUnavailable"
  }
}

export function isTaeLinkUnavailable(error: unknown): error is TaeLinkUnavailable {
  return error instanceof Error && error.name === "TaeLinkUnavailable" && (error as { status?: unknown }).status === 410
}

/** Lo que ve en su teléfono quien tenía la carga guardada con ese QR. */
export const TAE_LINK_UNAVAILABLE_MESSAGE =
  "El QR con que se guardó esta carga ya no está vigente (el punto se desactivó o el QR se revocó). La carga y sus fotos siguen en este teléfono: escanea el QR vigente del punto y usa «Corregir y reenviar»."

