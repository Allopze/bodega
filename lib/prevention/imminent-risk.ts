/**
 * lib/prevention/imminent-risk.ts
 *
 * Reglas y etiquetas puras del riesgo grave e inminente (Tanda 3, RIE-15).
 * Las comparten el servicio, el formulario y las pruebas.
 *
 * Base: art. 184 bis del Código del Trabajo y art. 18 DS 44 (interrumpir la
 * labor y comunicar); art. 19 inc. final DS 44 (revisar el plan y el programa e
 * informar a las personas trabajadoras y al CPHS); art. 39 DS 44 (reunión
 * extraordinaria del CPHS). La obligación exacta de interrumpir se rotula
 * «Verificar» en la pantalla hasta confirmarla con el texto vigente.
 */

export const IMMINENT_RISK_STOP_NOTICE = "Detén la labor y aléjate del peligro. Avisa a tu jefatura y a Prevención."
export const IMMINENT_RISK_VERIFY_NOTE =
  "Art. 184 bis del Código del Trabajo y art. 18 del DS 44. Verificar el alcance exacto de la obligación de interrumpir con el texto vigente."

export const IMMINENT_RISK_HAZARD_MIN = 5
export const IMMINENT_RISK_RESUME_MIN = 10
/** Holgura del reloj del teléfono respecto del servidor. */
export const IMMINENT_RISK_CLOCK_SKEW_MS = 5 * 60 * 1000

export type ImminentRiskStatus = "abierto" | "reanudado"

export const IMMINENT_RISK_STATUS_LABEL: Record<ImminentRiskStatus, string> = {
  abierto: "Labor interrumpida",
  reanudado: "Labor reanudada",
}

export function imminentRiskStatus(event: { resumedAt: string | null }): ImminentRiskStatus {
  return event.resumedAt ? "reanudado" : "abierto"
}

export type ImminentRiskNoticeAudience = "committee" | "mandante"

export const IMMINENT_RISK_NOTICE_LABEL: Record<ImminentRiskNoticeAudience, string> = {
  committee: "CPHS",
  mandante: "Mandante",
}

/** Valida la hora de la interrupción: no puede estar en el futuro. */
export function assessInterruptionTime(interruptedAt: string, now: Date = new Date()): string | null {
  const instant = new Date(interruptedAt).getTime()
  if (Number.isNaN(instant)) return "La hora de la interrupción no es válida."
  if (instant > now.getTime() + IMMINENT_RISK_CLOCK_SKEW_MS) return "La interrupción no puede estar en el futuro."
  return null
}

/** Quien autoriza reanudar debe dejar escrito el control que lo permite (mínimo 10 caracteres). */
export function assessResumeAuthorization(input: {
  authorization: string
  interruptedAt: string
  resumedAt: string
}): string | null {
  if (input.authorization.trim().length < IMMINENT_RISK_RESUME_MIN) {
    return `Escribe qué control o verificación permite reanudar (mínimo ${IMMINENT_RISK_RESUME_MIN} caracteres).`
  }
  if (new Date(input.resumedAt).getTime() < new Date(input.interruptedAt).getTime()) {
    return "La reanudación no puede ser anterior a la interrupción."
  }
  return null
}

/** El aviso al CPHS o al mandante no puede ser anterior a la interrupción ni estar en el futuro. */
export function assessNoticeTime(input: { at: string; interruptedAt: string }, now: Date = new Date()): string | null {
  const instant = new Date(input.at).getTime()
  if (Number.isNaN(instant)) return "La hora del aviso no es válida."
  if (instant < new Date(input.interruptedAt).getTime()) return "El aviso no puede ser anterior a la interrupción."
  if (instant > now.getTime() + IMMINENT_RISK_CLOCK_SKEW_MS) return "El aviso no puede estar en el futuro."
  return null
}

export function buildImminentRiskTriggerDescription(input: { hazard: string; location: string | null; code?: string }): string {
  const where = input.location ? ` en ${input.location}` : ""
  return `Revisar la MIPER y el plan de emergencia por el riesgo grave e inminente declarado${where}: ${input.hazard.trim()}. Plazo operacional interno.`
}

export function buildImminentRiskCapaFinding(input: { hazard: string; task: string | null; location: string | null }): string {
  const parts = [`Riesgo grave e inminente: ${input.hazard.trim()}`]
  if (input.task) parts.push(`Labor: ${input.task}`)
  if (input.location) parts.push(`Lugar: ${input.location}`)
  return parts.join(". ")
}

/** Texto del paro del equipo cuando la declaración nombra uno. */
export function buildEquipmentHoldReason(hazard: string): string {
  return `Riesgo grave e inminente: ${hazard.trim()}`
}
