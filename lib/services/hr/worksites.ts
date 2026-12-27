/** Faenas abiertas en Chome: abrir una pasa las ausencias de su gente a Chome (`docs/rrhh/contrato.md`, § 6). */
import { and, asc, eq, gte, inArray, isNotNull, isNull, notExists, sql } from "drizzle-orm"
import { db } from "@/db"
import { hrAbsences, hrPeople, hrTalanaOutbox, hrTransferItems, hrTransferRuns, hrVacationEntries, hrWorksites, users, workers, worksites } from "@/db/schema"
import { recordAudit } from "@/lib/audit"
import { HR_TEXT_MAX } from "@/lib/hr/schemas"
import type { HrActor, HrSource } from "@/lib/hr/types"
import { OPEN_SEND_STATUSES } from "@/lib/integrations/talana/hr/hr-compare"
import { openingOf, type PersonState } from "@/lib/integrations/talana/hr/hr-plan"
import { startFromZero } from "@/lib/integrations/talana/hr/hr-planner"
import { lastCompletedRun } from "@/lib/integrations/talana/hr/hr-review"
import { loadPersonState, savePersonRows } from "@/lib/integrations/talana/hr/hr-store"
import { isBusinessDay } from "@/lib/prevention/miper/business-days"
import { addDaysToPlainDate, pluralize, todayInChile } from "@/lib/utils"
import { HR_NOT_FOUND, HrError, type HrClient } from "./actor"
import { requireTransferManager } from "./talana-outbox"

export interface HrWorksiteView {
  worksiteId: string
  name: string
  source: HrSource
  openedAt: string | null
  /** Personas activas con ficha de RR. HH. */
  people: number
  /** De ellas, las que piden en Chome: si la faena no está abierta, llegaron desde una que sí. */
  inChome: number
  withAccount: number
  withoutEmail: number
  withoutManager: number
  /** Al abrir parten en cero desde su contratación. */
  withoutBalance: number
  /** Talana les tiene un saldo que no se pudo leer: siguen allá, aunque se abra la faena, hasta que se lea. */
  unreadableBalance: number
  unexplainedDifferences: number
  /** Días hábiles seguidos, hasta hoy, con el traslado aplicado y sin diferencias en su gente. Se muestra; no impide abrir. */
  cleanDays: number
  pendingRequests: number
  unconfirmedOutbox: number
  /** Qué falta para abrirla, y para devolver a Talana a quienes piden en Chome. Vacío = se puede. */
  openBlockers: string[]
  returnBlockers: string[]
}

/** Para abrir, el saldo que queda fijo tiene que ser reciente. */
const FRESH_RUN_MS = 36 * 3_600_000
const CLEAN_DAYS_LOOKBACK = 14

const count = (total: number, singular: string) => `${total} ${pluralize(total, singular)}`

/** Las corridas aplicadas de los últimos días, con las faenas donde cada una dejó diferencias sin explicar o gente sin guardar. */
async function loadAppliedRuns(client: HrClient) {
  const since = new Date(Date.now() - CLEAN_DAYS_LOOKBACK * 86_400_000).toISOString()
  const runs = await client.select({ id: hrTransferRuns.id, startedAt: hrTransferRuns.startedAt }).from(hrTransferRuns)
    .where(and(eq(hrTransferRuns.scope, "datos"), eq(hrTransferRuns.mode, "apply"), inArray(hrTransferRuns.status, ["success", "partial"]), gte(hrTransferRuns.startedAt, since)))
    .orderBy(asc(hrTransferRuns.startedAt))
  const differences = runs.length === 0 ? [] : await client.select({
    runId: hrTransferItems.runId, worksiteId: workers.worksiteId, count: sql<number>`count(*)::int`,
    unsaved: sql<number>`count(*) FILTER (WHERE ${hrTransferItems.reasonCode} = 'error_al_guardar')::int`,
  }).from(hrTransferItems).innerJoin(workers, eq(workers.id, hrTransferItems.workerId))
    .where(and(
      inArray(hrTransferItems.runId, runs.map((run) => run.id)), inArray(hrTransferItems.outcome, ["diferencia", "rechazado"]), isNull(hrTransferItems.explainedAt),
    ))
    .groupBy(hrTransferItems.runId, workers.worksiteId)
  return runs.map((run) => ({
    ...run, day: todayInChile(run.startedAt), differences: new Map(differences.filter((row) => row.runId === run.id).map((row) => [row.worksiteId, row])),
  }))
}
type AppliedRun = Awaited<ReturnType<typeof loadAppliedRuns>>[number]

/** De quién no se pudo leer el saldo en la última aplicada, aunque alguien ya haya explicado por qué. */
async function loadUnreadableBalances(client: HrClient): Promise<ReadonlySet<string>> {
  const last = await lastCompletedRun(client, "apply")
  const rows = !last ? [] : await client.select({ workerId: hrTransferItems.workerId }).from(hrTransferItems).where(and(
    eq(hrTransferItems.runId, last.id), eq(hrTransferItems.entity, "saldo"), eq(hrTransferItems.outcome, "rechazado"), isNotNull(hrTransferItems.workerId),
  ))
  return new Set(rows.map((row) => row.workerId!))
}

function countCleanDays(runs: AppliedRun[], worksiteId: string): number {
  // Un fin de semana no cuenta, pero lo que apareció en él sí la corta.
  if (runs.at(-1)?.differences.has(worksiteId)) return 0
  const today = todayInChile()
  let clean = 0
  for (let back = 0; back < CLEAN_DAYS_LOOKBACK; back++) {
    const day = addDaysToPlainDate(today, -back)
    if (!isBusinessDay(day)) continue
    const ofDay = runs.filter((run) => run.day === day)
    // La de hoy puede no haber corrido todavía.
    if (ofDay.length === 0 && day === today) continue
    if (ofDay.length === 0 || ofDay.some((run) => run.differences.has(worksiteId))) break
    clean++
  }
  return clean
}

async function loadWorksites(client: HrClient, worksiteId?: string): Promise<HrWorksiteView[]> {
  const sites = await client.select({
    worksiteId: worksites.id, name: worksites.name, isActive: worksites.isActive, source: hrWorksites.absencesSource, openedAt: hrWorksites.openedAt,
  }).from(worksites).leftJoin(hrWorksites, eq(hrWorksites.worksiteId, worksites.id))
    .where(worksiteId ? eq(worksites.id, worksiteId) : undefined).orderBy(asc(worksites.name))
  const people = await client.select({
    workerId: hrPeople.workerId, worksiteId: workers.worksiteId, source: hrPeople.absencesSource,
    email: hrPeople.personalEmail, managerWorkerId: hrPeople.managerWorkerId, managerUserId: hrPeople.managerUserId,
    hasAccount: sql<boolean>`EXISTS (SELECT 1 FROM ${users} WHERE ${users.workerId} = ${hrPeople.workerId} AND ${users.isActive})`,
    hasBalance: sql<boolean>`EXISTS (SELECT 1 FROM ${hrVacationEntries} WHERE ${hrVacationEntries.workerId} = ${hrPeople.workerId} AND ${hrVacationEntries.kind} = 'apertura')`,
    pending: sql<number>`(SELECT count(*)::int FROM ${hrAbsences} WHERE ${hrAbsences.workerId} = ${hrPeople.workerId} AND ${hrAbsences.status} = 'solicitada')`,
    unconfirmed: sql<number>`(SELECT count(*)::int FROM ${hrTalanaOutbox} INNER JOIN ${hrAbsences} ON ${hrAbsences.id} = ${hrTalanaOutbox.absenceId}
      WHERE ${hrAbsences.workerId} = ${hrPeople.workerId} AND ${inArray(hrTalanaOutbox.status, [...OPEN_SEND_STATUSES])})`,
  }).from(hrPeople).innerJoin(workers, and(eq(workers.id, hrPeople.workerId), eq(workers.isActive, true)))
    .where(worksiteId ? eq(workers.worksiteId, worksiteId) : undefined)
  const unreadable = await loadUnreadableBalances(client)
  const runs = await loadAppliedRuns(client)
  const last = runs.at(-1)

  return sites.flatMap((site) => {
    const own = people.filter((person) => person.worksiteId === site.worksiteId)
    if (own.length === 0 && site.source !== "chome") return []
    const sum = (value: (person: (typeof own)[number]) => number | boolean) => own.reduce((total, person) => total + Number(value(person)), 0)
    const { count: differences = 0, unsaved = 0 } = last?.differences.get(site.worksiteId) ?? {}
    const view: HrWorksiteView = {
      worksiteId: site.worksiteId, name: site.name, source: site.source === "chome" ? "chome" : "talana", openedAt: site.openedAt,
      people: own.length,
      inChome: sum((person) => person.source === "chome"),
      withAccount: sum((person) => person.hasAccount),
      withoutEmail: sum((person) => !person.email),
      withoutManager: sum((person) => !person.managerWorkerId && !person.managerUserId),
      withoutBalance: sum((person) => !person.hasBalance && !unreadable.has(person.workerId)),
      unreadableBalance: sum((person) => !person.hasBalance && unreadable.has(person.workerId)),
      unexplainedDifferences: differences - unsaved,
      cleanDays: countCleanDays(runs, site.worksiteId),
      pendingRequests: sum((person) => person.pending),
      unconfirmedOutbox: sum((person) => person.unconfirmed),
      openBlockers: [],
      returnBlockers: [],
    }
    if (!last || Date.parse(last.startedAt) < Date.now() - FRESH_RUN_MS) view.openBlockers.push("Falta un traslado aplicado en las últimas 36 horas.")
    if (unsaved > 0) {
      view.openBlockers.push(`${count(unsaved, "persona")} no se ${pluralize(unsaved, "pudo", "pudieron")} guardar en el último traslado: aplícalo otra vez.`)
    }
    if (view.unexplainedDifferences > 0) view.openBlockers.push(`Hay ${count(view.unexplainedDifferences, "diferencia")} sin explicar en su gente.`)
    if (view.pendingRequests > 0) view.returnBlockers.push(`Hay ${count(view.pendingRequests, "solicitud")} por resolver.`)
    if (view.unconfirmedOutbox > 0) view.returnBlockers.push(`Falta ver en Talana ${count(view.unconfirmedOutbox, "ausencia")} de su gente.`)
    return [view]
  })
}

export async function listHrWorksites(actor: HrActor): Promise<HrWorksiteView[]> {
  requireTransferManager(actor)
  return loadWorksites(db)
}

/** Fecha desde la que parte en cero quien no tiene saldo en Talana. */
function hiredOn(state: PersonState): string {
  const contract = state.contracts.find((row) => row.status === "vigente" && !row.missingSince)
  return contract?.hiredOn ?? contract?.startsOn ?? state.person?.seniorityOn ?? todayInChile()
}

/** Personas de la faena, con su fila bloqueada: nadie les registra una ausencia mientras cambia quién manda. */
async function lockPeople(tx: HrClient, worksiteId: string): Promise<string[]> {
  const rows = await tx.select({ workerId: hrPeople.workerId }).from(hrPeople)
    .where(inArray(hrPeople.workerId, db.select({ id: workers.id }).from(workers).where(eq(workers.worksiteId, worksiteId))))
    .orderBy(asc(hrPeople.workerId)).for("update")
  return rows.map((row) => row.workerId)
}

/** La faena y su gente, bloqueadas: lo que se comprueba es lo que queda. */
async function lockWorksite(tx: HrClient, worksiteId: string): Promise<{ worksite: HrWorksiteView; workerIds: string[] }> {
  const load = async () => {
    const [worksite] = await loadWorksites(tx, worksiteId)
    if (!worksite) throw new HrError(HR_NOT_FOUND, "not_found")
    return worksite
  }
  await load()
  await tx.insert(hrWorksites).values({ worksiteId }).onConflictDoNothing()
  await tx.select({ id: hrWorksites.worksiteId }).from(hrWorksites).where(eq(hrWorksites.worksiteId, worksiteId)).for("update")
  const workerIds = await lockPeople(tx, worksiteId)
  return { worksite: await load(), workerIds }
}

/** `waiting`: siguen en Talana porque su saldo de allá no se pudo leer. El traslado las pasa el día en que se lea. */
export async function openHrWorksite(actor: HrActor, worksiteId: string): Promise<{ switched: number; waiting: number }> {
  requireTransferManager(actor)
  return db.transaction(async (tx) => {
    const { worksite, workerIds } = await lockWorksite(tx, worksiteId)
    if (worksite.source === "chome") throw new HrError("Esta faena ya está abierta.", "conflict")
    if (worksite.openBlockers.length > 0) throw new HrError(`Todavía no se puede abrir. ${worksite.openBlockers.join(" ")}`, "conflict")

    const unreadable = await loadUnreadableBalances(tx)
    const now = new Date().toISOString()
    let switched = 0
    let waiting = 0
    for (const workerId of workerIds) {
      const state = await loadPersonState(tx, workerId, false)
      if (!state.isActive || state.person!.absencesSource === "chome") continue
      const next = structuredClone(state)
      if (!openingOf(next.entries, "normal")) {
        // Partir en cero sería inventarle el saldo.
        if (unreadable.has(workerId)) {
          waiting++
          continue
        }
        startFromZero(next, workerId, hiredOn(state), null)
      }
      Object.assign(next.person!, { absencesSource: "chome", absencesSwitchedAt: now, absencesSwitchedByUserId: actor.userId })
      await savePersonRows(tx, state, next, now)
      switched++
    }
    await tx.update(hrWorksites).set({
      absencesSource: "chome", openedAt: now, openedByUserId: actor.userId, closedAt: null, closedByUserId: null, closeReason: null, updatedAt: now,
    }).where(eq(hrWorksites.worksiteId, worksiteId))
    await recordAudit({
      userId: actor.userId, action: "status_change", entityType: "hr_worksite", entityId: worksiteId, worksiteId,
      oldState: { absencesSource: "talana" }, newState: { absencesSource: "chome", personas: switched },
    }, tx)
    return { switched, waiting }
  })
}

/** Devuelve a Talana a la gente de una faena abierta, o a quienes llegaron a otra pidiendo ya en Chome. */
export async function returnHrWorksite(actor: HrActor, input: { worksiteId: string; reason: string }): Promise<{ returned: number }> {
  requireTransferManager(actor)
  const { worksiteId } = input
  const reason = input.reason.trim()
  if (reason.length < 3) throw new HrError("Escribe por qué vuelve a Talana.")
  if (reason.length > HR_TEXT_MAX) throw new HrError(`El motivo puede tener hasta ${HR_TEXT_MAX} caracteres.`)
  return db.transaction(async (tx) => {
    const { worksite, workerIds } = await lockWorksite(tx, worksiteId)
    const { source, inChome, returnBlockers } = worksite
    if (source === "talana" && inChome === 0) throw new HrError("Las ausencias de esta faena ya se registran en Talana.", "conflict")
    if (returnBlockers.length > 0) throw new HrError(`Todavía no se puede devolver. ${returnBlockers.join(" ")}`, "conflict")

    const now = new Date().toISOString()
    // También quien ya no trabaja: si vuelve a entrar, parte como el resto de la faena. Si algo suyo quedó por resolver o
    // por anotar en Talana, sigue en Chome: el saldo de allá no lo contaría.
    await tx.update(hrPeople).set({
      absencesSource: "talana", absencesSwitchedAt: null, absencesSwitchedByUserId: null, version: sql`${hrPeople.version} + 1`, updatedAt: now,
    }).where(and(
      inArray(hrPeople.workerId, workerIds), eq(hrPeople.absencesSource, "chome"),
      notExists(tx.select({ id: hrAbsences.id }).from(hrAbsences).where(and(eq(hrAbsences.workerId, hrPeople.workerId), eq(hrAbsences.status, "solicitada")))),
      notExists(tx.select({ id: hrTalanaOutbox.id }).from(hrTalanaOutbox).innerJoin(hrAbsences, eq(hrAbsences.id, hrTalanaOutbox.absenceId))
        .where(and(eq(hrAbsences.workerId, hrPeople.workerId), inArray(hrTalanaOutbox.status, [...OPEN_SEND_STATUSES])))),
    ))
    if (source === "chome") {
      await tx.update(hrWorksites).set({ absencesSource: "talana", closedAt: now, closedByUserId: actor.userId, closeReason: reason, updatedAt: now })
        .where(eq(hrWorksites.worksiteId, worksiteId))
    }
    await recordAudit({
      userId: actor.userId, action: "status_change", entityType: "hr_worksite", entityId: worksiteId, worksiteId, reason,
      oldState: { absencesSource: source }, newState: { absencesSource: "talana", personas: inChome },
    }, tx)
    return { returned: inChome }
  })
}
