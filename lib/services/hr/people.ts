/** Ficha de RR. HH. */
import { and, eq, inArray, isNull, sql, type SQL } from "drizzle-orm"
import { z } from "zod"
import { db, type DB, type Tx } from "@/db"
import {
  hrPeople, passwordResetTokens, pushSubscriptions, userInvitations, users, workerPositions, workers, worksites, type HrPersonRow,
} from "@/db/schema"
import { recordAudit } from "@/lib/audit"
import { isInvitationUsable } from "@/lib/auth/invitations"
import { isPasswordSetupPending } from "@/lib/auth/password-setup"
import { clearUserRbacCache } from "@/lib/auth/rbac"
import { activeChomeAccount, onlySelfService } from "@/lib/auth/self-service-accounts"
import { progressiveDaysPerYear } from "@/lib/hr/balance"
import { updateHrPersonSchema, updateMyContactSchema, type UpdateHrPersonInput, type UpdateMyContactInput } from "@/lib/hr/schemas"
import { isMaskedContact } from "@/lib/hr/text"
import type { HrActor, HrContractType, HrSource, VacationBalance } from "@/lib/hr/types"
import { cancelInvitationsTo, companyEmailDomain, isCompanyEmail } from "@/lib/services/user-invitations"
import { addDaysToPlainDate, todayInChile } from "@/lib/utils"
import { assertNotSelf, HR_GONE, HR_NOT_FOUND, HR_VERSION_CONFLICT, HrError, hrCan } from "./actor"
import { reroutePendingAbsences } from "./approvals"
import { getVacationBalances, reconcileProgressiveDays } from "./balances"
import { currentContracts } from "./contracts"

export type HrAccountStatus = "sin_cuenta" | "invitada" | "activa" | "desactivada"

export interface HrPeopleFilters {
  worksiteId?: string
  contractType?: HrContractType
  /** Sólo quienes tienen algo por completar. */
  incomplete?: boolean
  /** Contrato que termina dentro de 30 días. */
  ending?: boolean
  /** Más de dos períodos de vacaciones sin tomar. */
  accumulated?: boolean
}

/** Qué le falta a una ficha para poder pedir y resolver ausencias en Chome. */
export type HrPersonGap =
  | "correo" | "correo_empresa" | "jefatura" | "jefatura_se_fue" | "jefatura_sin_cuenta" | "saldo" | "anios_acreditados"

export interface HrPersonListItem {
  workerId: string
  name: string
  rut: string | null
  positionName: string | null
  worksiteId: string
  worksiteName: string
  contractType: HrContractType | null
  contractEndsOn: string | null
  managerName: string | null
  /** Con `false`, su ficha es sólo de consulta: contratos, ausencias y documentos. */
  isActive: boolean
  /** Vacaciones disponibles hoy; nulo si no hay saldo inicial. */
  vacationDays: number | null
  source: HrSource
  account: HrAccountStatus
  gaps: HrPersonGap[]
}

export interface HrPersonDetail extends HrPersonListItem {
  personalEmail: string | null
  /** Con el que entra y donde recibe los avisos; nulo sin cuenta. */
  accountEmail: string | null
  /** Corregir `personalEmail` cambia también `accountEmail` (`followingAccount`). */
  emailMovesLogin: boolean
  mobile: string | null
  phone: string | null
  address: string | null
  commune: string | null
  birthDate: string | null
  nationality: string | null
  /** `worker:<id>` o `user:<id>`. */
  manager: string | null
  hiredOn: string | null
  seniorityOn: string | null
  priorYears: number | null
  balance: VacationBalance
  version: number
}

export interface MyHrProfile {
  name: string
  rut: string | null
  positionName: string | null
  worksiteName: string | null
  managerName: string | null
  hiredOn: string | null
  personalEmail: string | null
  mobile: string | null
  phone: string | null
  address: string | null
  commune: string | null
  version: number
}

const ENDING_DAYS = 30

function requirePeopleManager(actor: HrActor) {
  if (!hrCan(actor, "rrhh:people:manage")) throw new HrError("No tienes permiso para ver las fichas de las personas.", "forbidden")
}

const fullName = (person: { firstName: string; lastName: string }) => `${person.firstName} ${person.lastName}`

function selectPeople(where: SQL | undefined) {
  return db.select({
    person: hrPeople,
    workerId: workers.id,
    firstName: workers.firstName,
    lastName: workers.lastName,
    rut: workers.rut,
    positionText: workers.position,
    positionName: workerPositions.name,
    isActive: workers.isActive,
    worksiteId: workers.worksiteId,
    worksiteName: worksites.name,
  }).from(hrPeople)
    .innerJoin(workers, eq(workers.id, hrPeople.workerId))
    .innerJoin(worksites, eq(worksites.id, workers.worksiteId))
    .leftJoin(workerPositions, eq(workerPositions.id, workers.positionId))
    .where(where)
}
type PeopleRow = Awaited<ReturnType<typeof selectPeople>>[number]

/** Nombre de cada jefatura y si puede resolver: sigue trabajando y tiene cuenta activa. Claves `worker:<id>` y `user:<id>`. */
async function loadManagers(people: HrPersonRow[]) {
  const workerIds = [...new Set(people.flatMap((person) => person.managerWorkerId ?? []))]
  const userIds = [...new Set(people.flatMap((person) => person.managerUserId ?? []))]
  const managers = new Map<string, { name: string; works: boolean; hasAccount: boolean }>()
  if (workerIds.length > 0) {
    const rows = await db.select({
      id: workers.id, firstName: workers.firstName, lastName: workers.lastName, works: workers.isActive, userId: users.id,
    }).from(workers)
      .leftJoin(users, and(eq(users.workerId, workers.id), eq(users.isActive, true)))
      .where(inArray(workers.id, workerIds))
    for (const row of rows) managers.set(`worker:${row.id}`, { name: fullName(row), works: row.works, hasAccount: !!row.userId })
  }
  if (userIds.length > 0) {
    const rows = await db.select({ id: users.id, name: users.name, isActive: users.isActive, works: workers.isActive }).from(users)
      .leftJoin(workers, eq(workers.id, users.workerId))
      .where(inArray(users.id, userIds))
    for (const row of rows) managers.set(`user:${row.id}`, { name: row.name, works: row.works ?? true, hasAccount: row.isActive })
  }
  return managers
}

const managerKey = (person: Pick<HrPersonRow, "managerWorkerId" | "managerUserId">) =>
  person.managerWorkerId ? `worker:${person.managerWorkerId}` : person.managerUserId ? `user:${person.managerUserId}` : null

async function loadAccounts(workerIds: string[]) {
  const accounts = new Map<string, { status: HrAccountStatus; email: string | null }>()
  if (workerIds.length === 0) return accounts
  const [accountRows, invitations] = await Promise.all([
    db.select({ workerId: users.workerId, email: users.email, isActive: users.isActive, hashedPassword: users.hashedPassword }).from(users)
      .where(inArray(users.workerId, workerIds)),
    db.select().from(userInvitations).where(and(
      inArray(userInvitations.workerId, workerIds), isNull(userInvitations.acceptedAt),
      isNull(userInvitations.cancelledAt), isNull(userInvitations.replacedAt),
    )),
  ])
  for (const invitation of invitations) {
    if (isInvitationUsable(invitation)) accounts.set(invitation.workerId!, { status: "invitada", email: null })
  }
  for (const { workerId, email, isActive, hashedPassword } of accountRows) {
    accounts.set(workerId!, { status: isPasswordSetupPending(hashedPassword) ? "invitada" : isActive ? "activa" : "desactivada", email })
  }
  return accounts
}

/** Los ítems, con los saldos, contratos y cuentas de donde salen para no leerlos otra vez. */
async function buildItems(actor: HrActor, rows: PeopleRow[]) {
  const workerIds = rows.map((row) => row.workerId)
  const today = todayInChile()
  const [contracts, managers, accounts, balances, domain] = await Promise.all([
    currentContracts(workerIds),
    loadManagers(rows.map((row) => row.person)),
    loadAccounts(workerIds),
    workerIds.length > 0 ? getVacationBalances(workerIds, { asOf: today }) : new Map<string, VacationBalance>(),
    companyEmailDomain(actor.userId),
  ])
  const items: HrPersonListItem[] = rows.map((row) => {
    const { person } = row
    const contract = contracts.get(row.workerId)
    const key = managerKey(person)
    const manager = key ? managers.get(key) : undefined
    const balance = balances.get(row.workerId)
    const progressive = balance?.progressive
    const gaps: HrPersonGap[] = []
    if (!person.personalEmail) gaps.push("correo")
    else if (isCompanyEmail(person.personalEmail, domain)) gaps.push("correo_empresa")
    if (!manager) gaps.push("jefatura")
    else if (!manager.works) gaps.push("jefatura_se_fue")
    else if (!manager.hasAccount) gaps.push("jefatura_sin_cuenta")
    if (!balance?.known) gaps.push("saldo")
    if (progressive && (progressive.opening > 0 || progressive.available > 0)
      && (!person.seniorityOn || progressiveDaysPerYear({ seniorityOn: person.seniorityOn, priorYears: person.priorYears, asOf: today }) === 0)) {
      gaps.push("anios_acreditados")
    }
    return {
      workerId: row.workerId,
      name: fullName(row),
      rut: row.rut,
      positionName: row.positionName ?? row.positionText,
      worksiteId: row.worksiteId,
      worksiteName: row.worksiteName,
      isActive: row.isActive,
      contractType: contract?.contractType ?? null,
      contractEndsOn: contract?.endsOn ?? null,
      managerName: manager?.name ?? null,
      vacationDays: balance?.known ? balance.total : null,
      source: person.absencesSource as HrSource,
      account: accounts.get(row.workerId)?.status ?? "sin_cuenta",
      gaps: row.isActive ? gaps : [],
    }
  })
  return { items, balances, contracts, accounts }
}

/** Van todas: la pantalla busca y pagina en el navegador. */
export async function listPeople(actor: HrActor, filters: HrPeopleFilters = {}): Promise<{ rows: HrPersonListItem[]; counts: { total: number; incomplete: number; ending: number; accumulated: number } }> {
  requirePeopleManager(actor)
  const rows = await selectPeople(and(
    eq(workers.isActive, true),
    filters.worksiteId ? eq(workers.worksiteId, filters.worksiteId) : undefined,
  )).orderBy(workers.lastName, workers.firstName)
  const built = await buildItems(actor, rows)
  let items = built.items
  if (filters.contractType) items = items.filter((item) => item.contractType === filters.contractType)

  // Los accesos («Por completar», etc.) cuentan sobre lo que dejan los filtros, no sobre sí mismos.
  const today = todayInChile()
  const until = addDaysToPlainDate(today, ENDING_DAYS)
  const isIncomplete = (item: HrPersonListItem) => item.gaps.length > 0
  const isEnding = (item: HrPersonListItem) => !!item.contractEndsOn && item.contractEndsOn >= today && item.contractEndsOn <= until
  const isAccumulated = (item: HrPersonListItem) => {
    const balance = built.balances.get(item.workerId)
    return !!balance?.known && balance.overTwoPeriods
  }
  const counts = {
    total: items.length,
    incomplete: items.filter(isIncomplete).length,
    ending: items.filter(isEnding).length,
    accumulated: items.filter(isAccumulated).length,
  }
  if (filters.incomplete) items = items.filter(isIncomplete)
  // Lo más urgente arriba: el contrato que termina antes y el saldo más alto.
  if (filters.ending) items = items.filter(isEnding).sort((a, b) => a.contractEndsOn!.localeCompare(b.contractEndsOn!))
  if (filters.accumulated) items = items.filter(isAccumulated).sort((a, b) => (b.vacationDays ?? 0) - (a.vacationDays ?? 0))

  return { rows: items, counts }
}

export async function getPerson(actor: HrActor, workerId: string): Promise<HrPersonDetail> {
  requirePeopleManager(actor)
  const [row] = await selectPeople(eq(hrPeople.workerId, workerId))
  if (!row) throw new HrError(HR_NOT_FOUND, "not_found")
  const [{ items: [item], balances, contracts, accounts }, following] = await Promise.all([
    buildItems(actor, [row]), followingAccount(db, workerId),
  ])
  const { person } = row
  return {
    ...item!,
    personalEmail: person.personalEmail,
    accountEmail: accounts.get(workerId)?.email ?? null,
    emailMovesLogin: !!following,
    mobile: person.mobile,
    phone: person.phone,
    address: person.address,
    commune: person.commune,
    birthDate: person.birthDate,
    nationality: person.nationality,
    manager: managerKey(person),
    hiredOn: contracts.get(workerId)?.hiredOn ?? null,
    seniorityOn: person.seniorityOn,
    priorYears: person.priorYears,
    balance: balances.get(workerId)!,
    version: person.version,
  }
}

const PERSON_FIELDS = [
  "personalEmail", "mobile", "phone", "address", "commune", "birthDate", "nationality", "seniorityOn", "priorYears",
] as const
const CONTACT_FIELDS = ["mobile", "phone", "address", "commune"] as const
/** Deciden quién le aprueba y cuántos días tiene: los propios los cambia otra persona. */
const DECIDING_FIELDS = ["seniorityOn", "priorYears", "manager"]
export const OWN_PERSON_MESSAGE = "Tu jefatura y tu antigüedad las cambia otra persona de Recursos Humanos."

/** Lo que el traslado dejó tapado puede quedar así, pero no corregido a medias: sería un dato que no sirve. */
function assertNotMasked(data: Partial<Record<string, unknown>>, changed: readonly string[]) {
  const masked = changed.filter((field) => { const value = data[field]; return typeof value === "string" && isMaskedContact(value) })
  if (masked.length === 0) return
  throw new z.ZodError(masked.map((field) => ({
    code: "custom" as const, path: [field], message: "Los puntos tapan el dato real: bórralo y escríbelo completo", input: undefined,
  })))
}

/** La jefatura nueva tiene que poder resolver: una persona con cuenta activa, o una cuenta sin ficha. */
async function managerColumns(tx: Tx, workerId: string, manager: string | null) {
  if (!manager) return { managerWorkerId: null, managerUserId: null }
  const separator = manager.indexOf(":")
  const kind = manager.slice(0, separator)
  const id = manager.slice(separator + 1)
  const [account] = await tx.select({ userId: users.id, workerId: users.workerId }).from(users)
    .where(and(kind === "worker" ? eq(users.workerId, id) : eq(users.id, id), activeChomeAccount)).limit(1)
  if (!account) throw new HrError("Esa jefatura no tiene una cuenta activa. Elige otra persona.", "invalid")
  if (account.workerId === workerId) throw new HrError("Una persona no puede ser su propia jefatura.", "invalid")
  if (kind === "user" && !account.workerId) return { managerWorkerId: null, managerUserId: id }
  const managerWorkerId = account.workerId!
  const [worker] = await tx.select({ id: workers.id }).from(workers)
    .where(and(eq(workers.id, managerWorkerId), eq(workers.isActive, true))).limit(1)
  if (!worker) throw new HrError("Esa persona ya no trabaja en la empresa. Elige otra jefatura.", "invalid")
  return { managerWorkerId, managerUserId: null }
}

/**
 * La cuenta cuyo correo de ingreso sigue al de la ficha (decisión 2026-12-27): activa, con contraseña y sólo de
 * trabajador. Las que abren algo más que lo propio las corrige TI.
 */
async function followingAccount(client: Pick<DB, "select">, workerId: string, { lock = false } = {}) {
  const query = client.select({ id: users.id, email: users.email, hashedPassword: users.hashedPassword }).from(users)
    .where(and(eq(users.workerId, workerId), eq(users.isActive, true), onlySelfService))
  const [account] = await (lock ? query.for("update") : query)
  return account && !isPasswordSetupPending(account.hashedPassword) ? account : null
}

/**
 * Con el correo corregido entra desde ahora, con su misma contraseña. Se cierran las sesiones y los enlaces de
 * recuperación que quedaban abiertos: el correo anterior pudo ser de otra persona.
 */
async function moveLogin(tx: Tx, { workerId, email, actorUserId }: { workerId: string; email: string; actorUserId: string }) {
  const account = await followingAccount(tx, workerId, { lock: true })
  if (!account || account.email.toLowerCase() === email) return null
  const [taken] = await tx.select({ id: users.id }).from(users).where(sql`lower(${users.email}) = ${email}`).limit(1)
  if (taken) {
    throw new z.ZodError([{
      code: "custom", path: ["personalEmail"], message: "Otra cuenta ya entra con ese correo. Usa otro o pide a TI que lo revise.", input: undefined,
    }])
  }
  const now = new Date().toISOString()
  await tx.update(users).set({ email, sessionsValidFrom: now, updatedAt: now }).where(eq(users.id, account.id))
  await tx.update(passwordResetTokens).set({ usedAt: now })
    .where(and(eq(passwordResetTokens.userId, account.id), isNull(passwordResetTokens.usedAt)))
  // El teléfono donde estaba abierta pudo ser de otra persona: tampoco le siguen llegando los avisos.
  await tx.delete(pushSubscriptions).where(eq(pushSubscriptions.userId, account.id))
  await recordAudit({
    userId: actorUserId, action: "update", entityType: "user", entityId: account.id,
    oldState: { email: account.email }, newState: { email }, reason: "Cambió su correo personal en la ficha",
  }, tx)
  return { userId: account.id, email }
}

/**
 * Si cambia la jefatura, reasigna lo pendiente en la misma transacción (`reroutePendingAbsences`) y avisa al confirmar.
 * Si cambia la antigüedad, deja los días progresivos como corresponden a la nueva.
 *
 * Devuelve el correo con que entra desde ahora, si cambió junto con el de la ficha: hay que avisarle.
 */
export async function updatePerson(actor: HrActor, input: UpdateHrPersonInput): Promise<string | null> {
  requirePeopleManager(actor)
  const data = updateHrPersonSchema.parse(input)
  const saved = await db.transaction(async (tx) => {
    const [person] = await tx.select().from(hrPeople).where(eq(hrPeople.workerId, data.workerId)).for("update")
    if (!person) throw new HrError(HR_NOT_FOUND, "not_found")
    const [worker] = await tx.select({ isActive: workers.isActive }).from(workers).where(eq(workers.id, data.workerId))
    if (!worker?.isActive) throw new HrError(HR_GONE, "conflict")

    const changed: string[] = PERSON_FIELDS.filter((field) => (person[field] ?? null) !== data[field])
    const managerChanged = managerKey(person) !== data.manager
    if (managerChanged) changed.push("manager")
    // Antes que la versión: si es el mismo envío, que llegó y perdió la respuesta, ya quedó guardado.
    if (changed.length === 0) return null
    if (person.version !== data.expectedVersion) throw new HrError(HR_VERSION_CONFLICT, "conflict")
    // Sin cambio de jefatura no se valida: la que trajo Talana puede no tener cuenta todavía.
    const manager = managerChanged ? await managerColumns(tx, data.workerId, data.manager) : null
    assertNotMasked(data, changed)
    if (changed.some((field) => DECIDING_FIELDS.includes(field))) {
      assertNotSelf(actor, data.workerId, OWN_PERSON_MESSAGE)
    }

    await tx.update(hrPeople).set({
      ...Object.fromEntries(PERSON_FIELDS.map((field) => [field, data[field]])),
      ...manager,
      version: person.version + 1,
      updatedByUserId: actor.userId,
      updatedAt: new Date().toISOString(),
    }).where(eq(hrPeople.workerId, data.workerId))
    await recordAudit({
      userId: actor.userId, action: "update", entityType: "hr_person", entityId: data.workerId,
      newState: { changedFields: changed },
    }, tx)
    const emailChanged = changed.includes("personalEmail")
    if (emailChanged && person.personalEmail) {
      await cancelInvitationsTo(tx, {
        workerId: data.workerId, email: person.personalEmail, userId: actor.userId, reason: "Cambió su correo personal",
      })
    }
    // Después de anular la invitación: si justo se estaba registrando con ella, aquí su cuenta ya se ve.
    const login = emailChanged && data.personalEmail
      ? await moveLogin(tx, { workerId: data.workerId, email: data.personalEmail, actorUserId: actor.userId })
      : null
    if (changed.includes("seniorityOn") || changed.includes("priorYears")) {
      await reconcileProgressiveDays(tx, data.workerId, { today: todayInChile(), actorUserId: actor.userId })
    }
    return { login, notify: managerChanged ? (await reroutePendingAbsences(tx, [data.workerId])).notify : null }
  })
  if (saved?.login) clearUserRbacCache(saved.login.userId)
  await saved?.notify?.()
  return saved?.login?.email ?? null
}

/** Trabajadores con cuenta y cuentas sin ficha que pueden ser jefatura. */
export async function listManagers(actor: HrActor): Promise<Array<{ value: string; label: string; hint: string | null }>> {
  requirePeopleManager(actor)
  const rows = await db.select({
    userId: users.id, userName: users.name, linkedWorkerId: users.workerId,
    firstName: workers.firstName, lastName: workers.lastName, workerActive: workers.isActive,
    positionText: workers.position, worksiteName: worksites.name,
  }).from(users)
    .leftJoin(workers, eq(workers.id, users.workerId))
    .leftJoin(worksites, eq(worksites.id, workers.worksiteId))
    .where(activeChomeAccount)
  return rows.flatMap((row) => {
    if (!row.linkedWorkerId) return [{ value: `user:${row.userId}`, label: row.userName, hint: "Cuenta sin ficha" }]
    if (!row.workerActive) return []
    return [{
      value: `worker:${row.linkedWorkerId}`,
      label: fullName({ firstName: row.firstName!, lastName: row.lastName! }),
      hint: [row.positionText, row.worksiteName].filter(Boolean).join(" · ") || null,
    }]
  }).sort((a, b) => a.label.localeCompare(b.label, "es"))
}

/** La ficha de quien pregunta, nunca la de un id que venga de afuera. */
async function ownRow(actor: HrActor): Promise<PeopleRow> {
  if (!hrCan(actor, "rrhh:self:use")) throw new HrError("No tienes permiso para ver tus datos.", "forbidden")
  const [row] = actor.workerId ? await selectPeople(and(eq(hrPeople.workerId, actor.workerId), eq(workers.isActive, true))) : []
  if (!row) throw new HrError("Tu cuenta todavía no tiene una ficha. Pídela a Recursos Humanos.", "not_found")
  return row
}

export async function getMyProfile(actor: HrActor): Promise<MyHrProfile> {
  const row = await ownRow(actor)
  const { person } = row
  const [managers, contracts] = await Promise.all([loadManagers([person]), currentContracts([row.workerId])])
  const key = managerKey(person)
  return {
    name: fullName(row),
    rut: row.rut,
    positionName: row.positionName ?? row.positionText,
    worksiteName: row.worksiteName,
    managerName: (key && managers.get(key)?.name) || null,
    hiredOn: contracts.get(row.workerId)?.hiredOn ?? null,
    personalEmail: person.personalEmail,
    mobile: person.mobile,
    phone: person.phone,
    address: person.address,
    commune: person.commune,
    version: person.version,
  }
}

/** Devuelve la versión con que quedó la ficha, para el guardado siguiente. */
export async function updateMyContact(actor: HrActor, input: UpdateMyContactInput): Promise<number> {
  const { workerId } = await ownRow(actor)
  const data = updateMyContactSchema.parse(input)
  return db.transaction(async (tx) => {
    const [person] = await tx.select().from(hrPeople).where(eq(hrPeople.workerId, workerId)).for("update")
    if (!person) throw new HrError(HR_NOT_FOUND, "not_found")
    const changed = CONTACT_FIELDS.filter((field) => (person[field] ?? null) !== data[field])
    // Como en `updatePerson`: reenviar lo que ya se guardó no es un choque.
    if (changed.length === 0) return person.version
    if (person.version !== data.expectedVersion) throw new HrError(HR_VERSION_CONFLICT, "conflict")
    assertNotMasked(data, changed)
    const version = person.version + 1
    await tx.update(hrPeople).set({
      mobile: data.mobile, phone: data.phone, address: data.address, commune: data.commune,
      version, updatedByUserId: actor.userId, updatedAt: new Date().toISOString(),
    }).where(eq(hrPeople.workerId, workerId))
    await recordAudit({
      userId: actor.userId, action: "update", entityType: "hr_person", entityId: workerId,
      newState: { changedFields: changed },
    }, tx)
    return version
  })
}
