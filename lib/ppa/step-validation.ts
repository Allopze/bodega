/**
 * lib/ppa/step-validation.ts
 * Validación pura del paso «Riesgos y controles» del PPA. Separa lo que BLOQUEA
 * (falta una respuesta: no hay nada que evaluar) de lo que sólo ADVIERTE (la
 * respuesta existe pero es la que detiene el trabajo: control sin marcar, cambio
 * o peligro sin describir). Lo segundo deja avanzar y el servidor detiene el
 * trabajo con su motivo (`evaluatePpa`): si el formulario bloqueara, la única
 * salida de quien no tiene guantes sería marcar que sí los tiene (F18).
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
  else if (i.isCriticalTask && i.complementariaKeys.some((k) => short(i.comp[k] ?? ""))) {
    block = { message: "Completa las preguntas críticas de esta tarea.", targetId: `comp-${i.complementariaKeys[0] ?? "peligroCritico"}` }
  }

  if (i.cambioPlanificado === "si" && short(i.cambioDescripcion)) warnings.push("Sin describir el cambio")
  if (i.peligroNoControlado === "si" && short(i.peligroDescripcion)) warnings.push("Sin describir el peligro")
  const missing = PPA_REQUIRED_CONTROLS.filter((c) => !i.controles.includes(c))
  if (missing.length) warnings.push(`Te falta: ${missing.map(controlLabel).join(", ")}`)

  return { block, warnings }
}
