import { eq } from "drizzle-orm"
import { db } from "@/db"
import { fuelVehicles, mantRecords, mantWorkOrders } from "@/db/schema"
import { isOtStatus, OT_STATUS_LABELS, otLabel, returnToWorkshopTransition } from "@/lib/mantencion/work-order-states"
import { REASON_MAX_LENGTH, REASON_MIN_LENGTH } from "@/lib/validation/reason-thresholds"
import { canActOnRecord, hasMantPermission, recordVisibility, type MantViewer } from "./access"
import { voidRecord } from "./record-lifecycle"
import { withoutNotify } from "./record-notifications"
import { canActOnWorkOrder } from "./work-orders/access"
import { rejectWorkOrder, reopenWorkOrder } from "./work-orders/transitions"
import type { WorkOrderActor } from "./work-orders/types"

/**
 * «Anular y reabrir la OT» en un solo diálogo (MEC-COR-2, A5). Anular un registro firmado se rechaza si su OT ya salió de taller
 * (`assertWorkOrderInWorkshop`: anular el único trabajo vigente dejaría la OT acreditando una reparación que ya no existe), así que
 * corregir un dato mal puesto costaba dos pasos en dos pantallas: reabrir la OT y, recién entonces, anular el registro. Aquí son dos
 * transacciones EN SERIE, sin anidar —cada función ya bloquea lo suyo, escribe su bitácora y avisa por su cuenta cuando su
 * transacción confirma (`reopenWorkOrder` / `rejectWorkOrder` y `voidRecord`)—: primero la OT vuelve a taller y después el registro
 * se anula. El mecánico recibe los dos avisos (la OT volvió a taller, el registro se anuló) y registra el trabajo de nuevo.
 *
 * Cada paso exige el permiso de SU acto: `mant:ot:manage` para reabrir una OT cerrada, `mant:ot:receive` para devolver una «por
 * recibir» y `mant:ot:conform` para devolver una «por conformidad» (`OT_TRANSITIONS`), además de `mant:records:void`. Quien no los
 * tenga todos no lo hace desde aquí: se le dice qué falta antes de tocar nada, y la OT no se mueve. Si la OT ya está en taller (o el
 * registro no tiene OT), es la anulación de siempre.
 *
 * Si la OT volvió a taller y el registro ya no se puede anular (otra persona lo anuló en el entretanto, una reposición de stock
 * falló), la OT NO se devuelve a su estado: volver a taller es lo que se pidió y el mecánico ya fue avisado. El mensaje lo dice
 * con claridad para terminar la anulación desde el detalle; repetir la acción con la OT ya en taller sólo anula el registro.
 */

export type VoidAndReopenResult =
  | { ok: true; message: string; data: { workOrderId: string | null; reopened: boolean } }
  | {
    ok: false
    message: string
    field?: string
    /** La OT YA volvió a taller aunque el registro no se anuló: la pantalla tiene que refrescarla. */
    reopened?: { workOrderId: string }
  }

export interface VoidAndReopenInput {
  recordId: string
  /** El motivo de la anulación; es también el de la reapertura de la OT (queda en su historial). */
  reason: string
  viewer: MantViewer
  actor: WorkOrderActor
}

async function loadOrderOfRecord(recordId: string) {
  const [row] = await db
    .select({
      recordFolio: mantRecords.folio,
      recordStatus: mantRecords.status,
      orderId: mantWorkOrders.id,
      orderFolio: mantWorkOrders.folio,
      status: mantWorkOrders.status,
      worksiteId: mantWorkOrders.worksiteId,
      assignedToUserId: mantWorkOrders.assignedToUserId,
      requestedByUserId: mantWorkOrders.requestedByUserId,
      vehicleWorksiteId: fuelVehicles.worksiteId,
    })
    .from(mantRecords)
    .innerJoin(mantWorkOrders, eq(mantWorkOrders.id, mantRecords.workOrderId))
    .innerJoin(fuelVehicles, eq(fuelVehicles.id, mantWorkOrders.vehicleId))
    .where(eq(mantRecords.id, recordId))
    .limit(1)
  return row ?? null
}

export async function voidRecordAndReopenWorkOrder(input: VoidAndReopenInput): Promise<VoidAndReopenResult> {
  const { viewer, actor } = input
  if (!hasMantPermission(viewer, "mant:records:void")) return { ok: false, message: "No tienes permiso para anular registros." }
  const reason = input.reason.trim()
  if (reason.length < REASON_MIN_LENGTH) return { ok: false, field: "reason", message: `Escribe el motivo (al menos ${REASON_MIN_LENGTH} caracteres).` }
  if (reason.length > REASON_MAX_LENGTH) return { ok: false, field: "reason", message: `El motivo es demasiado largo (máximo ${REASON_MAX_LENGTH} caracteres).` }

  const [record] = await db
    .select({ worksiteId: mantRecords.worksiteId, registeredBy: mantRecords.registeredBy, executorUserId: mantRecords.executorUserId })
    .from(mantRecords).where(eq(mantRecords.id, input.recordId)).limit(1)
  // Lo que `voidRecord` vuelve a verificar bajo bloqueo; aquí sólo para no mover la OT de un registro que quien actúa no puede anular.
  if (!record || !canActOnRecord(recordVisibility(viewer), record)) return { ok: false, message: "No encontramos ese registro." }

  const order = await loadOrderOfRecord(input.recordId)
  const transition = order ? returnToWorkshopTransition(order.status) : null
  // En taller (o sin OT): es la anulación de siempre.
  if (!order || !transition) {
    const voided = withoutNotify(await voidRecord({ recordId: input.recordId, reason, viewer }))
    return voided.ok
      ? { ok: true, message: voided.message ?? "Registro anulado.", data: { workOrderId: order?.orderId ?? null, reopened: false } }
      : { ok: false, message: voided.message, ...(voided.field ? { field: voided.field } : {}) }
  }
  if (order.recordStatus === "anulado") return { ok: false, message: `El registro ${order.recordFolio ?? "sin folio"} ya estaba anulado.` }

  const allowed = canActOnWorkOrder(actor, {
    status: order.status, worksiteId: order.worksiteId, assignedToUserId: order.assignedToUserId, requestedByUserId: order.requestedByUserId,
    vehicleWorksiteId: order.vehicleWorksiteId,
  }, transition)
  if (!allowed.ok) {
    const status = isOtStatus(order.status) ? OT_STATUS_LABELS[order.status] : order.status
    return { ok: false, message: `La ${otLabel(order.orderFolio)} está «${status}» y no puedes devolverla a taller: ${allowed.message} Pide a quien puede que la devuelva y anula el registro después.` }
  }

  // 1) La OT vuelve a taller, con el motivo. Su propio permiso, bloqueos, bitácora y aviso: no se anida nada.
  const back = transition === "reopen"
    ? await reopenWorkOrder(actor, { workOrderId: order.orderId, reason })
    : await rejectWorkOrder(actor, { workOrderId: order.orderId, reason })
  if (!back.ok) return { ok: false, message: back.message, ...(back.field ? { field: back.field } : {}) }

  // 2) El registro se anula. Si falla, la OT ya volvió a taller: se dice, para no dejar el cambio a medias en silencio.
  const voided = withoutNotify(await voidRecord({ recordId: input.recordId, reason, viewer }))
  if (!voided.ok) {
    return {
      ok: false,
      message: `La ${otLabel(order.orderFolio)} volvió a taller, pero el registro no se pudo anular: ${voided.message} Anúlalo desde su detalle.`,
      reopened: { workOrderId: order.orderId },
    }
  }
  return {
    ok: true,
    message: `La ${otLabel(order.orderFolio)} volvió a taller y el registro ${order.recordFolio ?? "sin folio"} quedó anulado.`,
    data: { workOrderId: order.orderId, reopened: true },
  }
}
