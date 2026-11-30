import { and, eq, ne, notInArray } from "drizzle-orm"
import { mantWorkOrders } from "@/db/schema"
import { canActOnWorkOrder } from "../access"
import { releaseWorkOrderCapaOnVoid, supersedeWorkOrderCapaEvidence } from "../capa-link"
import { accessFactsOf, applyChange, planFor, refuse, runLocked, type LockedResult } from "../core"
import { releaseWorkOrderAllocationsTx } from "../../parts"
import { rejectOpenLinesOfWorkOrderTx } from "../../parts-notes/line-rejection"
import { markVehicleInWorkshop, markVehicleOutOfWorkshop } from "../vehicle-status"
import type { WorkOrderActor } from "../types"
import { type Base, assertAct, assertReason, nowIso, CLEARED, previousValues } from "./common"

// ── Anular y reabrir ────────────────────────────────────────────────────────

/**
 * Anula la OT (jefatura, o quien la creó mientras no ha entrado a taller: «por asignar» o «asignada»). Si estaba en taller,
 * revierte el estado del equipo. Si nació de un hallazgo de inspección, su acción correctiva (CAPA) viva se cancela con el
 * motivo y el hallazgo vuelve a quedar abierto para derivarlo de nuevo (OT-1, `releaseWorkOrderCapaOnVoid`); y Prevención se
 * entera después del commit: aviso al responsable de la CAPA y al inspector (`capa_cancelled`, `notifications.ts`).
 */
export async function voidWorkOrder(actor: WorkOrderActor, input: Base & { reason: string }): Promise<LockedResult> {
  return runLocked(actor, input, async (ctx) => {
    assertAct(canActOnWorkOrder(actor, accessFactsOf(ctx), "void"))
    const reason = assertReason("void", input.reason)
    const wasInWorkshop = ctx.ot.status === "en_ejecucion"
    // La CAPA del hallazgo, antes de escribir la OT: el evento de la anulación deja constancia de lo que se canceló.
    const capa = await releaseWorkOrderCapaOnVoid(ctx.tx, {
      workOrder: { id: ctx.ot.id, folio: ctx.ot.folio, inspectionFindingId: ctx.ot.inspectionFindingId },
      actorUserId: actor.userId,
      reason,
    })
    const row = await applyChange(ctx, {
      status: "anulada",
      voidedByUserId: actor.userId,
      voidedAt: nowIso(),
      voidReason: reason,
    }, [{ type: "voided", reason, changeSet: capa ? { capaCancelled: capa } : null, clientOpId: input.clientOpId }], {
      reason,
      ...(capa ? { newState: { capaCancelled: capa.capaCode, findingId: capa.findingId } } : {}),
    })
    if (wasInWorkshop) {
      await markVehicleOutOfWorkshop(ctx.tx, { vehicleId: row.vehicleId, folio: row.folio, workOrderId: row.id, actorUserId: actor.userId, reason: "OT anulada" })
    }
    // Las líneas de nota de pedido sin resolver se rechazan solas con el motivo de la anulación, en esta misma transacción (NP4-7).
    await rejectOpenLinesOfWorkOrderTx(ctx.tx, { workOrderId: row.id, actor: { userId: actor.userId }, end: { kind: "anulada", reason } })
    // Anulada, la OT ya no usará lo reservado: pasa a stock libre de la faena (ADR mantención 0001, D5).
    await releaseWorkOrderAllocationsTx(ctx.tx, { workOrderId: row.id, actorUserId: actor.userId, reason: `OT anulada: ${reason}` })
    // Al mecánico asignado (que ya cuenta con ella) y a quien la solicitó. Si la anulación canceló la CAPA del hallazgo, Prevención
    // también se entera (D18): al responsable de la acción y al inspector de la inspección, después del commit y sin repetirse.
    return {
      row,
      notify: [
        planFor(row, "voided", actor, reason),
        ...(capa ? [{ ...planFor(row, "capa_cancelled", actor, reason), capa: { capaActionId: capa.capaActionId, capaCode: capa.capaCode, findingId: capa.findingId } }] : []),
      ],
    }
  })
}

/** Reabre una OT cerrada (jefatura): vuelve a taller, supersede la evidencia de la CAPA y el equipo vuelve a `mantencion`. */
export async function reopenWorkOrder(actor: WorkOrderActor, input: Base & { reason: string }): Promise<LockedResult> {
  return runLocked(actor, input, async (ctx) => {
    assertAct(canActOnWorkOrder(actor, accessFactsOf(ctx), "reopen"))
    const reason = assertReason("reopen", input.reason)
    // Un hallazgo puede tener una OT cerrada y otra viva (re-derivado tras cancelar la CAPA):
    // reabrir la vieja chocaría con el índice único y mezclaría dos intervenciones.
    if (ctx.ot.inspectionFindingId) {
      const [live] = await ctx.tx.select({ folio: mantWorkOrders.folio }).from(mantWorkOrders).where(and(
        eq(mantWorkOrders.inspectionFindingId, ctx.ot.inspectionFindingId),
        ne(mantWorkOrders.id, ctx.ot.id),
        notInArray(mantWorkOrders.status, ["anulada", "cerrada"]),
      )).limit(1)
      if (live) refuse(`El hallazgo ya tiene otra OT abierta (${live.folio}): sigue el trabajo en esa en vez de reabrir ésta.`, "conflict")
    }
    await supersedeWorkOrderCapaEvidence(ctx.tx, {
      workOrder: { id: ctx.ot.id, inspectionFindingId: ctx.ot.inspectionFindingId },
      actorUserId: actor.userId,
      reason,
    })
    const row = await applyChange(ctx, { status: "en_ejecucion", ...CLEARED }, [{
      type: "reopened", reason, changeSet: { previous: previousValues(ctx.ot) }, clientOpId: input.clientOpId,
    }], { reason })
    await markVehicleInWorkshop(ctx.tx, { vehicleId: row.vehicleId, folio: row.folio, actorUserId: actor.userId, reason: "Reabierta" })
    return { row, notify: [planFor(row, "reopened", actor, reason)] }
  })
}
