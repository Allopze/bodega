"use server"

import { revalidatePath } from "next/cache"
import { z } from "zod"
import { guardPermission } from "@/lib/auth/can"
import { viewerFromSession } from "@/lib/services/mantencion/access"
import { exportRecords, type ExportOutcome } from "@/lib/services/mantencion/export-records"
import { MAX_REVIEW_BATCH } from "@/lib/mantencion/record-review-batch"
import { confirmRecordMilestone } from "@/lib/services/mantencion/milestones-confirm"
import { markRecordReviewed, markRecordsReviewed, observeRecord, requestVoidRecord, voidRecord, type MarkRecordsReviewedResult } from "@/lib/services/mantencion/record-lifecycle"
import { withoutNotify } from "@/lib/services/mantencion/record-notifications"
import type { MantActionResult } from "@/lib/services/mantencion/result"
import { voidRecordAndReopenWorkOrder } from "@/lib/services/mantencion/record-void-reopen"
import { revalidateQueueOfRecords, revalidateQueueOfWorkOrder } from "@/lib/services/mantencion/queue-revalidation"
import { actorFromSession } from "@/lib/services/mantencion/work-orders/action-support"
import { parseRecordFilters } from "@/lib/services/mantencion/records-filters"
import { reasonSchema } from "@/lib/validation/reason-thresholds"

/**
 * Acciones de jefatura sobre un registro firmado: observar, marcar revisado,
 * anular y exportar a Excel. Cada una pide su permiso del §6 EN el servidor y el
 * servicio (`record-lifecycle`) vuelve a verificar el alcance sobre ESE registro
 * (un supervisor sólo observa en su faena); ocultar un botón no es control de
 * acceso. Los mensajes están en español y se muestran tal cual.
 */

const recordId = z.string().trim().min(1).max(64)
const observationSchema = z.object({
  recordId,
  text: z.string().trim().min(3, "Escribe qué hay que revisar (al menos 3 caracteres).").max(1000, "La observación no puede superar 1.000 caracteres."),
})
const voidSchema = z.object({ recordId, reason: reasonSchema("por qué se anula el registro") })

/**
 * Después de un cambio, se refrescan el detalle, la lista y el panel (los KPI excluyen anulados) y, porque observar,
 * revisar y anular sacan al registro de «por revisar», «Mis pendientes» y el aviso de «Registros firmados».
 */
async function revalidateRecord(id: string) {
  revalidatePath(`/mantencion/registros/${id}`)
  revalidatePath("/mantencion/registros")
  revalidatePath("/mantencion/panel")
  await revalidateQueueOfRecords([id])
}

export async function observeRecordAction(input: { recordId: string; text: string }): Promise<MantActionResult> {
  const guard = await guardPermission("mant:records:observe", "/mantencion/registros")
  if (guard.error) return guard.error
  const parsed = observationSchema.safeParse(input)
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "Revisa la observación." }
  const result = withoutNotify(await observeRecord({ recordId: parsed.data.recordId, text: parsed.data.text, viewer: viewerFromSession(guard.session) }))
  if (result.ok) await revalidateRecord(parsed.data.recordId)
  return result
}

export async function markRecordReviewedAction(input: { recordId: string }): Promise<MantActionResult> {
  const guard = await guardPermission("mant:records:review", "/mantencion/registros")
  if (guard.error) return guard.error
  const parsed = z.object({ recordId }).safeParse(input)
  if (!parsed.success) return { ok: false, message: "No se reconoce el registro." }
  const result = await markRecordReviewed({ recordId: parsed.data.recordId, viewer: viewerFromSession(guard.session) })
  if (result.ok) await revalidateRecord(parsed.data.recordId)
  return result
}

/**
 * Marcar como revisados varios registros de la lista a la vez. Es el mismo permiso y las mismas
 * reglas que de a uno (las vuelve a exigir el servicio, registro por registro); observar y anular
 * no tienen versión en lote. Devuelve cuántos se marcaron y cuáles se saltaron, con su motivo.
 */
export async function markRecordsReviewedAction(input: { recordIds: string[] }): Promise<MarkRecordsReviewedResult> {
  const guard = await guardPermission("mant:records:review", "/mantencion/registros")
  if (guard.error) return guard.error
  const parsed = z.object({ recordIds: z.array(recordId).min(1, "Elige al menos un registro.").max(MAX_REVIEW_BATCH, `Elige hasta ${MAX_REVIEW_BATCH} registros por vez.`) }).safeParse(input)
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "No se reconocen los registros." }
  const result = await markRecordsReviewed({ recordIds: parsed.data.recordIds, viewer: viewerFromSession(guard.session) })
  if (result.ok) {
    for (const id of result.data.markedIds) revalidatePath(`/mantencion/registros/${id}`)
    revalidatePath("/mantencion/registros")
    revalidatePath("/mantencion/panel")
    if (result.data.markedIds.length > 0) await revalidateQueueOfRecords(result.data.markedIds)
  }
  return result
}

export async function voidRecordAction(input: { recordId: string; reason: string }): Promise<MantActionResult> {
  const guard = await guardPermission("mant:records:void", "/mantencion/registros")
  if (guard.error) return guard.error
  const parsed = voidSchema.safeParse(input)
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "Revisa el motivo.", field: "reason" }
  const result = withoutNotify(await voidRecord({ recordId: parsed.data.recordId, reason: parsed.data.reason, viewer: viewerFromSession(guard.session) }))
  if (result.ok) await revalidateRecord(parsed.data.recordId)
  return result
}

/**
 * «Anular y reabrir la OT» en un solo diálogo (MEC-COR-2, A5): anular un registro cuya OT ya salió de taller se rechaza, así que aquí la
 * OT vuelve a taller y después el registro se anula, en dos transacciones en serie. Pide `mant:records:void` EN el servidor; el permiso
 * de devolver la OT (reabrir, recibir o dar conformidad según su estado) lo exige el servicio sobre ESA OT, y avisa antes de tocar
 * nada si falta. Se refrescan el registro, la OT y las colas de los dos.
 */
export async function voidRecordAndReopenWorkOrderAction(input: { recordId: string; reason: string }): Promise<MantActionResult> {
  const guard = await guardPermission("mant:records:void", "/mantencion/registros")
  if (guard.error) return guard.error
  const parsed = voidSchema.safeParse(input)
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "Revisa el motivo.", field: "reason" }
  const result = await voidRecordAndReopenWorkOrder({
    recordId: parsed.data.recordId, reason: parsed.data.reason, viewer: viewerFromSession(guard.session), actor: actorFromSession(guard.session),
  })
  // También cuando la OT ya volvió a taller y el registro no se pudo anular: la ficha y las colas tienen que mostrar lo que sí cambió.
  const reopenedOrder = result.ok ? (result.data.reopened ? result.data.workOrderId : null) : (result.reopened?.workOrderId ?? null)
  if (result.ok) await revalidateRecord(parsed.data.recordId)
  if (reopenedOrder) {
    revalidatePath("/mantencion/ot")
    revalidatePath(`/mantencion/ot/${reopenedOrder}`)
    await revalidateQueueOfWorkOrder(reopenedOrder)
    if (!result.ok) await revalidateRecord(parsed.data.recordId)
  }
  return result.ok ? { ok: true, message: result.message } : { ok: false, message: result.message, ...(result.field ? { field: result.field } : {}) }
}

/**
 * La supervisión de faena (sin `mant:records:void`) pide la anulación (AR-10, D15). Pide `mant:records:observe` EN el
 * servidor y el servicio vuelve a verificar el alcance sobre ESE registro; no cambia el registro, sólo avisa a quien
 * anula en la faena, así que no hay nada que refrescar.
 */
export async function requestVoidRecordAction(input: { recordId: string; reason: string }): Promise<MantActionResult> {
  const guard = await guardPermission("mant:records:observe", "/mantencion/registros")
  if (guard.error) return guard.error
  const parsed = z.object({ recordId, reason: reasonSchema("por qué debe anularse el registro") }).safeParse(input)
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "Revisa el motivo.", field: "reason" }
  return withoutNotify(await requestVoidRecord({ recordId: parsed.data.recordId, reason: parsed.data.reason, viewer: viewerFromSession(guard.session) }))
}

/**
 * Jefatura confirma el hito de una preventiva «por confirmar» (UI-PAN-6). Pide `mant:schedules:manage` EN el servidor (el mismo
 * permiso que decide un salto); el servicio vuelve a verificarlo y valida que el hito sea de ese servicio. Deja quién, cuándo y por
 * qué, con su auditoría en la misma transacción, y cambia la próxima mantención del equipo: se refrescan el detalle, la lista, la
 * ficha del equipo y el Panel.
 */
export async function confirmRecordMilestoneAction(input: { recordId: string; covered: number; reason: string }): Promise<MantActionResult> {
  const guard = await guardPermission("mant:schedules:manage", "/mantencion/registros")
  if (guard.error) return guard.error
  const parsed = z.object({ recordId, covered: z.number().int().positive("Elige el hito que cubrió esta preventiva."), reason: reasonSchema("por qué confirmas ese hito") }).safeParse(input)
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "Revisa los datos.", field: String(parsed.error.issues[0]?.path[0] ?? "") || undefined }
  const result = await confirmRecordMilestone({ ...parsed.data, viewer: viewerFromSession(guard.session) })
  if (!result.ok) return result
  await revalidateRecord(parsed.data.recordId)
  revalidatePath(`/flota/${result.data.vehicleId}/mantencion`)
  revalidatePath("/mantencion/equipos")
  return { ok: true, message: result.message }
}

/** Excel de ESTE registro (el mismo libro de cinco hojas, con una fila en la primera). */
export async function exportRecordAction(input: { recordId: string }): Promise<ExportOutcome> {
  const guard = await guardPermission("mant:export", "/mantencion/registros")
  if (guard.error) return guard.error
  const parsed = z.object({ recordId }).safeParse(input)
  if (!parsed.success) return { ok: false, message: "No se reconoce el registro." }
  return exportRecords({ session: guard.session, filters: parseRecordFilters({}), recordId: parsed.data.recordId })
}
