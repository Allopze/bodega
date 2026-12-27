/**
 * El traslado para la pantalla y el Excel: qué pasó, qué no calza y qué falta resolver. Sólo lee.
 *
 * El `detail` de un ítem no sale como se guardó: aquí pasa a palabras, y de qué es una ausencia reservada lo lee sólo quien
 * puede saberlo.
 */
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm"
import { db } from "@/db"
import { hrPeople, hrTransferItems, hrTransferRuns, talanaContracts, users, workers, worksites } from "@/db/schema"
import { BALANCE_TOLERANCE, roundDays } from "@/lib/hr/balance"
import { isReservedAbsence, visibleAbsenceLabel } from "@/lib/hr/catalog"
import { absencePeriod, daysText, formatDays } from "@/lib/hr/format"
import type { HrActor, HrTransferSummary } from "@/lib/hr/types"
import { isCronJobRunning } from "@/lib/services/cron-lock"
import { hrCan, selfBlock } from "@/lib/services/hr/actor"
import { requireTransferManager } from "@/lib/services/hr/talana-outbox"
import { formatDate, pluralize } from "@/lib/utils"
import { loadTalanaConfig } from "../talana-settings"
import type { AbsenceValues } from "./hr-mapping"
import { CHANGE_LABELS, ENTITY_LABELS, FIELD_LABELS, REASON_MESSAGES, type TransferBlock } from "./hr-messages"
import { BUCKETS, type Days } from "./hr-plan"
import { EXPLAINABLE_OUTCOMES, lastCompletedRun } from "./hr-review"
import { loadHrTransferSettings, type HrTransferSettings } from "./hr-settings"
import type { TransferEntity, TransferOutcome, TransferReason } from "./hr-snapshot"
import { HR_TRANSFER_JOB, type HrTransferMode } from "./hr-transfer"

/* ── Corridas ─────────────────────────────────────────────────────────────── */

export interface TransferRunView {
  id: string
  mode: HrTransferMode
  status: "running" | "success" | "partial" | "blocked" | "failed"
  startedAt: string
  /** La de cada mañana. */
  scheduled: boolean
  requestedBy: string | null
  block: TransferBlock | null
  blockAccepted: boolean
  errorCode: string | null
  /** Cuántas cosas cambió, o cambiaría. */
  changes: number
}

export interface TransferOverview {
  settings: HrTransferSettings
  /** Hay una clave con que leer Talana. */
  configured: boolean
  running: boolean
  runs: TransferRunView[]
  /** La última que llegó al final: de ahí salen las diferencias y lo que cambió. */
  completed: { id: string; mode: HrTransferMode; startedAt: string; summary: HrTransferSummary } | null
  /** Los contactos que hay en Chome están enmascarados. */
  contactsMasked: boolean
}

export const CHANGE_OUTCOMES = ["creado", "actualizado", "anulado"] as const satisfies readonly TransferOutcome[]
export const ISSUE_OUTCOMES = ["diferencia", "rechazado", "conflicto", "por_resolver"] as const satisfies readonly TransferOutcome[]

const RUNS_SHOWN = 30

const summaryOf = (run: { summary: Record<string, unknown> }) => run.summary as unknown as HrTransferSummary

export async function loadTransferOverview(actor: HrActor): Promise<TransferOverview> {
  requireTransferManager(actor)
  const [settings, talana, running, rows, completed, applied] = await Promise.all([
    loadHrTransferSettings(), loadTalanaConfig(), isCronJobRunning(HR_TRANSFER_JOB),
    db.select({ run: hrTransferRuns, requestedBy: users.name }).from(hrTransferRuns)
      .leftJoin(users, eq(users.id, hrTransferRuns.actorUserId))
      .where(eq(hrTransferRuns.scope, "datos")).orderBy(desc(hrTransferRuns.startedAt)).limit(RUNS_SHOWN),
    lastCompletedRun(db), lastCompletedRun(db, "apply"),
  ])
  const changes = new Map((await db.select({ runId: hrTransferItems.runId, count: sql<number>`count(*)::int` }).from(hrTransferItems)
    .where(and(inArray(hrTransferItems.runId, rows.map(({ run }) => run.id)), inArray(hrTransferItems.outcome, [...CHANGE_OUTCOMES])))
    .groupBy(hrTransferItems.runId)).map(({ runId, count }) => [runId, count]))

  return {
    settings, configured: talana.hasCredentials, running,
    runs: rows.map(({ run, requestedBy }) => {
      // Nadie la está corriendo: se cortó a la mitad.
      const abandoned = run.status === "running" && !running
      return {
        id: run.id, mode: run.mode as HrTransferMode, status: abandoned ? "failed" : run.status as TransferRunView["status"],
        startedAt: run.startedAt, scheduled: run.trigger === "cron", requestedBy,
        block: run.blockReason as TransferBlock | null, blockAccepted: run.blockAcceptedAt !== null,
        errorCode: abandoned ? "HR_RUN_ABANDONED" : run.errorCode, changes: changes.get(run.id) ?? 0,
      }
    }),
    completed: completed
      ? { id: completed.id, mode: completed.mode as HrTransferMode, startedAt: completed.startedAt, summary: summaryOf(completed) }
      : null,
    contactsMasked: !!applied && summaryOf(applied).contactMasked,
  }
}

/** Para quien se quedó mirando: si sigue corriendo y, si no, cómo terminó la última. */
export async function transferProgress(actor: HrActor): Promise<{ running: boolean; status: string | null }> {
  requireTransferManager(actor)
  const running = await isCronJobRunning(HR_TRANSFER_JOB)
  const [last] = await db.select({ status: hrTransferRuns.status }).from(hrTransferRuns)
    .where(eq(hrTransferRuns.scope, "datos")).orderBy(desc(hrTransferRuns.startedAt)).limit(1)
  return { running, status: last?.status ?? null }
}

/* ── Ítems ────────────────────────────────────────────────────────────────── */

export interface TransferItemView {
  id: string
  outcome: TransferOutcome
  entity: TransferEntity
  reason: TransferReason | null
  /** Qué pasa y qué hacer. */
  label: string
  help: string | null
  /** De qué se trata: «Saldo de vacaciones», «Licencia médica». */
  subject: string
  detail: string | null
  workerId: string | null
  /** Tiene ficha que abrir: se crea la primera vez que se aplica. */
  hasFile: boolean
  name: string
  rut: string | null
  worksiteName: string | null
  explanation: { text: string; by: string | null; at: string } | null
  canExplain: boolean
  canBring: boolean
}

type ItemRow = typeof hrTransferItems.$inferSelect

export async function listTransferItems(actor: HrActor, runId: string, outcomes: readonly TransferOutcome[]): Promise<TransferItemView[]> {
  requireTransferManager(actor)
  const rows = await db.select({
    item: hrTransferItems, firstName: workers.firstName, lastName: workers.lastName, rut: workers.rut, worksiteName: worksites.name,
    explainedBy: users.name, fileOf: hrPeople.workerId,
  }).from(hrTransferItems)
    .leftJoin(workers, eq(workers.id, hrTransferItems.workerId))
    .leftJoin(hrPeople, eq(hrPeople.workerId, hrTransferItems.workerId))
    .leftJoin(worksites, eq(worksites.id, workers.worksiteId))
    .leftJoin(users, eq(users.id, hrTransferItems.explainedByUserId))
    .where(and(eq(hrTransferItems.runId, runId), inArray(hrTransferItems.outcome, [...outcomes])))
    .orderBy(
      asc(hrTransferItems.reasonCode), asc(workers.lastName), asc(workers.firstName), sql`${hrTransferItems.detail} ->> 'desde'`, asc(hrTransferItems.id),
    )
  const unknown = await namesInTalana(rows.flatMap(({ item }) => (item.workerId ? [] : personNumber(item) ?? [])))
  const canSeeReserved = hrCan(actor, "rrhh:health:view")

  return rows.map(({ item, firstName, lastName, rut, worksiteName, explainedBy, fileOf }) => {
    const outcome = item.outcome as TransferOutcome
    const reason = item.reasonCode as TransferReason | null
    const number = personNumber(item)
    const inTalana = number === null ? undefined : unknown.get(number)
    const bringing = reason === "solo_en_talana" ? whyNotBring(actor, item, canSeeReserved) : null
    return {
      id: item.id, outcome, entity: item.entity as TransferEntity, reason,
      label: reason ? REASON_MESSAGES[reason].label : CHANGE_LABELS[outcome] ?? "",
      help: bringing ?? (reason && REASON_MESSAGES[reason].help),
      subject: reason === "solo_en_talana"
        ? visibleAbsenceLabel((item.detail as { ausencia: AbsenceValues }).ausencia, canSeeReserved) : ENTITY_LABELS[item.entity as TransferEntity],
      detail: detailText(item),
      workerId: item.workerId,
      hasFile: fileOf !== null,
      name: item.workerId ? `${firstName} ${lastName}` : inTalana?.name ?? (number === null ? "Sin identificar" : `Persona ${number} de Talana`),
      rut: item.workerId ? rut : inTalana?.rut ?? null,
      worksiteName,
      explanation: item.explanation && item.explainedAt ? { text: item.explanation, by: explainedBy, at: item.explainedAt } : null,
      canExplain: item.fingerprint !== null && EXPLAINABLE_OUTCOMES.some((explainable) => explainable === outcome),
      canBring: reason === "solo_en_talana" && bringing === null,
    }
  })
}

/** Quien no está en Trabajadores tiene su nombre en los contratos que baja la sincronización de cada mañana. */
async function namesInTalana(personIds: number[]) {
  if (personIds.length === 0) return new Map<number, { name: string; rut: string }>()
  const rows = await db.select({
    personId: talanaContracts.talanaPersonId, rut: talanaContracts.rut,
    firstName: talanaContracts.firstName, paternal: talanaContracts.lastNamePaternal, maternal: talanaContracts.lastNameMaternal,
  }).from(talanaContracts).where(inArray(talanaContracts.talanaPersonId, personIds))
  return new Map(rows.map(({ personId, rut, ...name }) =>
    [personId!, { rut, name: [name.firstName, name.paternal, name.maternal].filter(Boolean).join(" ") || `Persona ${personId} de Talana` }]))
}

const personNumber = (item: ItemRow) => (item.externalId?.startsWith("per:") ? Number(item.externalId.slice("per:".length)) : null)

/** Las mismas reglas de `bringAbsenceToChome`: lo que no se puede hacer no se ofrece, y se dice quién puede. */
function whyNotBring(actor: HrActor, item: ItemRow, canSeeReserved: boolean): string | null {
  const own = item.workerId && selfBlock(actor, item.workerId, "Es tuya: pídele a otra persona de Recursos Humanos que la traiga.")
  if (own) return own
  const { ausencia } = item.detail as { ausencia: AbsenceValues }
  return isReservedAbsence(ausencia) && !canSeeReserved ? "Es una ausencia reservada: la trae alguien que pueda ver de qué es." : null
}

/* ── El detalle, en palabras ──────────────────────────────────────────────── */

interface Span { desde: string; hasta: string | null; dias?: number }

const sentence = (parts: Array<string | false | null | undefined>, separator = ". ") => parts.filter(Boolean).join(separator)

const spanText = ({ desde, hasta, dias }: Span) => sentence([
  hasta === null ? `Desde el ${formatDate(desde)}` : absencePeriod({ startsOn: desde, endsOn: hasta, unit: "dias" }),
  dias !== undefined && daysText(dias),
], ", ")

/** «12,5 días y 2 progresivos». */
const daysOf = ({ normal, progresivo }: Days) =>
  sentence([daysText(normal), progresivo !== 0 && `${formatDays(progresivo)} ${pluralize(progresivo, "progresivo")}`], " y ")

function balanceText({ chome, talana, diferencia }: { chome: Days; talana: Days; diferencia: Days }): string {
  return sentence(BUCKETS.filter((bucket) => Math.abs(diferencia[bucket]) > BALANCE_TOLERANCE).map((bucket) => {
    const partly = roundDays(talana[bucket] - chome[bucket]) !== diferencia[bucket]
    return `${bucket === "progresivo" ? "Progresivos: " : ""}${daysText(chome[bucket])} en Chome y ${formatDays(talana[bucket])} en Talana`
      // El resto lo explican ausencias que ya están en la lista.
      + (partly ? `, ${formatDays(Math.abs(diferencia[bucket]))} sin explicar` : "")
  }))
}

function detailText(item: ItemRow): string | null {
  const detail = item.detail as Partial<Span & Days> & Record<string, unknown>
  switch (item.reasonCode as TransferReason | null) {
    case "saldo_distinto":
      return balanceText(item.detail as unknown as Parameters<typeof balanceText>[0])
    case "dias_distintos": {
      const { chome, talana, ...span } = item.detail as unknown as Span & { chome: number; talana: number }
      return `${spanText(span)}: ${daysText(talana)} en Talana, ${formatDays(chome)} al contarlos en Chome`
    }
    case "distinta_en_talana": {
      const { campos, chome, talana } = item.detail as unknown as { campos: string[]; chome: Span; talana: Span }
      const [here, there] = [spanText(chome), spanText(talana)]
      return sentence([here === there ? here : `${here} en Chome y ${there} en Talana`, campos.includes("tipo") && "No es del mismo tipo"])
    }
  }
  const fields = Array.isArray(detail.campos) && detail.campos.map((field: string) => FIELD_LABELS[field] ?? field).join(", ")
  const text = sentence([
    detail.desde !== undefined && spanText(detail as Span),
    // Un saldo inicial nuevo, y los días de quien ya no trabaja.
    typeof detail.al === "string" && `${daysOf(detail.talana as Days)} al ${formatDate(detail.al)}`,
    detail.normal !== undefined && daysOf(detail as Days),
  ])
  if (fields) return text ? `${text}. Cambió: ${fields}` : fields.charAt(0).toUpperCase() + fields.slice(1)
  // Sin más que decir, el número con que se busca allá.
  return text || (item.externalId && personNumber(item) === null ? `N.º ${item.externalId.split(":")[1]} en Talana` : null)
}
