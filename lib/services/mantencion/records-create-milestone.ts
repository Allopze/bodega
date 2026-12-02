import { logger } from "@/lib/logger"
import type { SyncPreventiveRecord } from "@/lib/mantencion/contracts"
import { formatReading } from "@/lib/mantencion/format"
import {
  classifyRegistration, MIN_JUMP_REASON, nextMilestone, serviceOfMilestone, type MilestoneBasis, type MilestoneReviewCode,
} from "@/lib/mantencion/milestones"
import { chainBefore, classifyLegacyPayload } from "@/lib/mantencion/milestones-resolve"
import { baseInterval, legacyPointForReading } from "@/lib/mantencion/schedule"
import type { MantScheduleSnapshot } from "@/lib/mantencion/types"
import { hasMantPermission } from "./access"
import type { VehicleContext, VehicleHistory } from "./records-create-context"
import { reject, type Author, type MilestonePlan, type Validated } from "./records-create-types"

/**
 * El hito de una preventiva que llega (UI-PAN-6, plan §4.2). El servidor decide con la cadena del
 * equipo —lo que cubrieron las preventivas anteriores—, nunca con la lectura redondeada, y nunca
 * confía en lo que el teléfono cree que tocaba: sólo lo registra en el log si difiere.
 *
 * - Con `milestone` (app nueva): `pendiente`, `repetida`, o `salto` (sólo con `mant:schedules:manage`
 *   y motivo de {@link MIN_JUMP_REASON}+ caracteres); cualquier otra cosa es un 422 accionable.
 * - Sin `milestone` (app anterior): el trabajo ya se hizo, así que nunca se rechaza; lo que no es el
 *   pendiente queda `por_confirmar` para jefatura, y se deja un `MANT_MILESTONE_LEGACY_PAYLOAD`.
 * - Cadena sin resolver (una preventiva anterior sigue por confirmar): `cadena_interrumpida`.
 */

export const JUMP_PERMISSION = "mant:schedules:manage"

export interface PlannedMilestone {
  milestone: MilestonePlan
  /** Intervalo del hito que tocaba (columna `suggested_interval_value`). */
  suggestedIntervalValue: number
  /** Motivo para `manual_schedule_reason` cuando el servicio hecho difiere del que tocaba (o null). */
  manualScheduleReason: string | null
}

const flagged = (code: MilestoneReviewCode, due: number | null): MilestonePlan => ({ basis: "por_confirmar", covered: null, due, reviewCode: code, reason: null, decidedBy: null })

/** Motivo automático cuando el servicio difiere de lo que tocaba y no hubo quien lo escribiera (por confirmar o repetida). */
const AUTO_REASON = "Hito por confirmar por jefatura"

/**
 * `scheduleDeviates`: la pauta usada no es la del equipo. El motivo es OPCIONAL (Trinorma 2026-12): si llega, se guarda aunque el
 * servicio coincida con el sugerido, para que la trazabilidad de la OT lo muestre; si no llega, no se exige.
 */
export function planMilestone(
  input: SyncPreventiveRecord,
  vehicle: VehicleContext,
  history: VehicleHistory,
  snapshot: MantScheduleSnapshot,
  author: Author,
  scheduleDeviates = false,
): Validated<PlannedMilestone> {
  const base = baseInterval(snapshot.intervals)
  const chain = chainBefore({ declared: vehicle.declared, records: history.chain, at: { workDate: input.workDate, reading: input.reading } })
  const pending = chain.covered === null ? base : nextMilestone(base, chain.covered)
  const typed = input.manualScheduleReason?.trim() ?? ""
  const reasonFor = (due: number | null, covered: number | null): string | null => {
    const suggested = due === null ? legacyPointForReading(snapshot.intervals, input.reading, snapshot.cyclic).intervalValue : serviceOfMilestone(snapshot.intervals, snapshot.cyclic, due)
    const service = covered === null ? input.intervalValue : serviceOfMilestone(snapshot.intervals, snapshot.cyclic, covered)
    if (suggested === service) return typed.length >= 3 ? typed : null
    return typed.length >= 3 ? typed : AUTO_REASON
  }
  const suggestedFor = (due: number | null) => due === null
    ? legacyPointForReading(snapshot.intervals, input.reading, snapshot.cyclic).intervalValue
    : serviceOfMilestone(snapshot.intervals, snapshot.cyclic, due)

  // Teléfono con la versión anterior de la app: sin hito en el payload.
  if (input.milestone === undefined) {
    logger.warn("[mantencion/hitos] registro sin hito en el payload (app anterior)", { code: "MANT_MILESTONE_LEGACY_PAYLOAD", vehicleId: vehicle.vehicleId })
    const legacy = classifyLegacyPayload(chain, { reading: input.reading, intervalValue: input.intervalValue, schedule: { intervals: snapshot.intervals, cyclic: snapshot.cyclic === true } })
    const plan: MilestonePlan = { basis: legacy.basis, covered: legacy.covered, due: legacy.due, reviewCode: legacy.reviewCode, reason: null, decidedBy: null }
    return { ok: true, value: { milestone: plan, suggestedIntervalValue: suggestedFor(plan.due), manualScheduleReason: reasonFor(plan.due, plan.covered) } }
  }

  const milestone = input.milestone
  if (serviceOfMilestone(snapshot.intervals, snapshot.cyclic, milestone) !== input.intervalValue) {
    return reject(`El hito ${formatReading(milestone, snapshot.unit)} corresponde a otro intervalo que el de ${formatReading(input.intervalValue, snapshot.unit)}. Actualiza la app y vuelve a hacer la preventiva.`, "milestone")
  }
  if (input.dueMilestone !== undefined && chain.covered !== null && !chain.broken && input.dueMilestone !== pending) {
    logger.info("[mantencion/hitos] el teléfono suponía otro hito pendiente", { code: "MANT_MILESTONE_DUE_MISMATCH", vehicleId: vehicle.vehicleId, phone: input.dueMilestone, server: pending })
  }

  if (chain.broken) {
    const plan = flagged("cadena_interrumpida", null)
    return { ok: true, value: { milestone: plan, suggestedIntervalValue: suggestedFor(null), manualScheduleReason: reasonFor(null, null) } }
  }

  if (chain.covered === null) {
    // Ancla: sin mantención anterior no hay pendiente. El mecánico eligió el servicio (con motivo si no es el sugerido por la lectura).
    if (milestone % base !== 0) return reject(`El hito ${formatReading(milestone, snapshot.unit)} no es un múltiplo de ${formatReading(base, snapshot.unit)}.`, "milestone")
    const suggested = suggestedFor(null)
    if (suggested !== input.intervalValue && typed.length < 3) {
      return reject(`Tocaba la de ${formatReading(suggested, snapshot.unit)}. Para hacer otra, escribe el motivo.`, "manualScheduleReason")
    }
    const plan: MilestonePlan = { basis: "ancla", covered: milestone, due: milestone, reviewCode: null, reason: null, decidedBy: null }
    // Con el servicio sugerido, el motivo sólo se guarda si la pauta usada no es la del equipo (y el mecánico lo escribió).
    const keepTyped = scheduleDeviates && typed.length >= 3
    return { ok: true, value: { milestone: plan, suggestedIntervalValue: suggested, manualScheduleReason: suggested === input.intervalValue && !keepTyped ? null : typed } }
  }

  const classified = classifyRegistration({
    base, pending, chosen: milestone, maxCovered: chain.covered, canJump: hasMantPermission(author.viewer, JUMP_PERMISSION), reason: typed,
  })
  if (!classified.ok) return reject(classified.message, classified.code === "jump_reason" ? "manualScheduleReason" : "milestone")
  const plan: MilestonePlan = classified.basis === "salto"
    ? { basis: "salto", covered: classified.covered, due: classified.due, reviewCode: null, reason: typed, decidedBy: author.userId }
    : { basis: classified.basis as Extract<MilestoneBasis, "pendiente" | "repetida">, covered: classified.covered, due: classified.due, reviewCode: null, reason: null, decidedBy: null }
  const manual = classified.basis === "salto" ? typed : reasonFor(plan.due, plan.covered)
  return { ok: true, value: { milestone: plan, suggestedIntervalValue: suggestedFor(plan.due), manualScheduleReason: manual } }
}

export { MIN_JUMP_REASON }
