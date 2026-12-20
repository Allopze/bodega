import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm"
import { db, type Tx } from "@/db"
import { auditLog, mantRecordObservations, mantRecords, mantRecordVoids, mantWorkOrders } from "@/db/schema"
import { recordAudit } from "@/lib/audit"
import { nanoid } from "@/lib/id"
import { logger } from "@/lib/logger"
import { isOwnRecord, MAX_REVIEW_BATCH, OWN_RECORD_REVIEW_MESSAGE, reviewBatchMessage, type ReviewSkipReason } from "@/lib/mantencion/record-review-batch"
import { otLabel } from "@/lib/mantencion/work-order-states"
import { createMantencionFilePath, resolveMantencionFile } from "@/lib/storage/config"
import { removeFile } from "@/lib/storage/helpers"
import { REASON_MAX_LENGTH, REASON_MIN_LENGTH } from "@/lib/validation/reason-thresholds"
import { canActOnRecord, canObserveRecord, hasMantPermission, recordVisibility, type MantViewer } from "./access"
import { reverseRecordPartsTx } from "./parts"
import { pdfRevision, pdfStorageName } from "./record-pdf"
import { dispatchRecordNotifications, planRecordNotice, voidRequestRecipients, type RecordLifecycleResult, type RecordNotificationPlan } from "./record-notifications"
import type { MantActionResult } from "./result"

/**
 * Ciclo de vida de un registro firmado (reglas 13 y 14): anular, observar,
 * marcar revisado y responder una observación.
 *
 * Un registro firmado NO se edita: aquí sólo cambian `status` (anulación) y
 * `review`, más las filas hijas de anulación y observación. Cada operación
 * valida permiso y alcance en el servidor y deja su rastro en la bitácora.
 * Quien llama (la server action de jefatura, el endpoint de sync) sólo reenvía:
 * ocultar un botón nunca es el control.
 *
 * Avisos: anular, observar, responder y pedir la anulación avisan a quien corresponde (`record-notifications.ts`).
 * Cada función arma el plan DENTRO de la transacción, lo envía ella misma DESPUÉS del commit y lo devuelve en `notify`
 * (el contrato de `reopenWorkOrder`): quien la llama no despacha nada; sólo `withoutNotify` si el resultado va al cliente.
 */

const NOT_FOUND = "No encontramos ese registro."

// Ver es más ancho que actuar: la hoja de vida sigue al equipo trasladado (`canSeeRecord` suma la
// faena ACTUAL del equipo), pero anular, observar y revisar exigen la faena DEL REGISTRO o lo propio
// (`canActOnRecord`). Por eso este archivo no usa `canSeeRecord`: un registro visible sólo por el
// traslado del equipo responde como si no existiera, igual que uno de otra faena.

interface LockedRecord {
  id: string
  folio: string | null
  status: string
  review: string
  worksiteId: string
  registeredBy: string
  executorUserId: string | null
  /** OT a la que el registro da el trabajo (regla del enlace registro ↔ OT). */
  workOrderId: string | null
  /** PDF archivado de la revisión vigente (su nombre puede llevar huella). */
  pdfStorageKey: string | null
  /** El equipo como se firmó: el código y el tipo que nombran al registro en los avisos. */
  equipmentSnapshot: { code: string; type: string }
}

async function lockRecord(tx: Tx, recordId: string): Promise<LockedRecord | null> {
  const [row] = await tx
    .select({
      id: mantRecords.id,
      folio: mantRecords.folio,
      status: mantRecords.status,
      review: mantRecords.review,
      worksiteId: mantRecords.worksiteId,
      registeredBy: mantRecords.registeredBy,
      executorUserId: mantRecords.executorUserId,
      workOrderId: mantRecords.workOrderId,
      pdfStorageKey: mantRecords.pdfStorageKey,
      equipmentSnapshot: mantRecords.equipmentSnapshot,
    })
    .from(mantRecords)
    .where(eq(mantRecords.id, recordId))
    .for("update")
    .limit(1)
  return row ?? null
}

const label = (record: LockedRecord) => record.folio ?? "sin folio"

/** Estados en los que la OT ya salió de taller: su trabajo quedó firmado, recibido o cerrado. */
const OUT_OF_WORKSHOP = ["trabajo_terminado", "recepcionada", "cerrada"] as const

/**
 * Bloquea la OT del registro y rechaza la anulación si ya salió de taller (hallazgo
 * 3.2): anular el único trabajo vigente dejaría la OT —y su conformidad, su CAPA y la
 * hoja de vida— acreditando una reparación que ya no existe. En `en_ejecucion` sigue
 * permitido: la OT tiene que volver a taller de todos modos.
 *
 * ORDEN DE BLOQUEO: registro → OT. No hay ciclo con el orden equipo → OT de `runLocked`
 * y `createRecord` porque aquí no se bloquea el equipo, y ningún camino bloquea una OT
 * y después un registro (`linkedRecordState` lee sin `FOR UPDATE`).
 */
async function assertWorkOrderInWorkshop(tx: Tx, record: LockedRecord): Promise<MantActionResult | null> {
  if (!record.workOrderId) return null
  const [ot] = await tx
    .select({ folio: mantWorkOrders.folio, status: mantWorkOrders.status })
    .from(mantWorkOrders)
    .where(eq(mantWorkOrders.id, record.workOrderId))
    .for("update")
    .limit(1)
  // Sin OT legible (no debería: la FK la sostiene) o todavía en taller: la anulación sigue.
  if (!ot || !(OUT_OF_WORKSHOP as readonly string[]).includes(ot.status)) return null
  return { ok: false, message: `La ${otLabel(ot.folio)} ya salió de taller: reábrela antes de anular ${label(record)}.` }
}

const REVERSE_FAILED = "No se pudo devolver el repuesto a la bodega. Intenta de nuevo o avisa a bodega."

/**
 * Anular el registro devuelve a la bodega lo que descontó (`ingreso_anulacion` en la faena del
 * movimiento original) y cierra como «sin movimiento» las líneas que seguían pendientes de conciliar.
 *
 * ORDEN DE BLOQUEO: registro → OT (ya bloqueada por `assertWorkOrderInWorkshop`) → faena → filas de
 * stock. Corre en un savepoint: si no se puede reponer (la faena se cerró), lo que alcanzó a hacer
 * se deshace y el registro NO se anula, en vez de quedar anulado con el stock descontado para siempre.
 */
async function reverseRecordStock(tx: Tx, record: LockedRecord, viewer: MantViewer, reason: string): Promise<{ ok: true; reversed: number; closedPending: number } | { ok: false; message: string }> {
  try {
    const result = await tx.transaction((savepoint) => reverseRecordPartsTx(savepoint as unknown as Tx, {
      recordId: record.id,
      actorUserId: viewer.userId,
      userEmail: viewer.email ?? undefined,
      reason: `Anulación del registro ${label(record)}: ${reason}`.slice(0, REASON_MAX_LENGTH),
    }))
    return { ok: true, ...result }
  } catch (error) {
    logger.warn("[mantencion/registros] no se pudo reponer el stock al anular un registro", { recordId: record.id, error })
    // El único rechazo de negocio del motor (faena cerrada) es un `Error` llano en español; un fallo de la base no se muestra.
    const readable = error instanceof Error && error.constructor === Error && !error.message.startsWith("Failed query")
    return { ok: false, message: readable ? (error as Error).message : REVERSE_FAILED }
  }
}

/** Borra archivos de PDF que ya no valen (best effort). Sólo se llama DESPUÉS del commit (REG-6). */
async function removePdfFiles(keys: ReadonlyArray<string | null>): Promise<void> {
  for (const key of keys) {
    const archivedPdf = key ? resolveMantencionFile(key) : null
    if (archivedPdf) await removeFile(archivedPdf).catch(() => undefined)
  }
}

/** Texto con que queda una observación que se cierra sin respuesta al marcar el registro como revisado (REG-4). */
export const CLOSED_WITHOUT_RESPONSE = "Cerrada sin respuesta al marcar revisado"

/**
 * REG-4: marcar revisado no se bloquea por una observación sin responder, pero tampoco la deja abierta en silencio. Se
 * cierra con ese texto, firmada por quien revisó (desde aquí el mecánico ya no puede responderla), y el cierre queda en
 * la bitácora de la revisión. Devuelve cuántas observaciones se cerraron por registro.
 */
async function closeOpenObservations(tx: Tx, recordIds: readonly string[], userId: string): Promise<Map<string, number>> {
  const closed = new Map<string, number>()
  if (recordIds.length === 0) return closed
  const rows = await tx.update(mantRecordObservations)
    .set({ response: CLOSED_WITHOUT_RESPONSE, respondedBy: userId, respondedAt: sql`now()` })
    .where(and(inArray(mantRecordObservations.recordId, [...recordIds]), isNull(mantRecordObservations.response)))
    .returning({ recordId: mantRecordObservations.recordId })
  for (const row of rows) closed.set(row.recordId, (closed.get(row.recordId) ?? 0) + 1)
  return closed
}

/** Anular (regla 13): sólo jefatura, con motivo; el registro sigue visible y se excluye de lecturas y estados. */
export async function voidRecord(input: { recordId: string; reason: string; viewer: MantViewer }): Promise<RecordLifecycleResult> {
  const { viewer } = input
  if (!hasMantPermission(viewer, "mant:records:void")) return { ok: false, message: "No tienes permiso para anular registros." }
  const reason = input.reason.trim()
  if (reason.length < REASON_MIN_LENGTH) return { ok: false, field: "reason", message: `Escribe el motivo de la anulación (al menos ${REASON_MIN_LENGTH} caracteres).` }
  if (reason.length > REASON_MAX_LENGTH) return { ok: false, field: "reason", message: `El motivo es demasiado largo (máximo ${REASON_MAX_LENGTH} caracteres).` }

  // Los PDF archivados que dejan de valer se borran sólo cuando la anulación ya se confirmó (REG-6): si la
  // transacción falla, la fila sigue nombrándolos y no deben haber desaparecido.
  let obsoletePdfs: Array<string | null> = []
  const notify: RecordNotificationPlan[] = []
  const result = await db.transaction(async (tx): Promise<MantActionResult> => {
    const record = await lockRecord(tx, input.recordId)
    if (!record || !canActOnRecord(recordVisibility(viewer), record)) return { ok: false, message: NOT_FOUND }
    if (record.status === "anulado") return { ok: false, message: `El registro ${label(record)} ya estaba anulado.` }
    // Antes de insertar nada: si la OT ya salió de taller, no se anula (ni anulación ni bitácora).
    const blocked = await assertWorkOrderInWorkshop(tx, record)
    if (blocked) return blocked
    const stock = await reverseRecordStock(tx, record, viewer, reason)
    if (!stock.ok) return { ok: false, message: stock.message }

    await tx.insert(mantRecordVoids).values({ id: nanoid(), recordId: record.id, reason, userId: viewer.userId })
    await tx.update(mantRecords).set({
      status: "anulado",
      // El PDF archivado dejó de ser fiel: se regenera con la marca «ANULADO» (§12).
      pdfStorageKey: null,
      pdfGeneratedAt: null,
      updatedAt: sql`now()`,
    }).where(eq(mantRecords.id, record.id))
    // La revisión que deja de valer: la que nombraba la fila (puede llevar huella) y, por si acaso, el nombre sin huella.
    obsoletePdfs = [record.pdfStorageKey, createMantencionFilePath(pdfStorageName(record.id, pdfRevision(record.status)))]
    await recordAudit({
      userId: viewer.userId,
      userEmail: viewer.email ?? undefined,
      action: "cancel",
      entityType: "mant_record",
      entityId: record.id,
      entityCode: record.folio ?? undefined,
      worksiteId: record.worksiteId,
      oldState: { status: "vigente", review: record.review },
      newState: { status: "anulado", ...(stock.reversed + stock.closedPending > 0 ? { stock: { reversed: stock.reversed, closedPending: stock.closedPending } } : {}) },
      reason,
    }, tx)
    // Al mecánico que firmó o ejecutó el trabajo: el registro anulado ya no cuenta y puede que haya que rehacerlo.
    notify.push(planRecordNotice("voided", record, viewer.userId, { detail: reason }))
    return { ok: true, message: `Registro ${label(record)} anulado.` }
  })
  if (!result.ok) return result
  // El archivo de la revisión anterior ya no lo nombra la fila: se borra (best effort; la descarga lo regenera igual).
  await removePdfFiles(obsoletePdfs)
  dispatchRecordNotifications(notify)
  return { ...result, notify }
}

/** Observar (regla 14): supervisión en su faena, jefatura en todo su alcance. El registro queda «observado». */
export async function observeRecord(input: { recordId: string; text: string; viewer: MantViewer }): Promise<RecordLifecycleResult> {
  const { viewer } = input
  if (!hasMantPermission(viewer, "mant:records:observe")) return { ok: false, message: "No tienes permiso para observar registros." }
  const text = input.text.trim()
  if (text.length < 3) return { ok: false, field: "text", message: "Escribe la observación (al menos 3 letras)." }
  if (text.length > 2000) return { ok: false, field: "text", message: "La observación es demasiado larga (máximo 2.000 letras)." }

  const notify: RecordNotificationPlan[] = []
  const result = await db.transaction(async (tx): Promise<MantActionResult> => {
    const record = await lockRecord(tx, input.recordId)
    // Observar exige además poder LEER el registro, como anular o marcar revisado (auditoría 2026-11-11).
    if (!record || !canObserveRecord(viewer, record) || !canActOnRecord(recordVisibility(viewer), record)) return { ok: false, message: NOT_FOUND }
    if (record.status === "anulado") return { ok: false, message: `El registro ${label(record)} está anulado: ya no admite observaciones.` }

    const observationId = nanoid()
    await tx.insert(mantRecordObservations).values({ id: observationId, recordId: record.id, text, userId: viewer.userId })
    await tx.update(mantRecords).set({ review: "observado", updatedAt: sql`now()` }).where(eq(mantRecords.id, record.id))
    await recordAudit({
      userId: viewer.userId,
      userEmail: viewer.email ?? undefined,
      action: "update",
      entityType: "mant_record",
      entityId: record.id,
      entityCode: record.folio ?? undefined,
      worksiteId: record.worksiteId,
      oldState: { review: record.review },
      newState: { review: "observado", observation: text },
      reason: text,
    }, tx)
    // Al mecánico, con el enlace a su app: antes se enteraba sólo si abría el inicio de la app.
    notify.push(planRecordNotice("observed", record, viewer.userId, { observationId, detail: text }))
    return { ok: true, message: `Observación enviada al mecánico (${label(record)}).` }
  })
  if (!result.ok) return result
  dispatchRecordNotifications(notify)
  return { ...result, notify }
}

/**
 * Revisar (regla 14): quien tiene `mant:records:review` marca el registro como «revisado» (la jefatura y, desde el
 * 2026-11-26, la supervisión de faena). Nadie revisa lo que firmó o ejecutó él mismo: lo revisa otra persona.
 */
export async function markRecordReviewed(input: { recordId: string; viewer: MantViewer }): Promise<MantActionResult> {
  const { viewer } = input
  if (!hasMantPermission(viewer, "mant:records:review")) return { ok: false, message: "No tienes permiso para marcar registros como revisados." }

  return db.transaction(async (tx): Promise<MantActionResult> => {
    const record = await lockRecord(tx, input.recordId)
    if (!record || !canActOnRecord(recordVisibility(viewer), record)) return { ok: false, message: NOT_FOUND }
    if (record.status === "anulado") return { ok: false, message: `El registro ${label(record)} está anulado.` }
    if (record.review === "revisado") return { ok: true, message: `El registro ${label(record)} ya estaba revisado.` }
    if (isOwnRecord(record, viewer.userId)) return { ok: false, message: OWN_RECORD_REVIEW_MESSAGE }

    await tx.update(mantRecords).set({ review: "revisado", updatedAt: sql`now()` }).where(eq(mantRecords.id, record.id))
    const closed = (await closeOpenObservations(tx, [record.id], viewer.userId)).get(record.id) ?? 0
    await recordAudit({
      userId: viewer.userId,
      userEmail: viewer.email ?? undefined,
      action: "update",
      entityType: "mant_record",
      entityId: record.id,
      entityCode: record.folio ?? undefined,
      worksiteId: record.worksiteId,
      oldState: { review: record.review },
      newState: { review: "revisado", ...(closed > 0 ? { observationsClosedWithoutResponse: closed } : {}) },
    }, tx)
    return {
      ok: true,
      message: closed > 0
        ? `Registro ${label(record)} marcado como revisado. ${closed === 1 ? "1 observación quedó cerrada" : `${closed} observaciones quedaron cerradas`} sin respuesta.`
        : `Registro ${label(record)} marcado como revisado.`,
    }
  })
}

/** Resultado de revisar varios registros a la vez: cuántos se marcaron y cuáles se saltaron, con su motivo. */
export type MarkRecordsReviewedResult =
  | {
    ok: true
    message: string
    data: {
      marked: number
      markedIds: string[]
      skipped: Array<{ recordId: string; folio: string | null; reason: ReviewSkipReason; message: string }>
    }
  }
  | { ok: false; message: string }

/**
 * Revisar varios registros a la vez (regla 14), con las MISMAS reglas que `markRecordReviewed`:
 * el permiso `mant:records:review`, el alcance del que mira (un registro fuera de él es «no
 * encontrado», no «sin permiso»), un anulado no se revisa y uno ya revisado no se vuelve a tocar.
 * Cada registro marcado deja su propia fila en la bitácora, igual que de a uno.
 *
 * Todo ocurre en una transacción: si algo falla a medias, no queda ningún registro marcado. Los
 * registros que no admiten la revisión no abortan el lote: se saltan y se informan con su motivo.
 * Los bloqueos se toman en orden de id para que dos lotes cruzados no se esperen entre sí.
 * Observar y anular NO van en lote: piden un texto por registro y anular es destructivo.
 */
export async function markRecordsReviewed(input: { recordIds: readonly string[]; viewer: MantViewer }): Promise<MarkRecordsReviewedResult> {
  const { viewer } = input
  if (!hasMantPermission(viewer, "mant:records:review")) return { ok: false, message: "No tienes permiso para marcar registros como revisados." }
  const recordIds = [...new Set(input.recordIds.map((id) => id.trim()).filter(Boolean))].sort()
  if (recordIds.length === 0) return { ok: false, message: "Elige al menos un registro." }
  if (recordIds.length > MAX_REVIEW_BATCH) return { ok: false, message: `Elige hasta ${MAX_REVIEW_BATCH} registros por vez.` }

  return db.transaction(async (tx): Promise<MarkRecordsReviewedResult> => {
    const found = await tx
      .select({
        id: mantRecords.id,
        folio: mantRecords.folio,
        status: mantRecords.status,
        review: mantRecords.review,
        worksiteId: mantRecords.worksiteId,
        registeredBy: mantRecords.registeredBy,
        executorUserId: mantRecords.executorUserId,
      })
      .from(mantRecords)
      .where(inArray(mantRecords.id, recordIds))
      .orderBy(asc(mantRecords.id))
      .for("update")
    const byId = new Map(found.map((row) => [row.id, row]))
    const visibility = recordVisibility(viewer)
    const folioOf = (row: { folio: string | null }) => row.folio ?? "sin folio"

    const skipped: Array<{ recordId: string; folio: string | null; reason: ReviewSkipReason; message: string }> = []
    const toMark: typeof found = []
    for (const id of recordIds) {
      const record = byId.get(id)
      if (!record || !canActOnRecord(visibility, record)) skipped.push({ recordId: id, folio: null, reason: "no_encontrado", message: NOT_FOUND })
      else if (record.status === "anulado") skipped.push({ recordId: id, folio: record.folio, reason: "anulado", message: `El registro ${folioOf(record)} está anulado.` })
      else if (record.review === "revisado") skipped.push({ recordId: id, folio: record.folio, reason: "ya_revisado", message: `El registro ${folioOf(record)} ya estaba revisado.` })
      else if (isOwnRecord(record, viewer.userId)) skipped.push({ recordId: id, folio: record.folio, reason: "propio", message: `El registro ${folioOf(record)} lo firmaste o ejecutaste tú: lo revisa otra persona.` })
      else toMark.push(record)
    }

    if (toMark.length > 0) {
      await tx.update(mantRecords).set({ review: "revisado", updatedAt: sql`now()` }).where(inArray(mantRecords.id, toMark.map((record) => record.id)))
      // REG-4, igual que de a uno: las observaciones sin responder se cierran y el cierre queda en la bitácora de cada registro.
      const closed = await closeOpenObservations(tx, toMark.map((record) => record.id), viewer.userId)
      for (const record of toMark) {
        const closedHere = closed.get(record.id) ?? 0
        await recordAudit({
          userId: viewer.userId,
          userEmail: viewer.email ?? undefined,
          action: "update",
          entityType: "mant_record",
          entityId: record.id,
          entityCode: record.folio ?? undefined,
          worksiteId: record.worksiteId,
          oldState: { review: record.review },
          newState: { review: "revisado", ...(closedHere > 0 ? { observationsClosedWithoutResponse: closedHere } : {}) },
        }, tx)
      }
    }
    const markedIds = toMark.map((record) => record.id)
    return { ok: true, message: reviewBatchMessage({ marked: markedIds.length, skipped }), data: { marked: markedIds.length, markedIds, skipped } }
  })
}

/**
 * Responder una observación (regla 14): sólo quien registró o ejecutó el
 * trabajo, y una sola vez. La respuesta queda en la bitácora; el estado de
 * revisión no cambia: lo cierra jefatura con «revisado».
 */
export async function replyObservation(input: { observationId: string; response: string; userId: string }): Promise<RecordLifecycleResult> {
  const response = input.response.trim()
  if (response.length < 2) return { ok: false, field: "response", message: "Escribe tu respuesta." }
  if (response.length > 2000) return { ok: false, field: "response", message: "La respuesta es demasiado larga (máximo 2.000 letras)." }

  const notify: RecordNotificationPlan[] = []
  const result = await db.transaction(async (tx): Promise<MantActionResult> => {
    const [observation] = await tx
      .select({
        id: mantRecordObservations.id,
        recordId: mantRecordObservations.recordId,
        observerUserId: mantRecordObservations.userId,
        response: mantRecordObservations.response,
        respondedBy: mantRecordObservations.respondedBy,
      })
      .from(mantRecordObservations)
      .where(eq(mantRecordObservations.id, input.observationId))
      .for("update")
      .limit(1)
    const record = observation ? await lockRecord(tx, observation.recordId) : null
    const mine = !!record && (record.registeredBy === input.userId || record.executorUserId === input.userId)
    if (!observation || !record || !mine) return { ok: false, message: "No encontramos esa observación." }
    // Reintento de la misma respuesta (se perdió la confirmación): no es un error, es el mismo envío.
    if (observation.response === response && observation.respondedBy === input.userId) return { ok: true, message: "Respuesta enviada." }
    // REG-3: un registro anulado no admite respuestas, y su observación ya no vuelve al teléfono para pedirla.
    if (record.status === "anulado") return { ok: false, message: `El registro ${label(record)} está anulado: ya no admite respuestas.` }
    if (observation.response !== null) return { ok: false, message: "Esa observación ya tiene respuesta." }

    const [updated] = await tx
      .update(mantRecordObservations)
      .set({ response, respondedBy: input.userId, respondedAt: sql`now()` })
      .where(and(eq(mantRecordObservations.id, observation.id), isNull(mantRecordObservations.response)))
      .returning({ id: mantRecordObservations.id })
    if (!updated) return { ok: false, message: "Esa observación ya tiene respuesta." }
    await recordAudit({
      userId: input.userId,
      action: "update",
      entityType: "mant_record_observation",
      entityId: observation.id,
      entityCode: record.folio ?? undefined,
      worksiteId: record.worksiteId,
      oldState: { response: null },
      newState: { response },
    }, tx)
    // A quien observó: antes tenía que abrir la pestaña «Observados» para saber si ya le contestaron.
    notify.push(planRecordNotice("replied", record, input.userId, { observationId: observation.id, observerUserId: observation.observerUserId, detail: response }))
    return { ok: true, message: "Respuesta enviada." }
  })
  if (!result.ok || notify.length === 0) return result
  dispatchRecordNotifications(notify)
  return { ...result, notify }
}

/** Entidad de la bitácora del pedido de anulación: una fila por quien lo pide y por registro. */
export const VOID_REQUEST_ENTITY = "mant_record_void_request"

/**
 * Pedir la anulación (AR-10, decisión D15): la supervisión de faena puede observar y revisar pero no anular —anular
 * devuelve stock e invalida el PDF—, así que en vez de escribirle al jefe «pide» desde el propio registro. No cambia el
 * registro: deja el pedido con su motivo en la bitácora y avisa a quien anula en esa faena (`mant_records_void`). Lo
 * que anula, anula con `voidRecord`, con su propio permiso. Quien ya puede anular no necesita pedirlo: se le dice.
 *
 * Mismo alcance que observar (`mant:records:observe` sobre su faena o su alcance global) y el mismo motivo mínimo que la
 * anulación. Pedir dos veces el mismo registro no repite el aviso ni la fila de bitácora.
 */
export async function requestVoidRecord(input: { recordId: string; reason: string; viewer: MantViewer }): Promise<RecordLifecycleResult> {
  const { viewer } = input
  if (!hasMantPermission(viewer, "mant:records:observe")) return { ok: false, message: "No tienes permiso para pedir la anulación de registros." }
  if (hasMantPermission(viewer, "mant:records:void")) return { ok: false, message: "Puedes anular el registro tú mismo: usa «Anular»." }
  const reason = input.reason.trim()
  if (reason.length < REASON_MIN_LENGTH) return { ok: false, field: "reason", message: `Escribe por qué debe anularse (al menos ${REASON_MIN_LENGTH} caracteres).` }
  if (reason.length > REASON_MAX_LENGTH) return { ok: false, field: "reason", message: `El motivo es demasiado largo (máximo ${REASON_MAX_LENGTH} caracteres).` }

  const notify: RecordNotificationPlan[] = []
  // Faena del pedido que quedó (nuevo o ya hecho): con ella se comprueba, ya confirmado, que haya a quién avisar.
  const request = { worksiteId: null as string | null, label: "", alreadyAsked: false }
  let result = await db.transaction(async (tx): Promise<MantActionResult> => {
    const record = await lockRecord(tx, input.recordId)
    if (!record || !canObserveRecord(viewer, record) || !canActOnRecord(recordVisibility(viewer), record)) return { ok: false, message: NOT_FOUND }
    if (record.status === "anulado") return { ok: false, message: `El registro ${label(record)} ya estaba anulado.` }
    request.worksiteId = record.worksiteId
    request.label = label(record)
    // Con el registro bloqueado, dos pedidos del mismo usuario se serializan: el segundo ve la fila del primero.
    const [already] = await tx.select({ id: auditLog.id }).from(auditLog).where(and(
      eq(auditLog.entityType, VOID_REQUEST_ENTITY), eq(auditLog.entityId, record.id), eq(auditLog.userId, viewer.userId),
    )).limit(1)
    if (already) request.alreadyAsked = true
    if (already) return { ok: true, message: `Ya pediste anular ${label(record)}: avisamos a quien anula en la faena.` }

    await recordAudit({
      userId: viewer.userId,
      userEmail: viewer.email ?? undefined,
      action: "create",
      entityType: VOID_REQUEST_ENTITY,
      entityId: record.id,
      entityCode: record.folio ?? undefined,
      worksiteId: record.worksiteId,
      newState: { status: record.status, review: record.review },
      reason,
    }, tx)
    notify.push(planRecordNotice("void_requested", record, viewer.userId, { detail: reason }))
    return { ok: true, message: `Pedido de anulación enviado (${label(record)}).` }
  })
  if (!result.ok) return result
  // Sin nadie con permiso de anular, el pedido queda en la bitácora pero no le llega a nadie: se dice, no se promete un aviso.
  if (request.worksiteId !== null && (await voidRequestRecipients(request.worksiteId, viewer.userId)).length === 0) {
    const head = request.alreadyAsked ? `Ya pediste anular ${request.label}` : "Quedó registrado"
    result = { ok: true, message: `${head}, pero hoy nadie tiene permiso para anular registros: pídeselo a TI.` }
  }
  if (notify.length === 0) return result
  dispatchRecordNotifications(notify)
  return { ...result, notify }
}
