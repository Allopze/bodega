/**
 * Traslado de Recursos Humanos desde Talana (`docs/rrhh/contrato.md`, § 5). Contra Talana sólo lee.
 *
 * 1. Lee personas, contratos, ausencias, vacaciones y saldos.
 * 2. Si algo viene cortado o cae de golpe, se detiene sin escribir nada.
 * 3. Planifica persona por persona con `hr-planner.ts`. Al aplicar, cada una va en su transacción, con su fila bloqueada
 *    y su estado vuelto a leer: si una falla, las demás siguen.
 * 4. Deja qué cambió, qué no pasó y qué no calza, y avisa si hay algo nuevo que mirar.
 *
 * Si se corta a la mitad, lo que cada persona alcanzó a guardar vale, y la corrida siguiente termina el trabajo.
 */
import { and, asc, desc, eq, gt, gte, inArray, isNotNull, isNull, lt, ne } from "drizzle-orm"
import { db, type Tx } from "@/db"
import {
  hrAbsences, hrContracts, hrPeople, hrTransferItems, hrTransferRuns, hrVacationEntries, talanaWorkerLinks, workers, worksites,
} from "@/db/schema"
import { recordAudit } from "@/lib/audit"
import { isMaskedContact } from "@/lib/hr/text"
import type { HrTransferSummary } from "@/lib/hr/types"
import { nanoid } from "@/lib/id"
import { logger } from "@/lib/logger"
import { cleanRut, validateRut } from "@/lib/rut"
import { getHrRecipientIds, type HrClient } from "@/lib/services/hr/actor"
import { reroutePendingAbsences } from "@/lib/services/hr/approvals"
import { notifyManyUser } from "@/lib/services/notification-create"
import { cancelInvitationsTo, companyEmailDomain, isCompanyEmail } from "@/lib/services/user-invitations"
import { pluralize, todayInChile } from "@/lib/utils"
import { TALANA_SYSTEM_EMAIL } from "../talana-apply"
import { TalanaClientError } from "../talana-client"
import { buildPlannerLookups } from "../talana-planner"
import { loadTalanaConfig } from "../talana-settings"
import { FUSIBLE_DROP_RATIO, FUSIBLE_MIN_BASE } from "../talana-snapshot"
import { createTalanaHrClient, type TalanaHrClient } from "./hr-client"
import { errorCodeOf, HrTransferFailure } from "./hr-failure"
import { fingerprintOf, type ContactMode } from "./hr-mapping"
import { BLOCK_MESSAGES, missingText, transferErrorMessage, type TransferBlock } from "./hr-messages"
import { isGone, type PersonPlan, type PersonState, type PlanContext } from "./hr-plan"
import { planPerson } from "./hr-planner"
import { lastCompletedRun } from "./hr-review"
import { loadHrTransferSettings } from "./hr-settings"
import {
  groupSnapshot, isEmpty, isIncomplete, removedPerson, sameVacations, TRANSFER_KEYS,
  type Directory, type GroupedSnapshot, type HrSnapshot, type TalanaPersonData, type TransferItem,
} from "./hr-snapshot"
import { loadPersonState, savePersonRows } from "./hr-store"

/** Candado de la corrida, sea de la mañana, del botón o del guion. */
export const HR_TRANSFER_JOB = "rrhh-traslado"

export type HrTransferMode = "simulate" | "apply"

export interface HrTransferResult {
  runId: string
  mode: HrTransferMode
  /** `blocked`: se detuvo sin escribir; `partial`: alguna persona no se pudo guardar. */
  status: "success" | "partial" | "blocked"
  blockReason: TransferBlock | null
  summary: HrTransferSummary
}

/** Una corrida abierta más allá de esto se cortó. */
const STALLED_AFTER_MS = 15 * 60_000
const ITEM_RETENTION_DAYS = 180
const CHUNK = 200
/** Más ausencias que éstas no desaparecen en un día: es que Talana no las está trayendo. */
const MAX_MISSING_ABSENCES = 0.1
/** Cuántas veces se vuelve a leer si alguien aprueba vacaciones mientras tanto. */
const MAX_READS = 3

export interface RunHrTransferOptions {
  trigger: "cron" | "manual"
  mode: HrTransferMode
  actorUserId?: string | null
  /** Sólo pruebas. */
  client?: TalanaHrClient
  contacts?: ContactMode
  now?: Date
}

export async function runHrTransfer(options: RunHrTransferOptions): Promise<HrTransferResult> {
  const { trigger, mode, actorUserId = null } = options
  const startedAt = options.now ?? new Date()
  const startedMs = Date.now()
  const today = todayInChile(startedAt)
  const runId = `hrrun-${nanoid()}`
  await closeAbandonedRuns(startedAt)
  await db.insert(hrTransferRuns).values({ id: runId, trigger, mode, actorUserId, startedAt: startedAt.toISOString() })

  try {
    const contacts = options.contacts ?? (await loadHrTransferSettings()).contacts
    const talana = options.client ?? await configuredTalanaClient()
    const snapshot = await readSnapshot(talana, today)
    const grouped = groupSnapshot(snapshot, await loadDirectory())
    const summary = startSummary(grouped, contacts)
    const finish = async (client: HrClient, status: HrTransferResult["status"], block: Block | null): Promise<HrTransferResult> => {
      const blockReason = block?.reason ?? null
      Object.assign(summary, { requests: talana.requestCount(), durationMs: Date.now() - startedMs, ...(block?.drop && { block: block.drop }) })
      await client.update(hrTransferRuns).set({ status, blockReason, summary: { ...summary }, finishedAt: new Date().toISOString() })
        .where(eq(hrTransferRuns.id, runId))
      return { runId, mode, status, blockReason, summary }
    }

    const previous = await loadPreviousIssues()
    const block = await findBlock(snapshot, grouped, today, previous)
    if (block) {
      const result = await finish(db, "blocked", block)
      if (trigger === "cron") {
        const body = [BLOCK_MESSAGES[block.reason].title, block.drop && missingText(block.drop), "No se cambió nada."].filter(Boolean).join(" ")
        await notifyProblem(runId, today, "El traslado desde Talana se detuvo", body)
      }
      return result
    }

    const ctx: PlanContext = {
      runId, now: startedAt.toISOString(), today, contacts,
      isCompanyEmail: await companyEmailCheck(actorUserId),
      former: new Set(grouped.former.keys()), unreadable: grouped.unreadable, uncertain: grouped.uncertain, unexplained: previous.unexplained,
      explainedWithoutBalance: previous.explainedWithoutBalance,
    }
    const items = [...grouped.items]
    const planned = new Set<string>()
    const newManager: string[] = []
    let failed = 0
    for (const data of await peopleToPlan(grouped)) {
      try {
        const { state, plan } = mode === "apply" ? await applyPerson(data, ctx) : await simulatePerson(data, ctx)
        planned.add(data.workerId)
        addToSummary(summary, data, plan)
        items.push(...plan.items)
        const { person } = plan.rows
        if (person && state.person && (person.managerWorkerId !== state.person.managerWorkerId || person.managerUserId !== state.person.managerUserId)) {
          newManager.push(data.workerId)
        }
      } catch (error) {
        failed++
        logger.error("[rrhh] una persona no se pudo trasladar", { runId, code: errorCodeOf(error) })
        for (const key of TRANSFER_KEYS) {
          summary[key][data.current ? "current" : "archived"] -= data.rows[key]
          summary[key].rejected += data.rows[key]
        }
        items.push({
          entity: "persona", outcome: "rechazado", reasonCode: "error_al_guardar", workerId: data.workerId, externalId: `per:${data.personId}`,
          detail: {}, fingerprint: fingerprintOf("error_al_guardar"),
        })
      }
    }

    // De quien hoy no se pudo leer o guardar, su diferencia de saldo sigue sin explicar.
    for (const [workerId, item] of previous.unexplained) if (!planned.has(workerId)) items.push(item)

    if (mode === "apply") {
      const listed = new Set(items.map(sameItem))
      items.push(...previous.conflicts.filter((item) => !listed.has(sameItem(item))))
      await rerouteAfterNewManager(newManager)
      await recordAudit({
        userId: actorUserId, ...(actorUserId ? {} : { userEmail: TALANA_SYSTEM_EMAIL }), action: "update", entityType: "hr_transfer", entityId: runId,
        newState: Object.fromEntries(TRANSFER_KEYS.map((key) => {
          const { created, updated, voided, rejected } = summary[key]
          return [key, { created, updated, voided, rejected }]
        })),
      })
    }
    // Los de comprobantes se quedan: dicen cuántas veces se pidió cada uno.
    await db.delete(hrTransferItems).where(inArray(hrTransferItems.runId, db.select({ id: hrTransferRuns.id }).from(hrTransferRuns).where(and(
      eq(hrTransferRuns.scope, "datos"), lt(hrTransferRuns.startedAt, new Date(startedAt.getTime() - ITEM_RETENTION_DAYS * 86_400_000).toISOString()),
    ))))
    // Las diferencias y el fin de la corrida, juntos: la siguiente parte de lo que dejó la última que terminó.
    const { fresh, result } = await db.transaction(async (tx) => ({
      fresh: await saveItems(tx, runId, mode, items), result: await finish(tx, failed > 0 ? "partial" : "success", null),
    }))
    if (trigger === "cron" && fresh.differences + fresh.conflicts > 0) await notifyNews(runId, today, fresh)
    return result
  } catch (error) {
    const known = error instanceof TalanaClientError || error instanceof HrTransferFailure
    const code = known ? error.code : "HR_TRANSFER_FAILED"
    if (!known) logger.error("[rrhh] el traslado falló", { runId, code: errorCodeOf(error) })
    await db.update(hrTransferRuns).set({ status: "failed", errorCode: code, finishedAt: new Date().toISOString() })
      .where(and(eq(hrTransferRuns.id, runId), eq(hrTransferRuns.status, "running"))).catch(() => undefined)
    if (trigger === "cron") await notifyProblem(runId, today, "El traslado desde Talana no terminó", transferErrorMessage(code))
    throw new HrTransferFailure(code)
  }
}

/* ── Lectura ──────────────────────────────────────────────────────────────── */

/** Cliente con la clave de la sincronización de trabajadores. */
export async function configuredTalanaClient(): Promise<TalanaHrClient> {
  const { token, hasCredentials } = await loadTalanaConfig()
  if (!hasCredentials) throw new HrTransferFailure("TALANA_NOT_CONFIGURED")
  return createTalanaHrClient({ token })
}

/** Talana descuenta las vacaciones al aprobarlas: el saldo sólo sirve si entre medio no cambió ninguna. */
async function readSnapshot(client: TalanaHrClient, today: string): Promise<HrSnapshot> {
  const people = await client.listPeople(today)
  const contracts = await client.listContracts()
  const absences = await client.listAbsences()
  let vacations = await client.listVacations()
  for (let read = 0; read < MAX_READS; read++) {
    const balances = await client.listBalances()
    const again = await client.listVacations()
    if (sameVacations(vacations, again)) return { people, contracts, vacations, absences, balances }
    vacations = again
  }
  throw new HrTransferFailure("HR_VACATIONS_CHANGING")
}

async function loadDirectory(): Promise<Directory> {
  const workerRows = await db.select({ id: workers.id, rut: workers.rut }).from(workers)
  const links = await db.select({ rut: talanaWorkerLinks.rut, workerId: talanaWorkerLinks.workerId }).from(talanaWorkerLinks)
  const people = await db.select({ workerId: hrPeople.workerId, personId: hrPeople.talanaPersonId }).from(hrPeople)
  const contracts = await db.select({ workerId: hrContracts.workerId, externalId: hrContracts.externalId }).from(hrContracts)
  const worksiteRows = await db.select({ id: worksites.id, name: worksites.name, isActive: worksites.isActive }).from(worksites)
  const workerIdsByRut = new Map<string, string[]>()
  for (const { id, rut } of workerRows) {
    if (!rut || !validateRut(rut)) continue
    workerIdsByRut.set(cleanRut(rut), [...(workerIdsByRut.get(cleanRut(rut)) ?? []), id])
  }
  for (const { rut, workerId } of links) if (workerId && !workerIdsByRut.has(rut)) workerIdsByRut.set(rut, [workerId])
  const { resolveWorksite } = buildPlannerLookups({ contracts: [], workers: [], positions: [], worksites: worksiteRows })
  return {
    workerIdsByRut, worksiteIdFor: (costCenter) => resolveWorksite(costCenter)?.id ?? null,
    workerIdByPerson: new Map(people.flatMap(({ personId, workerId }) => (personId === null ? [] : [[personId, workerId] as const]))),
    workerIdByContract: new Map(contracts.flatMap(({ externalId, workerId }) => (externalId === null ? [] : [[externalId, workerId] as const]))),
  }
}

/** Quienes tienen contrato, y quienes ya están en el módulo y dejaron de tenerlo. */
async function peopleToPlan(grouped: GroupedSnapshot): Promise<TalanaPersonData[]> {
  const known = await db.select({ workerId: hrPeople.workerId, personId: hrPeople.talanaPersonId }).from(hrPeople)
  return [...grouped.current, ...known.filter((row) => !grouped.active.has(row.workerId)).flatMap(({ workerId, personId }) => {
    const former = grouped.former.get(workerId)
    if (former) return [former]
    return personId !== null && !grouped.knows(personId) ? [removedPerson(workerId, personId)] : []
  })]
}

/** El dominio de la empresa sale del correo de las cuentas de Recursos Humanos: no está escrito en ninguna parte. */
async function companyEmailCheck(actorUserId: string | null): Promise<(email: string) => boolean> {
  for (const userId of [actorUserId, ...await getHrRecipientIds("rrhh:transfer:manage")]) {
    const domain = userId ? await companyEmailDomain(userId) : null
    if (domain) return (email) => isCompanyEmail(email, domain)
  }
  return () => false
}

/* ── Controles ────────────────────────────────────────────────────────────── */

/** `drop`: cuánto falta de lo que ya tenía Chome. */
interface Block { reason: TransferBlock; drop?: { missing: number; before: number } }

interface PreviousIssues {
  appliedAt: string | null
  /** Ausencias (por id de Talana) y saldos (por trabajador) que ya se sabía que Talana no trae: no son una caída nueva. */
  missing: ReadonlySet<string | null>
  /** Los de una corrida que se cortó: su ficha ya quedó al día, así que no van a salir otra vez. */
  conflicts: TransferItem[]
  unexplained: PlanContext["unexplained"]
  explainedWithoutBalance: PlanContext["explainedWithoutBalance"]
}

/** Lo que quedó sin calzar en el último traslado aplicado, y lo que alcanzaron a guardar los que se cortaron después. */
async function loadPreviousIssues(): Promise<PreviousIssues> {
  const applied = await lastCompletedRun(db, "apply")
  const { runId, entity, outcome, reasonCode, workerId, externalId, detail, fingerprint, explanation } = hrTransferItems
  const rows = await db.select({ runId, item: { entity, outcome, reasonCode, workerId, externalId, detail, fingerprint }, explanation }).from(hrTransferItems)
    .innerJoin(hrTransferRuns, eq(hrTransferRuns.id, runId))
    .where(and(
      eq(hrTransferRuns.scope, "datos"), eq(hrTransferRuns.mode, "apply"), applied && gte(hrTransferRuns.startedAt, applied.startedAt),
      inArray(reasonCode, ["solo_en_chome", "saldo_ausente", "saldo_distinto", "cambio_manual_en_chome"]),
    )).orderBy(asc(hrTransferRuns.startedAt))
  const withoutBalance = await db.selectDistinct({ workerId }).from(hrTransferItems).where(and(eq(reasonCode, "saldo_ausente"), isNotNull(explanation)))
  // Por persona vale lo último que se guardó junto con su saldo.
  const copied = new Map(rows.filter(({ item }) => "comparadoCon" in item.detail).map((row) => [row.item.workerId!, row]))
  return {
    appliedAt: applied?.startedAt ?? null,
    missing: new Set(rows.filter((row) => row.runId === applied?.id).flatMap(({ item }) =>
      (item.reasonCode === "solo_en_chome" ? [item.externalId] : item.reasonCode === "saldo_ausente" ? [item.workerId] : []))),
    conflicts: rows.flatMap(({ runId, item }) => (item.outcome === "conflicto" && runId !== applied?.id ? [item as TransferItem] : [])),
    unexplained: new Map([...copied].flatMap(([worker, { item, explanation }]) =>
      (item.detail.comparadoCon && !explanation ? [[worker, item as TransferItem] as const] : []))),
    explainedWithoutBalance: new Set(withoutBalance.map((row) => row.workerId!)),
  }
}

/** Lo que detiene la corrida antes de escribir. Una anomalía pasajera se despeja sola al día siguiente. */
async function findBlock(snapshot: HrSnapshot, grouped: GroupedSnapshot, today: string, previous: PreviousIssues): Promise<Block | null> {
  if (isIncomplete(snapshot)) return { reason: "lista_incompleta" }
  if (!snapshot.contracts.rows.some((contract) => contract.active)) return { reason: "sin_contratos_activos" }
  const accepted = await acceptedDrops(previous.appliedAt)
  const findDrop = (reason: TransferBlock, before: number, missing: number, ratio: number): Block | null =>
    (before >= FUSIBLE_MIN_BASE && missing > before * ratio && missing > (accepted.get(reason) ?? 0) ? { reason, drop: { missing, before } } : null)
  const current = new Map(grouped.current.map((person) => [person.workerId, person]))

  const contracts = await db.select({ workerId: hrContracts.workerId, externalId: hrContracts.externalId }).from(hrContracts)
    .where(and(eq(hrContracts.status, "vigente"), isNull(hrContracts.missingSince)))
  const left = contracts.filter(({ workerId, externalId }) => {
    if (current.has(workerId)) return false
    // Un finiquito o un plazo que venció explican la salida.
    const values = grouped.former.get(workerId)?.contracts.find((contract) => contract.externalId === externalId)?.values
    return !values || (values.status !== "finiquitado" && !(values.endsOn !== null && values.endsOn < today))
  })
  const countPeople = (rows: Array<{ workerId: string }>) => new Set(rows.map((row) => row.workerId)).size
  const people = findDrop("caida_de_personas", countPeople(contracts), countPeople(left), FUSIBLE_DROP_RATIO)
  if (people) return people

  const absences = (await db.select({ workerId: hrAbsences.workerId, externalId: hrAbsences.externalId }).from(hrAbsences)
    .where(and(eq(hrAbsences.status, "aprobada"), isNotNull(hrAbsences.externalId))))
    .filter((row) => current.has(row.workerId) && !previous.missing.has(row.externalId))
  const brought = new Set(grouped.current.flatMap((person) => person.absences.map((absence) => absence.externalId)))
  // Por separado: que falten todas las licencias no se nota entre las vacaciones, que son más.
  for (const { reason, prefix, list } of [
    { reason: "caida_de_vacaciones", prefix: "vac:", list: snapshot.vacations },
    { reason: "caida_de_ausencias", prefix: "aus:", list: snapshot.absences },
  ] as const) {
    const before = absences.filter(({ externalId }) => externalId!.startsWith(prefix))
    if (before.length > 0 && isEmpty(list)) return { reason: "lista_incompleta" }
    const missing = before.filter(({ externalId }) => !brought.has(externalId!) && isGone(externalId!, grouped))
    const drop = findDrop(reason, before.length, missing.length, MAX_MISSING_ABSENCES)
    if (drop) return drop
  }

  const openings = (await db.select({ workerId: hrVacationEntries.workerId, source: hrPeople.absencesSource }).from(hrVacationEntries)
    .innerJoin(hrPeople, eq(hrPeople.workerId, hrVacationEntries.workerId))
    .where(and(eq(hrVacationEntries.kind, "apertura"), eq(hrVacationEntries.bucket, "normal")))).filter((row) => current.has(row.workerId))
  if (openings.length > 0 && isEmpty(snapshot.balances)) return { reason: "lista_incompleta" }
  const renewed = openings.filter(({ workerId, source }) => source === "talana" && !previous.missing.has(workerId))
  return findDrop("caida_de_saldos", renewed.length, renewed.filter((row) => !current.get(row.workerId)!.balance).length, FUSIBLE_DROP_RATIO)
}

/** Las caídas que una persona revisó y aceptó, y cuánto faltaba. Valen hasta que una corrida aplique: si falta más, se detiene otra vez. */
async function acceptedDrops(appliedAt: string | null): Promise<ReadonlyMap<string | null, number>> {
  const rows = await db.select({ reason: hrTransferRuns.blockReason, summary: hrTransferRuns.summary }).from(hrTransferRuns).where(and(
    eq(hrTransferRuns.scope, "datos"), isNotNull(hrTransferRuns.blockAcceptedAt), appliedAt === null ? undefined : gt(hrTransferRuns.startedAt, appliedAt),
  ))
  const accepted = new Map<string | null, number>()
  for (const { reason, summary } of rows) {
    const { block } = summary as Partial<HrTransferSummary>
    accepted.set(reason, Math.max(accepted.get(reason) ?? 0, block?.missing ?? 0))
  }
  return accepted
}

/** El proceso murió a mitad de una corrida: que no figure corriendo para siempre. */
export async function closeAbandonedRuns(now: Date): Promise<void> {
  await db.update(hrTransferRuns).set({ status: "failed", errorCode: "HR_RUN_ABANDONED", finishedAt: now.toISOString() })
    .where(and(eq(hrTransferRuns.status, "running"), lt(hrTransferRuns.startedAt, new Date(now.getTime() - STALLED_AFTER_MS).toISOString())))
}

/* ── Persona por persona ──────────────────────────────────────────────────── */

interface Planned { state: PersonState; plan: PersonPlan }

async function simulatePerson(data: TalanaPersonData, ctx: PlanContext): Promise<Planned> {
  const state = await loadPersonState(db, data.workerId, false)
  return { state, plan: planPerson(state, data, ctx) }
}

function applyPerson(data: TalanaPersonData, ctx: PlanContext): Promise<Planned> {
  return db.transaction(async (tx) => {
    const state = await loadPersonState(tx, data.workerId, true)
    const plan = planPerson(state, data, ctx)
    await savePersonRows(tx, state, plan.rows, ctx.now)
    await keepForNextRun(tx, data.workerId, plan, ctx)
    const previousEmail = state.person?.personalEmail
    const email = plan.rows.person?.personalEmail
    // Taparlo no es cambiarlo.
    if (previousEmail && email !== previousEmail && !(email && isMaskedContact(email))) {
      await cancelInvitationsTo(tx, { workerId: data.workerId, email: previousEmail, userId: null, reason: "Cambió su correo personal" })
    }
    const changes = plan.items.filter((item) => item.outcome === "creado" || item.outcome === "actualizado" || item.outcome === "anulado")
    // Los movimientos de saldo que se quitan no salen como un cambio ni quedan en su ficha: aquí se pueden leer.
    const kept = new Set(plan.rows.entries.map((entry) => entry.id))
    const dropped = state.entries.filter((entry) => !kept.has(entry.id))
      .map(({ kind, bucket, days, effectiveOn }) => ({ tipo: kind, bolsa: bucket, dias: days, fecha: effectiveOn }))
    const source = plan.rows.person?.absencesSource ?? "talana"
    const switched = source !== (state.person?.absencesSource ?? "talana")
    if (changes.length > 0 || plan.confirmed > 0 || dropped.length > 0 || switched) {
      const changed = (entity: TransferItem["entity"]) => changes.filter((item) => item.entity === entity).length || undefined
      await recordAudit({
        userId: null, userEmail: TALANA_SYSTEM_EMAIL, action: state.person ? "update" : "create", entityType: "hr_person", entityId: data.workerId,
        worksiteId: state.worksiteId, reason: "Traslado desde Talana",
        newState: {
          campos: changes.find((item) => item.entity === "persona" && item.detail.campos)?.detail.campos,
          contratos: changed("contrato"), vacaciones: changed("vacaciones"), ausencias: changed("ausencia"),
          enviosConfirmados: plan.confirmed || undefined, movimientosDeSaldoQuitados: dropped.length > 0 ? dropped : undefined,
          ausenciasEn: switched ? source : undefined,
        },
      }, tx)
    }
    return { state, plan }
  })
}

/**
 * Lo que la corrida siguiente ya no vería si ésta se corta, porque su ficha quedó al día: los campos que cambiaron en los
 * dos lados, y la diferencia del saldo inicial, que ya se renovó con el de Talana (también cuando deja de haberla).
 * `saveItems` lo reemplaza por la lista completa.
 */
async function keepForNextRun(tx: Tx, workerId: string, plan: PersonPlan, ctx: PlanContext): Promise<void> {
  const before = ctx.unexplained.get(workerId)
  const balance = plan.items.find(({ detail }) => detail.comparadoCon) ?? (before && { ...before, detail: { comparadoCon: null } })
  const kept = [...plan.items.filter((item) => item.outcome === "conflicto"), ...(balance ? [balance] : [])]
  if (kept.length > 0) await tx.insert(hrTransferItems).values(kept.map((item) => ({ id: `hritem-${nanoid()}`, runId: ctx.runId, ...item })))
}

/** Lo que tenía pendiente quien cambió de jefatura pasa a la nueva. Que falle no deshace el traslado: mañana se revisa otra vez. */
async function rerouteAfterNewManager(workerIds: string[]): Promise<void> {
  if (workerIds.length === 0) return
  try {
    const { notify } = await reroutePendingAbsences(db, workerIds)
    await notify()
  } catch (error) {
    logger.error("[rrhh] no se pudieron reasignar las solicitudes por cambio de jefatura", { code: errorCodeOf(error) })
  }
}

/* ── Resultado ────────────────────────────────────────────────────────────── */

function startSummary(grouped: GroupedSnapshot, contacts: ContactMode): HrTransferSummary {
  const count = (key: (typeof TRANSFER_KEYS)[number]) => ({ ...grouped.counts[key], created: 0, updated: 0, unchanged: 0, voided: 0 })
  return {
    personas: count("personas"), contratos: count("contratos"), saldos: count("saldos"), vacaciones: count("vacaciones"), ausencias: count("ausencias"),
    balanceCheck: { compared: 0, equal: 0, different: 0 }, comparison: { onlyInTalana: 0, onlyInChome: 0, confirmed: 0 },
    contactMasked: contacts === "masked", requests: 0, durationMs: 0,
  }
}

function addToSummary(summary: HrTransferSummary, data: TalanaPersonData, plan: PersonPlan): void {
  for (const key of TRANSFER_KEYS) {
    const { created, updated, unchanged, voided } = plan.counts[key]
    summary[key].created += created
    summary[key].updated += updated
    summary[key].voided += voided
    // Lo de quien ya no trabaja se contó entre lo que queda fuera.
    if (data.current) summary[key].unchanged += unchanged
  }
  if (plan.balance) {
    summary.balanceCheck.compared++
    summary.balanceCheck[plan.balance]++
  }
  summary.comparison.confirmed += plan.confirmed
  summary.comparison.onlyInTalana += plan.items.filter((item) => item.reasonCode === "solo_en_talana").length
  summary.comparison.onlyInChome += plan.items.filter((item) => item.reasonCode === "solo_en_chome").length
}

/** La misma diferencia de otra corrida: misma cosa, mismo motivo y misma huella. */
const sameItem = (item: { entity: string; externalId: string | null; workerId: string | null; reasonCode: string | null; fingerprint: string | null }) =>
  [item.entity, item.externalId ?? item.workerId, item.reasonCode, item.fingerprint].join("|")

/** Cuántas diferencias no estaban en la corrida anterior y cuántas fichas tienen un conflicto que no se ha avisado. */
interface FreshItems { differences: number; conflicts: number }

/** Guarda los ítems con la explicación que ya tuvieran. */
async function saveItems(tx: Tx, runId: string, mode: HrTransferMode, items: TransferItem[]): Promise<FreshItems> {
  const { entity, externalId, workerId, reasonCode, fingerprint, explanation, explainedAt, explainedByUserId } = hrTransferItems
  const explained = await tx.selectDistinctOn([entity, externalId, workerId, reasonCode, fingerprint],
    { entity, externalId, workerId, reasonCode, fingerprint, explanation, explainedAt, explainedByUserId })
    .from(hrTransferItems).where(isNotNull(explanation))
    .orderBy(entity, externalId, workerId, reasonCode, fingerprint, desc(explainedAt))
  const explanations = new Map(explained.map((row) => [sameItem(row), row]))
  const [previous] = await tx.select({ id: hrTransferRuns.id }).from(hrTransferRuns)
    .where(and(eq(hrTransferRuns.scope, "datos"), ne(hrTransferRuns.id, runId), inArray(hrTransferRuns.status, ["success", "partial"])))
    .orderBy(desc(hrTransferRuns.startedAt)).limit(1)
  const seen = new Set(previous
    ? (await tx.select({ entity, externalId, workerId, reasonCode, fingerprint }).from(hrTransferItems).where(eq(hrTransferItems.runId, previous.id))).map(sameItem)
    : [])

  const rows = items.map((item) => {
    const known = explanations.get(sameItem(item))
    return {
      id: `hritem-${nanoid()}`, runId, ...item,
      explanation: known?.explanation ?? null, explainedAt: known?.explainedAt ?? null, explainedByUserId: known?.explainedByUserId ?? null,
    }
  })
  await tx.delete(hrTransferItems).where(eq(hrTransferItems.runId, runId))
  for (let start = 0; start < rows.length; start += CHUNK) await tx.insert(hrTransferItems).values(rows.slice(start, start + CHUNK))
  const fresh = rows.filter((row) => !row.explanation && !seen.has(sameItem(row)))
  // Al aplicar, un conflicto se ve una sola vez: si se parece a uno de ayer o de una simulación, es otro y se avisa igual.
  const conflicts = (mode === "apply" ? rows : fresh).filter((row) => row.outcome === "conflicto")
  return {
    differences: fresh.filter((row) => row.outcome === "diferencia" || row.outcome === "rechazado").length,
    conflicts: new Set(conflicts.map((row) => row.workerId)).size,
  }
}

async function notifyNews(runId: string, today: string, { differences, conflicts }: FreshItems): Promise<void> {
  const changed = `${conflicts} ${pluralize(conflicts, "ficha cambió", "fichas cambiaron")} en Talana y en Chome`
  if (differences === 0) {
    await notifyProblem(
      runId, today, changed, "Chome conserva lo suyo. Si lo correcto es lo de Talana, corrige la ficha.", `/rrhh/traslado?vista=historial&traslado=${runId}`,
    )
    return
  }
  await notifyProblem(
    runId, today, differences === 1 ? "Hay una diferencia nueva con Talana" : `Hay ${differences} diferencias nuevas con Talana`,
    "Revísalas en Recursos Humanos › Traslado: corrígelas donde corresponda o explica por qué están bien."
      + (conflicts > 0 ? ` Además, ${changed}: Chome conserva lo suyo.` : ""),
    "/rrhh/traslado?vista=diferencias",
  )
}

async function notifyProblem(runId: string, today: string, title: string, body: string, entityHref = "/rrhh/traslado"): Promise<void> {
  await notifyManyUser(await getHrRecipientIds("rrhh:transfer:manage"), {
    type: "hr_transfer_problem", title, body, entityType: "hr_transfer", entityId: runId, entityHref, dedupeKey: `hr-transfer-problem:${today}`,
  })
}
