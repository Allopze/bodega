/**
 * Lo que comparten las partes del plan de una persona (`hr-planner.ts` y `hr-compare.ts`). Puro.
 *
 * El plan no es una lista de órdenes sino cómo deben quedar las filas de la persona. Quien las guarda escribe sólo lo que
 * difiere de lo que había: por eso repetir una corrida sin cambios en Talana no escribe nada, y por eso la simulación y la
 * aplicación son la misma función.
 */
import type { hrAbsences, hrContracts, hrPeople, hrTalanaOutbox, hrVacationEntries } from "@/db/schema"
import {
  BALANCE_TOLERANCE, computeVacationBalance, isBeforeContract, progressiveCredits, roundDays, type BalanceEntryInput,
} from "@/lib/hr/balance"
import type { HrEntityCount, VacationBucket } from "@/lib/hr/types"
import { fingerprintOf, type AbsenceValues, type ContactMode, type MappedAbsence } from "./hr-mapping"
import { TRANSFER_KEYS, type TalanaPersonData, type TransferEntity, type TransferItem, type TransferKey, type TransferOutcome, type TransferReason } from "./hr-snapshot"

export type PersonRow = typeof hrPeople.$inferInsert
export type ContractRow = typeof hrContracts.$inferInsert
export type AbsenceRow = typeof hrAbsences.$inferInsert
export type EntryRow = typeof hrVacationEntries.$inferInsert
export type OutboxRow = typeof hrTalanaOutbox.$inferInsert

export interface PersonRows {
  person: PersonRow | null
  contracts: ContractRow[]
  absences: AbsenceRow[]
  entries: EntryRow[]
  outbox: OutboxRow[]
}

/** Lo que Chome tiene hoy de una persona. */
export interface PersonState extends PersonRows {
  workerId: string
  worksiteId: string
  /** Su faena ya está abierta en Chome. Se lee con el resto de su estado: pudo cambiar durante la corrida. */
  worksiteIsOpen: boolean
  isActive: boolean
}

export interface PlanContext {
  runId: string
  now: string
  today: string
  contacts: ContactMode
  isCompanyEmail: (email: string) => boolean
  /** Trabajadores que en Talana ya no tienen contrato activo: no sirven de jefatura. */
  former: ReadonlySet<string>
  /** Ver `GroupedSnapshot`: lo que no se puede dar por desaparecido. */
  unreadable: ReadonlySet<string>
  uncertain: ReadonlySet<string>
  /**
   * Por trabajador, la diferencia de saldo que nadie ha explicado y que el saldo inicial ya copió de Talana. Sin ella,
   * repetir el traslado la borraría.
   */
  unexplained: ReadonlyMap<string, TransferItem>
  /** Trabajadores sin saldo en Talana de quienes alguien ya explicó por qué: pueden partir en cero. */
  explainedWithoutBalance: ReadonlySet<string>
}

export type Tally = Pick<HrEntityCount, "created" | "updated" | "unchanged" | "voided">

export interface PersonPlan {
  /** Cómo quedan sus filas. */
  rows: PersonRows
  items: TransferItem[]
  counts: Record<TransferKey, Tally>
  /** Saldo de Chome contra el de Talana. Nulo si no había con qué comparar. */
  balance: "equal" | "different" | null
  /** Envíos que aparecieron en Talana. */
  confirmed: number
}

export function newPlan(state: PersonState): PersonPlan {
  const { person, contracts, absences, entries, outbox } = state
  return {
    rows: structuredClone({ person, contracts, absences, entries, outbox }),
    items: [],
    counts: Object.fromEntries(TRANSFER_KEYS.map((key) => [key, { created: 0, updated: 0, unchanged: 0, voided: 0 }])) as PersonPlan["counts"],
    balance: null,
    confirmed: 0,
  }
}

/** `identity` es lo que hace que la diferencia de hoy sea la misma de ayer, si no lo es todo el detalle. */
export function addItem(
  plan: PersonPlan, data: TalanaPersonData,
  item: { entity: TransferEntity; outcome: TransferOutcome; reason?: TransferReason; externalId: string; detail?: Record<string, unknown>; identity?: unknown },
) {
  const { entity, outcome, reason = null, externalId, detail = {}, identity = detail } = item
  plan.items.push({
    entity, outcome, reasonCode: reason, workerId: data.workerId, externalId, detail, fingerprint: fingerprintOf([reason, identity]),
  })
}

export const personExternalId = (data: TalanaPersonData) => `per:${data.personId}`

/** Talana ya no trae esa fila, y se sabe: no vino ilegible. */
export function isGone(externalId: string, ctx: Pick<PlanContext, "unreadable" | "uncertain">): boolean {
  return !ctx.unreadable.has(externalId) && !ctx.uncertain.has(externalId.slice(0, 3))
}

/* ── Ausencias ────────────────────────────────────────────────────────────── */

export const absenceEntity = (absence: { type: string }) => (absence.type === "vacaciones" ? "vacaciones" as const : "ausencia" as const)
export const absenceKey = (absence: { type: string }) => (absence.type === "vacaciones" ? "vacaciones" as const : "ausencias" as const)

/** En qué difiere una ausencia guardada de la de Talana. */
export function absenceChanges(row: AbsenceRow, values: AbsenceValues, ignored: ReadonlyArray<keyof AbsenceValues> = []): string[] {
  const differs = (...columns: Array<keyof AbsenceValues>) =>
    columns.some((column) => !ignored.includes(column) && (row[column] ?? null) !== values[column])
  return [
    differs("startsOn", "endsOn") && "fechas",
    differs("type", "vacationBucket", "legalKind", "sourceReason") && "tipo",
    differs("unit", "halfDayPart", "businessDays", "calendarDays") && "dias",
    differs("status") && "estado",
  ].filter((change) => change !== false)
}

/** Fechas y días, sin decir de qué es. */
export const absenceDetail = (absence: Pick<AbsenceValues, "startsOn" | "endsOn" | "businessDays">) =>
  ({ desde: absence.startsOn, hasta: absence.endsOn, dias: absence.businessDays })

/* ── Saldo ────────────────────────────────────────────────────────────────── */

export const BUCKETS = ["normal", "progresivo"] as const satisfies readonly VacationBucket[]
export type Days = Record<VacationBucket, number>
export const daysBy = (days: (bucket: VacationBucket) => number): Days => ({ normal: days("normal"), progresivo: days("progresivo") })

export const isTaken = (absence: AbsenceRow) => absence.type === "vacaciones" && absence.status === "aprobada"

export function sumDays(rows: ReadonlyArray<{ days?: number; businessDays?: number }>): number {
  return rows.reduce((total, row) => total + (row.days ?? row.businessDays ?? 0), 0)
}

export const openingOf = (entries: EntryRow[], bucket: VacationBucket) =>
  entries.find((entry) => entry.kind === "apertura" && entry.bucket === bucket)

/**
 * ¿El saldo inicial ya descontaba estas vacaciones de Talana? Talana las descuenta al aprobarlas: están las que se
 * aprobaron antes de leerlo. Si en vez de leerse partió en cero (`startFromZero`), sólo las de antes de su contrato.
 */
export function isInOpening(entries: EntryRow[], { values, decidedAt }: Pick<MappedAbsence, "values" | "decidedAt">): boolean {
  const opening = values.vacationBucket && openingOf(entries, values.vacationBucket)
  if (!opening) return false
  if (opening.reason) return isBeforeContract(entries, values)
  return !!decidedAt && !!opening.updatedAt && Date.parse(decidedAt) <= Date.parse(opening.updatedAt)
}

/**
 * Saldo que calcula Chome a esa fecha, para compararlo con el de Talana. Los progresivos van por regla y no por lo
 * abonado: el abono de un aniversario se hace después del traslado (`grantProgressiveDays`) y Talana ya lo trae, así que
 * ese día parecería una diferencia.
 *
 * El devengo cuenta con la antigüedad de Talana: si en Chome se corrigió, el mes de cada lado parte otro día y sin eso
 * faltarían unos centésimos varios días al mes. Los progresivos de quien ya pide en Chome van con la de su ficha, que es
 * con la que se le abonan: si no son los de Talana, faltan o sobran días enteros.
 */
export function chomeBalance(rows: PersonRows, asOf: string, talanaSeniorityOn: string | null = null): Days | null {
  const { person, entries, absences } = rows
  const openedOn = openingOf(entries, "normal")?.effectiveOn
  if (!openedOn) return null
  const ownSeniorityOn = person?.seniorityOn ?? null
  const seniorityOn = talanaSeniorityOn ?? ownSeniorityOn
  const balance = computeVacationBalance({
    workerId: person?.workerId ?? "", asOf, source: "chome", seniorityOn,
    entries: entries.filter((entry) => entry.kind !== "progresivo_anual") as BalanceEntryInput[],
    absences: absences.filter((absence) => absence.type === "vacaciones").map((absence) => ({
      bucket: absence.vacationBucket as VacationBucket, status: absence.status, businessDays: absence.businessDays, inOpening: absence.inOpening ?? false,
    })),
  })
  const credits = progressiveCredits({
    seniorityOn: person?.absencesSource === "chome" ? ownSeniorityOn : seniorityOn, priorYears: person?.priorYears ?? null, from: openedOn, to: asOf,
  })
  return { normal: balance.normal.available, progresivo: balance.progressive.available + sumDays(credits) }
}

export const NO_DAYS: Days = { normal: 0, progresivo: 0 }

/** Deja la diferencia de saldo, si la hay. */
export function checkBalance(plan: PersonPlan, data: TalanaPersonData, { chome, talana, listed = NO_DAYS, comparedWith }: {
  chome: Days
  talana: Days
  /** Días que Talana descuenta y Chome no por ausencias que ya salen como diferencia: no se cuentan otra vez. */
  listed?: Days
  /**
   * Cuándo se copió el saldo inicial que no calzó, si se renueva con el de Talana. En la próxima corrida esta diferencia ya
   * no saldría al restar, y otra de los mismos días sería otra: la explicación de ésta no le sirve.
   */
  comparedWith?: string
}) {
  const gap = daysBy((bucket) => roundDays(talana[bucket] - chome[bucket] + listed[bucket]))
  plan.balance = BUCKETS.every((bucket) => Math.abs(gap[bucket]) <= BALANCE_TOLERANCE) ? "equal" : "different"
  if (plan.balance === "equal") return
  const rounded = (days: Days) => daysBy((bucket) => roundDays(days[bucket]))
  addItem(plan, data, {
    entity: "saldo", outcome: "diferencia", reason: "saldo_distinto", externalId: personExternalId(data),
    detail: { chome: rounded(chome), talana: rounded(talana), diferencia: gap, ...(comparedWith && { comparadoCon: comparedWith }) },
    // A cuartos de día: un centésimo de redondeo no obliga a explicarla de nuevo.
    identity: [...BUCKETS.map((bucket) => Math.round(gap[bucket] * 4) / 4), comparedWith ?? null],
  })
}
