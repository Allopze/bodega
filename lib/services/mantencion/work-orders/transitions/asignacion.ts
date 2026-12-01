import { db } from "@/db"
import { canActOnWorkOrder } from "../access"
import { accessFactsOf, applyChange, planFor, refuse, runLocked, type LockedResult } from "../core"
import { findAssignableMechanic } from "../mechanics"
import type { WorkOrderActor, WorkOrderResult } from "../types"
import { type Base, assertAct, nowIso } from "./common"

// ── Asignación ──────────────────────────────────────────────────────────────

/** Asigna, reasigna (también en taller) o desasigna a un mecánico: sólo `mant:ot:manage`. */
export async function assignWorkOrder(actor: WorkOrderActor, input: Base & { assignedToUserId: string }): Promise<LockedResult> {
  return runLocked(actor, input, async (ctx) => {
    assertAct(canActOnWorkOrder(actor, accessFactsOf(ctx), "assign"))
    if (!(await findAssignableMechanic(ctx.tx, input.assignedToUserId))) {
      refuse("Ese mecánico no existe, está inactivo o no puede ejecutar órdenes de trabajo.", "invalid", "assignedToUserId")
    }
    // `assigneeChanged` se calcula bajo bloqueo: asignar a quien ya la tiene no deja evento ni aviso.
    if (ctx.ot.assignedToUserId === input.assignedToUserId) return { row: ctx.ot }
    const target = ctx.ot.status === "solicitada" ? "asignada" : ctx.ot.status
    const row = await applyChange(ctx, {
      status: target,
      assignedToUserId: input.assignedToUserId,
      assignedByUserId: actor.userId,
      assignedAt: nowIso(),
    }, [{ type: "assigned", changeSet: { from: ctx.ot.assignedToUserId, to: input.assignedToUserId }, clientOpId: input.clientOpId }])
    // El mecánico anterior también se entera: antes seguía creyendo que la OT era suya. El aviso
    // `unassigned` le llega a él (el plan lleva al que la tenía, no al nuevo) y dice que fue reasignada.
    const previous = ctx.ot.assignedToUserId
    return {
      row,
      notify: [
        planFor(row, "assigned", actor),
        ...(previous ? [{ ...planFor(row, "unassigned", actor), assigneeUserId: previous, reassigned: true }] : []),
      ],
    }
  })
}

// `type` y no `interface`: viaja como `data` de un `OperationResult` (`Record<string, unknown>`), y una
// interfaz no tiene firma de índice.
export type AssignBatchResult = {
  /** OT que quedaron con el mecánico, con su versión nueva. */
  assigned: Array<{ workOrderId: string; version: number }>
  /** OT que no se asignaron, con el motivo que dio el servicio (el mismo texto que en la ficha). */
  failed: Array<{ workOrderId: string; message: string }>
}

/**
 * «Asignar a…» en lote: la MISMA `assignWorkOrder` OT por OT, cada una en su transacción, con su bloqueo, su
 * comprobación de permiso y alcance (`canActOnWorkOrder`), su versión esperada, su evento y su aviso al mecánico. Una
 * que falla no deshace las demás: el resultado dice cuáles quedaron y cuáles no, con su motivo. Sin un mecánico
 * elegible no se intenta ninguna. El tope de tamaño lo pone el esquema (`MAX_ASSIGN_BATCH`).
 */
export async function assignWorkOrders(
  actor: WorkOrderActor,
  input: { assignedToUserId: string; workOrders: Array<{ workOrderId: string; expectedVersion: number }> },
): Promise<WorkOrderResult<AssignBatchResult>> {
  if (!(await findAssignableMechanic(db, input.assignedToUserId))) {
    return { ok: false, message: "Ese mecánico no existe, está inactivo o no puede ejecutar órdenes de trabajo.", field: "assignedToUserId", code: "invalid" }
  }
  const result: AssignBatchResult = { assigned: [], failed: [] }
  // En serie: cada OT bloquea su equipo; en paralelo, dos OT del mismo equipo se esperarían sin ganar nada.
  for (const item of input.workOrders) {
    const outcome = await assignWorkOrder(actor, { ...item, assignedToUserId: input.assignedToUserId })
    if (outcome.ok) result.assigned.push({ workOrderId: item.workOrderId, version: outcome.value.version })
    else result.failed.push({ workOrderId: item.workOrderId, message: outcome.message })
  }
  return { ok: true, value: result }
}

/** Devuelve la OT a «por asignar» (sólo desde «asignada», antes del ingreso a taller). */
export async function unassignWorkOrder(actor: WorkOrderActor, input: Base): Promise<LockedResult> {
  return runLocked(actor, input, async (ctx) => {
    assertAct(canActOnWorkOrder(actor, accessFactsOf(ctx), "unassign"))
    const row = await applyChange(ctx, {
      status: "solicitada",
      assignedToUserId: null,
      assignedByUserId: null,
      assignedAt: null,
    }, [{ type: "unassigned", changeSet: { from: ctx.ot.assignedToUserId }, clientOpId: input.clientOpId }])
    // El aviso va al mecánico que la tenía: la fila ya no trae asignado.
    return { row, notify: ctx.ot.assignedToUserId ? [{ ...planFor(row, "unassigned", actor), assigneeUserId: ctx.ot.assignedToUserId }] : undefined }
  })
}
