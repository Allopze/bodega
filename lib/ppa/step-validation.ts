/**
 * lib/ppa/step-validation.ts
 * Validación pura del paso «Riesgos y controles» del PPA. Separa lo que BLOQUEA
 * (falta una respuesta: no hay nada que evaluar) de lo que sólo ADVIERTE (la
 * respuesta existe pero es la que detiene el trabajo: control sin marcar, cambio
 * o peligro sin describir, pregunta crítica sin responder). Lo segundo deja avanzar
 * y el servidor detiene el trabajo con su motivo (`evaluatePpa`): si el formulario
 * bloqueara, la única salida de quien no tiene guantes sería marcar que sí los
 * tiene (F18), y la de quien no sabe qué revisó el equipo, escribir cualquier cosa
 * para pasar (F96). Sin respuesta el control sigue ahí: el trabajo se detiene
 * (`pregunta_critica_sin_responder`, `sin_peligro_en_tarea_critica`,
 * `respuesta_insuficiente`).
 */

import { PPA_REQUIRED_CONTROLS, PPA_MIN_ANSWER_LEN, controlLabel } from "./types"

export interface PpaRiskStepInput {
  cambioPlanificado: "" | "si" | "no"
  cambioDescripcion: string
  peligroNoControlado: "" | "si" | "no"
  peligroDescripcion: string
  controles: string[]
  isCriticalTask: boolean
  /** Claves de las preguntas complementarias, en orden. */
  complementariaKeys: string[]
  comp: Record<string, string>
}

export interface PpaStepBlock {
  message: string
  /** Id del campo que recibe el foco. */
  targetId: string
}

export interface PpaRiskStepValidation {
  block: PpaStepBlock | null
  /** Avisos que no impiden continuar: el trabajo se detendrá por esto. */
  warnings: string[]
}

const short = (v: string) => v.trim().length < PPA_MIN_ANSWER_LEN

export function validateRiskStep(i: PpaRiskStepInput): PpaRiskStepValidation {
  const warnings: string[] = []
  let block: PpaStepBlock | null = null

  if (!i.cambioPlanificado) block = { message: "Responde si hubo un cambio respecto a lo planificado.", targetId: "cambio-si" }
  else if (!i.peligroNoControlado) block = { message: "Responde si queda algo peligroso sin resolver.", targetId: "peligro-si" }

  if (i.cambioPlanificado === "si" && short(i.cambioDescripcion)) warnings.push("Sin describir el cambio")
  if (i.peligroNoControlado === "si" && short(i.peligroDescripcion)) warnings.push("Sin describir el peligro")
  const missing = PPA_REQUIRED_CONTROLS.filter((c) => !i.controles.includes(c))
  if (missing.length) warnings.push(`Te falta: ${missing.map(controlLabel).join(", ")}`)
  // F96: las preguntas críticas de la tarea ya no bloquean; sin respuesta (o con una que no alcanza) el servidor detiene.
  const unansweredCritical = i.isCriticalTask ? i.complementariaKeys.filter((k) => short(i.comp[k] ?? "")).length : 0
  if (unansweredCritical > 0) {
    warnings.push(unansweredCritical === 1 ? "Queda 1 pregunta crítica sin responder" : `Quedan ${unansweredCritical} preguntas críticas sin responder`)
  }

  return { block, warnings }
}
