/** Consultas de ausencias: bandeja, calendario, equipo y `/mi`. Todo sale como `AbsenceView`. */
import { and, asc, count, desc, eq, gte, inArray, lt, lte, ne, not, notInArray, or, sql, type SQL } from "drizzle-orm"
import type { AnyPgColumn } from "drizzle-orm/pg-core"
import { db } from "@/db"
import { hrAbsences, hrPeople, users, workers, worksites } from "@/db/schema"
import type { WorksiteScope } from "@/lib/auth/scope"
import { isReservedAbsence } from "@/lib/hr/catalog"
import { spanOf } from "@/lib/hr/days"
import { absencePeriod } from "@/lib/hr/format"
import { ABSENCE_TYPES, LEGAL_KINDS } from "@/lib/hr/types"
import type { AbsenceStatus, AbsenceType, AbsenceView, HrActor, HrSource, VacationBalance } from "@/lib/hr/types"
import { chileHolidays } from "@/lib/prevention/miper/business-days"
import { addDaysToPlainDate, todayInChile } from "@/lib/utils"
import { assertNotSelf, HR_NOT_FOUND, HrError, hrCan } from "./actor"
import { canViewAbsence, selectAbsences, toAbsenceViews, type AbsenceRecord } from "./absence-view"
import { isDirectManager } from "./approvals"
import { getVacationBalance } from "./balances"

export interface AbsenceFilters {
  /** `por_resolver` = las que esta sesión puede resolver hoy. */
  view: "por_resolver" | "todas"
  status?: AbsenceStatus
  type?: AbsenceType
  worksiteId?: string
  workerId?: string
  /** Nombre o RUT. */
  q?: string
  from?: string
  to?: string
  page: number
  pageSize: number
}

export interface AbsencePage {
  rows: AbsenceView[]
  total: number
}

export interface AbsenceCounts {
  porResolver: number
  /** Ausencias aprobadas que tocan el día o los días, las mismas que lista la vista «Todas». */
  hoy: number
  proximos7: number
}

export interface AbsenceCalendarRow {
  workerId: string
  workerName: string
  positionName: string | null
  worksiteName: string
  /** Aprobadas y por resolver que tocan el rango. */
  absences: AbsenceView[]
}

export interface TeamMember {
  workerId: string
  workerName: string
  positionName: string | null
  worksiteName: string
  /** Ausencia aprobada de hoy: por el día completo, medio día o unas horas (`unit`). */
  today: AbsenceView | null
  /** Próxima ausencia aprobada. */
  next: AbsenceView | null
}

/** Una solicitud que me toca resolver, con quienes del equipo faltan en esas fechas. */
export interface TeamRequest extends AbsenceView {
  othersAway: OtherAway[]
}

export interface MyTeam {
  members: TeamMember[]
  pending: TeamRequest[]
}

/** `sin_ficha`: la cuenta no está vinculada, o RR. HH. aún no tiene su ficha. `faena_no_abierta`: sus ausencias siguen en Talana. */
export type MyHrState = "abierto" | "faena_no_abierta" | "ya_no_trabaja" | "sin_ficha"

export interface MyHrHome {
  state: MyHrState
  workerName: string | null
  worksiteName: string | null
  balance: VacationBalance | null
  next: AbsenceView | null
  pendingMine: number
  /** Es jefatura directa de alguien: muestra «Mi equipo» aunque no tenga ficha propia. */
  isManager: boolean
  pendingTeam: number
}

/** Alguien del mismo equipo que falta en esas fechas. Nunca dice por qué. */
export interface OtherAway {
  absenceId: string
  name: string
  positionName: string | null
  period: string
  /** Pedida y sin resolver. */
  pending: boolean
}

export interface AbsenceWorkerOption {
  workerId: string
  name: string
  /** Cargo y faena, para distinguir a dos personas con el mismo nombre. */
  hint: string
  /** Con `talana` se muestra y no se puede elegir. */
  source: HrSource
}

const RESERVED_TYPES = ABSENCE_TYPES.filter((type) => isReservedAbsence({ type }))
const RESERVED_KINDS = LEGAL_KINDS.filter((legalKind) => isReservedAbsence({ type: "permiso_con_goce", legalKind }))

/** El espejo en SQL de `isReservedAbsence`. */
export const isReservedSql: SQL = or(
  inArray(hrAbsences.type, RESERVED_TYPES), inArray(sql`coalesce(${hrAbsences.legalKind}, '')`, RESERVED_KINDS),
)!

function scopeSql(scope: WorksiteScope, column: AnyPgColumn): SQL {
  if (scope.mode === "all") return sql`true`
  return scope.mode === "some" && scope.ids.length > 0 ? inArray(column, scope.ids) : sql`false`
}

/** El espejo en SQL de `managesPerson`. */
export function managedBy(actor: HrActor): SQL {
  if (actor.retired) return sql`false`
  return or(
    eq(hrPeople.managerUserId, actor.userId),
    actor.workerId ? eq(hrPeople.managerWorkerId, actor.workerId) : undefined,
  )!
}

/** El espejo en SQL de `mayBeSelf`, para una solicitud: tampoco la que pidió esta cuenta. */
function notMine(actor: HrActor): SQL {
  const mine = [...(actor.workerId ? [actor.workerId] : []), ...(actor.lookalikeWorkerIds ?? [])]
  return and(
    mine.length > 0 ? notInArray(hrAbsences.workerId, mine) : undefined,
    sql`${hrAbsences.requestedByUserId} IS DISTINCT FROM ${actor.userId}`,
  )!
}

/** El espejo en SQL de `absenceRights().approve`. Lo usan la bandeja y «Mis pendientes». */
export function resolvableBy(actor: HrActor): SQL {
  return and(
    eq(hrAbsences.status, "solicitada"),
    eq(hrPeople.absencesSource, "chome"),
    eq(workers.isActive, true),
    notMine(actor),
    hrCan(actor, "rrhh:absences:manage") ? undefined : and(
      inArray(hrAbsences.approverLevel, ["jefatura", "faena"]),
      or(managedBy(actor), hrCan(actor, "rrhh:absences:approve") ? scopeSql(actor.scope, workers.worksiteId) : undefined),
    ),
  )!
}

/** Lo que esta sesión ve en la bandeja y el calendario. Sin permisos de RR. HH. no hay bandeja. */
function sessionScope(actor: HrActor): SQL | undefined {
  if (hrCan(actor, "rrhh:absences:manage")) return undefined
  if (hrCan(actor, "rrhh:absences:approve")) return scopeSql(actor.scope, workers.worksiteId)
  throw new HrError("No tienes permiso para ver las ausencias.", "forbidden")
}

/** De quien ya no trabaja vale lo que alcanzó a pasar: lo que venía después no va a ocurrir. */
const stillApplies = (today: string): SQL => or(eq(workers.isActive, true), lt(hrAbsences.endsOn, today))!

const ACCENTS = "áàäâéèëêíìïîóòöôúùüûñ"
const PLAIN = "aaaaeeeeiiiioooouuuun"
const escapeLike = (value: string) => value.replace(/[\\%_]/g, (char) => `\\${char}`)

/** Por nombre (sin importar tildes) o RUT (sin importar puntos ni guion). */
function workerMatches(q: string | undefined): SQL | undefined {
  const text = q?.trim().toLowerCase()
  if (!text) return undefined
  const plain = text.replace(/./g, (char) => PLAIN[ACCENTS.indexOf(char)] ?? char)
  const name = sql`translate(lower(${workers.firstName} || ' ' || ${workers.lastName}), ${ACCENTS}, ${PLAIN}) LIKE ${`%${escapeLike(plain)}%`}`
  const rut = text.replace(/[.\-\s]/g, "")
  return /^\d+k?$/.test(rut) ? or(name, sql`lower(replace(replace(${workers.rut}, '.', ''), '-', '')) LIKE ${`%${rut}%`}`) : name
}

export async function getAbsence(actor: HrActor, absenceId: string): Promise<AbsenceView> {
  const [record] = await selectAbsences().where(eq(hrAbsences.id, absenceId))
  if (!record || !canViewAbsence(actor, record)) throw new HrError(HR_NOT_FOUND, "not_found")
  return (await toAbsenceViews(actor, [record]))[0]!
}

/** `total` cuenta todas las páginas. Una página que no existe se responde con la última. */
export async function listAbsences(actor: HrActor, filters: AbsenceFilters): Promise<AbsencePage> {
  const scope = sessionScope(actor)
  const inbox = filters.view === "por_resolver"
  // Aparecer en un filtro por tipo también diría de qué es: las reservadas no vuelven para quien no puede saberlo.
  const visibleType = filters.type ? and(
    eq(hrAbsences.type, filters.type),
    hrCan(actor, "rrhh:health:view") ? undefined : or(
      actor.workerId ? eq(hrAbsences.workerId, actor.workerId) : undefined,
      not(isReservedSql),
    ),
  ) : undefined
  const where = and(
    inbox ? resolvableBy(actor) : and(scope, stillApplies(todayInChile())),
    filters.status ? eq(hrAbsences.status, filters.status) : undefined,
    visibleType,
    filters.worksiteId ? eq(workers.worksiteId, filters.worksiteId) : undefined,
    filters.workerId ? eq(hrAbsences.workerId, filters.workerId) : undefined,
    workerMatches(filters.q),
    filters.from ? gte(hrAbsences.endsOn, filters.from) : undefined,
    filters.to ? lte(hrAbsences.startsOn, filters.to) : undefined,
  )
  const [row] = await db.select({ total: count() }).from(hrAbsences)
    .innerJoin(workers, eq(workers.id, hrAbsences.workerId))
    .leftJoin(hrPeople, eq(hrPeople.workerId, hrAbsences.workerId))
    .where(where)
  const { total } = row!
  if (total === 0) return { rows: [], total }
  const pageSize = Math.min(Math.max(Math.trunc(filters.pageSize) || 1, 1), 200)
  const page = Math.min(Math.max(Math.trunc(filters.page) || 1, 1), Math.ceil(total / pageSize))
  const records = await selectAbsences().where(where)
    .orderBy(...(inbox ? [asc(hrAbsences.requestedAt), asc(hrAbsences.id)] : [desc(hrAbsences.startsOn), desc(hrAbsences.id)]))
    .limit(pageSize).offset((page - 1) * pageSize)
  return { rows: await toAbsenceViews(actor, records), total }
}

/** Las cifras de arriba de la bandeja, con la misma faena y la misma búsqueda que las listas a las que llevan. */
export async function countAbsences(actor: HrActor, filters: Pick<AbsenceFilters, "worksiteId" | "q"> = {}): Promise<AbsenceCounts> {
  const today = todayInChile()
  const inAWeek = addDaysToPlainDate(today, 7)
  const howMany = (condition: SQL) => sql<number>`(count(*) FILTER (WHERE ${condition}))::int`
  const awayBetween = (from: string, to: string) => howMany(and(
    eq(hrAbsences.status, "aprobada"), sessionScope(actor), stillApplies(today), lte(hrAbsences.startsOn, to), gte(hrAbsences.endsOn, from),
  )!)
  const [row] = await db.select({
    porResolver: howMany(resolvableBy(actor)),
    hoy: awayBetween(today, today),
    proximos7: awayBetween(addDaysToPlainDate(today, 1), inAWeek),
  }).from(hrAbsences)
    .innerJoin(workers, eq(workers.id, hrAbsences.workerId))
    .leftJoin(hrPeople, eq(hrPeople.workerId, hrAbsences.workerId))
    .where(and(
      or(eq(hrAbsences.status, "solicitada"), and(eq(hrAbsences.status, "aprobada"), gte(hrAbsences.endsOn, today), lte(hrAbsences.startsOn, inAWeek))),
      filters.worksiteId ? eq(workers.worksiteId, filters.worksiteId) : undefined,
      workerMatches(filters.q),
    ))
  return row!
}

export async function getAbsenceCalendar(
  actor: HrActor, range: { from: string; to: string; worksiteId?: string; q?: string },
): Promise<{ rows: AbsenceCalendarRow[]; holidays: string[] }> {
  const records = await selectAbsences().where(and(
    sessionScope(actor),
    stillApplies(todayInChile()),
    inArray(hrAbsences.status, ["aprobada", "solicitada"]),
    lte(hrAbsences.startsOn, range.to),
    gte(hrAbsences.endsOn, range.from),
    range.worksiteId ? eq(workers.worksiteId, range.worksiteId) : undefined,
    workerMatches(range.q),
  )).orderBy(asc(workers.lastName), asc(workers.firstName), asc(workers.id), asc(hrAbsences.startsOn))
  const rows = new Map<string, AbsenceCalendarRow>()
  for (const view of await toAbsenceViews(actor, records)) {
    const row = rows.get(view.workerId) ?? {
      workerId: view.workerId, workerName: view.workerName, positionName: view.positionName, worksiteName: view.worksiteName, absences: [],
    }
    row.absences.push(view)
    rows.set(view.workerId, row)
  }
  const holidays: string[] = []
  for (let year = Number(range.from.slice(0, 4)); year <= Number(range.to.slice(0, 4)); year++) {
    holidays.push(...chileHolidays(year).filter((day) => day >= range.from && day <= range.to))
  }
  return { rows: [...rows.values()], holidays }
}

export async function listMyAbsences(actor: HrActor): Promise<AbsenceView[]> {
  if (!actor.workerId) return []
  const records = await selectAbsences().where(eq(hrAbsences.workerId, actor.workerId))
    .orderBy(desc(hrAbsences.startsOn), desc(hrAbsences.id))
  return toAbsenceViews(actor, records)
}

export async function getMyTeam(actor: HrActor): Promise<MyTeam> {
  const people = await db.select({
    workerId: workers.id, firstName: workers.firstName, lastName: workers.lastName, positionName: workers.position,
    worksiteName: worksites.name,
  }).from(hrPeople)
    .innerJoin(workers, and(eq(workers.id, hrPeople.workerId), eq(workers.isActive, true)))
    .innerJoin(worksites, eq(worksites.id, workers.worksiteId))
    .where(and(managedBy(actor), actor.workerId ? ne(workers.id, actor.workerId) : undefined))
    .orderBy(asc(workers.lastName), asc(workers.firstName))
  if (people.length === 0) return { members: [], pending: [] }
  const today = todayInChile()
  const ids = people.map((person) => person.workerId)
  const records = await selectAbsences().where(and(
    inArray(hrAbsences.workerId, ids),
    or(eq(hrAbsences.status, "solicitada"), and(eq(hrAbsences.status, "aprobada"), gte(hrAbsences.endsOn, today))),
  )).orderBy(asc(hrAbsences.startsOn), asc(workers.lastName), asc(workers.firstName))
  const views = await toAbsenceViews(actor, records)
  const approved = views.filter((view) => view.status === "aprobada")
  return {
    members: people.map((person) => ({
      workerId: person.workerId,
      workerName: `${person.firstName} ${person.lastName}`,
      positionName: person.positionName,
      worksiteName: person.worksiteName,
      today: approved.find((view) => view.workerId === person.workerId && view.startsOn <= today) ?? null,
      next: approved.find((view) => view.workerId === person.workerId && view.startsOn > today) ?? null,
    })),
    pending: views.filter((view) => view.can.approve)
      .sort((a, b) => (a.requestedAt ?? "").localeCompare(b.requestedAt ?? ""))
      .map((view) => ({
        ...view,
        othersAway: records.filter(({ absence }) => absence.workerId !== view.workerId && absence.unit === "dias"
          && absence.startsOn <= view.endsOn && absence.endsOn >= view.startsOn).map(toOtherAway),
      })),
  }
}

const toOtherAway = (row: AbsenceRecord): OtherAway => ({
  absenceId: row.absence.id,
  name: `${row.firstName} ${row.lastName}`,
  positionName: row.position,
  period: absencePeriod(spanOf(row.absence)),
  pending: row.absence.status === "solicitada",
})

/**
 * Quién más falta en las fechas de una solicitud, para resolverla sabiéndolo: del equipo de la jefatura directa o, si
 * resuelve otra persona, de la misma faena.
 */
export async function listOthersAway(actor: HrActor, absence: AbsenceView): Promise<OtherAway[]> {
  if (!absence.can.approve) return []
  const team = await isDirectManager(actor, absence.workerId) ? managedBy(actor) : eq(workers.worksiteId, absence.worksiteId)
  const rows = await selectAbsences().where(and(
    team,
    eq(workers.isActive, true),
    ne(hrAbsences.workerId, absence.workerId),
    inArray(hrAbsences.status, ["aprobada", "solicitada"]),
    eq(hrAbsences.unit, "dias"),
    lte(hrAbsences.startsOn, absence.endsOn),
    gte(hrAbsences.endsOn, absence.startsOn),
  )).orderBy(asc(hrAbsences.startsOn), asc(workers.lastName), asc(workers.firstName))
  return rows.map(toOtherAway)
}

/** Si esta cuenta puede usar lo suyo en `/mi`. */
export async function getMyHrState(actor: HrActor): Promise<MyHrState> {
  if (!actor.workerId) return "sin_ficha"
  if (actor.retired) return "ya_no_trabaja"
  const [person] = await db.select({ source: hrPeople.absencesSource }).from(hrPeople).where(eq(hrPeople.workerId, actor.workerId))
  if (!person) return "sin_ficha"
  return person.source === "chome" ? "abierto" : "faena_no_abierta"
}

export async function getMyHrHome(actor: HrActor): Promise<MyHrHome> {
  const [state, team, [me]] = await Promise.all([
    getMyHrState(actor),
    getMyTeam(actor),
    db.select({ firstName: workers.firstName, lastName: workers.lastName, worksiteName: worksites.name }).from(workers)
      .innerJoin(worksites, eq(worksites.id, workers.worksiteId)).where(eq(workers.id, actor.workerId ?? "")),
  ])
  const home = {
    state, workerName: me ? `${me.firstName} ${me.lastName}` : null, worksiteName: me?.worksiteName ?? null,
    balance: null, next: null, pendingMine: 0, isManager: team.members.length > 0, pendingTeam: team.pending.length,
  }
  if (state !== "abierto") return home
  const today = todayInChile()
  const [balance, mine] = await Promise.all([getVacationBalance(actor.workerId!), listMyAbsences(actor)])
  return {
    ...home,
    balance,
    next: mine.filter((view) => view.status === "aprobada" && view.endsOn >= today).at(-1) ?? null,
    pendingMine: mine.filter((view) => view.status === "solicitada").length,
  }
}

function selectWorkerOptions() {
  return db.select({
    workerId: workers.id, firstName: workers.firstName, lastName: workers.lastName, position: workers.position,
    worksiteName: worksites.name, source: hrPeople.absencesSource,
  }).from(hrPeople)
    .innerJoin(workers, and(eq(workers.id, hrPeople.workerId), eq(workers.isActive, true)))
    .innerJoin(worksites, eq(worksites.id, workers.worksiteId))
}

function toWorkerOption(row: Awaited<ReturnType<typeof selectWorkerOptions>>[number]): AbsenceWorkerOption {
  return {
    workerId: row.workerId,
    name: `${row.firstName} ${row.lastName}`,
    hint: [row.position, row.worksiteName].filter(Boolean).join(", "),
    source: row.source === "chome" ? "chome" : "talana",
  }
}

function requireManage(actor: HrActor) {
  if (!hrCan(actor, "rrhh:absences:manage")) throw new HrError("Sólo Recursos Humanos registra ausencias por otra persona.", "forbidden")
}

export const OWN_ABSENCE_MESSAGE = "No puedes registrar tus propias ausencias: pídele a otra persona de Recursos Humanos."

/** Personas a quienes RR. HH. puede registrar una ausencia, por nombre o RUT. */
export async function searchAbsenceWorkers(actor: HrActor, q: string): Promise<AbsenceWorkerOption[]> {
  requireManage(actor)
  const rows = await selectWorkerOptions()
    .where(and(workerMatches(q), actor.workerId ? ne(workers.id, actor.workerId) : undefined))
    .orderBy(asc(workers.lastName), asc(workers.firstName)).limit(20)
  return rows.map(toWorkerOption)
}

export async function getAbsenceWorker(actor: HrActor, workerId: string): Promise<AbsenceWorkerOption> {
  requireManage(actor)
  assertNotSelf(actor, workerId, OWN_ABSENCE_MESSAGE)
  const [row] = await selectWorkerOptions().where(eq(workers.id, workerId))
  if (!row) throw new HrError(HR_NOT_FOUND, "not_found")
  return toWorkerOption(row)
}

/** Cuentas activas de un trabajador: a quien se le avisa lo suyo. */
export async function activeAccountIds(workerId: string): Promise<string[]> {
  const rows = await db.select({ id: users.id }).from(users).where(and(eq(users.workerId, workerId), eq(users.isActive, true)))
  return rows.map((row) => row.id)
}
