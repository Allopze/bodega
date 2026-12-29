/**
 * Recursos Humanos y la copia local de Talana: fichas, contratos, ausencias, saldos y el traslado de cada mañana.
 *
 * Se siembra a medio camino, que es donde más hay que mirar: las dos primeras faenas ya piden en Chome y el resto sigue
 * en Talana. Las ausencias de cada mes salen iguales en cualquier corrida (`monthAbsence`), así que volver a sembrar
 * sólo agrega los meses nuevos.
 */
import { and, eq, gte, inArray, isNull, like, lt, lte, sql } from "drizzle-orm"
import { accruedVacationDays } from "@/lib/hr/balance"
import { countAbsenceDays } from "@/lib/hr/days"
import type { AbsenceType, HrEntityCount, HrTransferSummary, LegalKind } from "@/lib/hr/types"
import { addBusinessDays, isBusinessDay } from "@/lib/prevention/miper/business-days"
import { addDaysToPlainDate, addMonths, todayInChile } from "@/lib/utils"
import { cleanRut, computeRutDv } from "@/lib/rut"
import * as schema from "../../../db/schema"
import { chance, insertInBatches, int, mulberry32, pick, shortHash, type Db, type SeedContext, type SeedResult } from "../shared"
import { fullNameOf, inOrder, siteHeads } from "./cargos"

const EMPLOYER = "Servicios Industriales Chome Ltda"
const OPEN_WORKSITES = 2
/** La apertura de la primera corrida: lo de antes viene de Talana. */
const OPENED_DAYS_AGO = 45
const MONTHS_BACK = 6
const COMMUNES = ["Los Ángeles", "Cabrero", "Nacimiento", "Laja", "Mulchén", "Coronel", "Arauco", "Yumbel", "Santa Juana", "Concepción"]
const STREETS = ["Los Aromos", "Las Camelias", "Colo Colo", "Almagro", "Los Notros", "Pedro de Valdivia", "Villagrán", "Los Copihues"]
const SCHEDULES = ["42 horas semanales", "42 horas semanales", "Turno 7x7", "Turno 14x14", "Art. 22, sin límite de jornada"]
const COMMENTS = ["Trámite en el Registro Civil", "Reunión de apoderados", "Renovación de licencia de conducir", "Mudanza", "Trámite en el banco"]
/** Quien manda en cada faena entra con una cuenta de prueba, en el orden de las faenas. */
const HEAD_ACCOUNTS = ["dev-jt", "dev-sup-terreno", "dev-sup-faena", "dev-sup-mantencion", "dev-cond-lider", "dev-jefe-mant", "dev-sol-faena", "dev-jefa"]
const REJECTIONS = ["Coincide con la parada de planta, propongamos otra semana.", "Ya hay dos personas del turno con vacaciones en esas fechas."]

type Worker = SeedContext["base"]["workers"][number]
type AbsenceInsert = typeof schema.hrAbsences.$inferInsert

interface Person {
  worker: Worker
  /** Posición estable en la dotación: de ella salen sus datos y sus números de Talana. */
  index: number
  open: boolean
  manager: Worker | null
  hiredOn: string
  fixedTerm: boolean
}

interface AccountIds { byWorker: Map<string, string>; hr: string; faena: string }

const at = (day: string, time: string) => `${day}T${time}:00.000Z`
const monthOf = (day: string) => day.slice(0, 7)
const lastDayOf = (month: string) => addDaysToPlainDate(addMonths(`${month}-01`, 1), -1)
const slug = (text: string) => text.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim().split(/\s+/)[0]!.replace(/[^a-z]/g, "")
const emailOf = ({ worker, index }: Person) => `${slug(worker.firstName)}.${slug(worker.lastName)}${index}@example.com`

function businessDaysOf(month: string): string[] {
  const days: string[] = []
  for (let day = `${month}-01`; day <= lastDayOf(month); day = addDaysToPlainDate(day, 1)) if (isBusinessDay(day)) days.push(day)
  return days
}

/* ── Personas ─────────────────────────────────────────────────────────────── */

function buildPeople(context: SeedContext, today: string): Person[] {
  const staff = inOrder(context.base.workers)
  const sites = [...new Set(staff.map((worker) => worker.worksiteId))].sort()
  const open = new Set(sites.slice(0, OPEN_WORKSITES))
  const managers = siteHeads(staff)
  return staff.map((worker, index) => {
    const rng = mulberry32(5000 + index)
    const manager = managers.get(worker.worksiteId)!
    const recent = chance(rng, 0.18)
    const hiredOn = recent
      ? addDaysToPlainDate(today, -int(rng, 40, 330))
      : `${pick(rng, [2009, 2012, 2015, 2017, 2019, 2020, 2021, 2022, 2023, 2024])}-${String(int(rng, 1, 12)).padStart(2, "0")}-${String(int(rng, 1, 28)).padStart(2, "0")}`
    return { worker, index, open: open.has(worker.worksiteId), manager: manager.id === worker.id ? null : manager, hiredOn, fixedTerm: recent && chance(rng, 0.7) }
  })
}

function personRow(person: Person, openedAt: string | null, hrUserId: string, boss: string): typeof schema.hrPeople.$inferInsert {
  const { worker, index, manager } = person
  const rng = mulberry32(6000 + index)
  const years = Number(todayInChile().slice(0, 4)) - Number(person.hiredOn.slice(0, 4))
  // Tres fichas quedan por completar, como las que deja un traslado de verdad.
  const withoutManager = index % 41 === 40
  return {
    workerId: worker.id,
    talanaPersonId: 70_000 + index,
    personalEmail: index % 53 === 52 ? null : emailOf(person),
    mobile: `+56 9 0000 ${String(1000 + index).padStart(4, "0")}`,
    address: `${pick(rng, STREETS)} ${int(rng, 100, 1990)}`,
    commune: pick(rng, COMMUNES),
    birthDate: `${int(rng, 1964, 2003)}-${String(int(rng, 1, 12)).padStart(2, "0")}-${String(int(rng, 1, 28)).padStart(2, "0")}`,
    nationality: chance(rng, 0.06) ? "Venezolana" : "Chilena",
    managerWorkerId: withoutManager ? null : manager?.id ?? null,
    managerUserId: !withoutManager && !manager ? boss : null,
    seniorityOn: person.hiredOn,
    priorYears: years >= 8 ? int(rng, 2, 10) : null,
    ...(openedAt && { absencesSource: "chome", absencesSwitchedAt: openedAt, absencesSwitchedByUserId: hrUserId }),
  }
}

function contractRows(person: Person, today: string, siteNames: Map<string, string>): (typeof schema.hrContracts.$inferInsert)[] {
  const { worker, index, hiredOn, fixedTerm } = person
  const rng = mulberry32(7000 + index)
  const shared = {
    workerId: worker.id, status: "vigente", positionLabel: worker.position, worksiteId: worker.worksiteId, source: "talana",
    costCenterLabel: siteNames.get(worker.worksiteId) ?? null, employerName: EMPLOYER, scheduleLabel: pick(rng, SCHEDULES), hiredOn,
  }
  const rows: (typeof schema.hrContracts.$inferInsert)[] = [{
    ...shared, id: `dev-hr-con-${index}-1`, externalId: `con:${900_000 + index * 10 + 1}`, contractType: fixedTerm ? "plazo_fijo" : "indefinido",
    startsOn: hiredOn, endsOn: fixedTerm ? addDaysToPlainDate(today, 6 + (index * 7) % 80) : null,
  }]
  if (!fixedTerm && chance(rng, 0.45)) {
    const startsOn = addMonths(hiredOn, int(rng, 3, 14))
    if (startsOn < today) {
      rows.push({ ...shared, id: `dev-hr-con-${index}-2`, externalId: `con:${900_000 + index * 10 + 2}`, kind: "anexo", contractType: "indefinido", startsOn, endsOn: null })
    }
  }
  return rows
}

/* ── Ausencias ────────────────────────────────────────────────────────────── */

type Draft = Pick<AbsenceInsert, "type" | "legalKind" | "vacationBucket" | "startsOn" | "endsOn" | "unit" | "halfDayPart" | "startTime" | "endTime" | "comment">

const PERMITS: readonly { type: AbsenceType; legalKind: LegalKind; days: number; text?: true }[] = [
  { type: "permiso_con_goce", legalKind: "administrativo", days: 1 },
  { type: "permiso_con_goce", legalKind: "otro", days: 1, text: true },
  { type: "permiso_sin_goce", legalKind: "otro", days: 2, text: true },
  { type: "permiso_con_goce", legalKind: "nacimiento", days: 5 },
  { type: "permiso_con_goce", legalKind: "matrimonio", days: 5 },
  { type: "permiso_con_goce", legalKind: "muerte_familiar", days: 3 },
]

/** A lo más una ausencia por persona y mes, entera dentro del mes: así dos meses nunca chocan. */
function monthAbsence(person: Person, month: string): Draft | null {
  const rng = mulberry32(Number(month.replace("-", "")) * 1000 + person.index)
  const days = businessDaysOf(month)
  const summer = ["01", "02", "12"].includes(month.slice(5))
  const roll = rng()
  const run = (length: number) => {
    const from = int(rng, 0, days.length - length)
    return { startsOn: days[from]!, endsOn: days[from + length - 1]! }
  }
  // En las faenas abiertas hay más movimiento: es lo que llena la bandeja de quien resuelve.
  const vacations = (summer ? 0.32 : 0.12) + (person.open ? 0.16 : 0)
  const permits = person.open ? 0.16 : 0.07
  if (roll < vacations) {
    return { type: "vacaciones", vacationBucket: "normal", unit: "dias", ...run(pick(rng, [5, 5, 7, 10, 10, 15])) }
  }
  if (roll < vacations + 0.06) {
    const startsOn = pick(rng, days.slice(0, 12))
    const endsOn = addDaysToPlainDate(startsOn, pick(rng, [2, 4, 6, 10, 14]))
    return { type: "licencia_medica", unit: "dias", startsOn, endsOn: endsOn > lastDayOf(month) ? lastDayOf(month) : endsOn }
  }
  if (roll < vacations + 0.06 + permits) {
    const { type, legalKind, days: length, text } = pick(rng, PERMITS)
    return { type, legalKind, unit: "dias", ...run(length), comment: text ? pick(rng, COMMENTS) : null }
  }
  if (roll < vacations + 0.1 + permits) {
    const day = pick(rng, days)
    return chance(rng, 0.5)
      ? { type: "permiso_con_goce", legalKind: "salud", unit: "horas", startsOn: day, endsOn: day, startTime: "10:00", endTime: "12:30" }
      : { type: "permiso_con_goce", legalKind: "examenes_preventivos", unit: "medio_dia", halfDayPart: "manana", startsOn: day, endsOn: day }
  }
  return null
}

const RESERVED = new Set<string>(["nacimiento", "matrimonio", "muerte_familiar", "salud", "examenes_preventivos"])

/** `openingOn` es el día del saldo inicial: lo aprobado hasta ahí ya viene descontado. */
function absenceRow(person: Person, month: string, draft: Draft, { openedOn, openingOn }: { openedOn: string; openingOn: string }, today: string, accounts: AccountIds): AbsenceInsert {
  const { worker, index } = person
  const rng = mulberry32(Number(month.replace("-", "")) * 1000 + 500 + index)
  const isLicence = draft.type === "licencia_medica"
  const planned = addDaysToPlainDate(draft.startsOn, isLicence ? 0 : -int(rng, 4, 24))
  const requestedOn = planned < today ? planned : addDaysToPlainDate(today, -int(rng, 1, 6))
  const inChome = person.open && requestedOn >= openedOn
  const own = accounts.byWorker.get(worker.id)
  const { businessDays, calendarDays } = countAbsenceDays({ startsOn: draft.startsOn, endsOn: draft.endsOn, unit: draft.unit as "dias" })
  const base: AbsenceInsert = {
    ...draft, id: `dev-hr-aus-${month}-${index}`, workerId: worker.id, status: "aprobada", source: inChome ? "chome" : "talana",
    businessDays: draft.unit === "medio_dia" ? 0.5 : draft.unit === "horas" ? 0 : businessDays, calendarDays,
    requestedAt: at(requestedOn, "13:20"), decidedAt: at(addDaysToPlainDate(requestedOn, 1), "14:05"),
  }
  if (!inChome) {
    return {
      ...base, externalId: `${draft.type === "vacaciones" ? "vac" : "aus"}:${month.replace("-", "")}${String(index).padStart(3, "0")}`, comment: null,
      sourceReason: draft.comment ?? (draft.legalKind === "administrativo" ? "Día administrativo" : null), inOpening: draft.type === "vacaciones" && requestedOn < openingOn,
    }
  }
  // Una licencia la registra RR. HH.; lo demás lo pide la persona desde su cuenta, y si no tiene, se lo ingresan.
  if (isLicence || !own) return { ...base, requestedByUserId: accounts.hr, decidedByUserId: accounts.hr, decidedAt: base.requestedAt }
  const reserved = !!draft.legalKind && RESERVED.has(draft.legalKind)
  const managerAccount = person.manager ? accounts.byWorker.get(person.manager.id) : undefined
  const level = reserved ? "rrhh" : managerAccount ? "jefatura" : "faena"
  const decider = level === "rrhh" ? accounts.hr : managerAccount ?? accounts.faena
  const asked = { ...base, requestedByUserId: own, approverLevel: level, approverUserId: level === "jefatura" ? managerAccount : null }
  const roll = rng()
  if (draft.startsOn > today && roll < 0.6) {
    // Pedida hace pocos días y sin resolver.
    const askedOn = addDaysToPlainDate(today, -int(rng, 0, 6))
    return { ...asked, status: "solicitada", requestedAt: at(askedOn < draft.startsOn ? askedOn : today, "12:40"), decidedAt: null }
  }
  if (!reserved && roll > 0.86) return { ...asked, status: "rechazada", decidedByUserId: decider, decisionReason: pick(rng, REJECTIONS) }
  if (!reserved && roll > 0.76) {
    return { ...asked, status: "anulada", decidedByUserId: decider, cancelledByUserId: own, cancelledAt: at(addDaysToPlainDate(requestedOn, 2), "15:30"), cancelReason: "Cambió de planes" }
  }
  return { ...asked, decidedByUserId: decider }
}

/** Lo que quedó sin resolver y ya partió: alguien lo aprobó. Sin esto la bandeja se llenaría de solicitudes viejas. */
async function settleOldRequests(db: Db, today: string, accounts: AccountIds): Promise<number> {
  const { hrAbsences } = schema
  const done = await db.update(hrAbsences)
    .set({ status: "aprobada", decidedAt: sql`${hrAbsences.requestedAt} + interval '20 hours'`, decidedByUserId: sql`coalesce(${hrAbsences.approverUserId}, ${accounts.faena})` })
    .where(and(like(hrAbsences.id, "dev-hr-aus-%"), eq(hrAbsences.status, "solicitada"), lte(hrAbsences.startsOn, today)))
    .returning({ id: hrAbsences.id })
  return done.length
}

/* ── Cuentas ──────────────────────────────────────────────────────────────── */

/**
 * La gente de las faenas abiertas entra con su cuenta y `dev.trabajador@…` abre `/mi`. Las jefaturas de todas y un
 * mecánico usan las cuentas de prueba que ya existen. Todas llevan la contraseña de las demás de prueba.
 */
async function seedAccounts({ db, actor }: SeedContext, people: Person[]): Promise<{ accounts: AccountIds; inserted: number }> {
  const { users, userRoles, roles, worksiteUsers } = schema
  const open = people.filter((person) => person.open)
  const taken = new Map((await db.select({ id: users.id, workerId: users.workerId, email: users.email }).from(users)).map((user) => [user.id, user]))
  const linked = new Set([...taken.values()].flatMap((user) => user.workerId ?? []))
  const heads = people.filter((person) => person.manager === null).sort((a, b) => a.worker.worksiteId.localeCompare(b.worker.worksiteId))
  const mechanic = open.find((person) => person.worker.position === "Mecánico" && person.manager)
  let inserted = 0
  for (const [userId, person] of [...HEAD_ACCOUNTS.map((userId, order) => [userId, heads[order]] as const), ["dev-mecanico", mechanic] as const]) {
    if (!person || !taken.has(userId) || taken.get(userId)!.workerId || linked.has(person.worker.id)) continue
    await db.update(users).set({ workerId: person.worker.id }).where(and(eq(users.id, userId), isNull(users.workerId)))
    linked.add(person.worker.id)
    inserted++
  }

  const [role] = await db.select({ id: roles.id }).from(roles).where(eq(roles.name, "trabajador"))
  const [model] = await db.select({ hash: users.hashedPassword }).from(users).where(eq(users.id, actor("dev-mecanico")))
  if (role && model) {
    const emails = new Set([...taken.values()].map((user) => user.email.toLowerCase()))
    const fresh = open.filter((person) => person.manager && !linked.has(person.worker.id)).flatMap((person, order) => {
      const first = order === 0 && !taken.has("dev-trabajador")
      const email = first ? "dev.trabajador@portalchome.cl" : emailOf(person)
      const id = first ? "dev-trabajador" : `dev-trabajador-${person.index}`
      if (taken.has(id) || emails.has(email) || (!first && person.index % 9 === 8)) return []
      return [{
        id, email, name: `${person.worker.firstName} ${person.worker.lastName}`, workerId: person.worker.id, emailNotifications: false,
        // Una de cada siete todavía no crea su contraseña: sale como «Invitada».
        hashedPassword: !first && person.index % 7 === 6 ? `pending-password:dev-${person.index}` : model.hash,
      }]
    })
    if (fresh.length > 0) {
      const done = await db.insert(users).values(fresh).onConflictDoNothing().returning({ id: users.id })
      inserted += done.length
      const created = fresh.filter((user) => done.some((row) => row.id === user.id))
      if (created.length > 0) {
        const siteOf = new Map(open.map((person) => [person.worker.id, person.worker.worksiteId]))
        await db.insert(userRoles).values(created.map((user) => ({ userId: user.id, roleId: role.id }))).onConflictDoNothing()
        await db.insert(worksiteUsers).values(created.map((user) => ({ userId: user.id, worksiteId: siteOf.get(user.workerId)! }))).onConflictDoNothing()
      }
    }
  }

  const rows = await db.select({ id: users.id, workerId: users.workerId, hash: users.hashedPassword }).from(users)
    .where(and(eq(users.isActive, true), inArray(users.workerId, people.map((person) => person.worker.id))))
  return {
    accounts: {
      byWorker: new Map(rows.filter((row) => !row.hash.startsWith("pending-password:")).map((row) => [row.workerId!, row.id])),
      hr: actor("dev-gerente-legal"), faena: actor("dev-admin-contrato"),
    },
    inserted,
  }
}

/* ── Saldos ───────────────────────────────────────────────────────────────── */

function vacationEntries(person: Person, openedOn: string, today: string, hrUserId: string): (typeof schema.hrVacationEntries.$inferInsert)[] {
  const { worker, index, open, hiredOn } = person
  const rng = mulberry32(8000 + index)
  const effectiveOn = open ? openedOn : addDaysToPlainDate(today, -1)
  if (index % 43 === 42) return [] // Sin saldo inicial: la ficha lo dice en vez de inventar un número.
  const months = Math.max(0, Math.round((Date.parse(effectiveOn) - Date.parse(hiredOn)) / (30.4 * 86_400_000)))
  const usual = int(rng, open ? 12 : 4, 24) + pick(rng, [0, 0.25, 0.5, 0.75])
  const days = index % 29 === 7 ? 33.5 : Math.min(usual, months * 1.25)
  const years = Number(today.slice(0, 4)) - Number(hiredOn.slice(0, 4))
  const rows: (typeof schema.hrVacationEntries.$inferInsert)[] = [
    { id: `dev-hr-sal-${index}-n`, workerId: worker.id, bucket: "normal", kind: "apertura", days, effectiveOn },
    { id: `dev-hr-sal-${index}-p`, workerId: worker.id, bucket: "progresivo", kind: "apertura", days: years >= 13 ? int(rng, 1, 3) : index % 37 === 5 ? 2 : 0, effectiveOn },
  ]
  if (open && index % 11 === 1) {
    rows.push({
      id: `dev-hr-aju-${index}`, workerId: worker.id, bucket: "normal", kind: "ajuste", days: index % 2 ? 1 : -1, effectiveOn: addDaysToPlainDate(openedOn, 9),
      reason: index % 2 ? "Trabajó el feriado del 18 de septiembre y se le compensa un día" : "Día tomado en septiembre que no se había descontado", createdByUserId: hrUserId,
    })
  }
  return rows
}

/** Descarta las vacaciones que dejarían a alguien en rojo: nadie se las habría aprobado. */
async function withinBalance(db: Db, people: Person[], rows: AbsenceInsert[], openings: Map<string, { days: number; effectiveOn: string }>, today: string): Promise<AbsenceInsert[]> {
  const { hrAbsences } = schema
  const existing = await db.select().from(hrAbsences).where(and(eq(hrAbsences.type, "vacaciones"), inArray(hrAbsences.status, ["aprobada", "solicitada"])))
  const known = new Set((await db.select({ id: hrAbsences.id }).from(hrAbsences)).map((row) => row.id))
  const taken = new Map<string, number>()
  const spend = (row: { workerId: string; businessDays: number; inOpening?: boolean | null }) => {
    if (!row.inOpening) taken.set(row.workerId, (taken.get(row.workerId) ?? 0) + row.businessDays)
  }
  existing.forEach(spend)
  const hiredOn = new Map(people.map((person) => [person.worker.id, person.hiredOn]))
  return rows.filter((row) => {
    const opening = openings.get(row.workerId)
    if (known.has(row.id) || row.type !== "vacaciones" || row.inOpening || !opening || !["aprobada", "solicitada"].includes(row.status!)) return true
    const accrued = accruedVacationDays({ since: hiredOn.get(row.workerId)!, from: opening.effectiveOn, to: row.startsOn < today ? row.startsOn : today })
    if (opening.days + accrued - (taken.get(row.workerId) ?? 0) < row.businessDays!) return false
    spend({ workerId: row.workerId, businessDays: row.businessDays! })
    return true
  })
}

/* ── Lo que falta anotar en Talana ────────────────────────────────────────── */

async function seedOutbox({ db }: SeedContext, today: string, hrUserId: string): Promise<number> {
  const { hrAbsences, hrTalanaOutbox } = schema
  const limit = at(addDaysToPlainDate(today, -14), "00:00")
  const approved = await db.select({ id: hrAbsences.id, decidedAt: hrAbsences.decidedAt }).from(hrAbsences)
    .where(and(like(hrAbsences.id, "dev-hr-aus-%"), eq(hrAbsences.source, "chome"), eq(hrAbsences.status, "aprobada")))
  const rows = approved.filter((row) => row.decidedAt).map(({ id, decidedAt }, order): typeof hrTalanaOutbox.$inferInsert => {
    const shared = { id: id.replace("dev-hr-aus-", "dev-hr-env-"), absenceId: id, operation: "crear", createdAt: decidedAt!, updatedAt: decidedAt! }
    return order % 3 === 0 ? { ...shared, status: "manual", handledByUserId: hrUserId, handledAt: decidedAt! } : { ...shared, status: "pendiente" }
  })
  const inserted = await insertInBatches(rows, async (chunk) =>
    (await db.insert(hrTalanaOutbox).values(chunk).onConflictDoNothing().returning({ id: hrTalanaOutbox.id })).length)
  // Lo de hace más de dos semanas ya se vio en Talana.
  await db.update(hrTalanaOutbox).set({ status: "confirmado", confirmedAt: sql`${hrTalanaOutbox.createdAt} + interval '1 day'` })
    .where(and(like(hrTalanaOutbox.id, "dev-hr-env-%"), inArray(hrTalanaOutbox.status, ["pendiente", "manual"]), lt(hrTalanaOutbox.createdAt, limit)))
  return inserted
}

/* ── Corridas del traslado ────────────────────────────────────────────────── */

const entity = (current: number, archived: number, changes: Partial<HrEntityCount> = {}): HrEntityCount => {
  const { rejected = 0, created = 0, updated = 0, voided = 0 } = changes
  return { received: current + archived + rejected, current, archived, rejected, created, updated, unchanged: current - created - updated, voided }
}

function recentBusinessDays(today: string, count: number): string[] {
  const days: string[] = []
  for (let day = today; days.length < count; day = addDaysToPlainDate(day, -1)) if (isBusinessDay(day)) days.push(day)
  return days.reverse()
}

async function seedTransferRuns({ db, today: now }: SeedContext, people: Person[], today: string, hrUserId: string): Promise<number> {
  const { hrTransferRuns, hrTransferItems } = schema
  const active = people.length
  const summary = (changes: number): Record<string, unknown> => ({
    personas: entity(active, 41, { updated: changes }), contratos: entity(Math.round(active * 1.4), 96), saldos: entity(active - 2, 3, { updated: active - 4 }),
    vacaciones: entity(active * 2 + 17, 154, { created: changes > 1 ? 1 : 0 }), ausencias: entity(active + 9, 88, { rejected: 1 }),
    balanceCheck: { compared: active - 2, equal: active - 4, different: 2 }, comparison: { onlyInTalana: 1, onlyInChome: 1, confirmed: 3 },
    contactMasked: false, requests: 11, durationMs: 38_400 + changes * 650,
  } satisfies HrTransferSummary)

  const daily = recentBusinessDays(today, 11).filter((day) => at(day, "09:45") < now.toISOString())
  const first = daily[0]!
  const runs: (typeof hrTransferRuns.$inferInsert)[] = [
    { id: `dev-hr-run-sim-${monthOf(today)}`, trigger: "manual", mode: "simulate", status: "success", actorUserId: hrUserId, summary: summary(0), startedAt: at(addDaysToPlainDate(first, -3), "14:10"), finishedAt: at(addDaysToPlainDate(first, -3), "14:11") },
    { id: `dev-hr-run-tmo-${monthOf(today)}`, trigger: "manual", mode: "simulate", status: "failed", errorCode: "TALANA_TIMEOUT", actorUserId: hrUserId, startedAt: at(addDaysToPlainDate(first, -4), "18:02"), finishedAt: at(addDaysToPlainDate(first, -4), "18:03") },
    { id: `dev-hr-run-blo-${monthOf(today)}`, trigger: "cron", mode: "apply", status: "blocked", blockReason: "lista_incompleta", startedAt: at(addDaysToPlainDate(first, -2), "09:45"), finishedAt: at(addDaysToPlainDate(first, -2), "09:46") },
    ...daily.map((day, order) => ({
      id: `dev-hr-run-${day}`, trigger: "cron", mode: "apply", status: "success", summary: summary(order % 4), startedAt: at(day, "09:45"), finishedAt: at(day, "09:46"),
    })),
  ]
  const inserted = await insertInBatches(runs, async (chunk) => (await db.insert(hrTransferRuns).values(chunk).onConflictDoNothing().returning({ id: hrTransferRuns.id })).length)

  const items = daily.flatMap((day, order) => changeItems(people, day, order % 4))
  const last = daily.at(-1)
  if (last) items.push(...issueItems(people, last, today, hrUserId))
  return inserted + await insertInBatches(items, async (chunk) => (await db.insert(hrTransferItems).values(chunk).onConflictDoNothing().returning({ id: hrTransferItems.id })).length)
}

type ItemInsert = typeof schema.hrTransferItems.$inferInsert

function changeItems(people: Person[], day: string, count: number): ItemInsert[] {
  const fields = [["mobile"], ["address", "commune"], ["personalEmail"]]
  return Array.from({ length: count }, (_, order) => {
    const person = people[(Number(day.replaceAll("-", "")) * 7 + order * 31) % people.length]!
    return {
      id: `dev-hr-cam-${day}-${order}`, runId: `dev-hr-run-${day}`, entity: "persona", outcome: "actualizado", workerId: person.worker.id,
      externalId: `per:${70_000 + person.index}`, detail: { campos: fields[order % fields.length] }, createdAt: at(day, "09:46"),
    }
  })
}

/** Un caso de cada tipo de los que hay que resolver, sobre personas distintas. */
function issueItems(people: Person[], day: string, today: string, hrUserId: string): ItemInsert[] {
  const inTalana = people.filter((person) => !person.open)
  const inChome = people.filter((person) => person.open && person.manager)
  const start = businessDaysOf(monthOf(addDaysToPlainDate(today, -35)))[6]!
  const span = { desde: start, hasta: addBusinessDays(start, 4), dias: 5 }
  const cases: { person?: Person; talanaPerson?: number; entity: string; outcome: string; reason: string; detail?: Record<string, unknown>; explained?: string }[] = [
    { person: inTalana[11], entity: "saldo", outcome: "diferencia", reason: "saldo_distinto", detail: { chome: { normal: 11.25, progresivo: 0 }, talana: { normal: 12.25, progresivo: 0 }, diferencia: { normal: 1, progresivo: 0 } } },
    { person: inTalana[27], entity: "saldo", outcome: "diferencia", reason: "saldo_distinto", detail: { chome: { normal: 18.5, progresivo: 2 }, talana: { normal: 18.5, progresivo: 1 }, diferencia: { normal: 0, progresivo: -1 } }, explained: "RR. HH. corrigió en Talana un día progresivo que estaba abonado dos veces." },
    { person: inTalana[3], entity: "vacaciones", outcome: "diferencia", reason: "dias_distintos", detail: { desde: span.desde, hasta: span.hasta, chome: 5, talana: 4 }, explained: "La faena trabajó el sábado y Talana lo contó como hábil." },
    { person: inChome[4], entity: "vacaciones", outcome: "diferencia", reason: "distinta_en_talana", detail: { campos: ["fechas"], chome: span, talana: { ...span, hasta: addBusinessDays(start, 5), dias: 6 } } },
    {
      person: inChome[9], entity: "vacaciones", outcome: "diferencia", reason: "solo_en_talana",
      detail: {
        ...span, requestedAt: at(addDaysToPlainDate(start, -8), "13:00"), decidedAt: at(addDaysToPlainDate(start, -7), "13:00"),
        ausencia: { type: "vacaciones", legalKind: null, vacationBucket: "normal", startsOn: span.desde, endsOn: span.hasta, unit: "dias", halfDayPart: null, businessDays: 5, calendarDays: 7, status: "aprobada", sourceReason: null },
      },
    },
    { person: inTalana[19], entity: "persona", outcome: "conflicto", reason: "cambio_manual_en_chome", detail: { campos: ["mobile"] } },
    { person: people[40], entity: "persona", outcome: "por_resolver", reason: "sin_jefatura" },
    { person: people[52], entity: "persona", outcome: "por_resolver", reason: "sin_correo" },
    { person: inTalana[33], entity: "contrato", outcome: "por_resolver", reason: "indefinido_con_termino", detail: { desde: inTalana[33]?.hiredOn, hasta: `${today.slice(0, 4)}-12-31` } },
    { person: people[42], entity: "saldo", outcome: "diferencia", reason: "saldo_ausente" },
    { talanaPerson: 70_901, entity: "saldo", outcome: "por_resolver", reason: "saldo_sin_contrato", detail: { normal: 6.5, progresivo: 0 } },
    { talanaPerson: 70_900, entity: "persona", outcome: "rechazado", reason: "sin_trabajador" },
  ]
  return cases.filter((item) => item.person || item.talanaPerson).map((item, order) => ({
    id: `dev-hr-caso-${day}-${order}`, runId: `dev-hr-run-${day}`, entity: item.entity, outcome: item.outcome, reasonCode: item.reason,
    workerId: item.person?.worker.id ?? null, detail: item.detail ?? {}, createdAt: at(day, "09:46"),
    externalId: item.person ? (item.entity === "vacaciones" ? `vac:${810_000 + order}` : `per:${70_000 + item.person.index}`) : `per:${item.talanaPerson}`,
    fingerprint: shortHash(`${item.reason}-${order}`).slice(0, 24),
    ...(item.explained && { explanation: item.explained, explainedAt: at(day, "15:20"), explainedByUserId: hrUserId }),
  }))
}

/* ── Copia de Talana (Administración › Sincronización Talana) ─────────────── */

/** Salieron de la empresa, o entraron en Talana y nadie los ha creado en Trabajadores. */
const OUTSIDERS = [
  { id: 70_900, name: ["Marcela", "Riquelme", "Sáez"], sex: "F", cargo: "Administrativo", active: true },
  { id: 70_901, name: ["Hernán", "Cifuentes", "Rubio"], sex: "M", cargo: "Conductor", active: false },
  { id: 70_902, name: ["Patricio", "Yáñez", "Cid"], sex: "M", cargo: "Soldador", active: false },
  { id: 70_903, name: ["Lorena", "Sepúlveda", "Mora"], sex: "F", cargo: "Bodeguero", active: false },
  { id: 70_904, name: ["Iván", "Poblete", "Lara"], sex: "M", cargo: "Operador de maquinaria", active: false },
] as const

/** Lo que Talana tiene distinto de la ficha: aparece en Diferencias. */
const TALANA_CARGOS: Record<number, string> = { 23: "AYUDANTE DE MECANICO", 58: "RIGGER", 87: "Banderero" }

async function seedTalanaCopy({ db, today: now }: SeedContext, people: Person[], today: string, siteNames: Map<string, string>, boss: string): Promise<number> {
  const { talanaContracts, talanaWorkerLinks, talanaAbsences, talanaSyncRuns, talanaSyncRunItems, hrAbsences } = schema
  const withRut = people.filter((person) => person.worker.rut)
  const siteIds = [...siteNames.keys()].sort()
  const seenAt = now.toISOString()
  const contracts: (typeof talanaContracts.$inferInsert)[] = withRut.map((person) => {
    const [paternal, maternal] = person.worker.lastName.split(" ")
    return {
      talanaContractId: 900_000 + person.index * 10 + 1, talanaPersonId: 70_000 + person.index, rut: cleanRut(person.worker.rut!), rutValid: true,
      firstName: person.worker.firstName, lastNamePaternal: paternal, lastNameMaternal: maternal ?? null, sex: null, employerName: EMPLOYER,
      contractType: person.fixedTerm ? "Plazo Fijo" : "Indefinido", cargo: TALANA_CARGOS[person.index] ?? person.worker.position, costCenterId: siteIds.indexOf(person.worker.worksiteId) + 1,
      costCenterName: siteNames.get(person.worker.worksiteId), jefeRut: person.manager?.rut && person.index % 59 !== 34 ? cleanRut(person.manager.rut) : null,
      jefeName: person.index % 59 === 34 ? null : person.manager ? fullNameOf(person.manager) : boss, hiredOn: person.hiredOn, startsOn: person.hiredOn,
      endsOn: person.fixedTerm ? addDaysToPlainDate(today, 6 + (person.index * 7) % 80) : null, finiquitado: false, talanaActive: true, listedActive: true,
      firstSeenAt: seenAt, lastSeenAt: seenAt, activationProcessedAt: seenAt,
    }
  })
  contracts.push(...OUTSIDERS.map(({ id, name, sex, cargo, active }, order) => {
    const body = String(10_900_000 + id % 1000)
    const endsOn = active ? null : addDaysToPlainDate(today, -30 * (order + 1))
    return {
      talanaContractId: 960_000 + order, talanaPersonId: id, rut: `${body}-${computeRutDv(body)}`, rutValid: true, firstName: name[0], lastNamePaternal: name[1],
      lastNameMaternal: name[2], sex, employerName: EMPLOYER, contractType: "Indefinido", cargo, costCenterId: order % siteIds.length + 1,
      costCenterName: siteNames.get(siteIds[order % siteIds.length]!), hiredOn: "2021-03-01", startsOn: active ? addDaysToPlainDate(today, -3) : "2021-03-01", endsOn,
      finiquitado: !active, talanaActive: active, listedActive: active, firstSeenAt: seenAt, lastSeenAt: seenAt, finiquitoProcessedAt: active ? null : seenAt,
    }
  }))
  let inserted = await insertInBatches(contracts, async (chunk) => (await db.insert(talanaContracts).values(chunk).onConflictDoNothing().returning({ id: talanaContracts.talanaContractId })).length)
  await db.update(talanaContracts).set({ endsOn: addDaysToPlainDate(today, 60) })
    .where(and(gte(talanaContracts.talanaContractId, 900_000), lt(talanaContracts.talanaContractId, 970_000), eq(talanaContracts.listedActive, true), lt(talanaContracts.endsOn, today)))
  inserted += await insertInBatches(withRut.map((person): typeof talanaWorkerLinks.$inferInsert => ({
    rut: cleanRut(person.worker.rut!), workerId: person.worker.id, baseWorksiteId: person.worker.worksiteId, baseCostCenterId: siteIds.indexOf(person.worker.worksiteId) + 1,
    baseUpdatedAt: seenAt,
  })), async (chunk) => (await db.insert(talanaWorkerLinks).values(chunk).onConflictDoNothing().returning({ rut: talanaWorkerLinks.rut })).length)

  // Vigentes y futuras: Talana las reemplaza enteras en cada lectura.
  const rutOf = new Map(withRut.map((person) => [person.worker.id, cleanRut(person.worker.rut!)]))
  await db.delete(talanaAbsences).where(and(gte(talanaAbsences.talanaAbsenceId, 200_000_000), lt(talanaAbsences.endsOn, today)))
  const current = await db.select().from(hrAbsences).where(and(like(hrAbsences.id, "dev-hr-aus-%"), eq(hrAbsences.source, "talana"), eq(hrAbsences.status, "aprobada"), gte(hrAbsences.endsOn, today)))
  inserted += await insertInBatches(current.filter((row) => rutOf.has(row.workerId)).map((row): typeof talanaAbsences.$inferInsert => ({
    talanaAbsenceId: Number(row.externalId!.split(":")[1]), rut: rutOf.get(row.workerId)!, startsOn: row.startsOn, endsOn: row.endsOn, returnOn: addBusinessDays(row.endsOn, 1),
    absenceType: { vacaciones: "Vacaciones", licencia_medica: "Licencia Médica" }[row.type] ?? "Permiso", status: "Aprobada", approved: true,
  })), async (chunk) => (await db.insert(talanaAbsences).values(chunk).onConflictDoNothing().returning({ id: talanaAbsences.talanaAbsenceId })).length)

  const days = Array.from({ length: 14 }, (_, back) => addDaysToPlainDate(today, back - 13)).filter((day) => at(day, "09:30") < seenAt)
  const items = days.flatMap((day, order) => syncItems(people, day, order, siteNames))
  const count = (day: string, kind: string, outcome = "applied") => items.filter((item) => item.runId === `dev-tal-run-${day}` && item.kind === kind && item.outcome === outcome).length
  inserted += (await db.insert(talanaSyncRuns).values(days.map((day): typeof talanaSyncRuns.$inferInsert => ({
    id: `dev-tal-run-${day}`, trigger: "cron", mode: "apply", status: "success", startedAt: at(day, "09:30"), finishedAt: at(day, "09:31"), contractsReceived: contracts.length,
    activeContracts: withRut.length + 1, previousActiveContracts: withRut.length + 1, absencesReceived: current.length, traslados: count(day, "traslado"), cargos: count(day, "cargo"),
    jefes: count(day, "jefe"), skipped: items.filter((item) => item.runId === `dev-tal-run-${day}` && item.outcome === "skipped").length,
  }))).onConflictDoNothing().returning({ id: talanaSyncRuns.id })).length
  return inserted + (await db.insert(talanaSyncRunItems).values(items).onConflictDoNothing().returning({ id: talanaSyncRunItems.id })).length
}

function syncItems(people: Person[], day: string, order: number, siteNames: Map<string, string>): (typeof schema.talanaSyncRunItems.$inferInsert)[] {
  const seed = Number(day.replaceAll("-", ""))
  const person = (offset: number) => people[(seed * 11 + offset * 17) % people.length]!
  const row = (person: Person, kind: string, values: Partial<typeof schema.talanaSyncRunItems.$inferInsert>) => ({
    id: `dev-tal-item-${day}-${kind}`, runId: `dev-tal-run-${day}`, workerId: person.worker.id, talanaContractId: 900_000 + person.index * 10 + 1,
    rut: person.worker.rut ? cleanRut(person.worker.rut) : null, kind, outcome: "applied", createdAt: at(day, "09:31"), ...values,
  })
  const items: (typeof schema.talanaSyncRunItems.$inferInsert)[] = []
  if (order % 3 === 1) {
    const moved = person(1)
    const site = siteNames.get(moved.worker.worksiteId)
    items.push(row(moved, "traslado", { beforeLabel: [...siteNames.values()].find((name) => name !== site), afterLabel: site }))
  }
  if (order % 4 === 2) items.push(row(person(2), "jefe", { beforeLabel: "Sin jefe", afterLabel: "Jefe de terreno" }))
  if (order % 5 === 3) items.push(row(person(3), "cargo", { outcome: "skipped", reasonCode: "cargo_distinto", beforeLabel: person(3).worker.position, afterLabel: "Ayudante de maquinaria" }))
  return items
}

/* ── Módulo ───────────────────────────────────────────────────────────────── */

export async function seedRrhh(context: SeedContext): Promise<SeedResult> {
  const { db, apply, actor } = context
  const { hrPeople, hrContracts, hrAbsences, hrVacationEntries, hrWorksites } = schema
  const today = todayInChile(context.today)
  const people = buildPeople(context, today)
  if (people.length < 10) return { domain: "rrhh", inserted: 0, skipped: 0, notes: ["Hay menos de 10 personas activas: no se sembró."] }
  if (!apply) return { domain: "rrhh", inserted: 0, skipped: people.length, notes: [`${people.length} fichas por completar.`] }

  // También las inactivas: su gente sigue teniendo contrato.
  const siteNames = new Map((await db.select({ id: schema.worksites.id, name: schema.worksites.name }).from(schema.worksites)
    .where(inArray(schema.worksites.id, people.map((person) => person.worker.worksiteId)))).map((site) => [site.id, site.name]))
  const hrUserId = actor("dev-gerente-legal")

  const openSites = [...new Set(people.filter((person) => person.open).map((person) => person.worker.worksiteId))]
  const openedAt = at(addDaysToPlainDate(today, -OPENED_DAYS_AGO), "13:00")
  const opening = { absencesSource: "chome", openedAt, openedByUserId: hrUserId }
  // Una faena que ya se abrió o se devolvió a Talana queda como está.
  let inserted = (await db.insert(hrWorksites).values(openSites.map((worksiteId) => ({ worksiteId, ...opening })))
    .onConflictDoUpdate({ target: hrWorksites.worksiteId, set: opening, setWhere: and(isNull(hrWorksites.openedAt), isNull(hrWorksites.closedAt)) })
    .returning({ id: hrWorksites.worksiteId })).length
  // La apertura no se mueve: es la de la primera vez que se sembró.
  const opened = new Map((await db.select().from(hrWorksites).where(eq(hrWorksites.absencesSource, "chome"))).map((site) => [site.worksiteId, site.openedAt!]))
  for (const person of people) person.open = opened.has(person.worker.worksiteId)
  const openedOnOf = (person: Person) => todayInChile(opened.get(person.worker.worksiteId) ?? openedAt)

  const bossId = actor("dev-subgerente-ops")
  const [boss] = await db.select({ name: schema.users.name }).from(schema.users).where(eq(schema.users.id, bossId))
  inserted += await insertInBatches(people.map((person) => personRow(person, opened.get(person.worker.worksiteId) ?? null, hrUserId, bossId)),
    async (chunk) => (await db.insert(hrPeople).values(chunk).onConflictDoNothing().returning({ id: hrPeople.workerId })).length)
  const { accounts, inserted: newAccounts } = await seedAccounts(context, people)
  inserted += newAccounts

  inserted += await insertInBatches(people.flatMap((person) => contractRows(person, today, siteNames)),
    async (chunk) => (await db.insert(hrContracts).values(chunk).onConflictDoNothing().returning({ id: hrContracts.id })).length)
  // Un plazo fijo que ya pasó se renovó: si no, con los meses nadie tendría contrato vigente.
  inserted += (await db.update(hrContracts).set({ endsOn: addDaysToPlainDate(today, 60) })
    .where(and(like(hrContracts.id, "dev-hr-con-%"), eq(hrContracts.contractType, "plazo_fijo"), lt(hrContracts.endsOn, today))).returning({ id: hrContracts.id })).length

  inserted += await insertInBatches(people.flatMap((person) => vacationEntries(person, openedOnOf(person), today, hrUserId)),
    async (chunk) => (await db.insert(hrVacationEntries).values(chunk).onConflictDoNothing().returning({ id: hrVacationEntries.id })).length)
  const openings = new Map((await db.select().from(hrVacationEntries).where(and(eq(hrVacationEntries.kind, "apertura"), eq(hrVacationEntries.bucket, "normal"))))
    .map((entry) => [entry.workerId, entry]))

  inserted += await settleOldRequests(db, today, accounts)
  const months = Array.from({ length: MONTHS_BACK + 2 }, (_, order) => monthOf(addMonths(`${monthOf(today)}-01`, order - MONTHS_BACK)))
  const absences = people.flatMap((person) => months.flatMap((month) => {
    const draft = month >= monthOf(person.hiredOn) ? monthAbsence(person, month) : null
    // Una licencia se registra cuando llega: nunca hay una futura.
    if (!draft || draft.startsOn <= person.hiredOn || (draft.type === "licencia_medica" && draft.startsOn > today)) return []
    const openedOn = openedOnOf(person)
    return [absenceRow(person, month, draft, { openedOn, openingOn: openings.get(person.worker.id)?.effectiveOn ?? openedOn }, today, accounts)]
  }))
  inserted += await insertInBatches(await withinBalance(db, people, absences, openings, today),
    async (chunk) => (await db.insert(hrAbsences).values(chunk).onConflictDoNothing().returning({ id: hrAbsences.id })).length)

  inserted += await seedOutbox(context, today, hrUserId)
  inserted += await seedTransferRuns(context, people, today, hrUserId)
  inserted += await seedTalanaCopy(context, people, today, siteNames, (boss?.name ?? "Subgerencia de operaciones").replace(" (dev)", ""))
  return { domain: "rrhh", inserted, skipped: 0, notes: [`${people.length} personas; ${openSites.length} faenas abiertas en Chome.`] }
}
