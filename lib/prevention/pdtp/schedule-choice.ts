/**
 * lib/prevention/pdtp/schedule-choice.ts
 *
 * «¿Para cuándo?» del creador de actividades: las cuatro respuestas que ve la
 * persona y su traducción a lo que se guarda (`scheduleMode` + el tipo de
 * calendario). Sin React ni base de datos: la usan el formulario y sus pruebas.
 */

import { formatDate } from "@/lib/utils"
import type { PdtpScheduleModeKey } from "./accreditation-preview"

/** Una fecha límite · Se repite · Cuando se necesite · Cuando ocurra algo. */
export type ScheduleChoice = "deadline" | "repeat" | "on_demand" | "event"

export type ScheduleChoiceState = {
  scheduleMode: PdtpScheduleModeKey
  scheduleKind: "one_time" | "recurring"
  /** `false` mientras nadie contesta la pregunta: no se muestra ninguna respuesta elegida. */
  scheduleTouched: boolean
}

/** La respuesta elegida, o `null` si todavía no se contesta (nada se da por elegido en silencio). */
export function scheduleChoiceOf(state: ScheduleChoiceState): ScheduleChoice | null {
  if (!state.scheduleTouched) return null
  if (state.scheduleMode === "on_demand") return "on_demand"
  if (state.scheduleMode === "triggered") return "event"
  return state.scheduleKind === "one_time" ? "deadline" : "repeat"
}

/** Lo que cambia en el borrador al elegir una respuesta. */
export function scheduleChoicePatch(choice: ScheduleChoice): Partial<ScheduleChoiceState> & { scheduleTouched: true } {
  switch (choice) {
    case "deadline": return { scheduleMode: "scheduled", scheduleKind: "one_time", scheduleTouched: true }
    case "repeat": return { scheduleMode: "scheduled", scheduleKind: "recurring", scheduleTouched: true }
    case "on_demand": return { scheduleMode: "on_demand", scheduleTouched: true }
    case "event": return { scheduleMode: "triggered", scheduleTouched: true }
  }
}

/**
 * Una meta de personas («90 % de los conductores») se exige completa en CADA
 * fecha del calendario: con uno mensual, todos los meses hasta alcanzarla
 * figuran incumplidos. Por eso, si la persona aún no contesta «¿Para cuándo?»,
 * se propone una sola fecha límite y se le dice; si ya eligió que se repite, no
 * se le cambia nada: `repeats` pide mostrar el aviso con su salida.
 */
export function scheduleForPeopleGoal(
  state: ScheduleChoiceState & { oneTimeDate: string },
  periodEnd: string,
): { patch: (Partial<ScheduleChoiceState> & { oneTimeDate: string }) | null; notice: string | null; repeats: boolean } {
  const choice = scheduleChoiceOf(state)
  if (choice === null) {
    const deadline = state.oneTimeDate || periodEnd
    return {
      patch: { ...scheduleChoicePatch("deadline"), oneTimeDate: deadline },
      notice: peopleGoalNotice(deadline),
      repeats: false,
    }
  }
  return { patch: null, notice: null, repeats: choice === "repeat" }
}

/** Lo que se dice mientras la fecha límite sea la que puso el formulario. El cálculo cuenta hasta el fin de ese mes. */
export function peopleGoalNotice(deadline: string): string {
  return `Pusimos una fecha límite: ${formatDate(deadline)}. La meta se revisa una sola vez, al cierre de ese mes; puedes adelantarla.`
}

/** El aviso de una meta de personas que se repite. Sin meta escrita todavía, habla de «la meta». */
export function repeatedPeopleGoalWarning(targetPercentText: string): string {
  const target = targetPercentText.trim()
  return `Cada fecha exigirá ${target ? `el ${target} %` : "la meta"} completo, no un avance: hasta alcanzarlo, cada fecha figurará incumplida.`
}

/* ── Cada cuánto ───────────────────────────────────────────────────────── */

export type FrequencyUnit = "day" | "week" | "month" | "year"

export const FREQUENCY_PRESETS = [
  { key: "week", label: "Cada semana", every: 1, unit: "week" },
  { key: "month", label: "Cada mes", every: 1, unit: "month" },
  { key: "quarter", label: "Cada 3 meses", every: 3, unit: "month" },
  { key: "semester", label: "Cada 6 meses", every: 6, unit: "month" },
  { key: "year", label: "Una vez al año", every: 1, unit: "year" },
] as const satisfies ReadonlyArray<{ key: string; label: string; every: number; unit: FrequencyUnit }>

export type FrequencyPresetKey = (typeof FREQUENCY_PRESETS)[number]["key"] | "custom"

/** El intervalo habitual que corresponde a lo guardado, o `custom` («Otro intervalo»). */
export function frequencyPresetOf(every: number, unit: FrequencyUnit): FrequencyPresetKey {
  return FREQUENCY_PRESETS.find((preset) => preset.every === every && preset.unit === unit)?.key ?? "custom"
}
