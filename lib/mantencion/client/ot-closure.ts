import { workOrderActionType } from "@/lib/mantencion/action-type"
import { CLOSURE_TEXT_MIN, closureRulesApply } from "@/lib/services/mantencion/work-orders/closure-rules"

/**
 * Diagnóstico y trabajo realizado al terminar una OT, en el teléfono (Trinorma 2026-12). Puro: sin red ni IndexedDB.
 * Las reglas son las del servidor (`closure-rules.ts`): una correctiva de reglas v1 no termina sin ellos. El servidor
 * vuelve a validar; aquí sólo se dice antes, en el formulario, con las mismas palabras.
 */

export interface ClosureTextFacts {
  actionType?: string | null
  closureRulesVersion?: number | null
  repair: boolean
  maintenance: boolean
}

/** ¿Esta OT exige diagnóstico y trabajo realizado para terminar? Sólo la correctiva nacida con las reglas v1. */
export function closureTextRequired(ot: ClosureTextFacts): boolean {
  const facts = {
    actionType: ot.actionType ?? null,
    closureRulesVersion: ot.closureRulesVersion ?? null,
    repair: ot.repair,
    maintenance: ot.maintenance,
  }
  return closureRulesApply(facts) && workOrderActionType(facts) === "correctiva"
}

export interface ClosureTextErrors {
  diagnosis?: string
  workPerformed?: string
}

/**
 * Lo que falta en el formulario de salida. Con `required` (correctiva v1), el diagnóstico y el trabajo son obligatorios.
 * Sin él, son opcionales, pero un diagnóstico escrito debe tener el mínimo del cierre (el servidor lo rechazaría).
 */
export function closureTextErrors(input: { diagnosis: string; workPerformed: string; required: boolean }): ClosureTextErrors {
  const errors: ClosureTextErrors = {}
  const diagnosis = input.diagnosis.trim()
  if (input.required && diagnosis.length < CLOSURE_TEXT_MIN) {
    errors.diagnosis = `Falta el diagnóstico de la falla: escribe al menos ${CLOSURE_TEXT_MIN} caracteres.`
  } else if (diagnosis.length > 0 && diagnosis.length < CLOSURE_TEXT_MIN) {
    errors.diagnosis = `El diagnóstico necesita al menos ${CLOSURE_TEXT_MIN} caracteres.`
  }
  if (input.required && input.workPerformed.trim() === "") errors.workPerformed = "Falta el trabajo realizado."
  return errors
}

/**
 * ¿Falta la falla reportada? La pide la solicitud; si la OT no la trae, la correctiva no cierra aunque el mecánico termine.
 * Es un aviso: la completa jefatura en la OT (el mecánico no la edita).
 */
export function reportedFailureMissing(ot: { repairDescription: string | null }): boolean {
  return (ot.repairDescription ?? "").trim().length < CLOSURE_TEXT_MIN
}
