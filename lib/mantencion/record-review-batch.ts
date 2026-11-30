import { plural } from "./format"

/**
 * «Marcar como revisados» en lote, en Registros firmados. Módulo puro: lo usan la lista
 * (qué filas se pueden elegir y qué dice la barra), la acción y el servicio (el tope y el
 * texto del resultado) y sus pruebas.
 *
 * Sólo «revisado» va en lote: observar pide un texto por registro y anular, un motivo
 * (y es destructivo), así que siguen siendo caso por caso.
 */

/** Tope de registros por lote. El servidor lo vuelve a exigir. */
export const MAX_REVIEW_BATCH = 200

/**
 * ¿Admite marcarse como revisado? Lo vigente que no está revisado todavía: pendiente u
 * observado (marcarlo cierra la observación, como de a uno). Un anulado no se revisa y uno
 * ya revisado no tiene nada que hacer. Es la misma regla de `markRecordReviewed`.
 */
export function isReviewableRecord(row: { status: string; review: string }): boolean {
  return row.status !== "anulado" && row.review !== "revisado"
}

/**
 * ¿Se puede ELEGIR en la lista para marcar como revisado? Además de admitir revisión, quien mira tiene que poder
 * actuar sobre el registro (su faena o lo propio, `canAct`: un equipo trasladado no se revisa desde la faena de
 * origen, UI-REG-7) y el registro no puede ser suyo (`ownRecord`: nadie revisa lo que firmó o ejecutó, UI-REG-4).
 * La lista lo calcula en el servidor; el lote y el servidor vuelven a exigirlo.
 */
export function isSelectableForReview(row: { status: string; review: string; canAct: boolean; ownRecord: boolean }): boolean {
  return isReviewableRecord(row) && row.canAct && !row.ownRecord
}

export interface RecordSelection {
  /** Los elegidos que siguen estando en la página y admiten revisión, en el orden de la lista. */
  ids: string[]
  count: number
  /** Más que el tope de un lote: no se ofrece la acción. */
  tooMany: boolean
}

/**
 * Lo elegido, reducido a lo que se puede enviar. Un registro que salió de la página (otra
 * pestaña, otro filtro) o que dejó de admitir revisión se descarta en silencio: la selección
 * nunca viaja con ids que la lista ya no muestra.
 */
export function summarizeRecordSelection(
  rows: ReadonlyArray<{ id: string; status: string; review: string }>,
  selected: ReadonlySet<string>,
): RecordSelection {
  const ids = rows.filter((row) => selected.has(row.id) && isReviewableRecord(row)).map((row) => row.id)
  return { ids, count: ids.length, tooMany: ids.length > MAX_REVIEW_BATCH }
}

/**
 * ¿El registro lo firmó o lo ejecutó quien quiere revisarlo? Nadie revisa lo suyo (decisión 2026-11-26): vale para
 * todos, jefatura y supervisión. Un solo predicado para `markRecordReviewed`, el lote y la cola de «Mis pendientes»
 * (que tampoco ofrece los propios; su SQL lo repite en `reviewableRecordsWhere`).
 */
export function isOwnRecord(
  record: { registeredBy: string; executorUserId: string | null },
  reviewerUserId: string,
): boolean {
  return record.registeredBy === reviewerUserId || record.executorUserId === reviewerUserId
}

/** El texto de la negativa de revisar un registro propio, de a uno. */
export const OWN_RECORD_REVIEW_MESSAGE = "No puedes marcar como revisado un registro que firmaste o ejecutaste tú: lo revisa otra persona."

/** Por qué un registro se saltó. */
export type ReviewSkipReason = "ya_revisado" | "anulado" | "no_encontrado" | "propio"

export interface ReviewBatchCounts {
  marked: number
  skipped: ReadonlyArray<{ reason: ReviewSkipReason }>
}

const registros = (n: number) => plural(n, "registro", "registros")

/**
 * El texto con el que se avisa el resultado: «12 registros marcados como revisados; 2 ya
 * estaban revisados». Lo que no se marcó se dice por motivo, sin enumerar folios.
 */
export function reviewBatchMessage({ marked, skipped }: ReviewBatchCounts): string {
  const count = (reason: ReviewSkipReason) => skipped.filter((item) => item.reason === reason).length
  const already = count("ya_revisado")
  const voided = count("anulado")
  const missing = count("no_encontrado")
  const own = count("propio")

  const parts: string[] = []
  if (marked > 0) parts.push(`${registros(marked)} ${marked === 1 ? "marcado" : "marcados"} como ${marked === 1 ? "revisado" : "revisados"}`)
  if (already > 0) parts.push(`${already === 1 ? "1 ya estaba revisado" : `${already} ya estaban revisados`}`)
  if (voided > 0) parts.push(`${voided === 1 ? "1 está anulado" : `${voided} están anulados`}`)
  if (missing > 0) parts.push(`${missing === 1 ? "1 no se encontró" : `${missing} no se encontraron`}`)
  if (own > 0) parts.push(`${own === 1 ? "1 lo firmaste o ejecutaste tú" : `${own} los firmaste o ejecutaste tú`}`)
  if (parts.length === 0) return "No había registros que marcar."
  const text = parts.join("; ")
  return marked > 0 ? text : `No se marcó ninguno: ${text}`
}
