/** Quién resuelve cada ausencia (`docs/rrhh/contrato.md`, § 3). La regla pura está en `lib/hr/routing.ts`. */
import { and, asc, eq, gte, inArray, lte, sql } from "drizzle-orm"
import { db, type Tx } from "@/db"
import { hrAbsences, hrPeople, notifications, users, workers } from "@/db/schema"
import { recordAudit } from "@/lib/audit"
import { isReservedAbsence } from "@/lib/hr/catalog"
import { spanOf } from "@/lib/hr/days"
import { absenceLength, absencePeriod } from "@/lib/hr/format"
import { routeApproval } from "@/lib/hr/routing"
import type { AbsenceType, ApproverLevel, HrActor, LegalKind, VacationBucket } from "@/lib/hr/types"
import { notifyManyUser } from "@/lib/services/notification-create"
import { roundDays } from "@/lib/hr/balance"
import { addDaysToPlainDate, todayInChile } from "@/lib/utils"
import { accountIdsOf, accountStillWorks, getHrRecipientIds, getWorksiteAbsenceApproverIds, mayBeSelf, type HrClient } from "./actor"
import { getVacationBalance } from "./balances"
import { eachPerson, inSeries } from "./each-person"

export interface ResolvedApprover { level: ApproverLevel; userId: string | null; name: string }

const FAENA_NAME = "Administración de contrato"
const RRHH_NAME = "Recursos Humanos"
const GONE_REASON = "La persona ya no trabaja en la empresa."

type ManagerRef = { managerWorkerId: string | null; managerUserId: string | null }

/** Cuenta activa de la jefatura directa, sea ella una ficha o una cuenta sin ficha. Nula si ya no trabaja. */
export async function managerAccount(client: HrClient, ref: ManagerRef): Promise<{ userId: string; name: string } | null> {
  const match = ref.managerUserId ? eq(users.id, ref.managerUserId)
    : ref.managerWorkerId ? eq(users.workerId, ref.managerWorkerId) : null
  if (!match) return null
  const [row] = await client.select({ userId: users.id, name: users.name }).from(users)
    .where(and(match, eq(users.isActive, true), accountStillWorks)).orderBy(users.id).limit(1)
  return row ?? null
}

/** De esas cuentas, las de quienes hoy están afuera el día completo: con medio día o unas horas la persona igual está. */
async function awayToday(client: HrClient, userIds: readonly string[]): Promise<ReadonlySet<string>> {
  if (userIds.length === 0) return new Set()
  const today = todayInChile()
  const rows = await client.selectDistinct({ userId: users.id }).from(users)
    .innerJoin(hrAbsences, eq(hrAbsences.workerId, users.workerId))
    .where(and(
      inArray(users.id, [...userIds]), eq(hrAbsences.status, "aprobada"), eq(hrAbsences.unit, "dias"),
      lte(hrAbsences.startsOn, today), gte(hrAbsences.endsOn, today),
    ))
  return new Set(rows.map((row) => row.userId))
}

export async function resolveApprover(
  client: HrClient, input: { workerId: string; legalKind: LegalKind | null; balanceAfter: number | null; balanceMissing?: boolean; requesterUserIds: string[] },
): Promise<ResolvedApprover> {
  const [person] = await client.select({
    worksiteId: workers.worksiteId, managerWorkerId: hrPeople.managerWorkerId, managerUserId: hrPeople.managerUserId,
  }).from(workers).leftJoin(hrPeople, eq(hrPeople.workerId, workers.id)).where(eq(workers.id, input.workerId))
  const manager = person ? await managerAccount(client, person) : null
  const worksiteApproverIds = person ? await getWorksiteAbsenceApproverIds(person.worksiteId, client) : []
  const away = await awayToday(client, manager ? [manager.userId, ...worksiteApproverIds] : worksiteApproverIds)
  const route = routeApproval({
    legalKind: input.legalKind,
    balanceAfter: input.balanceAfter,
    balanceMissing: input.balanceMissing,
    managerUserId: manager?.userId ?? null,
    worksiteApproverIds,
    unavailableUserIds: [...input.requesterUserIds, ...await accountIdsOf(client, input.workerId), ...away],
  })
  if (route.level === "jefatura") return { ...route, name: manager!.name }
  if (route.level === "rrhh") return { ...route, name: RRHH_NAME }
  if (!route.userId) return { ...route, name: FAENA_NAME }
  const [row] = await client.select({ name: users.name }).from(users).where(eq(users.id, route.userId))
  return { ...route, name: row?.name ?? FAENA_NAME }
}

/** Recursos Humanos, sin quien pidió. Si hoy no hay nadie de RR. HH., se suma quien sigue en la línea. */
async function hrRecipientIds(requesterUserIds: string[]): Promise<string[]> {
  const holders = await getHrRecipientIds("rrhh:absences:manage", { exclude: requesterUserIds })
  if ((await awayToday(db, holders)).size < holders.length) return holders
  return [...holders, ...await getHrRecipientIds("rrhh:absences:manage", { exclude: [...requesterUserIds, ...holders] })]
}

/** Cómo se nombra en un aviso. De una ausencia reservada nunca se dice qué es, a nadie. */
export function absenceNoun(absence: { type: string; legalKind: string | null }): "vacaciones" | "un permiso" | "una ausencia" {
  if (isReservedAbsence({ type: absence.type as AbsenceType, legalKind: absence.legalKind as LegalKind | null })) return "una ausencia"
  return absence.type === "vacaciones" ? "vacaciones" : "un permiso"
}

/** «04-01-2027 al 08-01-2027, 5 días hábiles». Sin el tipo: una licencia se contaría en días corridos y se notaría. */
export function absenceWhen(absence: {
  startsOn: string; endsOn: string; unit: string; halfDayPart: string | null; startTime: string | null; endTime: string | null
  businessDays: number; calendarDays: number
}): string {
  const span = spanOf(absence)
  const { businessDays, calendarDays } = absence
  return span.unit === "dias" ? `${absencePeriod(span)}, ${absenceLength({ unit: span.unit, businessDays, calendarDays })}` : absencePeriod(span)
}

/** Una solicitud sin resolver: qué dice su aviso y a quién le toca. Nula si ya se resolvió. */
async function loadRequest(absenceId: string) {
  const [row] = await db.select({
    absence: hrAbsences, worksiteId: workers.worksiteId, firstName: workers.firstName, lastName: workers.lastName,
  }).from(hrAbsences).innerJoin(workers, eq(workers.id, hrAbsences.workerId))
    .where(and(eq(hrAbsences.id, absenceId), eq(hrAbsences.status, "solicitada")))
  if (!row) return null
  const { absence } = row
  const requesterIds = await accountIdsOf(db, absence.workerId)
  const holderIds = absence.approverLevel === "rrhh" ? await hrRecipientIds(requesterIds)
    : absence.approverUserId ? [absence.approverUserId] : await getWorksiteAbsenceApproverIds(row.worksiteId)
  return {
    version: absence.version,
    byManager: absence.approverLevel === "jefatura",
    requesterIds,
    holderIds: holderIds.filter((id) => !requesterIds.includes(id)),
    title: `${row.firstName} ${row.lastName} pide ${absenceNoun(absence)}`,
    body: absenceWhen(absence),
  }
}

type RequestNotice = { title: string; body: string; dedupeKey: string }

const notifyRequest = (userIds: string[], absenceId: string, byManager: boolean, { title, body, dedupeKey }: RequestNotice) =>
  notifyManyUser(userIds, {
    type: "hr_absence_requested", title, body, dedupeKey, entityType: "hr_absence", entityId: absenceId,
    entityHref: byManager ? `/mi/equipo/${absenceId}` : `/rrhh/ausencias/${absenceId}`,
    // Suena sólo a la jefatura directa, que resuelve desde `/mi`. Quien administra la faena y RR. HH. trabajan en el escritorio.
    ...(byManager ? { push: "hr_pending" as const } : {}),
  })

/** Aviso a quien le toca resolver. Va después de confirmar la transacción; quien ya lo recibió no lo recibe otra vez. */
export async function notifyAbsenceRequested(absenceId: string): Promise<void> {
  const request = await loadRequest(absenceId)
  if (!request) return
  await notifyRequest(request.holderIds, absenceId, request.byManager, {
    title: request.title, body: request.body, dedupeKey: `hr-absence-requested:${absenceId}:${request.version}`,
  })
}

/** Días antes de que parta en que se insiste con una solicitud sin respuesta. */
const REMINDER_DAYS = 3

/** Insiste, una sola vez, con lo que está por partir y nadie ha resuelto: a quien lo tiene y a Recursos Humanos. */
export async function remindUnresolvedAbsences(today: string): Promise<{ unresolved: number }> {
  const pending = await db.select({ id: hrAbsences.id, requestedAt: hrAbsences.requestedAt }).from(hrAbsences)
    .innerJoin(hrPeople, and(eq(hrPeople.workerId, hrAbsences.workerId), eq(hrPeople.absencesSource, "chome")))
    .where(and(eq(hrAbsences.status, "solicitada"), lte(hrAbsences.startsOn, addDaysToPlainDate(today, REMINDER_DAYS))))
  // El día en que se pidió ya llegó el primer aviso.
  const late = pending.filter(({ requestedAt }) => !requestedAt || todayInChile(requestedAt) < today)
  if (late.length === 0) return { unresolved: 0 }
  const keyOf = (id: string) => `hr-absence-reminder:${id}`
  const sent = new Set((await db.selectDistinct({ key: notifications.dedupeKey }).from(notifications)
    .where(inArray(notifications.dedupeKey, late.map(({ id }) => keyOf(id))))).map(({ key }) => key))
  for (const { id } of late) {
    const request = sent.has(keyOf(id)) ? null : await loadRequest(id)
    if (!request) continue
    const reminder = { title: `Sin respuesta: ${request.title}`, body: request.body, dedupeKey: keyOf(id) }
    const others = (await hrRecipientIds(request.requesterIds)).filter((userId) => !request.holderIds.includes(userId))
    await notifyRequest(request.holderIds, id, request.byManager, reminder)
    await notifyRequest(others, id, false, reminder)
  }
  return { unresolved: late.length }
}

export interface RerouteResult {
  /** Cuántas cambiaron de manos o se anularon porque la persona ya no trabaja. */
  moved: number
  /** De cuántas personas no se pudo revisar lo pendiente. Las demás quedaron hechas. */
  failed: number
  /** Avisa a quien las recibe. Se llama DESPUÉS de confirmar la transacción: dentro, un rollback no deshace el aviso. */
  notify: () => Promise<void>
}

/** ¿Quien tiene hoy la solicitud ya no puede resolverla? */
async function holderLost(
  tx: Tx, absence: typeof hrAbsences.$inferSelect, person: ManagerRef, worksiteId: string,
): Promise<boolean> {
  if (absence.approverLevel === "rrhh") return false
  const shared = absence.approverLevel === "faena"
  const manager = shared ? null : await managerAccount(tx, person)
  const holders = shared ? await getWorksiteAbsenceApproverIds(worksiteId, tx) : manager ? [manager.userId] : []
  const unavailable = new Set([...await awayToday(tx, holders), ...await accountIdsOf(tx, absence.workerId)])
  const able = holders.filter((id) => !unavailable.has(id))
  return shared && !absence.approverUserId ? able.length === 0 : !able.includes(absence.approverUserId ?? "")
}

/** Saldo con que quedaría una pendiente, descontando las que esa persona pidió antes y siguen sin resolver. */
async function pendingBalanceAfter(tx: Tx, absence: typeof hrAbsences.$inferSelect) {
  if (absence.type !== "vacaciones") return { balanceAfter: null, balanceMissing: false }
  const bucket = absence.vacationBucket as VacationBucket
  const balance = await getVacationBalance(absence.workerId, { asOf: absence.startsOn, client: tx })
  if (!balance.known) return { balanceAfter: null, balanceMissing: true }
  const [earlier] = await tx.select({ days: sql<string>`coalesce(sum(${hrAbsences.businessDays}), 0)` }).from(hrAbsences).where(and(
    eq(hrAbsences.workerId, absence.workerId), eq(hrAbsences.status, "solicitada"), eq(hrAbsences.vacationBucket, bucket),
    sql`(${hrAbsences.requestedAt}, ${hrAbsences.id}) < (SELECT requested_at, id FROM ${hrAbsences} WHERE id = ${absence.id})`,
  ))
  const available = bucket === "progresivo" ? balance.progressive.available : balance.normal.available
  return { balanceAfter: roundDays(available - Number(earlier?.days ?? 0) - absence.businessDays), balanceMissing: false }
}

/** Lo pendiente de una persona. `daily`: sólo cambia de manos lo que quien lo tiene ya no puede resolver. */
async function reroutePerson(tx: Tx, workerId: string, daily: boolean): Promise<{ moved: number; pending: string[] }> {
  const result = { moved: 0, pending: [] as string[] }
  const [person] = await tx.select().from(hrPeople).where(eq(hrPeople.workerId, workerId)).for("update")
  const [worker] = await tx.select({ isActive: workers.isActive, worksiteId: workers.worksiteId }).from(workers).where(eq(workers.id, workerId))
  if (!person || !worker) return result
  const pending = await tx.select().from(hrAbsences)
    .where(and(eq(hrAbsences.workerId, workerId), eq(hrAbsences.status, "solicitada")))
    .orderBy(asc(hrAbsences.requestedAt), asc(hrAbsences.id))
  for (const absence of pending) {
    const now = new Date().toISOString()
    const audit = { userId: null, entityType: "hr_absence", entityId: absence.id, worksiteId: worker.worksiteId }
    if (!worker.isActive) {
      await tx.update(hrAbsences).set({
        status: "anulada", cancelledAt: now, cancelReason: GONE_REASON, version: absence.version + 1, updatedAt: now,
      }).where(eq(hrAbsences.id, absence.id))
      await recordAudit({
        ...audit, action: "cancel", newState: { status: "anulada", startsOn: absence.startsOn, endsOn: absence.endsOn },
      }, tx)
      result.moved++
      continue
    }
    if (person.absencesSource !== "chome") continue
    result.pending.push(absence.id)
    if (daily && !await holderLost(tx, absence, person, worker.worksiteId)) continue
    const next = await resolveApprover(tx, {
      workerId, legalKind: absence.legalKind as LegalKind | null, requesterUserIds: [], ...await pendingBalanceAfter(tx, absence),
    })
    if (next.level === absence.approverLevel && next.userId === absence.approverUserId) continue
    await tx.update(hrAbsences).set({
      approverLevel: next.level, approverUserId: next.userId, version: absence.version + 1, updatedAt: now,
    }).where(eq(hrAbsences.id, absence.id))
    await recordAudit({
      ...audit, action: "update", oldState: { approverLevel: absence.approverLevel }, newState: { approverLevel: next.level },
    }, tx)
    result.moved++
  }
  return result
}

/**
 * Recalcula a quién le toca lo pendiente. Con `workerIds` (cambió una jefatura, dentro de esa transacción), lo de esas
 * personas; sin ellos (cada mañana), sólo lo que quien lo tiene ya no puede resolver. Todo lo que sigue pendiente se
 * vuelve a avisar: sólo le llega a quien lo recibe ahora, a quien se sumó al grupo y a quien no le llegó la primera vez.
 */
export async function reroutePendingAbsences(client: HrClient, workerIds?: string[]): Promise<RerouteResult> {
  const people = workerIds?.length === 0 ? [] : await client.selectDistinct({ workerId: hrAbsences.workerId }).from(hrAbsences)
    .where(and(eq(hrAbsences.status, "solicitada"), workerIds ? inArray(hrAbsences.workerId, workerIds) : undefined))
  const run = (workerId: string) => client.transaction((tx) => reroutePerson(tx, workerId, !workerIds))
  const ids = people.map((person) => person.workerId)
  // Con `workerIds` es parte de la transacción de quien llamó: si algo falla, se deshace entera.
  const { done, failed } = workerIds ? { done: await inSeries(ids, run), failed: 0 } : await eachPerson("reasignar", ids, run)
  return {
    moved: done.reduce((sum, person) => sum + person.moved, 0),
    failed,
    notify: async () => { for (const id of done.flatMap((person) => person.pending)) await notifyAbsenceRequested(id) },
  }
}

/** Es la jefatura directa de esa persona según su ficha. */
export async function isDirectManager(actor: HrActor, workerId: string, client: HrClient = db): Promise<boolean> {
  if (mayBeSelf(actor, workerId)) return false
  const [person] = await client.select({ managerWorkerId: hrPeople.managerWorkerId, managerUserId: hrPeople.managerUserId })
    .from(hrPeople).where(eq(hrPeople.workerId, workerId))
  return !!person && managesPerson(actor, person)
}

/** La única definición de «es su jefatura directa» sobre una fila ya leída. Quien ya no trabaja no lo es de nadie. */
export function managesPerson(actor: HrActor, person: ManagerRef): boolean {
  if (actor.retired) return false
  return person.managerUserId === actor.userId || (actor.workerId !== null && person.managerWorkerId === actor.workerId)
}
