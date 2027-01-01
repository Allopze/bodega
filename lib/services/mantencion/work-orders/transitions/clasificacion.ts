import { inArray } from "drizzle-orm"
import { mantWorkOrders, worksites } from "@/db/schema"
import { getOperationalSettings } from "@/lib/services/system-settings"
import type { ReclassifyWorkOrderInput } from "@/lib/mantencion/work-order-schemas"
import { isValidReason, REASON_MIN_LENGTH } from "@/lib/validation/reason-thresholds"
import { canReclassifyWorkOrder } from "../access"
import { accessFactsOf, applyChange, refuse, runLocked, type LockedResult } from "../core"
import { checkClassification, checkFailure } from "../create"
import type { WorkOrderActor } from "../types"
import { assertAct, assertLaborHours } from "./common"

// ── Corregir la clasificación ───────────────────────────────────────────────

const sameList = (a: readonly string[] | null | undefined, b: readonly string[] | null | undefined) => JSON.stringify(a ?? []) === JSON.stringify(b ?? [])

/**
 * Corrige tipo de acción, especialidades, faena de ejecución, partes del equipo que fallan, si puede
 * seguir trabajando y, si la OT ya pasó por la salida de taller, horas hombre. Es la puerta para lo que
 * «Editar orden» ya no alcanza (OT en taller, por recibir, por conformidad o cerrada): sólo
 * `mant:ot:manage`, en cualquier estado salvo anulada, con motivo, y deja el evento `edited` con
 * `scope: "clasificacion"` y qué cambió (antes → después). No toca el estado ni la versión de nadie
 * más: sólo `version + 1`. Un campo no enviado (`undefined`) se conserva; `null` o una lista vacía lo
 * borra. La respuesta a «¿Puede seguir trabajando?» sólo vive en una reparación: sin ella se ignora lo
 * enviado y queda `null`. Nada de esto viaja por la sincronización del teléfono.
 */
export async function reclassifyWorkOrder(actor: WorkOrderActor, input: ReclassifyWorkOrderInput): Promise<LockedResult> {
  return runLocked(actor, input, async (ctx) => {
    assertAct(canReclassifyWorkOrder(actor, accessFactsOf(ctx)))
    const reason = (input.reason ?? "").trim()
    if (!isValidReason(reason)) refuse(`Escribe un motivo de al menos ${REASON_MIN_LENGTH} caracteres.`, "invalid", "reason")
    const { mantencionActionTypeRequired } = await getOperationalSettings(ctx.tx)
    const ot = ctx.ot
    const keep = {
      actionType: input.actionType === undefined ? ot.actionType : input.actionType,
      specialties: input.specialties === undefined ? ot.specialties : input.specialties,
      executionWorksiteId: input.executionWorksiteId === undefined ? ot.executionWorksiteId : input.executionWorksiteId,
    }
    const classification = await checkClassification(ctx.tx, keep, {
      imputationWorksiteId: ot.worksiteId, required: mantencionActionTypeRequired === 1, previousActionType: ot.actionType,
      previousExecutionWorksiteId: ot.executionWorksiteId, isEdit: true,
    })

    // Las horas hombre se registran al salir del taller: mientras la OT no haya pasado por la salida, no hay qué corregir.
    let laborHours = ot.laborHours
    if (input.laborHours !== undefined && input.laborHours !== ot.laborHours) {
      if (!ot.workshopExitAt) refuse("Las horas hombre se registran en la salida de taller: esta orden todavía no pasa por ahí.", "invalid", "laborHours")
      laborHours = input.laborHours
      assertLaborHours(laborHours)
    }

    const before: Record<string, unknown> = {}
    const after: Record<string, unknown> = {}
    const patch: Partial<typeof mantWorkOrders.$inferInsert> = {}
    if (classification.actionType !== ot.actionType) {
      before.actionType = ot.actionType; after.actionType = classification.actionType; patch.actionType = classification.actionType
    }
    if (!sameList(classification.specialties, ot.specialties)) {
      before.specialties = ot.specialties ?? []; after.specialties = classification.specialties ?? []; patch.specialties = classification.specialties
    }
    if (classification.executionWorksiteId !== ot.executionWorksiteId) {
      before.executionWorksiteId = ot.executionWorksiteId; after.executionWorksiteId = classification.executionWorksiteId
      patch.executionWorksiteId = classification.executionWorksiteId
      // Los nombres quedan en el evento: el historial no vuelve a buscar una faena que después se desactive.
      const ids = [ot.executionWorksiteId, classification.executionWorksiteId].filter((value): value is string => !!value)
      const names = new Map((ids.length
        ? await ctx.tx.select({ id: worksites.id, name: worksites.name }).from(worksites).where(inArray(worksites.id, ids))
        : []).map((row) => [row.id, row.name]))
      before.executionWorksiteName = ot.executionWorksiteId ? names.get(ot.executionWorksiteId) ?? null : null
      after.executionWorksiteName = classification.executionWorksiteId ? names.get(classification.executionWorksiteId) ?? null : null
    }
    if (laborHours !== ot.laborHours) {
      before.laborHours = ot.laborHours; after.laborHours = laborHours; patch.laborHours = laborHours
    }
    // Mismo ayudante que el alta y la edición: la respuesta se ignora sin reparación y una lista vacía es «no se informó».
    const failure = checkFailure({
      repair: ot.repair,
      affectedSystems: input.affectedSystems === undefined ? ot.affectedSystems : input.affectedSystems,
      canKeepWorking: input.canKeepWorking === undefined ? ot.canKeepWorking : input.canKeepWorking,
    })
    if (!sameList(failure.affectedSystems, ot.affectedSystems)) {
      before.affectedSystems = ot.affectedSystems ?? []; after.affectedSystems = failure.affectedSystems ?? []
      patch.affectedSystems = failure.affectedSystems
    }
    if (failure.canKeepWorking !== ot.canKeepWorking) {
      before.canKeepWorking = ot.canKeepWorking; after.canKeepWorking = failure.canKeepWorking
      patch.canKeepWorking = failure.canKeepWorking
    }
    // Trinorma (2026-12): el diagnóstico y el trabajo realizado los completa la jefatura cuando el teléfono no los manda.
    // Sólo cambia lo que llega (`undefined` se conserva; vacío lo borra), igual que las horas.
    for (const key of ["diagnosis", "workPerformed"] as const) {
      const sent = input[key]
      if (sent === undefined) continue
      const next = sent?.trim() || null
      if (next !== ot[key]) { before[key] = ot[key]; after[key] = next; patch[key] = next }
    }
    if (Object.keys(after).length === 0) refuse("No cambiaste nada de la clasificación.", "invalid")

    const row = await applyChange(ctx, patch, [{
      type: "edited", reason, changeSet: { scope: "clasificacion", reason, before, after },
    }], { reason, oldState: before, newState: after })
    return { row }
  })
}
