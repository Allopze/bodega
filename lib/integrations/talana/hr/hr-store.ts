/**
 * Lee y guarda las filas de RR. HH. de una persona. Guarda sólo lo que difiere de lo que se leyó: lo usan el traslado y la
 * apertura de faenas.
 */
import { eq, inArray } from "drizzle-orm"
import type { Tx } from "@/db"
import { hrAbsences, hrContracts, hrPeople, hrTalanaOutbox, hrVacationEntries, hrWorksites, workers } from "@/db/schema"
import type { HrClient } from "@/lib/services/hr/actor"
import type { PersonRows, PersonState } from "./hr-plan"

/** `lock` bloquea la fila de la persona hasta el fin de la transacción: nadie le registra una ausencia mientras tanto. */
export async function loadPersonState(client: HrClient, workerId: string, lock: boolean): Promise<PersonState> {
  const query = client.select().from(hrPeople).where(eq(hrPeople.workerId, workerId))
  const [person] = await (lock ? query.for("update") : query)
  const [worker] = await client.select({ worksiteId: workers.worksiteId, isActive: workers.isActive, source: hrWorksites.absencesSource }).from(workers)
    .leftJoin(hrWorksites, eq(hrWorksites.worksiteId, workers.worksiteId)).where(eq(workers.id, workerId))
  // En serie: una transacción tiene una sola conexión.
  const contracts = await client.select().from(hrContracts).where(eq(hrContracts.workerId, workerId))
  const absences = await client.select().from(hrAbsences).where(eq(hrAbsences.workerId, workerId))
  const entries = await client.select().from(hrVacationEntries).where(eq(hrVacationEntries.workerId, workerId))
  const outbox = absences.length === 0 ? []
    : await client.select().from(hrTalanaOutbox).where(inArray(hrTalanaOutbox.absenceId, absences.map((absence) => absence.id)))
  const { worksiteId, isActive, source } = worker!
  return { workerId, worksiteId, isActive, worksiteIsOpen: source === "chome", person: person ?? null, contracts, absences, entries, outbox }
}

/** Columnas que nadie ve: cambiarlas no deja vencido lo que otra persona está editando. */
const UNSEEN = new Set([
  "talanaPersonId", "talanaBase", "talanaSyncedAt", "externalId", "fingerprint", "lastSeenRunId", "missingSince", "inOpening", "source",
])

function changedColumns<T extends object>(before: T, after: T): Partial<T> | null {
  const changes = Object.entries(after).filter(([column, value]) =>
    JSON.stringify(value ?? null) !== JSON.stringify(before[column as keyof T] ?? null))
  return changes.length > 0 ? Object.fromEntries(changes) as Partial<T> : null
}

const nextVersion = (row: { version?: number }, set: object) =>
  Object.keys(set).some((column) => !UNSEEN.has(column)) ? { version: (row.version ?? 1) + 1 } : {}

function diff<T extends { id: string }>(before: T[], after: T[]) {
  const known = new Map(before.map((row) => [row.id, row]))
  return {
    created: after.filter((row) => !known.has(row.id)),
    updated: after.flatMap((row) => {
      const previous = known.get(row.id)
      const set = previous && changedColumns(previous, row)
      return set ? [{ row: previous, set }] : []
    }),
  }
}

export async function savePersonRows(tx: Tx, before: PersonRows, after: PersonRows, now: string): Promise<void> {
  if (after.person && !before.person) {
    await tx.insert(hrPeople).values(after.person)
  } else if (after.person && before.person) {
    const set = changedColumns(before.person, after.person)
    if (set) {
      await tx.update(hrPeople).set({ ...set, ...nextVersion(before.person, set), updatedAt: now }).where(eq(hrPeople.workerId, after.person.workerId))
    }
  }

  const contracts = diff(before.contracts, after.contracts)
  for (const { row, set } of contracts.updated) await tx.update(hrContracts).set({ ...set, updatedAt: now }).where(eq(hrContracts.id, row.id))
  if (contracts.created.length > 0) await tx.insert(hrContracts).values(contracts.created)

  const absences = diff(before.absences, after.absences)
  // El id de Talana es único: primero lo suelta la que lo tenía.
  const releasesFirst = [...absences.updated].sort((a, b) => Number(b.set.externalId === null) - Number(a.set.externalId === null))
  for (const { row, set } of releasesFirst) {
    await tx.update(hrAbsences).set({ ...set, ...nextVersion(row, set), updatedAt: now }).where(eq(hrAbsences.id, row.id))
  }
  if (absences.created.length > 0) await tx.insert(hrAbsences).values(absences.created)

  // Lo único que un plan quita son movimientos de saldo que ya no valen (`renewBalance`, `startOver`): lo demás se anula o se marca.
  const kept = new Set(after.entries.map((row) => row.id))
  const dropped = before.entries.flatMap((row) => (kept.has(row.id) ? [] : [row.id]))
  if (dropped.length > 0) await tx.delete(hrVacationEntries).where(inArray(hrVacationEntries.id, dropped))
  const entries = diff(before.entries, after.entries)
  for (const { row, set } of entries.updated) await tx.update(hrVacationEntries).set({ ...set, updatedAt: now }).where(eq(hrVacationEntries.id, row.id))
  if (entries.created.length > 0) await tx.insert(hrVacationEntries).values(entries.created)

  for (const { row, set } of diff(before.outbox, after.outbox).updated) {
    await tx.update(hrTalanaOutbox).set({ ...set, updatedAt: now }).where(eq(hrTalanaOutbox.id, row.id))
  }
}
