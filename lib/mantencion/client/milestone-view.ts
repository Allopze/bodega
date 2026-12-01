import { formatReading, plural } from "../format"
import { LATE_DANGER_FRACTION, serviceOfMilestone } from "../milestones"
import { isDeclaredPreventive, PRIOR_PREVENTIVE_LABEL, preventiveSupportText } from "../preventive-origin"
import { formatDate } from "@/lib/utils"
import type { FleetRow } from "./fleet-view"
import type { LectureAnalysis } from "./flow-validate"

/**
 * Lo que la pantalla de «Lectura» dice del hito (UI-PAN-6), igual en la app del mecánico y en el PC.
 * Una sola fuente de textos: «Toca la de 80.000 km · atrasada 21.000 km», la anterior, el aviso del
 * ancla y de la cadena sin resolver, y el enlace del salto (sólo jefatura).
 */
export interface MilestoneView {
  mode: "pendiente" | "ancla" | "sin_resolver"
  /** Titular: lo que toca y qué tan atrasado va. */
  headline: string
  tone: "ok" | "warn" | "danger" | "muted"
  /** «La anterior fue la de 40.000 km, el 12-03-2026, folio P-0123.» */
  previous: string | null
  /** Orientación cuando no hay cadena que decida: la lectura sólo sugiere. */
  hint: string | null
  /** Enlace del salto: «Hacer la de 120.000 km en su lugar (cubre las dos)». Sólo con `pendiente`. */
  skipLabel: string | null
  /** Aviso mientras se salta: «Cubre la de 80.000 km y la de 120.000 km · decisión de jefatura». */
  skipping: string | null
  /** El hito pendiente y el que cubre el salto, para el motivo («en vez de la de 80.000 km»). */
  pendingLabel: string | null
  skipLabelShort: string | null
  /**
   * La app del mecánico (crítica 2026-12-01, R3): una sola línea con lo que importa al teclear la lectura, en lenguaje del
   * taller: «Toca la de 10.000 km · 26 ítems». Sigue a lo que se usará (la elegida en la primera, la del salto de jefatura).
   */
  summary: string
  /** Sólo la primera del equipo (`ancla`): lo que el mecánico tiene que hacer, visible bajo `summary`. */
  confirm: string | null
  /** Lo demás va tras «Ver detalle»: atraso, por confirmar, la anterior y la pauta. Una oración por línea. */
  details: string[]
}

export function milestoneView(analysis: LectureAnalysis, row: FleetRow): MilestoneView | null {
  const milestone = analysis.milestone
  const schedule = analysis.schedule
  const value = analysis.value
  if (!milestone || !schedule || value === null) return null
  const unit = row.eq.unit
  const name = (hito: number): string => {
    const service = serviceOfMilestone(schedule.intervals, schedule.cyclic, hito)
    return service === hito ? formatReading(service, unit) : `${formatReading(service, unit)} (a los ${formatReading(hito, unit)})`
  }
  const last = row.status.lastPreventive
  const support = preventiveSupportText(last, { midSentence: true })
  const previous = last
    ? `${isDeclaredPreventive(last) ? `La anterior fue la de ${formatReading(last.intervalValue, unit)}, ${PRIOR_PREVENTIVE_LABEL.toLowerCase()}` : `La anterior fue la de ${formatReading(last.intervalValue, unit)}`}, el ${formatDate(last.date)}${support ? `, ${support}` : ""}.`
    : null
  const none = { skipLabel: null, skipping: null, pendingLabel: null, skipLabelShort: null }
  const items = plural(analysis.items.length, "ítem", "ítems")
  const used = analysis.intervalValue ?? analysis.suggestion?.intervalValue ?? 0
  const pauta = `Pauta: ${schedule.name}.`
  const byReading = `Por la lectura ${formatReading(value, unit)} correspondería la de ${formatReading(analysis.suggestion?.intervalValue ?? 0, unit)}.`

  if (milestone.mode === "sin_resolver") {
    return {
      mode: "sin_resolver", tone: "muted", previous,
      headline: "Falta confirmar la mantención anterior; jefatura la está revisando.",
      hint: `Por la lectura ${formatReading(value, unit)} correspondería la de ${formatReading(analysis.suggestion?.intervalValue ?? 0, unit)}. El registro queda por confirmar.`,
      ...none,
      summary: `Toca la de ${formatReading(used, unit)} · ${items}`,
      confirm: null,
      details: ["Jefatura está revisando la mantención anterior: este registro queda por confirmar.", byReading, ...(previous ? [previous] : []), pauta],
    }
  }
  if (milestone.mode === "ancla") {
    return {
      mode: "ancla", tone: "muted", previous: null,
      headline: "Sin mantención anterior registrada: confirma cuál toca.",
      hint: `Por la lectura ${formatReading(value, unit)} correspondería la de ${formatReading(analysis.suggestion?.intervalValue ?? 0, unit)}.`,
      ...none,
      summary: `Toca la de ${formatReading(used, unit)} · ${items}`,
      confirm: "Es la primera de este equipo en la app: revisa que sea la que toca.",
      details: [`No hay mantención anterior registrada. ${byReading}`, pauta],
    }
  }

  const pending = milestone.pending ?? milestone.covered
  const skipTo = milestone.skipTo ?? milestone.covered
  const lateness = milestone.lateness
  const late = !lateness || lateness.kind === "a_tiempo"
    ? "a tiempo"
    : `${lateness.kind === "atrasada" ? "atrasada" : "adelantada"} ${formatReading(lateness.amount, unit)}`
  const tone = !lateness || lateness.kind !== "atrasada" ? "ok" : lateness.amount >= milestone.base * LATE_DANGER_FRACTION ? "danger" : "warn"
  const lateSentence = late === "a tiempo" ? "Va a tiempo." : `Va ${late}.`
  return {
    mode: "pendiente", tone, previous, hint: null,
    headline: `Toca la de ${name(pending)} · ${late}`,
    skipLabel: `Hacer la de ${name(skipTo)} en su lugar (cubre las dos)`,
    skipping: milestone.skipping ? `Cubre la de ${name(pending)} y la de ${name(skipTo)} · decisión de jefatura` : null,
    pendingLabel: name(pending),
    skipLabelShort: name(skipTo),
    summary: `Toca la de ${name(milestone.covered)} · ${items}`,
    confirm: null,
    details: [lateSentence, ...(previous ? [previous] : []), pauta],
  }
}
