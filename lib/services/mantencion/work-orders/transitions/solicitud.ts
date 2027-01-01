import { and, eq } from "drizzle-orm"
import { mantWorkOrderItems } from "@/db/schema"
import { getOperationalSettings } from "@/lib/services/system-settings"
import type { EditWorkOrderInput } from "@/lib/mantencion/work-order-schemas"
import { canEditRequest } from "../access"
import { accessFactsOf, applyChange, runLocked, type LockedResult, type OtRow } from "../core"
import { checkClassification, checkFailure, checkRequestFields, itemRows, normalizeItems } from "../create"
import type { WorkOrderActor } from "../types"
import { assertAct } from "./common"

// ── Editar la solicitud ─────────────────────────────────────────────────────

function summarize(ot: OtRow) {
  return {
    repair: ot.repair, maintenance: ot.maintenance, requestDate: ot.requestDate, requesterName: ot.requesterName,
    repairDescription: ot.repairDescription, observations: ot.observations,
    actionType: ot.actionType, specialties: ot.specialties, executionWorksiteId: ot.executionWorksiteId,
    affectedSystems: ot.affectedSystems, canKeepWorking: ot.canKeepWorking,
  }
}

/** Edita la cabecera y los ítems pedidos mientras la OT está «por asignar» o «asignada». */
export async function editWorkOrderRequest(actor: WorkOrderActor, input: EditWorkOrderInput): Promise<LockedResult> {
  return runLocked(actor, input, async (ctx) => {
    assertAct(canEditRequest(actor, accessFactsOf(ctx)))
    checkRequestFields(input)
    const { mantencionActionTypeRequired } = await getOperationalSettings(ctx.tx)
    // Un campo que el llamador no manda (undefined) se conserva; sólo `null` lo borra.
    const keep = {
      actionType: input.actionType === undefined ? ctx.ot.actionType : input.actionType,
      specialties: input.specialties === undefined ? ctx.ot.specialties : input.specialties,
      executionWorksiteId: input.executionWorksiteId === undefined ? ctx.ot.executionWorksiteId : input.executionWorksiteId,
    }
    const classification = await checkClassification(ctx.tx, keep, {
      imputationWorksiteId: ctx.ot.worksiteId, required: mantencionActionTypeRequired === 1, previousActionType: ctx.ot.actionType,
      previousExecutionWorksiteId: ctx.ot.executionWorksiteId, isEdit: true,
    })
    // Los ítems de un tipo desmarcado no se guardan (OT-5): sólo cuentan los de REPARACIÓN (anexos) y MANTENCIÓN.
    const items = normalizeItems(input.repair ? input.annexItems : [], input.maintenance ? input.maintenanceItems : [])
    const failure = checkFailure({
      repair: input.repair,
      affectedSystems: input.affectedSystems === undefined ? ctx.ot.affectedSystems : input.affectedSystems,
      canKeepWorking: input.canKeepWorking === undefined ? ctx.ot.canKeepWorking : input.canKeepWorking,
    })
    const patch = {
      ...classification,
      ...failure,
      repair: input.repair,
      maintenance: input.maintenance,
      requestDate: input.requestDate,
      requesterName: input.requesterName.trim(),
      repairDescription: input.repairDescription?.trim() || null,
      observations: input.observations?.trim() || null,
    }
    const previousItems = await ctx.tx.select({ kind: mantWorkOrderItems.kind, description: mantWorkOrderItems.description })
      .from(mantWorkOrderItems)
      .where(and(eq(mantWorkOrderItems.workOrderId, ctx.ot.id), eq(mantWorkOrderItems.origin, "solicitud")))
    await ctx.tx.delete(mantWorkOrderItems).where(and(eq(mantWorkOrderItems.workOrderId, ctx.ot.id), eq(mantWorkOrderItems.origin, "solicitud")))
    const rows = itemRows(ctx.ot.id, actor.userId, items)
    if (rows.length) await ctx.tx.insert(mantWorkOrderItems).values(rows)
    const row = await applyChange(ctx, patch, [{
      type: "edited",
      changeSet: {
        before: summarize(ctx.ot),
        after: patch,
        items: { before: previousItems, after: rows.map((item) => ({ kind: item.kind, description: item.description })) },
      },
    }], { oldState: summarize(ctx.ot), newState: patch })
    return { row }
  })
}
