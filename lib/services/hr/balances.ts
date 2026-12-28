/** Saldos de vacaciones. El cálculo puro está en `lib/hr/balance.ts`; reglas en `docs/rrhh/contrato.md`, § 4. */
import { and, desc, eq, inArray } from "drizzle-orm"
import { db, type Tx } from "@/db"
import { hrAbsences, hrPeople, hrVacationEntries, users, workers } from "@/db/schema"
import { recordAudit } from "@/lib/audit"
import { computeVacationBalance, isBeforeContract, progressiveCredits } from "@/lib/hr/balance"
import { adjustVacationSchema, type AdjustVacationInput } from "@/lib/hr/schemas"
import type { HrActor, VacationBalance, VacationBucket } from "@/lib/hr/types"
import { nanoid } from "@/lib/id"
import { todayInChile } from "@/lib/utils"
import { assertNotSelf, HR_GONE, HR_NOT_FOUND, HrError, hrCan, type HrClient } from "./actor"
import { eachPerson } from "./each-person"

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

/** ¿Son de un contrato anterior al que rige su saldo? Ésas no se le descuentan ni se le devuelven (`isBeforeContract`). */
export async function loadPreviousContractCheck(client: HrClient, workerId: string) {
  const openings = await client.select().from(hrVacationEntries)
    .where(and(eq(hrVacationEntries.workerId, workerId), eq(hrVacationEntries.kind, "apertura")))
  return (absence: { vacationBucket: string | null; startsOn: string }) => isBeforeContract(openings, absence)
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
  assertNotSelf(actor, data.workerId, "No puedes ajustar tu propio saldo: pídele a otra persona de Recursos Humanos.")
  await db.transaction(async (tx) => {
    const [person] = await tx.select({ source: hrPeople.absencesSource }).from(hrPeople)
      .where(eq(hrPeople.workerId, data.workerId)).for("update")
    if (!person) throw new HrError(HR_NOT_FOUND, "not_found")
    if (person.source !== "chome") throw new HrError(TALANA_MESSAGE, "conflict")
    const [worker] = await tx.select({ worksiteId: workers.worksiteId, isActive: workers.isActive }).from(workers).where(eq(workers.id, data.workerId))
    if (!worker?.isActive) throw new HrError(HR_GONE, "conflict")
    const id = data.entryId ?? `hrvac-${nanoid()}`
    const entry = {
      workerId: data.workerId, bucket: data.bucket, kind: "ajuste", days: data.days,
      effectiveOn: data.effectiveOn, reason: data.reason, createdByUserId: actor.userId,
    }
    const [created] = await tx.insert(hrVacationEntries).values({ id, ...entry })
      .onConflictDoNothing({ target: hrVacationEntries.id }).returning({ id: hrVacationEntries.id })
    if (!created) {
      const [saved] = await tx.select().from(hrVacationEntries).where(eq(hrVacationEntries.id, id))
      const isRepeated = Object.entries(entry).every(([column, value]) => saved![column as keyof typeof entry] === value)
      if (!isRepeated) throw new HrError("Este ajuste ya se había guardado con otros datos: revisa los movimientos.", "conflict")
      return
    }
    await recordAudit({
      userId: actor.userId, action: "create", entityType: "hr_vacation_entry", entityId: id, worksiteId: worker.worksiteId,
      newState: { workerId: data.workerId, bucket: data.bucket, days: data.days, effectiveOn: data.effectiveOn }, reason: data.reason,
    }, tx)
  })
  return getVacationBalance(data.workerId)
}

/**
 * Deja los abonos progresivos de una persona como los pide hoy su antigüedad: agrega los que faltan, corrige los que
 * cambiaron y quita los que sobran. Va un abono por año, así que corregir la fecha de ingreso mueve el de ese año y no
 * suma otro. Se llama con los datos nuevos ya escritos.
 */
export async function reconcileProgressiveDays(
  tx: Tx, workerId: string, options: { today: string; actorUserId: string | null },
): Promise<{ granted: number; corrected: number }> {
  const [person] = await tx.select({
    source: hrPeople.absencesSource, seniorityOn: hrPeople.seniorityOn, priorYears: hrPeople.priorYears,
  }).from(hrPeople).where(eq(hrPeople.workerId, workerId)).for("update")
  const [worker] = await tx.select({ worksiteId: workers.worksiteId, isActive: workers.isActive }).from(workers).where(eq(workers.id, workerId))
  const entries = await tx.select().from(hrVacationEntries)
    .where(and(eq(hrVacationEntries.workerId, workerId), inArray(hrVacationEntries.kind, ["apertura", "progresivo_anual"])))
  const opening = entries.find((entry) => entry.kind === "apertura" && entry.bucket === "normal")
  const result = { granted: 0, corrected: 0 }
  // Mientras Talana manda, los calcula Talana.
  if (person?.source !== "chome" || !worker?.isActive || !opening) return result

  const due = new Map(progressiveCredits({ ...person, from: opening.effectiveOn, to: options.today })
    .map((credit) => [credit.effectiveOn.slice(0, 4), credit]))
  const audit = { userId: options.actorUserId, entityType: "hr_vacation_entry", worksiteId: worker.worksiteId }
  const state = (credit: { days: number; effectiveOn: string }) =>
    ({ workerId, kind: "progresivo_anual", days: credit.days, effectiveOn: credit.effectiveOn })
  const reason = "Cambió la antigüedad o los años acreditados"

  for (const entry of entries.filter((row) => row.kind === "progresivo_anual")) {
    const year = entry.effectiveOn.slice(0, 4)
    const credit = due.get(year)
    due.delete(year)
    if (credit && credit.days === entry.days && credit.effectiveOn === entry.effectiveOn) continue
    if (credit) {
      await tx.update(hrVacationEntries).set({ ...credit, updatedAt: new Date().toISOString() }).where(eq(hrVacationEntries.id, entry.id))
      await recordAudit({ ...audit, action: "update", entityId: entry.id, oldState: state(entry), newState: state(credit), reason }, tx)
    } else {
      await tx.delete(hrVacationEntries).where(eq(hrVacationEntries.id, entry.id))
      await recordAudit({ ...audit, action: "delete", entityId: entry.id, oldState: state(entry), reason }, tx)
    }
    result.corrected++
  }
  for (const credit of due.values()) {
    const id = `hrvac-${nanoid()}`
    await tx.insert(hrVacationEntries).values({ id, workerId, bucket: "progresivo", kind: "progresivo_anual", ...credit })
    await recordAudit({ ...audit, action: "create", entityId: id, newState: state(credit) }, tx)
    result.granted++
  }
  return result
}

/** Días progresivos de quienes cumplen años de trabajo hoy (o desde la última corrida). Repetirla no cambia nada. */
export async function grantProgressiveDays(today: string): Promise<{ granted: number; corrected: number; failed: number }> {
  const people = await db.select({ workerId: hrPeople.workerId }).from(hrPeople)
    .innerJoin(workers, and(eq(workers.id, hrPeople.workerId), eq(workers.isActive, true)))
    .where(eq(hrPeople.absencesSource, "chome"))
  const { done, failed } = await eachPerson("progresivos", people.map((person) => person.workerId), (workerId) =>
    db.transaction((tx) => reconcileProgressiveDays(tx, workerId, { today, actorUserId: null })))
  return {
    granted: done.reduce((sum, person) => sum + person.granted, 0),
    corrected: done.reduce((sum, person) => sum + person.corrected, 0),
    failed,
  }
}
