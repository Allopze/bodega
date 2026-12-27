/**
 * Qué cambia en Chome para una persona (`docs/rrhh/contrato.md`, § 5). Puro.
 *
 * Primero la ficha y los contratos, para todos. Después, si sus ausencias siguen en Talana, se copian y se renueva el
 * saldo inicial; si ya mandan en Chome, sólo se comparan (`hr-compare.ts`).
 */
import { isHealthAbsence } from "@/lib/hr/catalog"
import { progressiveDaysPerYear } from "@/lib/hr/balance"
import { nanoid } from "@/lib/id"
import { addDaysToPlainDate } from "@/lib/utils"
import { compareWithTalana, isOpenSend, isSettled, settleSends } from "./hr-compare"
import { fingerprintOf, maskContact, PERSON_FIELDS } from "./hr-mapping"
import {
  absenceChanges, absenceDetail, absenceEntity, absenceKey, addItem, BUCKETS, checkBalance, chomeBalance, daysBy, isGone, isTaken, newPlan,
  NO_DAYS, openingOf, personExternalId, sumDays,
  type AbsenceRow, type ContractRow, type Days, type EntryRow, type PersonPlan, type PersonRow, type PersonRows, type PersonState, type PlanContext,
  type Tally,
} from "./hr-plan"
import type { MappedContract, TalanaPersonData } from "./hr-snapshot"

export const GONE_FROM_TALANA = "Ya no está en Talana"
/** A quien Talana le cuenta vacaciones hace menos que esto puede faltarle el saldo sin que sea raro. */
const NEW_HIRE_DAYS = 60

/** Cuatro decimales, como la columna: con más, la lectura de mañana parecería un cambio. */
const round4 = (days: number) => Math.round(days * 10_000) / 10_000

export function planPerson(state: PersonState, data: TalanaPersonData, ctx: PlanContext): PersonPlan {
  const plan = newPlan(state)
  plan.items.push(...data.rejected)
  const rehiredOn = data.current ? rehireDate(state.contracts, plan.rows, data, ctx.today) : null
  if (data.current) planFicha(plan, data, rehiredOn !== null, ctx)
  planContracts(plan, data, ctx)
  // Nadie la ha explicado: sigue en la lista, aunque hoy no se vuelva a sacar la cuenta.
  const unexplained = ctx.unexplained.get(data.workerId)
  if (!data.current) {
    settleSends(plan, data, ctx)
    // Estar un día sin contrato activo no es irse.
    if (unexplained && !isSettled(data)) plan.items.push(unexplained)
    return plan
  }
  if (rehiredOn) startOver(plan, data, rehiredOn, state.worksiteIsOpen, ctx)
  const isInChome = plan.rows.person!.absencesSource === "chome"
  if (isInChome) {
    compareWithTalana(plan, data, ctx)
    if (rehiredOn) countAsUpdated(plan.counts.saldos)
  } else {
    copyAbsences(plan, data, ctx)
    renewBalance(state, plan, data, ctx)
    if (state.isActive && state.worksiteIsOpen) switchToChome(plan, data, ctx)
  }
  if (unexplained && !rehiredOn && (isInChome || plan.balance === null)) {
    plan.items.push(unexplained)
    plan.balance &&= "different"
  }
  return plan
}

/** La fila de Talana es la misma, pero lo suyo cambió en Chome. */
function countAsUpdated(counts: Tally) {
  if (counts.unchanged > 0) Object.assign(counts, { unchanged: 0, updated: 1 })
}

/* ── Ficha y jefatura ─────────────────────────────────────────────────────── */

/**
 * Fusión a tres bandas de un campo. `forms` son las huellas con que el valor de hoy pudo quedar guardado (real y
 * enmascarado): si la base es una de ellas, Talana no cambió, aunque ahora se guarde de la otra manera.
 */
export function mergeField<V extends string | number>(current: V | null, talana: V | null, base: string | undefined, forms: string[]) {
  // Que Talana lo traiga vacío no es una corrección: no borra nada.
  if (talana === null) return { value: current, base, conflict: false }
  const next = fingerprintOf(talana)
  if (current === talana) return { value: current, base: next, conflict: false }
  const untouched = current === null ? base === undefined : base === fingerprintOf(current)
  if (untouched) return { value: talana, base: next, conflict: false }
  return { value: current, base: next, conflict: base === undefined || !forms.includes(base) }
}

const managerKey = (person: PersonRow) =>
  person.managerWorkerId ? `worker:${person.managerWorkerId}` : person.managerUserId ? `user:${person.managerUserId}` : null

function planFicha(plan: PersonPlan, data: TalanaPersonData, isRehired: boolean, ctx: PlanContext) {
  const isNew = plan.rows.person === null
  const person: PersonRow = plan.rows.person ??= { workerId: data.workerId, absencesSource: "talana", talanaBase: {} }
  const base = { ...person.talanaBase }
  const changed: string[] = []
  const conflicts: string[] = []
  const merge = <V extends string | number>(field: string, current: V | null, talana: V | null, forms: Array<V | null>) => {
    const result = mergeField(current, talana, base[field], forms.map(fingerprintOf))
    // La antigüedad que haya corregido RR. HH. era la del contrato anterior.
    if (isRehired && field === "seniorityOn") Object.assign(result, { value: talana, conflict: false })
    if (result.base !== undefined) base[field] = result.base
    if (result.conflict) conflicts.push(field)
    if (result.value !== current) changed.push(field)
    return result.value
  }

  for (const field of PERSON_FIELDS) {
    const real = data.values![field]
    const masked = maskContact(field, real)
    Object.assign(person, { [field]: merge(field, person[field] ?? null, ctx.contacts === "masked" ? masked : real, [real, masked]) })
  }
  // Quien ya no tiene contrato no resuelve nada: esa jefatura no se copia.
  const manager = data.manager.workerId && !ctx.former.has(data.manager.workerId) ? `worker:${data.manager.workerId}` : null
  if (merge("manager", managerKey(person), manager, [manager]) !== managerKey(person)) {
    Object.assign(person, { managerWorkerId: data.manager.workerId, managerUserId: null })
  }
  if (changed.length > 0) person.updatedByUserId = null
  person.talanaPersonId = data.personId
  person.talanaBase = base

  const externalId = personExternalId(data)
  plan.counts.personas[isNew ? "created" : changed.length > 0 ? "updated" : "unchanged"]++
  if (isNew) addItem(plan, data, { entity: "persona", outcome: "creado", externalId })
  else if (changed.length > 0) addItem(plan, data, { entity: "persona", outcome: "actualizado", externalId, detail: { campos: changed } })
  if (conflicts.length > 0) {
    addItem(plan, data, { entity: "persona", outcome: "conflicto", reason: "cambio_manual_en_chome", externalId, detail: { campos: conflicts } })
  }

  /* Lo que tiene que completar una persona. */
  const unresolved = (reason: "sin_jefatura" | "jefatura_sin_contrato" | "sin_correo" | "correo_empresa" | "progresivos_sin_anios_acreditados") =>
    addItem(plan, data, { entity: "persona", outcome: "por_resolver", reason, externalId })
  const kept = managerKey(person)
  if (!kept) unresolved(data.manager.named ? "jefatura_sin_contrato" : "sin_jefatura")
  else if (person.managerWorkerId && ctx.former.has(person.managerWorkerId)) unresolved("jefatura_sin_contrato")
  // Talana ya nombra a otra que no se reconoce, y la guardada sigue siendo la que había puesto Talana, no RR. HH.
  else if (data.manager.named && !manager && base.manager === fingerprintOf(kept)) unresolved("jefatura_sin_contrato")
  if (!person.personalEmail) unresolved("sin_correo")
  else if (ctx.isCompanyEmail(person.personalEmail)) unresolved("correo_empresa")
  const { seniorityOn, priorYears = null } = person
  const { normal, progressive } = data.balance ?? { normal: 0, progressive: 0 }
  if (progressive > 0 && (!seniorityOn || progressiveDaysPerYear({ seniorityOn, priorYears, asOf: ctx.today }) === 0)) {
    unresolved("progresivos_sin_anios_acreditados")
  } else if (progressive < 0) {
    addItem(plan, data, {
      entity: "saldo", outcome: "por_resolver", reason: "progresivos_en_contra", externalId, detail: { normal, progresivo: progressive }, identity: progressive,
    })
  }
}

/* ── Contratos ────────────────────────────────────────────────────────────── */

function planContracts(plan: PersonPlan, data: TalanaPersonData, ctx: PlanContext) {
  const counts = plan.counts.contratos
  const rows = new Map(plan.rows.contracts.flatMap((row) => (row.externalId ? [[row.externalId, row] as const] : [])))
  for (const { externalId, values, fingerprint } of data.contracts) {
    const row = rows.get(externalId)
    rows.delete(externalId)
    const detail = { desde: values.startsOn, hasta: values.endsOn }
    if (!row) {
      plan.rows.contracts.push({ id: `hrcon-${nanoid()}`, workerId: data.workerId, source: "talana", externalId, ...values, fingerprint })
      counts.created++
      addItem(plan, data, { entity: "contrato", outcome: "creado", externalId, detail })
    } else if (row.fingerprint !== fingerprint || row.missingSince) {
      Object.assign(row, values, { fingerprint, missingSince: null })
      counts.updated++
      addItem(plan, data, { entity: "contrato", outcome: "actualizado", externalId, detail })
    } else counts.unchanged++
    if (data.current && values.status === "vigente" && values.contractType === "indefinido" && values.endsOn) {
      addItem(plan, data, { entity: "contrato", outcome: "por_resolver", reason: "indefinido_con_termino", externalId, detail })
    }
  }
  for (const [externalId, row] of rows) {
    if (row.missingSince || !isGone(externalId, ctx)) continue
    Object.assign(row, { missingSince: ctx.now, status: row.status === "vigente" ? "terminado" : row.status })
    counts.voided++
    addItem(plan, data, { entity: "contrato", outcome: "anulado", externalId, detail: { desde: row.startsOn, hasta: row.endsOn } })
  }
}

/* ── Ausencias que manda Talana ───────────────────────────────────────────── */

function copyAbsences(plan: PersonPlan, data: TalanaPersonData, ctx: PlanContext) {
  const rows = new Map(plan.rows.absences.flatMap((row) => (row.externalId ? [[row.externalId, row] as const] : [])))
  for (const absence of data.absences) {
    const { externalId, values, fingerprint, requestedAt, decidedAt, mismatch } = absence
    const entity = absenceEntity(values)
    const counts = plan.counts[absenceKey(values)]
    const row = rows.get(externalId)
    rows.delete(externalId)
    if (!row) {
      plan.rows.absences.push({
        id: `hrabs-${nanoid()}`, workerId: data.workerId, source: "talana", externalId, ...values, fingerprint, requestedAt, decidedAt,
        inOpening: false,
      })
      counts.created++
      addItem(plan, data, { entity, outcome: "creado", externalId, detail: absenceDetail(values) })
    } else if (row.fingerprint !== fingerprint || row.status !== values.status) {
      const changes = absenceChanges(row, values)
      // Se había anulado en Chome y allá sigue vigente. Los días que devolvió quedan como un ajuste cualquiera: la base
      // admite una devolución por ausencia, y puede que haya que anularla otra vez.
      if (row.status === "anulada") for (const entry of plan.rows.entries) if (entry.absenceId === row.id) entry.absenceId = null
      Object.assign(row, values, {
        fingerprint, missingSince: null, cancelledAt: null, cancelledByUserId: null, cancelReason: null,
      })
      // Lo que se escribió en Chome mientras la faena estuvo abierta, y que ya no calza con lo que dice Talana.
      if (values.unit !== "horas") Object.assign(row, { startTime: null, endTime: null })
      if (isHealthAbsence(values)) row.comment = null
      if (row.source === "talana") Object.assign(row, { requestedAt, decidedAt })
      else if (values.status === "rechazada") row.decisionReason ??= "Rechazada en Talana"
      counts[changes.length > 0 ? "updated" : "unchanged"]++
      if (changes.length > 0) addItem(plan, data, { entity, outcome: "actualizado", externalId, detail: { ...absenceDetail(values), campos: changes } })
    } else counts.unchanged++
    if (mismatch) {
      addItem(plan, data, {
        entity, outcome: "diferencia", reason: "dias_distintos", externalId, detail: { desde: values.startsOn, hasta: values.endsOn, ...mismatch },
      })
    }
  }
  for (const [externalId, row] of rows) {
    if (row.status === "anulada" || !isGone(externalId, ctx)) continue
    // Sin huella: si Talana la vuelve a traer, se repone.
    Object.assign(row, { status: "anulada", cancelledAt: ctx.now, cancelReason: GONE_FROM_TALANA, missingSince: ctx.now, fingerprint: null })
    plan.counts[absenceKey(row)].voided++
    addItem(plan, data, {
      entity: absenceEntity(row), outcome: "anulado", externalId, detail: { desde: row.startsOn, hasta: row.endsOn, dias: row.businessDays },
    })
  }
}

/* ── Quien vuelve a entrar ────────────────────────────────────────────────── */

/**
 * Desde cuándo rige el contrato de quien volvió a entrar después de uno que terminó: el saldo que hay en Chome es de ése.
 * Si el nuevo reconoce la antigüedad anterior, su saldo sigue y no es un reingreso.
 */
function rehireDate(known: ContractRow[], { entries }: PersonRows, { values, contracts }: TalanaPersonData, today: string): string | null {
  const openedOn = openingOf(entries, "normal")?.effectiveOn
  const since = values!.seniorityOn
  if (!openedOn || !since || since > today) return null
  if (openedOn >= since) return isLateRehire(known, contracts, since) ? since : null
  // Sin un contrato anterior no volvió: le corrigieron la fecha.
  const hasPrevious = contracts.some(({ values: { status, hiredOn } }) => status !== "vigente" && hiredOn !== null && hiredOn < since)
  return hasPrevious ? since : null
}

/** El día en que lo contrataron, como lo entiende `mapPerson`. */
const hireOf = ({ hiredOn, startsOn }: Pick<ContractRow, "hiredOn" | "startsOn">) => hiredOn ?? startsOn ?? ""

/**
 * El contrato nuevo se anotó tarde: el saldo inicial es de después, pero se sacó mientras regía el anterior. Ése tiene que
 * seguir en Talana y haber terminado antes; si no, le corrigieron la fecha al mismo contrato o lo hicieron de nuevo.
 */
function isLateRehire(known: ContractRow[], contracts: MappedContract[], since: string): boolean {
  const earlier = known.filter((row) => hireOf(row) < since)
  const lastHire = earlier.map(hireOf).sort().at(-1)
  const previous = earlier.filter((row) => hireOf(row) === lastHire)
  // Chome ya conocía el nuevo, y el anterior ya había terminado: ese saldo es del nuevo.
  if (earlier.length < known.length && !previous.some((row) => row.status === "vigente")) return false
  const now = contracts.filter(({ externalId }) => previous.some((row) => row.externalId === externalId))
  return now.length > 0 && now.every(({ values: { status, endsOn } }) =>
    status === "finiquitado" || (status === "terminado" && endsOn !== null && endsOn < since))
}

/**
 * Le rige el saldo del contrato nuevo, y los movimientos del anterior quedan en la auditoría. En una faena abierta parte en
 * cero y se le descuenta lo que ya haya pedido para este contrato. En otra lo que manda es Talana, como para el resto, salvo
 * que le quede algo por resolver o por anotar allá: el saldo que entrega Talana no lo contaría.
 */
function startOver(plan: PersonPlan, data: TalanaPersonData, since: string, worksiteIsOpen: boolean, ctx: PlanContext) {
  const { rows } = plan
  const person = rows.person!
  // El finiquito cerró sus envíos. Los de fechas que ya son de este contrato vuelven a hacer falta.
  for (const send of rows.outbox) {
    const absence = rows.absences.find((row) => row.id === send.absenceId)!
    const isDue = send.operation === "crear" ? absence.status === "aprobada" : absence.status === "anulada" && !!absence.externalId
    if (send.status !== "descartado" || !isDue || absence.startsOn < since) continue
    Object.assign(send, { status: "pendiente", handledByUserId: null, handledAt: null, lastError: null })
  }
  const isWaiting = rows.outbox.some(isOpenSend) || rows.absences.some((absence) => absence.status === "solicitada")
  const wasInChome = person.absencesSource === "chome"
  rows.entries = []
  if (isWaiting || (wasInChome && worksiteIsOpen)) {
    startFromZero(rows, data.workerId, since, ctx.runId, "Contrato nuevo")
    if (!wasInChome) Object.assign(person, { absencesSource: "chome", absencesSwitchedAt: ctx.now, absencesSwitchedByUserId: null })
  } else {
    Object.assign(person, { absencesSource: "talana", absencesSwitchedAt: null, absencesSwitchedByUserId: null })
  }
  addItem(plan, data, {
    entity: "saldo", outcome: "actualizado", reason: "vuelve_a_entrar", externalId: personExternalId(data), detail: { desde: since, hasta: null },
  })
}

/* ── Saldo que manda Talana ───────────────────────────────────────────────── */

function renewBalance(state: PersonState, plan: PersonPlan, data: TalanaPersonData, ctx: PlanContext) {
  const { entries, absences } = plan.rows
  /* El saldo inicial tenía descontadas las vacaciones de ayer. Las de ésas que cambiaron o ya no están lo corrigen. */
  const discounted = (rows: AbsenceRow[]) => daysBy((bucket) => sumDays(rows.filter((row) => isTaken(row) && row.inOpening && row.vacationBucket === bucket)))
  const before = discounted(state.absences)
  const after = discounted(absences)
  for (const bucket of BUCKETS) {
    const opening = openingOf(entries, bucket)
    if (opening) opening.days = round4(opening.days + before[bucket] - after[bucket])
  }

  const { balance } = data
  const copied = openingOf(entries, "normal")
  const openedOn = copied?.effectiveOn ?? null
  const isStale = balance !== null && openedOn !== null && balance.asOf < openedOn
  if (!balance || isStale) {
    plan.counts.saldos.unchanged += data.rows.saldos
    // De un saldo ilegible ya se avisó entre los rechazados.
    if (!balance && !hasUnreadableBalance(data) && (openedOn || !isNewHire(data, ctx))) {
      addItem(plan, data, { entity: "saldo", outcome: "diferencia", reason: "saldo_ausente", externalId: personExternalId(data) })
    }
    return
  }

  const read = { normal: balance.normal, progresivo: balance.progressive }
  const calculated = chomeBalance(plan.rows, balance.asOf, data.values?.seniorityOn)
  if (calculated) {
    // Lo que no calzaba ayer y nadie explicó se suma a lo de hoy: si allá lo corrigieron, queda en nada.
    const pending = ctx.unexplained.get(data.workerId)?.detail as { diferencia: Days; comparadoCon: string } | undefined
    const missing = pending?.diferencia ?? NO_DAYS
    checkBalance(plan, data, {
      chome: daysBy((bucket) => calculated[bucket] - missing[bucket]), talana: read,
      comparedWith: pending?.comparadoCon ?? copied!.updatedAt ?? openedOn!,
    })
  }

  let changed = false
  for (const bucket of BUCKETS) {
    // Lo que se ajustó en Chome ya está en lo que lee Talana o dejó de valer: así no se cuenta dos veces.
    const adjusted = sumDays(entries.filter((entry) => entry.kind === "ajuste" && entry.bucket === bucket && entry.effectiveOn <= balance.asOf))
    const next = { days: round4(read[bucket] - adjusted), effectiveOn: balance.asOf, reason: null }
    const opening = openingOf(entries, bucket)
    if (!opening) entries.push({ id: `hrvac-${nanoid()}`, workerId: data.workerId, bucket, kind: "apertura", ...next, runId: ctx.runId })
    else if (opening.days !== next.days || opening.effectiveOn !== next.effectiveOn || opening.reason) Object.assign(opening, next, { runId: ctx.runId })
    else continue
    changed = true
  }
  for (const absence of absences) if (isTaken(absence)) absence.inOpening = true
  // Los progresivos que se abonaron en Chome vienen en ese mismo saldo. Si la faena se vuelve a abrir, se abonan los siguientes.
  plan.rows.entries = entries.filter((entry) => entry.kind !== "progresivo_anual" || entry.effectiveOn > balance.asOf)

  plan.counts.saldos[!openedOn ? "created" : changed ? "updated" : "unchanged"]++
  if (!openedOn) addItem(plan, data, { entity: "saldo", outcome: "creado", externalId: personExternalId(data), detail: { talana: read, al: balance.asOf } })
}

const hasUnreadableBalance = (data: TalanaPersonData) => data.rejected.some((item) => item.entity === "saldo")
/** Por la antigüedad y no por el contrato: a quien le reconocen años anteriores Talana ya debería traerle un saldo. */
function isNewHire({ values }: TalanaPersonData, ctx: PlanContext): boolean {
  const { seniorityOn } = values!
  return seniorityOn === null || seniorityOn >= addDaysToPlainDate(ctx.today, -NEW_HIRE_DAYS)
}

/* ── Paso a Chome ─────────────────────────────────────────────────────────── */

/** El saldo parte en cero el día en que lo contrataron, y se le descuenta lo tomado desde entonces. `reason`: por qué no es el que da Talana. */
export function startFromZero(rows: PersonRows, workerId: string, hiredOn: string, runId: string | null, reason = "Sin saldo en Talana"): void {
  rows.entries.push(...BUCKETS.map((bucket): EntryRow => (
    { id: `hrvac-${nanoid()}`, workerId, bucket, kind: "apertura", days: 0, effectiveOn: hiredOn, reason, runId }
  )))
  for (const absence of rows.absences) if (isTaken(absence)) absence.inOpening = absence.startsOn < hiredOn
}

/** Trabaja en una faena abierta y sus ausencias seguían en Talana: entró, o lo trasladaron. */
function switchToChome(plan: PersonPlan, data: TalanaPersonData, ctx: PlanContext) {
  if (!openingOf(plan.rows.entries, "normal")) {
    // Talana tiene un saldo suyo que no se pudo leer, o debería tenerlo: partir en cero sería inventarlo. Pasa cuando se
    // lea, o cuando alguien explique por qué no tiene.
    if (hasUnreadableBalance(data) || (!isNewHire(data, ctx) && !ctx.explainedWithoutBalance.has(data.workerId))) return
    startFromZero(plan.rows, data.workerId, data.hiredOn ?? ctx.today, ctx.runId)
  }
  Object.assign(plan.rows.person!, { absencesSource: "chome", absencesSwitchedAt: ctx.now, absencesSwitchedByUserId: null })
  countAsUpdated(plan.counts.personas)
  addItem(plan, data, { entity: "persona", outcome: "actualizado", reason: "pasa_a_chome", externalId: personExternalId(data) })
}
