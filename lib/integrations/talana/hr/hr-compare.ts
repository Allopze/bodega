/**
 * Las ausencias que manda Chome, contra lo que dice Talana (`docs/rrhh/contrato.md`, § 5 y 7). Puro.
 *
 * A una persona que ya está en Chome no se le cambia ninguna ausencia. Se busca allá lo que RR. HH. tenía que anotar, y
 * lo que está en un solo lado queda como diferencia.
 */
import { isBeforeContract } from "@/lib/hr/balance"
import { todayInChile } from "@/lib/utils"
import type { MappedAbsence } from "./hr-mapping"
import {
  absenceChanges, absenceDetail, absenceEntity, addItem, chomeBalance, checkBalance, isGone, isInOpening, NO_DAYS,
  type AbsenceRow, type Days, type OutboxRow, type PersonPlan, type PlanContext,
} from "./hr-plan"
import type { TalanaPersonData } from "./hr-snapshot"

/** Envíos que todavía no se ven en Talana. */
export const OPEN_SEND_STATUSES = ["pendiente", "enviado", "manual", "fallido"] as const
export const isOpenSend = (send: OutboxRow) => OPEN_SEND_STATUSES.some((status) => status === send.status)

/** Se fue y su último contrato tiene finiquito: ya no hay dónde anotarle nada. */
export function isSettled({ current, contracts }: TalanaPersonData): boolean {
  const startedOn = (contract: TalanaPersonData["contracts"][number]) => contract.values.startsOn ?? ""
  const last = [...contracts].sort((a, b) => startedOn(a).localeCompare(startedOn(b))).at(-1)
  return !current && last?.values.status === "finiquitado"
}

/** Una rechazada en Talana es como si no estuviera. */
const approvedIn = (data: TalanaPersonData) => data.absences.filter((absence) => absence.values.status === "aprobada")

/** La de Talana que corresponde a esta: mismo tipo y fechas, y que no sea ya la de otra. `exact` mira además la jornada. */
function findInTalana(row: AbsenceRow, talana: MappedAbsence[], rows: AbsenceRow[], exact: boolean): MappedAbsence | undefined {
  if (row.externalId) {
    const same = talana.find((absence) => absence.externalId === row.externalId)
    if (same) return same
  }
  return talana.find(({ externalId, values }) =>
    values.type === row.type && values.vacationBucket === (row.vacationBucket ?? null)
    && values.startsOn === row.startsOn && values.endsOn === row.endsOn
    && (!exact || (values.unit === row.unit && (!values.halfDayPart || values.halfDayPart === row.halfDayPart)))
    && !rows.some((other) => other !== row && other.externalId === externalId && other.status !== "anulada"))
}

function confirm(plan: PersonPlan, send: OutboxRow, externalId: string | null, ctx: PlanContext) {
  Object.assign(send, { status: "confirmado", externalId, confirmedAt: ctx.now, lastError: null })
  plan.confirmed++
}

/**
 * La fila de Talana pasa a ser la de esta ausencia. Si era la de una anulada (le cambiaron las fechas allá mismo, en vez
 * de borrarla y anotar otra), la anulada queda como algo que existió sólo en Chome.
 */
function takeTalanaId(plan: PersonPlan, row: AbsenceRow, externalId: string, ctx: PlanContext) {
  const previous = plan.rows.absences.find((other) => other !== row && other.externalId === externalId)
  if (previous) {
    Object.assign(previous, { externalId: null, source: "chome" })
    const cancelled = plan.rows.outbox.find((send) => send.absenceId === previous.id && send.operation === "anular")
    if (cancelled && isOpenSend(cancelled)) confirm(plan, cancelled, externalId, ctx)
  }
  row.externalId = externalId
}

/** Cierra los envíos que ya se ven en Talana, y devuelve a la lista los que se dieron por anotados y no aparecen. */
export function settleSends(plan: PersonPlan, data: TalanaPersonData, ctx: PlanContext): void {
  const { absences, outbox } = plan.rows
  const open = outbox.filter(isOpenSend)
  if (open.length === 0) return
  const talana = approvedIn(data)
  const creates = open.filter((send) => send.operation === "crear")
  const cancels = open.filter((send) => send.operation === "anular")
  const rowOf = (send: OutboxRow) => absences.find((row) => row.id === send.absenceId)!
  // El mismo día puede haber una en la mañana y otra en la tarde: primero las que calzan del todo.
  for (const exact of [true, false]) {
    for (const send of creates.filter(isOpenSend)) {
      const row = rowOf(send)
      const match = findInTalana(row, talana, absences, exact)
      if (!match) continue
      takeTalanaId(plan, row, match.externalId, ctx)
      confirm(plan, send, match.externalId, ctx)
    }
  }

  // Lo marcado hoy puede no alcanzar a verse. Y si algo suyo vino ilegible, no se puede decir que falte.
  const unreadable = data.rejected.some((item) => item.entity === "vacaciones" || item.entity === "ausencia")
  const isOverdue = (send: OutboxRow) =>
    !unreadable && (send.status === "manual" || send.status === "enviado") && !!send.handledAt && todayInChile(send.handledAt) < ctx.today
  const putBack = (send: OutboxRow, lastError: string) => Object.assign(send, { status: "pendiente", attempts: (send.attempts ?? 0) + 1, lastError })

  for (const send of creates.filter(isOpenSend).filter(isOverdue)) {
    const row = rowOf(send)
    if (row.status !== "anulada") {
      putBack(send, "Se dio por anotada y no aparece en Talana.")
      continue
    }
    // Se anuló en Chome y nunca llegó allá: no queda nada que anotar ni que anular.
    send.status = "descartado"
    const cancel = cancels.find((other) => other.absenceId === row.id)
    if (cancel) confirm(plan, cancel, null, ctx)
  }
  for (const send of cancels.filter(isOpenSend)) {
    const { externalId } = rowOf(send)
    // Sin id todavía no se sabe si llegó a estar: lo dice su «crear».
    if (!externalId) continue
    if (!talana.some((absence) => absence.externalId === externalId) && isGone(externalId, ctx)) confirm(plan, send, externalId, ctx)
    else if (isOverdue(send)) putBack(send, "Se dio por anulada y sigue en Talana.")
  }
  if (isSettled(data)) for (const send of open.filter(isOpenSend)) send.status = "descartado"
}

export function compareWithTalana(plan: PersonPlan, data: TalanaPersonData, ctx: PlanContext): void {
  settleSends(plan, data, ctx)
  for (const key of ["saldos", "vacaciones", "ausencias"] as const) plan.counts[key].unchanged += data.rows[key]
  const { absences, outbox } = plan.rows
  const talana = approvedIn(data)
  /** Días que Talana descuenta y Chome no, por ausencias que ya salen como diferencia. */
  const listed: Days = { ...NO_DAYS }
  const list = (absence: Pick<AbsenceRow, "vacationBucket" | "startsOn" | "businessDays">, sign: 1 | -1) => {
    if (!absence.vacationBucket || isBeforeContract(plan.rows.entries, absence)) return
    listed[absence.vacationBucket as keyof Days] += sign * absence.businessDays
  }

  const matched = new Set<string>()
  for (const row of absences) {
    // Las que todavía no tienen id de Talana esperan su envío.
    if (row.status !== "aprobada" || !row.externalId) continue
    let source = talana.find((absence) => absence.externalId === row.externalId)
    if (!source) {
      if (!isGone(row.externalId, ctx)) continue
      // La borraron allá y la volvieron a anotar: es la misma con otro número.
      source = findInTalana(row, talana, absences, true) ?? findInTalana(row, talana, absences, false)
      if (!source) {
        list(row, -1)
        addItem(plan, data, {
          entity: absenceEntity(row), outcome: "diferencia", reason: "solo_en_chome", externalId: row.externalId,
          detail: absenceDetail(row), identity: row.id,
        })
        continue
      }
      takeTalanaId(plan, row, source.externalId, ctx)
    }
    matched.add(source.externalId)
    // El motivo de un permiso se nombra distinto en cada lado, y sus días no descuentan de ningún saldo.
    const { values } = source
    const changes = absenceChanges(row, values, [
      "legalKind", "sourceReason", "halfDayPart", "calendarDays", ...(values.type === "vacaciones" ? [] : ["businessDays" as const]),
    ])
    if (changes.length === 0) continue
    list(values, 1)
    list(row, -1)
    addItem(plan, data, {
      entity: absenceEntity(row), outcome: "diferencia", reason: "distinta_en_talana", externalId: source.externalId,
      detail: { campos: changes, chome: absenceDetail(row), talana: absenceDetail(values) },
    })
  }

  for (const absence of talana) {
    const { externalId, values, fingerprint, requestedAt, decidedAt } = absence
    if (matched.has(externalId)) continue
    const cancelled = absences.find((row) => row.externalId === externalId)
    // Se anuló en Chome y falta anularla allá: ya está en la lista de lo que hay que anotar.
    if (cancelled && outbox.some((send) => send.absenceId === cancelled.id && send.operation === "anular" && isOpenSend(send))) continue
    // Una que no se entendía al abrir la faena ya venía descontada en el saldo inicial.
    if (!isInOpening(plan.rows.entries, absence)) list(values, 1)
    addItem(plan, data, {
      entity: absenceEntity(values), outcome: "diferencia", reason: "solo_en_talana", externalId,
      detail: { ...absenceDetail(values), ausencia: values, requestedAt, decidedAt }, identity: fingerprint,
    })
  }

  // Con envíos sin confirmar el saldo de Talana no puede ser el mismo.
  if (!data.balance || outbox.some(isOpenSend)) return
  const chome = chomeBalance(plan.rows, data.balance.asOf, data.values?.seniorityOn)
  if (chome) checkBalance(plan, data, { chome, talana: { normal: data.balance.normal, progresivo: data.balance.progressive }, listed })
}
