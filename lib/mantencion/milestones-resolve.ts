import {
  BACKFILL_MAX_DEVIATION_BASES, candidateMilestones, nextMilestone, pickNearest, serviceOfMilestone,
  type MilestoneBasis, type MilestoneReviewCode,
} from "./milestones"
import { baseInterval } from "./schedule"

/**
 * Cadena de hitos de un equipo (UI-PAN-6, plan §2.3 y §3.2): recorre las preventivas vigentes en
 * orden y fija el hito de las que no lo tienen, SIN adivinar. Lo comparten el backfill, la
 * confirmación de jefatura (que retoma la cadena) y el registro de un payload de teléfono con la
 * versión anterior de la app. Puro: sin `@/db`.
 *
 * Principio: sólo se escribe lo que los datos determinan; lo demás queda `por_confirmar` con su
 * código, y una duda jamás se propaga hacia los registros siguientes (quedan `cadena_interrumpida`).
 */

export interface ChainSchedule {
  intervals: readonly number[]
  cyclic: boolean
}

export interface ChainRecord {
  id: string
  reading: number
  workDate: string
  /** Servicio que se hizo (el checklist guardado es el de este intervalo). */
  intervalValue: number
  /** La pauta con la versión con que se firmó; `null` si ya no se encuentra. */
  schedule: ChainSchedule | null
  /** La fila de hito que ya tiene, si tiene. */
  current: { basis: MilestoneBasis; covered: number | null; due: number | null; reviewCode: string | null } | null
}

export interface ChainState {
  /** El mayor hito cubierto hasta ahora; `null` = ninguno (el siguiente registro es el ancla). */
  covered: number | null
  /** Una preventiva anterior quedó por confirmar: nada se resuelve a favor de lo último que se firmó. */
  broken: boolean
}

export interface ChainDecision {
  recordId: string
  basis: Extract<MilestoneBasis, "migrada" | "por_confirmar">
  covered: number | null
  due: number | null
  reviewCode: MilestoneReviewCode | null
}

/** Estado inicial de la cadena a partir de la preventiva declarada anterior a la plataforma. */
export function initialChainState(declared: { present: boolean; milestone: number | null }): ChainState {
  if (!declared.present) return { covered: null, broken: false }
  return declared.milestone === null ? { covered: null, broken: true } : { covered: declared.milestone, broken: false }
}

const pending = (state: ChainState, base: number): number => (state.covered === null ? base : nextMilestone(base, state.covered))

function review(record: ChainRecord, reviewCode: MilestoneReviewCode, due: number | null = null): ChainDecision {
  return { recordId: record.id, basis: "por_confirmar", covered: null, due, reviewCode }
}

function migrated(record: ChainRecord, milestone: number): ChainDecision {
  return { recordId: record.id, basis: "migrada", covered: milestone, due: milestone, reviewCode: null }
}

/**
 * Decide el hito de UNA preventiva que aún no lo tiene (o está por confirmar) contra el estado de
 * la cadena. Devuelve la decisión y el estado que sigue.
 */
export function evaluateStep(
  state: ChainState,
  record: ChainRecord,
  maxDeviationBases: number = BACKFILL_MAX_DEVIATION_BASES,
): { decision: ChainDecision; next: ChainState } {
  const fail = (decision: ChainDecision): { decision: ChainDecision; next: ChainState } => ({ decision, next: { covered: state.covered, broken: true } })
  if (state.broken) return fail(review(record, "cadena_interrumpida"))
  if (!record.schedule) return fail(review(record, "pauta_sin_version"))
  const { intervals, cyclic } = record.schedule
  const base = baseInterval(intervals)
  const advance = (decision: ChainDecision) => ({ decision, next: { covered: Math.max(state.covered ?? 0, decision.covered ?? 0), broken: false } })

  if (state.covered === null) {
    const milestone = pickNearest(candidateMilestones(intervals, cyclic, record.intervalValue, record.reading), record.reading, base / 2)
    return milestone === null ? fail(review(record, "servicio_no_calza")) : advance(migrated(record, milestone))
  }

  const due = pending(state, base)
  if (serviceOfMilestone(intervals, cyclic, due) === record.intervalValue) {
    return Math.abs(record.reading - due) <= maxDeviationBases * base
      ? advance(migrated(record, due))
      : fail(review(record, "lectura_lejos_del_hito", due))
  }
  const skipped = due + base
  if (serviceOfMilestone(intervals, cyclic, skipped) === record.intervalValue && Math.abs(record.reading - skipped) <= base / 2) {
    return fail(review(record, "salto_sin_decision", due))
  }
  return fail(review(record, "servicio_distinto", due))
}

/** ¿Lo que ya está guardado es lo mismo que la decisión? (para no reescribir filas iguales). */
function sameAs(record: ChainRecord, decision: ChainDecision): boolean {
  const current = record.current
  return !!current && current.basis === decision.basis && current.covered === decision.covered && current.due === decision.due && (current.reviewCode ?? null) === decision.reviewCode
}

/**
 * Recorre las preventivas vigentes (ya ordenadas por fecha, lectura, recepción e id) y devuelve las
 * decisiones que hay que escribir. Una fila que no está por confirmar se RESPETA (`salto`,
 * `confirmada`, `pendiente`, `ancla`, `repetida` y `migrada` nunca se reescriben) y reancla la cadena
 * con su hito. Las por confirmar se reevalúan y sólo cambian si ahora quedan determinadas.
 */
export function resolveChain(input: {
  declared: { present: boolean; milestone: number | null }
  records: readonly ChainRecord[]
  maxDeviationBases?: number
}): { decisions: ChainDecision[]; state: ChainState } {
  let state = initialChainState(input.declared)
  const decisions: ChainDecision[] = []
  for (const record of input.records) {
    const current = record.current
    if (current && current.basis !== "por_confirmar" && current.covered !== null) {
      state = { covered: Math.max(state.covered ?? 0, current.covered), broken: false }
      continue
    }
    const step = evaluateStep(state, record, input.maxDeviationBases)
    if (!sameAs(record, step.decision)) decisions.push(step.decision)
    state = step.next
  }
  return { decisions, state }
}

export type LegacyClass =
  | { basis: "pendiente" | "ancla"; covered: number; due: number; reviewCode: null }
  | { basis: "por_confirmar"; covered: null; due: number | null; reviewCode: MilestoneReviewCode }

/**
 * Un registro llega de un teléfono con la versión anterior de la app: trae el servicio que se hizo
 * pero no el hito. Con la cadena resuelta, el servicio del pendiente es `pendiente`; el del hito
 * siguiente es un salto que nadie decidió, y cualquier otro es un servicio que no es el que tocaba:
 * los dos quedan por confirmar (el trabajo ya se hizo, no se rechaza). Sin cadena (primer registro
 * del equipo) el hito más cercano a la lectura con ese servicio es el ancla; si no hay uno cerca,
 * `payload_antiguo`. Con la cadena sin resolver, `cadena_interrumpida`.
 */
export function classifyLegacyPayload(state: ChainState, record: Pick<ChainRecord, "reading" | "intervalValue"> & { schedule: ChainSchedule }): LegacyClass {
  const { intervals, cyclic } = record.schedule
  const base = baseInterval(intervals)
  const flag = (reviewCode: MilestoneReviewCode, due: number | null = null): LegacyClass => ({ basis: "por_confirmar", covered: null, due, reviewCode })
  if (state.broken) return flag("cadena_interrumpida")
  if (state.covered === null) {
    const milestone = pickNearest(candidateMilestones(intervals, cyclic, record.intervalValue, record.reading), record.reading, base / 2)
    return milestone === null ? flag("payload_antiguo") : { basis: "ancla", covered: milestone, due: milestone, reviewCode: null }
  }
  const due = nextMilestone(base, state.covered)
  if (serviceOfMilestone(intervals, cyclic, due) === record.intervalValue) return { basis: "pendiente", covered: due, due, reviewCode: null }
  if (serviceOfMilestone(intervals, cyclic, due + base) === record.intervalValue) return flag("salto_sin_decision", due)
  return flag("servicio_distinto", due)
}

/** Las preventivas que preceden a un registro nuevo: por fecha del trabajo y, a igual fecha, por lectura. */
export function precedes(a: { workDate: string; reading: number }, b: { workDate: string; reading: number }): boolean {
  return a.workDate < b.workDate || (a.workDate === b.workDate && a.reading <= b.reading)
}

/**
 * El estado de la cadena «al momento» de un registro nuevo: lo cubierto por los registros que lo
 * preceden y la declarada anterior a la plataforma, y si la más reciente de ellos quedó sin hito.
 * Los posteriores no se recalculan: su `due` fue la foto al firmar (llegó de una cola atrasada).
 */
export function chainBefore(input: {
  declared: { present: boolean; milestone: number | null; date: string | null; reading: number | null }
  records: ReadonlyArray<{ workDate: string; reading: number; covered: number | null }>
  at: { workDate: string; reading: number }
}): ChainState {
  const entries = input.records.filter((record) => precedes(record, input.at))
  if (input.declared.present) {
    entries.push({ workDate: input.declared.date ?? "", reading: input.declared.reading ?? 0, covered: input.declared.milestone })
  }
  const covered = entries.reduce<number | null>((max, entry) => (entry.covered === null ? max : Math.max(max ?? 0, entry.covered)), null)
  const latest = [...entries].sort((a, b) => (a.workDate < b.workDate ? 1 : a.workDate > b.workDate ? -1 : b.reading - a.reading))[0]
  return { covered, broken: latest ? latest.covered === null : false }
}
