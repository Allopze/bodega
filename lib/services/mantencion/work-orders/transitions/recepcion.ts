import { type OtTransition } from "@/lib/mantencion/work-order-states"
import { todayInChile } from "@/lib/utils"
import { canActOnWorkOrder } from "../access"
import { activateWorkOrderCapaEvidence } from "../capa-link"
import { closureBlockersOf } from "../closure"
import { accessFactsOf, applyChange, assertNotFuture, planFor, refuse, runLocked, type LockedResult } from "../core"
import { releaseWorkOrderAllocationsTx } from "../../parts"
import { rejectOpenLinesOfWorkOrderTx } from "../../parts-notes/line-rejection"
import { assertNoPendingPartsNotesTx } from "../../parts-notes/close-guard"
import { markVehicleInWorkshop } from "../vehicle-status"
import type { WorkOrderActor } from "../types"
import { type Base, assertAct, nowIso, assertReason, CLEARED, previousValues } from "./common"

// ── Recepciones ─────────────────────────────────────────────────────────────

/** «Recepción»: quien retira el equipo del taller (jefatura de mantención o administración de contrato). */
export async function receiveWorkOrder(actor: WorkOrderActor, input: Base & { receivedAt: string; receiverName: string }): Promise<LockedResult> {
  return runLocked(actor, input, async (ctx) => {
    assertAct(canActOnWorkOrder(actor, accessFactsOf(ctx), "receive"))
    const receiverName = input.receiverName.trim()
    if (receiverName.length < 2) refuse("Indica el nombre de quien recibe.", "invalid", "receiverName")
    const receivedAt = new Date(input.receivedAt)
    if (ctx.ot.workshopExitAt && receivedAt.getTime() < new Date(ctx.ot.workshopExitAt).getTime()) {
      refuse("La recepción no puede ser anterior a la salida de taller.", "invalid", "receivedAt")
    }
    assertNotFuture(input.receivedAt, "La fecha y hora de recepción no pueden ser futuras.", "receivedAt")
    const row = await applyChange(ctx, {
      status: "recepcionada",
      receivedAt: receivedAt.toISOString(),
      receiverName,
      receivedByUserId: actor.userId,
      receivedRecordedAt: nowIso(),
    }, [{ type: "received", changeSet: { receivedAt: receivedAt.toISOString(), receiverName }, clientOpId: input.clientOpId }])
    return { row, notify: [planFor(row, "received", actor)] }
  })
}

/**
 * Rechazo en la recepción (desde «por recibir») o en la conformidad (desde «por
 * conformidad»): el estado decide cuál. Vuelve a «en taller» con el mismo
 * mecánico, motivo obligatorio, `rejection_count + 1`, y limpia salida y
 * recepciones (los valores viejos quedan en el evento).
 */
export async function rejectWorkOrder(actor: WorkOrderActor, input: Base & { reason: string }): Promise<LockedResult> {
  return runLocked(actor, input, async (ctx) => {
    const transition: OtTransition = ctx.ot.status === "recepcionada" ? "reject_conformity" : "reject_receipt"
    assertAct(canActOnWorkOrder(actor, accessFactsOf(ctx), transition))
    const reason = assertReason(transition, input.reason)
    const row = await applyChange(ctx, {
      status: "en_ejecucion",
      rejectionCount: ctx.ot.rejectionCount + 1,
      ...CLEARED,
    }, [{
      type: "rejected",
      reason,
      changeSet: {
        stage: transition === "reject_conformity" ? "conformidad" : "recepcion",
        rejectionCount: ctx.ot.rejectionCount + 1,
        previous: previousValues(ctx.ot),
      },
      clientOpId: input.clientOpId,
    }])
    await markVehicleInWorkshop(ctx.tx, { vehicleId: row.vehicleId, folio: row.folio, actorUserId: actor.userId, reason: "Devuelta a taller" })
    return { row, notify: [planFor(row, "rejected", actor, reason)] }
  })
}

/**
 * «Recepción en faena» = conformidad: cierra la OT. La faena del equipo debe
 * ser del usuario (un rol global, cualquiera). Si la OT nació de un hallazgo de
 * inspección, acredita su CAPA y cierra el hallazgo en la misma transacción.
 */
export async function conformWorkOrder(actor: WorkOrderActor, input: Base & { faenaReceivedAt: string; faenaReceiverName: string }): Promise<LockedResult> {
  return runLocked(actor, input, async (ctx) => {
    assertAct(canActOnWorkOrder(actor, accessFactsOf(ctx), "conform"))
    const receiverName = input.faenaReceiverName.trim()
    if (receiverName.length < 2) refuse("Indica el nombre de quien recibe en faena.", "invalid", "faenaReceiverName")
    // Trinorma (2026-12): una preventiva o correctiva de OT nueva no cierra sin su checklist, fotos, diagnóstico o trabajo.
    const missing = await closureBlockersOf(ctx.tx, ctx.ot)
    if (missing.length) refuse(`Antes de cerrar la orden: ${missing.join(" ")}`, "invalid", "closure")
    const receivedAt = new Date(input.faenaReceivedAt)
    if (ctx.ot.receivedAt && receivedAt.getTime() < new Date(ctx.ot.receivedAt).getTime()) {
      refuse("La recepción en faena no puede ser anterior a la recepción del equipo.", "invalid", "faenaReceivedAt")
    }
    assertNotFuture(input.faenaReceivedAt, "La fecha y hora de la recepción en faena no pueden ser futuras.", "faenaReceivedAt")
    await assertNoPendingPartsNotesTx(ctx.tx, ctx.ot.id)
    const closedAt = nowIso()
    const row = await applyChange(ctx, {
      status: "cerrada",
      faenaReceivedAt: receivedAt.toISOString(),
      faenaReceiverName: receiverName,
      faenaReceivedByUserId: actor.userId,
      closedAt,
    }, [{ type: "conformed", changeSet: { faenaReceivedAt: receivedAt.toISOString(), faenaReceiverName: receiverName }, clientOpId: input.clientOpId }])
    await activateWorkOrderCapaEvidence(ctx.tx, {
      workOrder: { id: row.id, folio: row.folio, inspectionFindingId: row.inspectionFindingId },
      actorUserId: actor.userId,
      conformedOn: todayInChile(receivedAt),
    })
    // Las líneas de nota de pedido que nadie alcanzó a resolver ya no tienen a quién llegar: se rechazan solas, con el motivo,
    // en esta misma transacción (NP4-7). Antes de liberar las reservas: la OT, luego las filas de la nota, luego las reservas.
    await rejectOpenLinesOfWorkOrderTx(ctx.tx, { workOrderId: row.id, actor: { userId: actor.userId }, end: { kind: "cerrada" } })
    // Lo reservado para la OT y no usado pasa a stock libre de la faena (ADR mantención 0001, D5). Con la OT ya bloqueada `FOR UPDATE`.
    await releaseWorkOrderAllocationsTx(ctx.tx, { workOrderId: row.id, actorUserId: actor.userId, reason: "OT cerrada" })
    return { row, notify: [planFor(row, "closed", actor)] }
  })
}
