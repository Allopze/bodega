/**
 * lib/prevention/pdtp/activity-summary.ts
 *
 * Una actividad del programa dicha en una frase: quién responde, para cuándo y
 * qué meta tiene. La usan el resumen del formulario, el aviso al guardar y cada
 * fila de «Actividades guardadas», para que las tres digan lo mismo.
 */

import type { PdtpScheduleDefinition } from "@/lib/services/pdtp/schedule-definition"
import { formatDate, pluralize } from "@/lib/utils"

const WEEKDAYS = ["lunes", "martes", "miércoles", "jueves", "viernes", "sábado", "domingo"] as const

function listed(names: readonly string[]): string {
  if (names.length <= 1) return names[0] ?? ""
  return `${names.slice(0, -1).join(", ")} y ${names[names.length - 1]}`
}

function due(value: number, unit: "hour" | "day"): string {
  return `${value} ${pluralize(value, unit === "day" ? "día" : "hora")}`
}

function everyText(every: number, unit: "day" | "week" | "month" | "year"): string {
  const singular = unit === "day" ? "día" : unit === "week" ? "semana" : unit === "month" ? "mes" : "año"
  if (every !== 1) return `Cada ${every} ${unit === "month" ? "meses" : pluralize(every, singular)}`
  return unit === "year" ? "Una vez al año" : `Cada ${singular}`
}

/**
 * «Hasta el 30-09-2027», «Cada mes: 12 veces en el programa», «Cuando ocurra
 * «Ingreso de trabajador», en 5 días». `null` si la actividad no tiene
 * calendario propio (las anteriores usan la grilla de semanas).
 */
export function describePdtpWhen(
  definition: PdtpScheduleDefinition | null | undefined,
  options: { eventLabel?: string | null; occurrences?: number | null } = {},
): string | null {
  if (!definition || definition.kind === "legacy_grid") return null
  switch (definition.kind) {
    case "one_time":
      return `Hasta el ${formatDate(definition.date)}`
    case "recurring": {
      const days = definition.unit === "week" && definition.weekdays?.length
        ? `, ${listed([...definition.weekdays].sort((a, b) => a - b).map((day) => WEEKDAYS[day - 1] ?? "").filter(Boolean))}`
        : ""
      const count = options.occurrences
      const times = count === null || count === undefined ? "" : `: ${count} ${pluralize(count, "vez", "veces")} en el programa`
      return `${everyText(Math.max(1, Math.trunc(definition.every)), definition.unit)}${days}${times}`
    }
    case "event":
      return `Cuando ocurra ${options.eventLabel ? `«${options.eventLabel}»` : "el hecho elegido"}, en ${due(definition.dueValue, definition.dueUnit)}`
    case "on_demand":
      return `Cuando se necesite, en ${due(definition.dueValue, definition.dueUnit)}`
  }
}

export type PdtpGoalInput = {
  indicatorMode: string
  targetValue: number | null | undefined
  subjectSource: string | null | undefined
  /** Nombres (no códigos) de las capacidades elegidas. */
  capabilityNames?: readonly string[]
}

function percent(value: number): string {
  return Number.isInteger(value) ? String(value) : String(value).replace(".", ",")
}

/** «Meta 90 % de las personas con «Conduce vehículos»»; `null` si la actividad no tiene meta de personas. */
export function describePdtpGoal(input: PdtpGoalInput): string | null {
  if (input.indicatorMode !== "coverage" || input.targetValue === null || input.targetValue === undefined) return null
  const lead = `Meta ${percent(input.targetValue)} %`
  if (input.subjectSource === "dotacion") return `${lead} de la dotación`
  if (input.subjectSource === "trabajadores_capacidad") {
    const names = input.capabilityNames ?? []
    return names.length > 0 ? `${lead} de las personas con ${listed(names.map((name) => `«${name}»`))}` : `${lead} de las personas elegidas`
  }
  return lead
}

export type PdtpActivitySummaryInput = {
  responsible: string | null | undefined
  /** Lo que devuelve `describePdtpWhen`; `null` = no se dice. */
  when: string | null
  goal: string | null
}

/** «Responde Equipo de Prevención · Hasta el 30-09-2027 · Meta 90 % de la dotación». Lo que falta no se nombra. */
export function describePdtpActivitySummary(input: PdtpActivitySummaryInput): string {
  const responsible = input.responsible?.trim()
  return [responsible ? `Responde ${responsible}` : null, input.when, input.goal].filter(Boolean).join(" · ")
}
