import { and, eq, isNull, sql } from "drizzle-orm"
import { mantWorkOrderItems } from "@/db/schema"
import { workOrderActionType } from "@/lib/mantencion/action-type"
import { canActOnWorkOrder } from "../access"
import { accessFactsOf, applyChange, CLIENT_OP_EVENTS, linkedRecordState, planFor, refuse, runLocked, type LockedResult } from "../core"
import { closureRulesApply, finishScheduleChoice, type ScheduleChoice } from "../closure"
import { markVehicleOutOfWorkshop } from "../vehicle-status"
import type { WorkOrderActor } from "../types"
import { type Base, assertAct, assertLaborHours, nowIso } from "./common"
import { instantOrClamp } from "./ingreso"

// ── Salida de taller ────────────────────────────────────────────────────────

/**
 * «Salida taller»: en_ejecucion → trabajo_terminado. Exige todos los ítems
 * marcados y al menos un registro VIGENTE enlazado y firmado después de la
 * última devolución a ejecución (un rechazo o una reapertura); sin rechazo
 * basta cualquiera, porque enlazar ya exige que la OT esté en ejecución.
 *
 * Trinorma (2026-12): una preventiva de OT nueva toma aquí su pauta y su servicio desde el registro enlazado, y
 * valida que sean de su tipo de equipo y que una desviación tenga motivo (`closure.ts`). El diagnóstico es opcional
 * al terminar; el cierre lo exige para una correctiva.
 */
export async function finishWorkOrder(
  actor: WorkOrderActor,
  input: Base & { exitAt: string; note: string | null; workPerformed?: string | null; laborHours?: number | null; diagnosis?: string | null },
): Promise<LockedResult> {
  return runLocked(actor, { ...input, clientOpTypes: CLIENT_OP_EVENTS.finish }, async (ctx) => {
    assertAct(canActOnWorkOrder(actor, accessFactsOf(ctx), "finish"))
    // Sin fecha de salida no hay término: la OT sigue «En taller».
    if (!input.exitAt || Number.isNaN(Date.parse(input.exitAt))) {
      refuse("Indica la fecha y hora de salida del taller: sin ella el trabajo no se da por terminado.", "invalid", "exitAt")
    }
    const [pending] = await ctx.tx
      .select({ count: sql<number>`count(*)::int` })
      .from(mantWorkOrderItems)
      .where(and(eq(mantWorkOrderItems.workOrderId, ctx.ot.id), isNull(mantWorkOrderItems.done)))
    if ((pending?.count ?? 0) > 0) {
      refuse(`Marca SÍ o NO en todos los ítems antes de terminar (faltan ${pending?.count}).`, "invalid", "items")
    }
    const { since, linked } = await linkedRecordState(ctx.tx, ctx.ot.id)
    if (!linked) {
      refuse(
        since
          ? "Tras la devolución, registra una correctiva o preventiva nueva desde esta OT antes de terminar."
          : "Registra al menos una correctiva o preventiva desde esta OT antes de terminar.",
        "invalid",
        "records",
      )
    }
    // OT-5: una salida adelantada más de la tolerancia del teléfono se recorta a la hora del servidor, con constancia.
    const clock = instantOrClamp(input.exitAt, "exitAt", !!actor.deviceId, "La fecha y hora de salida no pueden ser futuras.")
    const exitAt = clock.at
    if (ctx.ot.workshopEntryAt && exitAt.getTime() < new Date(ctx.ot.workshopEntryAt).getTime()) {
      refuse("La salida de taller no puede ser anterior al ingreso.", "invalid", "exitAt")
    }
    const note = input.note?.trim() || null
    const workPerformed = input.workPerformed?.trim() || null
    const diagnosis = input.diagnosis?.trim() || null
    const laborHours = input.laborHours ?? null
    assertLaborHours(laborHours)
    if (workPerformed && workPerformed.length > 4000) refuse("El trabajo realizado no puede pasar de 4.000 caracteres.", "invalid", "workPerformed")
    if (diagnosis && diagnosis.length > 4000) refuse("El diagnóstico no puede pasar de 4.000 caracteres.", "invalid", "diagnosis")

    // Trinorma: la pauta de una preventiva de OT nueva sale de su registro enlazado y se valida aquí, bajo bloqueo.
    let schedule: ScheduleChoice | null = null
    if (closureRulesApply(ctx.ot) && workOrderActionType(ctx.ot) === "preventiva") {
      const picked = await finishScheduleChoice(ctx.tx, ctx.ot)
      if (!picked.ok) refuse(picked.message, "invalid", "records")
      schedule = picked.value
    }

    // Sólo se pisa lo que llegó: el mecánico del teléfono (que no lo manda) no borra lo que el PC ya dejó.
    const completion = {
      ...(workPerformed ? { workPerformed } : {}),
      ...(laborHours !== null ? { laborHours } : {}),
      ...(diagnosis ? { diagnosis } : {}),
    }
    const scheduleColumns = schedule ? {
      scheduleId: schedule.scheduleId,
      scheduleInterval: schedule.scheduleInterval,
      suggestedScheduleId: schedule.suggestedScheduleId,
      suggestedInterval: schedule.suggestedInterval,
      deviationReason: schedule.deviationReason,
    } : {}
    const row = await applyChange(ctx, {
      status: "trabajo_terminado",
      workshopExitAt: exitAt.toISOString(),
      finishedByUserId: actor.userId,
      finishedAt: nowIso(),
      ...completion,
      ...scheduleColumns,
    }, [{
      type: "finished",
      reason: note,
      changeSet: {
        exitAt: exitAt.toISOString(), rejectionCount: ctx.ot.rejectionCount, ...completion,
        ...(schedule ? { schedule } : {}),
        ...(clock.clamped ? { clamped: clock.clamped } : {}),
      },
      clientOpId: input.clientOpId,
    }], { newState: { ...completion, ...(schedule ? { schedule } : {}) } })
    await markVehicleOutOfWorkshop(ctx.tx, { vehicleId: row.vehicleId, folio: row.folio, workOrderId: row.id, actorUserId: actor.userId })
    return { row, notify: [planFor(row, "finished", actor)] }
  })
}
