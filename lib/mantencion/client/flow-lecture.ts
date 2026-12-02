import { MANT_EQUIPMENT_FEATURES } from "../features"
import { parseReadingInput } from "../format"
import { candidateMilestones, lateness, nextMilestone, serviceOfMilestone, type Lateness } from "../milestones"
import { checkReading, type ReadingCheck, type ReadingJump } from "../readings"
import { baseInterval, checklistFor, legacyPointForReading } from "../schedule"
import { findDuplicatePreventive, type PreventiveRef } from "../status"
import type { MantChecklistItem, MantScheduleSnapshot, MantSuggestion } from "../types"
import type { FleetRow } from "./fleet-view"
import type { FlowDraft } from "./flow-types"

/**
 * Análisis de la lectura de una preventiva (UI-PAN-6): qué toca, qué intervalo se usará, el hito que cubrirá y los avisos (salto
 * de lectura, preventiva repetida). Puro: lo comparten el reductor, la validación por paso y el armado del registro, en la app del
 * mecánico y en el PC. Vive aparte de `flow-validate.ts` para no pasar de las 300 líneas.
 */

/**
 * La cadena de hitos aplicada a este registro (UI-PAN-6, la pendiente se hace siempre).
 * - `pendiente`: hay mantención anterior con hito: toca el hito siguiente al cubierto; sólo jefatura puede saltar al que sigue.
 * - `ancla`: primera preventiva del equipo, sin anterior ni declarada: no hay pendiente; se confirma cuál toca.
 * - `sin_resolver`: la preventiva anterior está por confirmar: no se decide a favor de lo último que se firmó.
 */
export interface MilestoneAnalysis {
  mode: "pendiente" | "ancla" | "sin_resolver"
  base: number
  /** El hito que toca (sólo `pendiente`). */
  pending: number | null
  /** El hito siguiente al pendiente: lo que cubre un salto (sólo `pendiente`). */
  skipTo: number | null
  /** El hito que cubrirá este registro. */
  covered: number
  /** El hito que tocaba (`null` si no hay cadena que lo diga). */
  due: number | null
  /** Qué tan atrasada (o adelantada) está la lectura respecto del hito pendiente. */
  lateness: Lateness | null
  skipping: boolean
}

export interface LectureAnalysis {
  value: number | null
  schedule: MantScheduleSnapshot | null
  check: ReadingCheck | null
  jump: ReadingJump | null
  /** Lo que sugiere el sistema: el servicio del pendiente o, sin cadena, el que da la lectura. */
  suggestion: MantSuggestion | null
  /** Intervalo que se usará (el sugerido, el elegido en el ancla o el del hito de un salto). */
  intervalValue: number | null
  /** El intervalo no es el sugerido: ancla con otro intervalo o salto de jefatura. */
  manual: boolean
  milestone: MilestoneAnalysis | null
  items: MantChecklistItem[]
  duplicate: PreventiveRef | null
}

export function analyzeLecture(draft: FlowDraft, row: FleetRow | null): LectureAnalysis {
  const value = parseReadingInput(draft.readingText).value
  const schedule = draft.schedule ?? row?.schedule ?? null
  const empty: LectureAnalysis = { value, schedule, check: null, jump: null, suggestion: null, intervalValue: null, manual: false, milestone: null, items: [], duplicate: null }
  if (!row || value === null) return empty

  const check = checkReading({ value, workDate: draft.workDate, unit: row.eq.unit, readings: row.readings, initial: row.initial })
  const jump = check.ok ? check.jump : null
  if (draft.kind !== "P" || !schedule || schedule.intervals.length === 0) return { ...empty, check, jump }

  const { intervals, cyclic } = schedule
  const base = baseInterval(intervals)
  // Sin cadena que consultar (ancla o sin resolver) la lectura sólo orienta: es la regla vieja, rotulada como tal.
  const legacy = legacyPointForReading(intervals, value, cyclic)
  let suggestion: MantSuggestion = legacy
  let intervalValue: number
  let manual: boolean
  let milestone: MilestoneAnalysis

  if (!row.chain.unresolved && row.chain.covered !== null) {
    const pending = nextMilestone(base, row.chain.covered)
    const skipTo = nextMilestone(base, pending)
    const service = serviceOfMilestone(intervals, cyclic, pending)
    const index = intervals.indexOf(service)
    suggestion = { index: index >= 0 ? index : legacy.index, intervalValue: service, point: pending }
    const covered = draft.skipNext ? skipTo : pending
    intervalValue = serviceOfMilestone(intervals, cyclic, covered)
    manual = draft.skipNext
    milestone = { mode: "pendiente", base, pending, skipTo, covered, due: pending, lateness: lateness(pending, value, base), skipping: draft.skipNext }
  } else if (row.chain.unresolved) {
    intervalValue = legacy.intervalValue
    manual = false
    milestone = { mode: "sin_resolver", base, pending: null, skipTo: null, covered: legacy.point, due: null, lateness: null, skipping: false }
  } else {
    const chosen = draft.intervalIndex !== null && draft.intervalIndex < intervals.length ? draft.intervalIndex : legacy.index
    intervalValue = intervals[chosen] ?? legacy.intervalValue
    manual = chosen !== legacy.index
    // El hito de arranque: el más cercano a la lectura con el servicio elegido.
    const covered = candidateMilestones(intervals, cyclic, intervalValue, value, 1)[0] ?? legacy.point
    milestone = { mode: "ancla", base, pending: null, skipTo: null, covered, due: covered, lateness: null, skipping: false }
  }
  const duplicate = findDuplicatePreventive({
    previous: row.recentPreventives,
    intervalValue,
    reading: value,
    workDate: draft.workDate,
    base,
    excludeId: draft.id,
  })
  return {
    value, schedule, check, jump, suggestion, intervalValue, manual, milestone,
    // Sin características en el catálogo, el checklist usa todas (no se omite ningún punto en silencio).
    items: checklistFor(schedule, intervalValue, row.eq.brandId, row.eq.features ?? MANT_EQUIPMENT_FEATURES),
    duplicate,
  }
}
