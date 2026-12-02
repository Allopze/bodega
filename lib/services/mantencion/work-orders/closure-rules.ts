import { workOrderActionType } from "@/lib/mantencion/action-type"

/**
 * Reglas de cierre Trinorma (2026-12, WP3), puras: sin base de datos, para que las prueben las pruebas rápidas y las use
 * la ficha. Lo que lee la base vive en `closure.ts`.
 *
 * - Una OT NUEVA nace con `closure_rules_version = 1`. Una OT anterior queda en nulo y se cierra como antes: no se le
 *   exige diagnóstico, pauta ni fotos que nunca se pidieron (decisión del orquestador: no dejar OT abiertas imposibles
 *   de cerrar sin aviso).
 * - Las reglas sólo miran las OT cuyo tipo es preventiva o correctiva. Una OT sin tipo y sin casillas claras («sin
 *   clasificar») no se bloquea: el interruptor `mantencionActionTypeRequired` decide si el tipo es obligatorio.
 * - La pauta NO la elige una pantalla aparte: la elige el mecánico al firmar la preventiva (`mant_records`). La OT la
 *   toma al terminar, desde su registro enlazado, y la valida contra las pautas del tipo de equipo.
 */

/** Versión de las reglas con que nace cada OT nueva (`mant_work_orders.closure_rules_version`). */
export const CLOSURE_RULES_VERSION = 1
/** Mínimo de una falla o de un diagnóstico: menos que eso no dice nada. Igual que la falla exigida al pedir reparación. */
export const CLOSURE_TEXT_MIN = 5
/** Mínimo del motivo de una desviación. Igual que el del registro (`manualScheduleReason`), para no dejar una OT sin salida. */
export const DEVIATION_REASON_MIN = 3

export interface ClosureFacts {
  closureRulesVersion: number | null
  actionType: string | null
  repair: boolean
  maintenance: boolean
}

/** ¿Estas reglas le exigen algo a la OT? Sólo si nació con ellas y su tipo es preventiva o correctiva. */
export function closureRulesApply(ot: ClosureFacts): boolean {
  if (ot.closureRulesVersion === null) return false
  const type = workOrderActionType(ot)
  return type === "preventiva" || type === "correctiva"
}

/** Lo que le falta a una correctiva para cerrarse. Vacío = completa. */
export function correctiveClosureBlockers(ot: { repairDescription: string | null; diagnosis: string | null; workPerformed: string | null }): string[] {
  const blockers: string[] = []
  if ((ot.repairDescription ?? "").trim().length < CLOSURE_TEXT_MIN) blockers.push("Falta la falla reportada.")
  if ((ot.diagnosis ?? "").trim().length < CLOSURE_TEXT_MIN) blockers.push("Falta el diagnóstico de la falla.")
  if (!(ot.workPerformed ?? "").trim()) blockers.push("Falta el trabajo realizado.")
  return blockers
}

/** Lo que le falta al registro de una preventiva para servir de cierre: el checklist y las dos fotos de la regla 8. */
export function preventiveRecordBlockers(record: { itemCount: number; photoKinds: readonly string[] }): string[] {
  const blockers: string[] = []
  if (record.itemCount === 0) blockers.push("El registro de la preventiva no tiene el checklist de la pauta.")
  if (!record.photoKinds.includes("filtros") || !record.photoKinds.includes("sticker")) {
    blockers.push("Al registro de la preventiva le faltan las fotos del filtro usado y del sticker de mantención.")
  }
  return blockers
}

export interface ScheduleChoice {
  scheduleId: string
  scheduleInterval: number
  suggestedScheduleId: string | null
  suggestedInterval: number
  /** Motivo de la desviación; nulo cuando la pauta y el servicio son los sugeridos. */
  deviationReason: string | null
}

/**
 * La pauta y el servicio que hizo la preventiva, contra lo que tocaba. Si la pauta o el servicio no son los
 * sugeridos, el motivo es obligatorio: el registro ya lo exige al firmar, y aquí se vuelve a exigir por si la base
 * trae un registro sin él.
 */
export function scheduleChoiceOf(
  record: { scheduleId: string; intervalValue: number; suggestedIntervalValue: number; manualScheduleReason: string | null },
  suggestedScheduleId: string | null,
): { ok: true; value: ScheduleChoice } | { ok: false; message: string } {
  const deviates = record.scheduleId !== suggestedScheduleId || record.intervalValue !== record.suggestedIntervalValue
  const reason = record.manualScheduleReason?.trim() ?? ""
  if (deviates && reason.length < DEVIATION_REASON_MIN) {
    return {
      ok: false,
      message: "La pauta o el servicio que hizo la preventiva no son los sugeridos y su registro no dice por qué: jefatura lo corrige antes de terminar.",
    }
  }
  return {
    ok: true,
    value: {
      scheduleId: record.scheduleId,
      scheduleInterval: record.intervalValue,
      suggestedScheduleId,
      suggestedInterval: record.suggestedIntervalValue,
      deviationReason: deviates ? reason : null,
    },
  }
}
