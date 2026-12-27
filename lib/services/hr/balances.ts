/** Saldos de vacaciones. El cálculo puro está en `lib/hr/balance.ts`; reglas en `docs/rrhh/contrato.md`, § 4. */
import { and, desc, eq, gt, inArray, sql } from "drizzle-orm"
import { db } from "@/db"
import { hrAbsences, hrPeople, hrVacationEntries, users, workers } from "@/db/schema"
import { recordAudit } from "@/lib/audit"
import { computeVacationBalance, progressiveDaysPerYear } from "@/lib/hr/balance"
import { adjustVacationSchema, type AdjustVacationInput } from "@/lib/hr/schemas"
import type { HrActor, VacationBalance, VacationBucket } from "@/lib/hr/types"
import { nanoid } from "@/lib/id"
import { todayInChile } from "@/lib/utils"
import { HR_NOT_FOUND, HrError, hrCan, type HrClient } from "./actor"

const TALANA_MESSAGE = "Las ausencias de esta persona todavía se registran en Talana."

export interface BalanceOptions { asOf?: string; client?: HrClient }

export interface VacationEntryView {
  id: string
  kind: "apertura" | "ajuste" | "progresivo_anual"
  bucket: VacationBucket
  days: number
  effectiveOn: string
  reason: string | null
  createdByName: string | null
  createdAt: string
}

/** Sin control de acceso: lo llaman servicios que ya lo hicieron. */
export async function getVacationBalance(workerId: string, options?: BalanceOptions): Promise<VacationBalance> {
  return (await getVacationBalances([workerId], options)).get(workerId)!
}

export async function getVacationBalances(workerIds: string[], options: BalanceOptions = {}): Promise<Map<string, VacationBalance>> {
  const balances = new Map<string, VacationBalance>()
  if (workerIds.length === 0) return balances
  const client = options.client ?? db
  const asOf = options.asOf ?? todayInChile()
  // En serie: con una transacción como cliente hay una sola conexión.
  const people = await client.select({
    workerId: hrPeople.workerId, source: hrPeople.absencesSource, seniorityOn: hrPeople.seniorityOn,
  }).from(hrPeople).where(inArray(hrPeople.workerId, workerIds))
  const entries = await client.select().from(hrVacationEntries).where(inArray(hrVacationEntries.workerId, workerIds))
  const absences = await client.select({
    workerId: hrAbsences.workerId, bucket: hrAbsences.vacationBucket, status: hrAbsences.status,
    businessDays: hrAbsences.businessDays, inOpening: hrAbsences.inOpening,
  }).from(hrAbsences).where(and(
    inArray(hrAbsences.workerId, workerIds), eq(hrAbsences.type, "vacaciones"), inArray(hrAbsences.status, ["aprobada", "solicitada"]),
  ))
  const personById = new Map(people.map((person) => [person.workerId, person]))
  for (const workerId of workerIds) {
    balances.set(workerId, computeVacationBalance({
      workerId,
      asOf,
      source: personById.get(workerId)?.source === "chome" ? "chome" : "talana",
      seniorityOn: personById.get(workerId)?.seniorityOn ?? null,
      entries: entries.filter((entry) => entry.workerId === workerId)
        .map((entry) => ({ ...entry, bucket: entry.bucket as VacationBucket, kind: entry.kind as VacationEntryView["kind"] })),
      absences: absences.filter((absence) => absence.workerId === workerId)
        .map((absence) => ({ ...absence, bucket: absence.bucket as VacationBucket })),
    }))
  }
  return balances
}

export async function listVacationEntries(actor: HrActor, workerId: string): Promise<VacationEntryView[]> {
  const allowed = workerId === actor.workerId || hrCan(actor, "rrhh:absences:manage") || hrCan(actor, "rrhh:people:manage")
  if (!allowed) throw new HrError(HR_NOT_FOUND, "not_found")
  const rows = await db.select({ entry: hrVacationEntries, createdByName: users.name }).from(hrVacationEntries)
    .leftJoin(users, eq(users.id, hrVacationEntries.createdByUserId))
    .where(eq(hrVacationEntries.workerId, workerId))
    .orderBy(desc(hrVacationEntries.effectiveOn), desc(hrVacationEntries.createdAt))
  return rows.map(({ entry, createdByName }) => ({
    id: entry.id,
    kind: entry.kind as VacationEntryView["kind"],
    bucket: entry.bucket as VacationBucket,
    days: entry.days,
    effectiveOn: entry.effectiveOn,
    reason: entry.reason,
    createdByName,
    createdAt: entry.createdAt,
  }))
}

export async function adjustVacationBalance(actor: HrActor, input: AdjustVacationInput): Promise<VacationBalance> {
  if (!hrCan(actor, "rrhh:absences:manage")) throw new HrError("Sólo Recursos Humanos ajusta saldos de vacaciones.", "forbidden")
  const parsed = adjustVacationSchema.safeParse(input)
  if (!parsed.success) throw new HrError(parsed.error.issues[0]!.message)
  const data = parsed.data
  if (data.workerId === actor.workerId) {
    throw new HrError("No puedes ajustar tu propio saldo: pídele a otra persona de Recursos Humanos.", "forbidden")
  }
  await db.transaction(async (tx) => {
    const [person] = await tx.select({ source: hrPeople.absencesSource }).from(hrPeople)
      .where(eq(hrPeople.workerId, data.workerId)).for("update")
    if (!person) throw new HrError(HR_NOT_FOUND, "not_found")
    if (person.source !== "chome") throw new HrError(TALANA_MESSAGE, "conflict")
    const [worker] = await tx.select({ worksiteId: workers.worksiteId }).from(workers).where(eq(workers.id, data.workerId))
    const id = `hrvac-${nanoid()}`
    await tx.insert(hrVacationEntries).values({
      id, workerId: data.workerId, bucket: data.bucket, kind: "ajuste", days: data.days,
      effectiveOn: data.effectiveOn, reason: data.reason, createdByUserId: actor.userId,
    })
    await recordAudit({
      userId: actor.userId, action: "create", entityType: "hr_vacation_entry", entityId: id, worksiteId: worker?.worksiteId,
      newState: { workerId: data.workerId, bucket: data.bucket, days: data.days, effectiveOn: data.effectiveOn }, reason: data.reason,
    }, tx)
  })
  return getVacationBalance(data.workerId)
}

/** Aniversario en un año dado. Quien entró un 29 de febrero cumple el 1 de marzo en los años comunes, igual que `completedYears`. */
function anniversaryIn(year: number, since: string): string {
  const monthDay = since.slice(5)
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0
  return `${year}-${monthDay === "02-29" && !leap ? "03-01" : monthDay}`
}

/** Días progresivos de quienes cumplen años de trabajo hoy (o desde la última corrida). Repetirla no duplica. */
export async function grantProgressiveDays(today: string): Promise<{ granted: number }> {
  const people = await db.select({
    workerId: hrPeople.workerId, worksiteId: workers.worksiteId, seniorityOn: hrPeople.seniorityOn,
    priorYears: hrPeople.priorYears, openingOn: hrVacationEntries.effectiveOn,
  }).from(hrPeople)
    .innerJoin(workers, and(eq(workers.id, hrPeople.workerId), eq(workers.isActive, true)))
    .innerJoin(hrVacationEntries, and(
      eq(hrVacationEntries.workerId, hrPeople.workerId), eq(hrVacationEntries.kind, "apertura"), eq(hrVacationEntries.bucket, "normal"),
    ))
    .where(and(eq(hrPeople.absencesSource, "chome"), gt(sql`${today}`, hrVacationEntries.effectiveOn)))

  let granted = 0
  for (const person of people) {
    const since = person.seniorityOn
    if (!since) continue
    const due: { effectiveOn: string; days: number }[] = []
    for (let year = Number(person.openingOn.slice(0, 4)); year <= Number(today.slice(0, 4)); year++) {
      const effectiveOn = anniversaryIn(year, since)
      if (effectiveOn <= person.openingOn || effectiveOn > today || effectiveOn <= since) continue
      const days = progressiveDaysPerYear({ seniorityOn: since, priorYears: person.priorYears, asOf: effectiveOn })
      if (days > 0) due.push({ effectiveOn, days })
    }
    if (due.length === 0) continue
    granted += await db.transaction(async (tx) => {
      const [locked] = await tx.select({ source: hrPeople.absencesSource }).from(hrPeople)
        .where(eq(hrPeople.workerId, person.workerId)).for("update")
      if (locked?.source !== "chome") return 0
      // La unicidad (persona, fecha) de la base evita abonar dos veces el mismo aniversario.
      const inserted = await tx.insert(hrVacationEntries).values(due.map((entry) => ({
        id: `hrvac-${nanoid()}`, workerId: person.workerId, bucket: "progresivo", kind: "progresivo_anual",
        days: entry.days, effectiveOn: entry.effectiveOn,
      }))).onConflictDoNothing().returning({ id: hrVacationEntries.id, days: hrVacationEntries.days, effectiveOn: hrVacationEntries.effectiveOn })
      for (const entry of inserted) {
        await recordAudit({
          userId: null, action: "create", entityType: "hr_vacation_entry", entityId: entry.id, worksiteId: person.worksiteId,
          newState: { workerId: person.workerId, kind: "progresivo_anual", days: entry.days, effectiveOn: entry.effectiveOn },
        }, tx)
      }
      return inserted.length
    })
  }
  return { granted }
}
