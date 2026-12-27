/** Quién resuelve cada ausencia (`docs/rrhh/contrato.md`, § 3). La regla pura está en `lib/hr/routing.ts`. */
import { and, asc, eq, inArray, sql } from "drizzle-orm"
import { db, type Tx } from "@/db"
import { hrAbsences, hrPeople, users, workers } from "@/db/schema"
import { recordAudit } from "@/lib/audit"
import { isReservedAbsence } from "@/lib/hr/catalog"
import { absenceLength, absencePeriod } from "@/lib/hr/format"
import { routeApproval } from "@/lib/hr/routing"
import type { AbsenceType, AbsenceUnit, ApproverLevel, HalfDayPart, HrActor, LegalKind, VacationBucket } from "@/lib/hr/types"
import { notifyManyUser } from "@/lib/services/notification-create"
import { roundDays } from "@/lib/hr/balance"
import { todayInChile } from "@/lib/utils"
import { accountIdsOf, accountStillWorks, getHrRecipientIds, getWorksiteAbsenceApproverIds, mayBeSelf, type HrClient } from "./actor"
import { getVacationBalance } from "./balances"

export interface ResolvedApprover { level: ApproverLevel; userId: string | null; name: string }

const FAENA_NAME = "Administración de contrato"
const RRHH_NAME = "Recursos Humanos"
const GONE_REASON = "La persona ya no trabaja en la empresa."

type ManagerRef = { managerWorkerId: string | null; managerUserId: string | null }

/** Cuenta activa de la jefatura directa, sea ella una ficha o una cuenta sin ficha. Nula si ya no trabaja. */
export async function managerAccount(client: HrClient, ref: ManagerRef) {
  const match = ref.managerUserId ? eq(users.id, ref.managerUserId)
    : ref.managerWorkerId ? eq(users.workerId, ref.managerWorkerId) : null
  if (!match) return null
  const [row] = await client.select({ userId: users.id, name: users.name, workerId: users.workerId }).from(users)
    .where(and(match, eq(users.isActive, true), accountStillWorks)).orderBy(users.id).limit(1)
  return row ? { userId: row.userId, name: row.name, workerId: ref.managerWorkerId ?? row.workerId } : null
}

/** Afuera el día completo: con medio día o unas horas la persona igual está. */
async function absentToday(client: HrClient, workerId: string | null): Promise<boolean> {
  if (!workerId) return false
  const today = todayInChile()
  const [row] = await client.select({ id: hrAbsences.id }).from(hrAbsences).where(and(
    eq(hrAbsences.workerId, workerId), eq(hrAbsences.status, "aprobada"), eq(hrAbsences.unit, "dias"),
    sql`${hrAbsences.startsOn} <= ${today} AND ${hrAbsences.endsOn} >= ${today}`,
  )).limit(1)
  return !!row
}

export async function resolveApprover(
  client: HrClient, input: { workerId: string; legalKind: LegalKind | null; balanceAfter: number | null; balanceMissing?: boolean; requesterUserIds: string[] },
): Promise<ResolvedApprover> {
  const [person] = await client.select({
    worksiteId: workers.worksiteId, managerWorkerId: hrPeople.managerWorkerId, managerUserId: hrPeople.managerUserId,
  }).from(workers).leftJoin(hrPeople, eq(hrPeople.workerId, workers.id)).where(eq(workers.id, input.workerId))
  const manager = person ? await managerAccount(client, person) : null
  const route = routeApproval({
    legalKind: input.legalKind,
    balanceAfter: input.balanceAfter,
    balanceMissing: input.balanceMissing,
    requesterUserIds: [...input.requesterUserIds, ...await accountIdsOf(client, input.workerId)],
    manager: manager ? { userId: manager.userId, absentToday: await absentToday(client, manager.workerId) } : null,
    worksiteApproverIds: person ? await getWorksiteAbsenceApproverIds(person.worksiteId, client) : [],
  })
  if (route.level === "jefatura") return { ...route, name: manager!.name }
  if (route.level === "rrhh") return { ...route, name: RRHH_NAME }
  if (!route.userId) return { ...route, name: FAENA_NAME }
  const [row] = await client.select({ name: users.name }).from(users).where(eq(users.id, route.userId))
  return { ...route, name: row?.name ?? FAENA_NAME }
}

/** Cuentas que deben recibir el aviso de una ausencia por resolver, sin quien la pidió. */
export async function approverRecipientIds(approver: ResolvedApprover, worksiteId: string, requesterUserIds: string[]): Promise<string[]> {
  if (approver.level === "rrhh") return getHrRecipientIds("rrhh:absences:manage", { exclude: requesterUserIds })
  const ids = approver.userId ? [approver.userId] : await getWorksiteAbsenceApproverIds(worksiteId)
  return ids.filter((id) => !requesterUserIds.includes(id))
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
  const { startsOn, endsOn, startTime, endTime, businessDays, calendarDays } = absence
  const unit = absence.unit as AbsenceUnit
  const period = absencePeriod({ startsOn, endsOn, startTime, endTime, unit, halfDayPart: absence.halfDayPart as HalfDayPart | null })
  return unit === "dias" ? `${period}, ${absenceLength({ unit, businessDays, calendarDays })}` : period
}

/** Aviso a quien le toca resolver. Va después de confirmar la transacción. */
export async function notifyAbsenceRequested(absenceId: string): Promise<void> {
  const [row] = await db.select({
    absence: hrAbsences, worksiteId: workers.worksiteId, firstName: workers.firstName, lastName: workers.lastName,
  }).from(hrAbsences).innerJoin(workers, eq(workers.id, hrAbsences.workerId)).where(eq(hrAbsences.id, absenceId))
  if (!row || row.absence.status !== "solicitada") return
  const { absence } = row
  const level = absence.approverLevel as ApproverLevel
  const recipients = await approverRecipientIds(
    { level, userId: absence.approverUserId, name: "" }, row.worksiteId, await accountIdsOf(db, absence.workerId),
  )
  await notifyManyUser(recipients, {
    type: "hr_absence_requested",
    title: `${row.firstName} ${row.lastName} pide ${absenceNoun(absence)}`,
    body: absenceWhen(absence),
    entityType: "hr_absence",
    entityId: absence.id,
    entityHref: level === "jefatura" ? `/mi/equipo/${absence.id}` : `/rrhh/ausencias/${absence.id}`,
    dedupeKey: `hr-absence-requested:${absence.id}:${absence.version}`,
  })
}

export interface RerouteResult {
  /** Cuántas cambiaron de manos o se anularon porque la persona ya no trabaja. */
  moved: number
  /** Avisa a quien las recibe. Se llama DESPUÉS de confirmar la transacción: dentro, un rollback no deshace el aviso. */
  notify: () => Promise<void>
}

/** ¿Quien tiene hoy la solicitud ya no puede resolverla? */
async function holderLost(
  tx: Tx, absence: typeof hrAbsences.$inferSelect, person: ManagerRef, worksiteId: string,
): Promise<boolean> {
  if (absence.approverLevel === "rrhh") return false
  if (absence.approverLevel === "jefatura") {
    const manager = await managerAccount(tx, person)
    return !manager || manager.userId !== absence.approverUserId || await absentToday(tx, manager.workerId)
  }
  const approvers = await getWorksiteAbsenceApproverIds(worksiteId, tx)
  if (!absence.approverUserId) return approvers.length === 0
  if (!approvers.includes(absence.approverUserId)) return true
  const [holder] = await tx.select({ workerId: users.workerId }).from(users).where(eq(users.id, absence.approverUserId))
  return absentToday(tx, holder?.workerId ?? null)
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

/**
 * Recalcula a quién le toca lo pendiente. Con `workerIds` (cambió una jefatura, dentro de esa transacción), lo de esas
 * personas; sin ellos (cada mañana), sólo lo que quien lo tiene ya no puede resolver. Lo que no se mueve y es de un
 * grupo se vuelve a avisar: quien ya recibió ese aviso no lo recibe otra vez, y quien se sumó a la faena sí.
 */
export async function reroutePendingAbsences(client: HrClient, workerIds?: string[]): Promise<RerouteResult> {
  const moved: string[] = []
  const shared: string[] = []
  let count = 0
  const pendingPeople = workerIds?.length === 0 ? [] : await client.selectDistinct({ workerId: hrAbsences.workerId }).from(hrAbsences)
    .where(and(eq(hrAbsences.status, "solicitada"), workerIds ? inArray(hrAbsences.workerId, workerIds) : undefined))

  for (const { workerId } of pendingPeople) {
    await client.transaction(async (tx) => {
      const [person] = await tx.select().from(hrPeople).where(eq(hrPeople.workerId, workerId)).for("update")
      const [worker] = await tx.select({ isActive: workers.isActive, worksiteId: workers.worksiteId }).from(workers).where(eq(workers.id, workerId))
      if (!person || !worker) return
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
          count++
          continue
        }
        if (person.absencesSource !== "chome") continue
        if (!workerIds && !await holderLost(tx, absence, person, worker.worksiteId)) {
          if (!absence.approverUserId) shared.push(absence.id)
          continue
        }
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
        moved.push(absence.id)
        count++
      }
    })
  }

  return { moved: count, notify: async () => { for (const id of [...moved, ...shared]) await notifyAbsenceRequested(id) } }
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
