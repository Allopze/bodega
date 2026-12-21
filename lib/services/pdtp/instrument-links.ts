/**
 * lib/services/pdtp/instrument-links.ts
 *
 * Servicio de vínculos entre actividades del PDTP e instrumentos nativos de los
 * submódulos. Es el único camino de escritura de `pdtp_activity_instrument_links`,
 * el mismo desde el PDTP (vincular un instrumento a la actividad) y desde el
 * submódulo (vincular una actividad al instrumento).
 *
 * Reglas (plan de vinculación bidireccional):
 *
 * - Vincular crea o reutiliza la compatibilidad (`pdtp_accreditation_bindings`)
 *   y abre un vínculo con faena opcional y vigencia. Un binding nuevo nace
 *   `linked`; uno `catalog` existente se reutiliza tal cual.
 * - Cada operación bloquea la fila de la actividad (`FOR UPDATE`) y recalcula la
 *   huella de sus vínculos abiertos. Repetir un vínculo idéntico devuelve
 *   `{ changed: false }` antes de comparar huellas; si la huella esperada no
 *   coincide, `PdtpLinkConflictError` y no se escribe nada.
 * - Permisos, en los dos sentidos: `prevention:pdtp:program:manage` más el
 *   `configurePermission` del destino de la actividad. Un vínculo con faena
 *   exige la faena en el alcance; «todas las faenas» exige alcance global.
 * - Un vínculo nunca se borra: se cierra (`validUntil` exclusivo). `validFrom`
 *   no puede caer en un mes con cierre de período vigente.
 * - Vincular un instrumento que todavía no está vigente está permitido: reserva
 *   el vínculo y la actividad queda «Pendiente de habilitación».
 * - Todo escribe auditoría (`pdtp_activity_instrument_link`).
 */

import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm"
import type { Session } from "next-auth"
import { db, type DB, type Tx } from "@/db"
import {
  pdtpAccreditationBindings,
  pdtpActivities,
  pdtpActivityExecutionConfigs,
  pdtpActivityInstrumentLinks,
  pdtpActivityWorksiteExclusions,
  pdtpCatalogActivities,
  pdtpCatalogActivityRevisions,
  pdtpPeriodClosures,
  pdtpProgramWorksites,
  pdtpPrograms,
  worksites,
} from "@/db/schema"
import { recordAudit } from "@/lib/audit"
import { serviceWorksiteScope } from "@/lib/auth/scope"
import { nanoid } from "@/lib/id"
import { formatDate, todayInChile } from "@/lib/utils"
import { ensurePdtpCompatibilityBindingTx, loadPdtpLegacyActivityNumbers } from "./accreditation-bindings"
import { getPdtpExecutionConnector, listPdtpExecutionConnectors, type PdtpExecutionConnector } from "./connectors"
import {
  describePdtpInstruments,
  loadPdtpInstrumentOwnWorksites,
  pdtpProgramVisibleSql,
  resolvePdtpInstrumentKind,
  type PdtpInstrumentAccess,
  type PdtpScopeIds,
} from "./instrument-catalog"
import {
  PdtpLinkConflictError,
  PdtpLinkForbiddenError,
  PdtpLinkValidationError,
  pdtpInstrumentKey,
  pdtpLinkSetFingerprint,
  samePdtpInstrument,
  type PdtpActivityCandidate,
  type PdtpActivityLinkSummary,
  type PdtpActivitySearchInput,
  type PdtpActivitySearchPage,
  type PdtpBindingEventType,
  type PdtpCatalogBindingSummary,
  type PdtpInstrumentKind,
  type PdtpInstrumentRef,
  type PdtpInstrumentSummary,
  type PdtpLinkBatchApplyInput,
  type PdtpLinkBatchApplyResult,
  type PdtpLinkBatchPreviewRow,
  type PdtpLinkBatchRow,
  type PdtpLinkBatchRowStatus,
  type PdtpLinkInstrumentInput,
  type PdtpLinkOperationResult,
  type PdtpLinkOrigin,
  type PdtpLinkState,
  type PdtpReplaceInstrumentLinkInput,
  type PdtpUnlinkInstrumentInput,
} from "./instrument-links-contract"
import {
  loadPdtpActivityLinkOverviews,
  loadPdtpLinkRows,
  summarizePdtpLinkRows,
} from "./link-state"
import { pdtpMonthLabel } from "./period-guard"
import { pdtpActivityDisplayTitleSql } from "./activity-title-sql"

type Client = DB | Tx

export { PdtpLinkConflictError, PdtpLinkForbiddenError, PdtpLinkValidationError }

/* ── Actor ─────────────────────────────────────────────────────────────── */

export type PdtpLinkAccess = PdtpInstrumentAccess

/** Quién escribe: su identidad, su alcance de faenas y sus permisos. */
export type PdtpLinkActor = {
  userId: string
  userEmail?: string
  access: PdtpLinkAccess
}

/** Actor a partir de la sesión autenticada (alcance de faenas y permisos del rol). */
export function pdtpLinkActorFromSession(session: Session): PdtpLinkActor {
  return {
    userId: session.user.id,
    userEmail: session.user.email ?? undefined,
    access: { scope: serviceWorksiteScope(session), permissions: session.user.permissions ?? [] },
  }
}

const MANAGE_PERMISSION = "prevention:pdtp:program:manage"
const MAX_BATCH_ROWS = 200
const MIN_REASON_LENGTH = 10
const MAX_TEXT_LENGTH = 1000
const NOT_VISIBLE = "La actividad no existe o está fuera de tu alcance."
const NO_DESTINATION = "Esta actividad todavía no tiene un destino operativo configurado: configúralo antes de vincular un instrumento."
const BLOCKED_PROGRAM_STATUSES = new Set(["archived", "rejected", "closed"])

/* ── Contexto de una actividad ─────────────────────────────────────────── */

type LinkContext = {
  activity: { id: string; programId: string; n: number; status: string; title: string; catalogActivityId: string | null }
  program: { id: string; year: number; version: number; status: string; yearClosedAt: string | null; periodStart: string | null; periodEnd: string | null }
  connectorKey: string | null
  /** `pdtp_activity_execution_configs.accreditation_mode`: sólo `instrument` (o histórico, `null`) admite vínculos. */
  accreditationMode: string | null
  operatingWorksiteIds: string[]
  excludedWorksiteIds: Set<string>
  openLinks: Array<{ id: string; bindingId: string; worksiteId: string | null; requirementKey: string | null }>
}

type ClosureRow = { programId: string; worksiteId: string; year: number; month: number }

type BindingRow = { id: string; sourceType: string; sourceId: string; eventType: string; catalogActivityId: string; isActive: boolean }

/** Todo lo que la evaluación necesita saber de la base, leído de una vez para un conjunto de filas. */
type EvaluationCache = {
  contexts: Map<string, LinkContext>
  instruments: Map<string, PdtpInstrumentSummary>
  /** Faena propia de los instrumentos que pertenecen a una sola (planes de emergencia), sólo los visibles. */
  ownWorksites: Map<string, string>
  bindings: BindingRow[]
  closures: ClosureRow[]
}

type EvaluationRequest = {
  activityId: string
  instrument: PdtpInstrumentRef
  worksiteId?: string | null
  requirementKey?: string | null
  validFrom?: string | null
}

async function loadContexts(client: Client, activityIds: readonly string[]): Promise<Map<string, LinkContext>> {
  const ids = [...new Set(activityIds)]
  const contexts = new Map<string, LinkContext>()
  if (ids.length === 0) return contexts
  const activities = await client.select({
    id: pdtpActivities.id,
    programId: pdtpActivities.programId,
    n: pdtpActivities.n,
    status: pdtpActivities.status,
    title: pdtpActivityDisplayTitleSql,
    catalogActivityId: pdtpActivities.catalogActivityId,
    programYear: pdtpPrograms.year,
    programVersion: pdtpPrograms.version,
    programStatus: pdtpPrograms.status,
    yearClosedAt: pdtpPrograms.yearClosedAt,
    periodStart: pdtpPrograms.periodStart,
    periodEnd: pdtpPrograms.periodEnd,
    appliesToAllWorksites: pdtpPrograms.appliesToAllWorksites,
    connectorKey: pdtpActivityExecutionConfigs.destinationConnectorKey,
    accreditationMode: pdtpActivityExecutionConfigs.accreditationMode,
  }).from(pdtpActivities)
    .innerJoin(pdtpPrograms, eq(pdtpPrograms.id, pdtpActivities.programId))
    .leftJoin(pdtpActivityExecutionConfigs, eq(pdtpActivityExecutionConfigs.activityId, pdtpActivities.id))
    .where(inArray(pdtpActivities.id, ids))
  if (activities.length === 0) return contexts

  const programIds = [...new Set(activities.map((row) => row.programId))]
  const [members, activeWorksites, exclusions, openLinks] = await Promise.all([
    client.select({ programId: pdtpProgramWorksites.programId, worksiteId: pdtpProgramWorksites.worksiteId })
      .from(pdtpProgramWorksites)
      .where(and(inArray(pdtpProgramWorksites.programId, programIds), eq(pdtpProgramWorksites.isActive, true))),
    client.select({ id: worksites.id }).from(worksites).where(eq(worksites.isActive, true)),
    client.select({ activityId: pdtpActivityWorksiteExclusions.activityId, worksiteId: pdtpActivityWorksiteExclusions.worksiteId })
      .from(pdtpActivityWorksiteExclusions).where(inArray(pdtpActivityWorksiteExclusions.activityId, ids)),
    client.select({
      id: pdtpActivityInstrumentLinks.id,
      activityId: pdtpActivityInstrumentLinks.activityId,
      bindingId: pdtpActivityInstrumentLinks.bindingId,
      worksiteId: pdtpActivityInstrumentLinks.worksiteId,
      requirementKey: pdtpActivityInstrumentLinks.requirementKey,
    }).from(pdtpActivityInstrumentLinks)
      .where(and(inArray(pdtpActivityInstrumentLinks.activityId, ids), isNull(pdtpActivityInstrumentLinks.validUntil)))
      .orderBy(asc(pdtpActivityInstrumentLinks.createdAt), asc(pdtpActivityInstrumentLinks.id)),
  ])
  const active = new Set(activeWorksites.map((row) => row.id))
  const membersByProgram = new Map<string, string[]>()
  for (const member of members) {
    membersByProgram.set(member.programId, [...(membersByProgram.get(member.programId) ?? []), member.worksiteId])
  }

  for (const row of activities) {
    const memberIds = membersByProgram.get(row.programId) ?? []
    const operating = memberIds.length > 0
      ? memberIds.filter((id) => active.has(id))
      : row.appliesToAllWorksites ? [...active] : []
    contexts.set(row.id, {
      activity: { id: row.id, programId: row.programId, n: row.n, status: row.status, title: row.title, catalogActivityId: row.catalogActivityId },
      program: {
        id: row.programId, year: row.programYear, version: row.programVersion, status: row.programStatus,
        yearClosedAt: row.yearClosedAt, periodStart: row.periodStart, periodEnd: row.periodEnd,
      },
      connectorKey: row.connectorKey ?? null,
      accreditationMode: row.accreditationMode ?? null,
      operatingWorksiteIds: operating,
      excludedWorksiteIds: new Set(exclusions.filter((item) => item.activityId === row.id).map((item) => item.worksiteId)),
      openLinks: openLinks
        .filter((link) => link.activityId === row.id)
        .map((link) => ({ id: link.id, bindingId: link.bindingId, worksiteId: link.worksiteId, requirementKey: link.requirementKey })),
    })
  }
  return contexts
}

async function buildEvaluationCache(client: Client, requests: readonly EvaluationRequest[], access: PdtpLinkAccess): Promise<EvaluationCache> {
  const contexts = await loadContexts(client, requests.map((request) => request.activityId))
  const refs = requests.map((request) => request.instrument)
  const instruments = await describePdtpInstruments(refs, access, client)

  const sourceIds = [...new Set(refs.map((ref) => ref.sourceId))]
  const sourceTypes = [...new Set(refs.map((ref) => ref.sourceType))]
  const bindings: BindingRow[] = sourceIds.length === 0 ? [] : await client.select({
    id: pdtpAccreditationBindings.id,
    sourceType: pdtpAccreditationBindings.sourceType,
    sourceId: pdtpAccreditationBindings.sourceId,
    eventType: pdtpAccreditationBindings.eventType,
    catalogActivityId: pdtpAccreditationBindings.catalogActivityId,
    isActive: pdtpAccreditationBindings.isActive,
  }).from(pdtpAccreditationBindings).where(and(
    inArray(pdtpAccreditationBindings.sourceType, sourceTypes),
    inArray(pdtpAccreditationBindings.sourceId, sourceIds),
  ))

  const programIds = [...new Set([...contexts.values()].map((context) => context.program.id))]
  const closures = await loadClosedPeriods(client, programIds)
  // Sólo se consulta la faena propia de lo que el actor puede ver: lo invisible no debe filtrarse por esta vía.
  const visibleRefs = refs.filter((ref) => instruments.has(pdtpInstrumentKey(ref)))
  const ownWorksites = await loadPdtpInstrumentOwnWorksites(visibleRefs, client)
  return { contexts, instruments, ownWorksites, bindings, closures }
}

/** Meses con cierre vigente (`closed`) de los programas dados. */
async function loadClosedPeriods(client: Client, programIds: readonly string[]): Promise<ClosureRow[]> {
  if (programIds.length === 0) return []
  return client.select({
    programId: pdtpPeriodClosures.programId,
    worksiteId: pdtpPeriodClosures.worksiteId,
    year: pdtpPeriodClosures.year,
    month: pdtpPeriodClosures.month,
  }).from(pdtpPeriodClosures).where(and(
    inArray(pdtpPeriodClosures.programId, [...programIds]),
    eq(pdtpPeriodClosures.status, "closed"),
  ))
}

/* ── Evaluación (en memoria, sin escribir) ─────────────────────────────── */

type Evaluation =
  | { outcome: "not_found" | "forbidden" | "incompatible" | "conflict"; message: string; context: LinkContext | null }
  | { outcome: "already_linked"; context: LinkContext; linkId: string; fingerprint: string }
  | {
    outcome: "ready"
    context: LinkContext
    connector: PdtpExecutionConnector
    kind: PdtpInstrumentKind
    instrument: PdtpInstrumentSummary
    worksiteId: string | null
    requirementKey: string | null
    validFrom: string
    fingerprint: string
  }

function fingerprintOfContext(context: LinkContext): string {
  return pdtpLinkSetFingerprint(context.openLinks.map((link) => link.id))
}

function programVisible(context: LinkContext, scope: PdtpScopeIds): boolean {
  if (scope === "all") return true
  return context.operatingWorksiteIds.some((id) => scope.includes(id))
}

function isRealDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const [year, month, day] = value.split("-").map(Number) as [number, number, number]
  const parsed = new Date(Date.UTC(year, month - 1, day))
  return parsed.getUTCFullYear() === year && parsed.getUTCMonth() === month - 1 && parsed.getUTCDate() === day
}

/**
 * Permiso de administrar vínculos sobre esta actividad: el del programa y el de
 * configuración del destino. Devuelve el mensaje de rechazo o `null`.
 */
function manageDenial(access: PdtpLinkAccess, connector: PdtpExecutionConnector | undefined): string | null {
  if (!access.permissions.includes(MANAGE_PERMISSION)) {
    return "No tienes permiso para administrar el programa de trabajo, así que no puedes cambiar sus vinculaciones."
  }
  if (connector && !access.permissions.includes(connector.configurePermission)) {
    return `No tienes permiso para configurar ${connector.label}, así que no puedes vincular sus instrumentos a una actividad.`
  }
  return null
}

function worksiteDenial(access: PdtpLinkAccess, worksiteId: string | null): string | null {
  if (worksiteId === null) {
    return access.scope === "all"
      ? null
      : "Vincular a todas las faenas requiere alcance sobre todas ellas. Elige una faena de tu alcance."
  }
  if (access.scope !== "all" && !access.scope.includes(worksiteId)) return "Esa faena está fuera de tu alcance."
  return null
}

/** Período del programa: el declarado o, si falta, el año calendario del programa. */
function programPeriod(context: LinkContext): { start: string; end: string } {
  return {
    start: context.program.periodStart ?? `${context.program.year}-01-01`,
    end: context.program.periodEnd ?? `${context.program.year}-12-31`,
  }
}

/** Desde cuándo rige un vínculo sin fecha explícita: hoy; si el programa todavía no empieza, desde su inicio. */
function defaultValidFrom(context: LinkContext, today: string): string {
  const { start } = programPeriod(context)
  return today < start ? start : today
}

/**
 * Primer mes con cierre vigente entre `from` y `to` (ambos incluidos; si `to`
 * es anterior, sólo el mes de `from`), para la faena o, sin faena, para
 * cualquiera del programa.
 */
function firstClosedMonth(
  context: LinkContext,
  worksiteId: string | null,
  from: string,
  to: string,
  closures: readonly ClosureRow[],
): { year: number; month: number } | null {
  const end = to < from ? from : to
  const [endYear, endMonth] = end.split("-").map(Number) as [number, number]
  let [year, month] = from.split("-").map(Number) as [number, number]
  while (year < endYear || (year === endYear && month <= endMonth)) {
    const closed = closures.some((closure) =>
      closure.programId === context.program.id
      && closure.year === year
      && closure.month === month
      && (worksiteId === null || closure.worksiteId === worksiteId))
    if (closed) return { year, month }
    month += 1
    if (month > 12) { month = 1; year += 1 }
  }
  return null
}

function closedMonthSuffix(worksiteId: string | null): string {
  return worksiteId ? " para esta faena" : ""
}

/** Mensaje si un vínculo que rige desde `validFrom` toca un mes cerrado entre esa fecha y hoy. */
function linkPeriodClosedMessage(context: LinkContext, worksiteId: string | null, validFrom: string, today: string, closures: readonly ClosureRow[]): string | null {
  const closed = firstClosedMonth(context, worksiteId, validFrom, today, closures)
  if (!closed) return null
  return `El mes de ${pdtpMonthLabel(closed.year, closed.month)} está cerrado${closedMonthSuffix(worksiteId)}: un vínculo que rige desde el ${formatDate(validFrom)} cambiaría cómo se cuenta un período cerrado. Elige una fecha posterior a ese cierre o reábrelo con un motivo.`
}

/** Mensaje si cerrar un vínculo con `validUntil` cae dentro de un mes cerrado del alcance del vínculo. */
function unlinkPeriodClosedMessage(context: LinkContext, worksiteId: string | null, validUntil: string, closures: readonly ClosureRow[]): string | null {
  const closed = firstClosedMonth(context, worksiteId, validUntil, validUntil, closures)
  if (!closed) return null
  return `El mes de ${pdtpMonthLabel(closed.year, closed.month)} está cerrado${closedMonthSuffix(worksiteId)}: desvincular desde el ${formatDate(validUntil)} cambiaría cómo se cuenta un período cerrado. Reábrelo con un motivo y vuelve a intentar.`
}

const MODE_REASONS: Record<string, string> = {
  manual: "Esta actividad se acredita con una constancia: cambia su forma de acreditar para vincular un instrumento.",
  native_event: "Esta actividad se acredita con un evento del sistema: cambia su forma de acreditar para vincular un instrumento.",
}

function evaluateLink(cache: EvaluationCache, request: EvaluationRequest, actor: PdtpLinkActor, today: string): Evaluation {
  const context = cache.contexts.get(request.activityId)
  if (!context || !programVisible(context, actor.access.scope)) {
    return { outcome: "not_found", message: NOT_VISIBLE, context: null }
  }
  const connector = getPdtpExecutionConnector(context.connectorKey)
  // Un plan de emergencia es de una sola faena: sin faena elegida, el vínculo es de la faena del plan.
  const ownWorksite = cache.ownWorksites.get(pdtpInstrumentKey(request.instrument)) ?? null
  const worksiteId = request.worksiteId ?? ownWorksite

  // «Todas las faenas» sin alcance global se rechaza, salvo que el instrumento ni siquiera sea visible para quien
  // lo pide (un plan de otra faena): ahí corresponde «no encontrado», no un reclamo por una faena que no eligió.
  const instrumentVisible = cache.instruments.has(pdtpInstrumentKey(request.instrument))
  const denial = manageDenial(actor.access, connector)
    ?? (worksiteId === null && !instrumentVisible ? null : worksiteDenial(actor.access, worksiteId))
  if (denial) return { outcome: "forbidden", message: denial, context }

  if (context.activity.status !== "active") {
    return { outcome: "incompatible", message: "La actividad fue retirada y no admite nuevos vínculos.", context }
  }
  if (BLOCKED_PROGRAM_STATUSES.has(context.program.status) || context.program.yearClosedAt) {
    return { outcome: "incompatible", message: "Este programa ya no admite cambios en sus vinculaciones.", context }
  }
  const modeReason = context.accreditationMode ? MODE_REASONS[context.accreditationMode] : undefined
  if (modeReason) return { outcome: "incompatible", message: modeReason, context }
  if (!connector) return { outcome: "incompatible", message: NO_DESTINATION, context }

  const kind = connector.instrumentKinds.find((item) => item.sourceType === request.instrument.sourceType && item.eventType === request.instrument.eventType)
  if (!kind) {
    const admitted = [...new Set(connector.instrumentKinds.map((item) => item.label))]
    const resolved = resolvePdtpInstrumentKind(request.instrument)
    return {
      outcome: "incompatible",
      message: admitted.length > 0
        ? `${resolved?.kind.label ?? "Ese instrumento"} no puede acreditar esta actividad: su destino es ${connector.label}, que admite ${admitted.join(" o ").toLowerCase()}.`
        : `Esta actividad se acredita desde ${connector.label}, que no tiene instrumentos que vincular.`,
      context,
    }
  }
  const catalogActivityId = context.activity.catalogActivityId
  if (!catalogActivityId) {
    return { outcome: "incompatible", message: "Esta actividad no viene del catálogo del programa, así que no se le puede vincular un instrumento.", context }
  }

  if (ownWorksite !== null && worksiteId !== ownWorksite) {
    const planWorksite = cache.instruments.get(pdtpInstrumentKey(request.instrument))?.worksiteNames?.[0]
    return {
      outcome: "incompatible",
      message: `Un plan de emergencia pertenece a una sola faena${planWorksite ? ` (${planWorksite})` : ""}: sólo puede vincularse a esa faena.`,
      context,
    }
  }

  if (worksiteId !== null) {
    if (!context.operatingWorksiteIds.includes(worksiteId)) {
      return { outcome: "incompatible", message: "Esa faena no forma parte del programa de esta actividad.", context }
    }
    if (context.excludedWorksiteIds.has(worksiteId)) {
      return { outcome: "incompatible", message: "Esta actividad está excluida en esa faena.", context }
    }
  }

  const requirementKey = request.requirementKey?.trim() || null
  if (requirementKey !== null && requirementKey.length > 60) {
    return { outcome: "incompatible", message: "La clave del requisito admite hasta 60 caracteres.", context }
  }

  // Idempotencia: el mismo instrumento ya vigente en el mismo alcance no cambia nada.
  const binding = cache.bindings.find((row) =>
    row.sourceType === request.instrument.sourceType
    && row.sourceId === request.instrument.sourceId
    && row.eventType === request.instrument.eventType
    && row.catalogActivityId === catalogActivityId)
  if (binding) {
    const open = context.openLinks.find((link) => link.bindingId === binding.id && link.worksiteId === worksiteId)
    if (open) {
      if (open.requirementKey === requirementKey) {
        return { outcome: "already_linked", context, linkId: open.id, fingerprint: fingerprintOfContext(context) }
      }
      return {
        outcome: "conflict",
        message: "Este instrumento ya está vinculado a la actividad con otro requisito. Desvincúlalo antes de volver a vincularlo.",
        context,
      }
    }
  }

  const instrument = cache.instruments.get(pdtpInstrumentKey(request.instrument))
  if (!instrument) return { outcome: "not_found", message: "El instrumento ya no existe.", context }

  const period = programPeriod(context)
  const requested = request.validFrom?.trim() || null
  if (requested !== null && !isRealDate(requested)) {
    return { outcome: "incompatible", message: "La fecha desde la que rige el vínculo no es válida.", context }
  }
  const periodText = `${formatDate(period.start)} al ${formatDate(period.end)}`
  if (requested !== null && (requested < period.start || requested > period.end)) {
    return { outcome: "incompatible", message: `La fecha desde la que rige el vínculo debe estar dentro del período del programa (${periodText}).`, context }
  }
  const validFrom = requested ?? defaultValidFrom(context, today)
  if (validFrom > period.end) {
    return { outcome: "incompatible", message: `El período de este programa ya terminó (${periodText}): indica una fecha dentro de él.`, context }
  }
  const closed = linkPeriodClosedMessage(context, worksiteId, validFrom, today, cache.closures)
  if (closed) return { outcome: "incompatible", message: closed, context }

  return {
    outcome: "ready",
    context,
    connector,
    kind,
    instrument,
    worksiteId,
    requirementKey,
    validFrom,
    fingerprint: fingerprintOfContext(context),
  }
}

function throwForEvaluation(evaluation: Evaluation): never {
  if (evaluation.outcome === "forbidden") throw new PdtpLinkForbiddenError(evaluation.message)
  if (evaluation.outcome === "conflict") throw new PdtpLinkConflictError(evaluation.message)
  if (evaluation.outcome === "not_found" || evaluation.outcome === "incompatible") throw new PdtpLinkValidationError(evaluation.message)
  throw new Error("Estado de evaluación inesperado.")
}

/* ── Datos para refrescar las pantallas afectadas ──────────────────────── */

/** Programas de las actividades dadas: lo que las acciones refrescan tras escribir. */
export async function listPdtpProgramIdsOfActivities(activityIds: readonly string[], client: Client = db): Promise<string[]> {
  if (activityIds.length === 0) return []
  const rows = await client.select({ programId: pdtpActivities.programId }).from(pdtpActivities)
    .where(inArray(pdtpActivities.id, [...new Set(activityIds)]))
  return [...new Set(rows.map((row) => row.programId))]
}

/** Programa e instrumento de un vínculo (aunque esté cerrado), o `null` si no existe. */
export async function getPdtpLinkRevalidationFacts(
  linkId: string,
  client: Client = db,
): Promise<{ programId: string; instrument: PdtpInstrumentRef } | null> {
  const link = await readLink(client, linkId)
  return link
    ? { programId: link.programId, instrument: { sourceType: link.sourceType, sourceId: link.sourceId, eventType: link.eventType as PdtpBindingEventType } }
    : null
}

/* ── Escritura ─────────────────────────────────────────────────────────── */

async function lockActivities(tx: Tx, activityIds: readonly string[]): Promise<void> {
  const ids = [...new Set(activityIds)].sort()
  if (ids.length === 0) return
  await tx.execute(sql`SELECT id FROM ${pdtpActivities} WHERE id IN (${sql.join(ids.map((id) => sql`${id}`), sql`, `)}) ORDER BY id FOR UPDATE`)
}

async function openLinkIds(client: Client, activityId: string): Promise<string[]> {
  const rows = await client.select({ id: pdtpActivityInstrumentLinks.id }).from(pdtpActivityInstrumentLinks)
    .where(and(eq(pdtpActivityInstrumentLinks.activityId, activityId), isNull(pdtpActivityInstrumentLinks.validUntil)))
  return rows.map((row) => row.id)
}

async function currentFingerprint(client: Client, activityId: string): Promise<string> {
  return pdtpLinkSetFingerprint(await openLinkIds(client, activityId))
}

function cleanReason(reason: string | null | undefined): string | null {
  const text = reason?.trim()
  return text ? text.slice(0, MAX_TEXT_LENGTH) : null
}

function requireReason(reason: string | null | undefined, what: string): string {
  const text = reason?.trim() ?? ""
  if (text.length < MIN_REASON_LENGTH) {
    throw new PdtpLinkValidationError(`Escribe el motivo ${what} (al menos ${MIN_REASON_LENGTH} caracteres).`)
  }
  return text.slice(0, MAX_TEXT_LENGTH)
}

function entityCode(context: LinkContext): string {
  return `PDTP ${context.program.year} v${context.program.version} · N°${context.activity.n}`
}

async function insertOpenLink(
  tx: Tx,
  ready: Extract<Evaluation, { outcome: "ready" }>,
  actor: PdtpLinkActor,
  options: { origin: PdtpLinkOrigin; reason: string | null },
): Promise<{ linkId: string; bindingId: string }> {
  const { context } = ready
  const bindingId = await ensurePdtpCompatibilityBindingTx(tx, {
    instrument: ready.instrument.ref,
    catalogActivityId: context.activity.catalogActivityId!,
    actorUserId: actor.userId,
  })
  const linkId = `pdtp-link-${nanoid()}`
  const now = new Date().toISOString()
  await tx.insert(pdtpActivityInstrumentLinks).values({
    id: linkId,
    programId: context.program.id,
    activityId: context.activity.id,
    bindingId,
    worksiteId: ready.worksiteId,
    requirementKey: ready.requirementKey,
    validFrom: ready.validFrom,
    validUntil: null,
    origin: options.origin,
    reason: options.reason,
    createdByUserId: actor.userId,
    createdAt: now,
  })
  await recordAudit({
    userId: actor.userId,
    userEmail: actor.userEmail,
    action: "create",
    entityType: "pdtp_activity_instrument_link",
    entityId: linkId,
    entityCode: entityCode(context),
    newState: {
      programId: context.program.id,
      activityId: context.activity.id,
      bindingId,
      instrument: ready.instrument.ref,
      instrumentName: ready.instrument.name,
      worksiteId: ready.worksiteId,
      requirementKey: ready.requirementKey,
      validFrom: ready.validFrom,
      origin: options.origin,
    },
    reason: options.reason ?? undefined,
    worksiteId: ready.worksiteId,
  }, tx)
  // Mantener la caché coherente para las filas siguientes del mismo lote.
  context.openLinks.push({ id: linkId, bindingId, worksiteId: ready.worksiteId, requirementKey: ready.requirementKey })
  return { linkId, bindingId }
}

type StoredLink = {
  id: string
  programId: string
  activityId: string
  bindingId: string
  worksiteId: string | null
  requirementKey: string | null
  validFrom: string
  validUntil: string | null
  sourceType: string
  sourceId: string
  eventType: string
}

async function readLink(client: Client, linkId: string): Promise<StoredLink | null> {
  const [row] = await client.select({
    id: pdtpActivityInstrumentLinks.id,
    programId: pdtpActivityInstrumentLinks.programId,
    activityId: pdtpActivityInstrumentLinks.activityId,
    bindingId: pdtpActivityInstrumentLinks.bindingId,
    worksiteId: pdtpActivityInstrumentLinks.worksiteId,
    requirementKey: pdtpActivityInstrumentLinks.requirementKey,
    validFrom: pdtpActivityInstrumentLinks.validFrom,
    validUntil: pdtpActivityInstrumentLinks.validUntil,
    sourceType: pdtpAccreditationBindings.sourceType,
    sourceId: pdtpAccreditationBindings.sourceId,
    eventType: pdtpAccreditationBindings.eventType,
  }).from(pdtpActivityInstrumentLinks)
    .innerJoin(pdtpAccreditationBindings, eq(pdtpAccreditationBindings.id, pdtpActivityInstrumentLinks.bindingId))
    .where(eq(pdtpActivityInstrumentLinks.id, linkId))
    .limit(1)
  return row ?? null
}

/** Fecha de cierre (`validUntil`, exclusiva): hoy, y nunca antes del inicio del vínculo. */
function closingDate(link: Pick<StoredLink, "validFrom">, today: string): string {
  return link.validFrom > today ? link.validFrom : today
}

/** Cierra un vínculo con `validUntil = hoy` (exclusivo); nunca antes de su inicio. */
async function closeLink(
  tx: Tx,
  link: StoredLink,
  context: LinkContext,
  actor: PdtpLinkActor,
  reason: string,
  today: string,
): Promise<string> {
  const validUntil = closingDate(link, today)
  const now = new Date().toISOString()
  await tx.update(pdtpActivityInstrumentLinks).set({
    validUntil,
    endedAt: now,
    endedByUserId: actor.userId,
    endReason: reason,
  }).where(and(eq(pdtpActivityInstrumentLinks.id, link.id), isNull(pdtpActivityInstrumentLinks.validUntil)))
  await recordAudit({
    userId: actor.userId,
    userEmail: actor.userEmail,
    action: "update",
    entityType: "pdtp_activity_instrument_link",
    entityId: link.id,
    entityCode: entityCode(context),
    oldState: {
      activityId: link.activityId,
      bindingId: link.bindingId,
      instrument: { sourceType: link.sourceType, sourceId: link.sourceId, eventType: link.eventType },
      worksiteId: link.worksiteId,
      validFrom: link.validFrom,
      validUntil: null,
    },
    newState: { validUntil },
    reason,
    worksiteId: link.worksiteId,
  }, tx)
  context.openLinks = context.openLinks.filter((item) => item.id !== link.id)
  return validUntil
}

/**
 * Vincula un instrumento a una actividad dentro de la transacción del llamador
 * (la usa también el alta de una actividad con «Vincular ahora»).
 */
export async function linkPdtpInstrumentInTransaction(
  tx: Tx,
  input: PdtpLinkInstrumentInput & { origin?: PdtpLinkOrigin },
  actor: PdtpLinkActor,
): Promise<PdtpLinkOperationResult> {
  await lockActivities(tx, [input.activityId])
  const cache = await buildEvaluationCache(tx, [input], actor.access)
  const evaluation = evaluateLink(cache, input, actor, todayInChile())

  if (evaluation.outcome === "already_linked") {
    return { linkId: evaluation.linkId, changed: false, fingerprint: evaluation.fingerprint }
  }
  if (evaluation.outcome !== "ready") throwForEvaluation(evaluation)
  if (input.expectedFingerprint && input.expectedFingerprint !== evaluation.fingerprint) throw new PdtpLinkConflictError()

  const { linkId } = await insertOpenLink(tx, evaluation, actor, { origin: input.origin ?? "manual", reason: cleanReason(input.reason) })
  return { linkId, changed: true, fingerprint: await currentFingerprint(tx, input.activityId) }
}

export async function linkPdtpInstrument(input: PdtpLinkInstrumentInput, actor: PdtpLinkActor): Promise<PdtpLinkOperationResult> {
  return db.transaction((tx) => linkPdtpInstrumentInTransaction(tx, input, actor))
}

/** Carga un vínculo, bloquea su actividad y lo relee: lo que cambió mientras esperaba el bloqueo ya se ve. */
async function lockAndLoadLink(tx: Tx, linkId: string): Promise<{ link: StoredLink; context: LinkContext }> {
  const first = await readLink(tx, linkId)
  if (!first) throw new PdtpLinkValidationError("El vínculo no existe.")
  await lockActivities(tx, [first.activityId])
  const link = await readLink(tx, linkId)
  if (!link) throw new PdtpLinkValidationError("El vínculo no existe.")
  const context = (await loadContexts(tx, [link.activityId])).get(link.activityId)
  if (!context) throw new PdtpLinkValidationError("La actividad del vínculo no existe.")
  return { link, context }
}

function assertCanChangeExisting(link: StoredLink, context: LinkContext, actor: PdtpLinkActor): void {
  if (!programVisible(context, actor.access.scope)) throw new PdtpLinkValidationError("El vínculo no existe o está fuera de tu alcance.")
  const denial = manageDenial(actor.access, getPdtpExecutionConnector(context.connectorKey)) ?? worksiteDenial(actor.access, link.worksiteId)
  if (denial) throw new PdtpLinkForbiddenError(denial)
}

export async function unlinkPdtpInstrumentInTransaction(
  tx: Tx,
  input: PdtpUnlinkInstrumentInput,
  actor: PdtpLinkActor,
): Promise<PdtpLinkOperationResult> {
  const reason = requireReason(input.reason, "de la desvinculación")
  const { link, context } = await lockAndLoadLink(tx, input.linkId)
  assertCanChangeExisting(link, context, actor)

  const fingerprint = fingerprintOfContext(context)
  // Ya cerrado: repetir la petición no cambia nada.
  if (link.validUntil !== null) return { linkId: link.id, changed: false, fingerprint }
  // La historia de un programa cerrado o archivado no se reescribe: ni siquiera cerrando un vínculo.
  if (context.program.status === "archived" || context.program.status === "closed" || context.program.yearClosedAt) {
    throw new PdtpLinkValidationError(`Este programa está ${context.program.status === "archived" ? "archivado" : "cerrado"}: su historia no se reescribe, así que sus vínculos ya no se pueden cambiar.`)
  }
  if (input.expectedFingerprint && input.expectedFingerprint !== fingerprint) throw new PdtpLinkConflictError()

  const today = todayInChile()
  const closedMessage = unlinkPeriodClosedMessage(context, link.worksiteId, closingDate(link, today), await loadClosedPeriods(tx, [context.program.id]))
  if (closedMessage) throw new PdtpLinkValidationError(closedMessage)

  await closeLink(tx, link, context, actor, reason, today)
  return { linkId: link.id, changed: true, fingerprint: await currentFingerprint(tx, link.activityId) }
}

/** Desvincula: cierra el vínculo con `validUntil = hoy`. Lo ya contado en el pasado no se reescribe. */
export async function unlinkPdtpInstrument(input: PdtpUnlinkInstrumentInput, actor: PdtpLinkActor): Promise<PdtpLinkOperationResult> {
  return db.transaction((tx) => unlinkPdtpInstrumentInTransaction(tx, input, actor))
}

/** Cambia el instrumento de un vínculo: cierra el actual y abre el nuevo en la misma transacción. */
export async function replacePdtpInstrumentLink(input: PdtpReplaceInstrumentLinkInput, actor: PdtpLinkActor): Promise<PdtpLinkOperationResult> {
  const reason = requireReason(input.reason, "del cambio")
  return db.transaction(async (tx) => {
    const { link, context } = await lockAndLoadLink(tx, input.linkId)
    assertCanChangeExisting(link, context, actor)

    const fingerprint = fingerprintOfContext(context)
    if (link.validUntil !== null) {
      throw new PdtpLinkConflictError("Este vínculo ya se cerró mientras lo editabas. Revisa los cambios y vuelve a intentar.")
    }
    if (samePdtpInstrument({ sourceType: link.sourceType, sourceId: link.sourceId, eventType: link.eventType as PdtpBindingEventType }, input.instrument)) {
      return { linkId: link.id, changed: false, fingerprint }
    }
    if (input.expectedFingerprint && input.expectedFingerprint !== fingerprint) throw new PdtpLinkConflictError()

    const today = todayInChile()
    // Misma regla que vincular: hoy o, si el programa todavía no empieza, su inicio. El nuevo vínculo rige
    // desde la misma fecha en que se cierra el anterior (que, si nunca llegó a regir, queda con vigencia vacía).
    const changeDate = closingDate(link, defaultValidFrom(context, today))
    const request: EvaluationRequest = {
      activityId: link.activityId,
      instrument: input.instrument,
      worksiteId: link.worksiteId,
      requirementKey: link.requirementKey,
      validFrom: changeDate,
    }
    const cache = await buildEvaluationCache(tx, [request], actor.access)
    const evaluation = evaluateLink(cache, request, actor, today)
    if (evaluation.outcome !== "ready" && evaluation.outcome !== "already_linked") throwForEvaluation(evaluation)
    const closedMessage = unlinkPeriodClosedMessage(context, link.worksiteId, changeDate, cache.closures)
    if (closedMessage) throw new PdtpLinkValidationError(closedMessage)

    await closeLink(tx, link, cache.contexts.get(link.activityId)!, actor, reason, changeDate)
    const linkId = evaluation.outcome === "already_linked"
      ? evaluation.linkId
      : (await insertOpenLink(tx, evaluation, actor, { origin: "manual", reason })).linkId
    return { linkId, changed: true, fingerprint: await currentFingerprint(tx, link.activityId) }
  })
}

/* ── Lote ──────────────────────────────────────────────────────────────── */

const OUTCOME_STATUS: Record<Evaluation["outcome"], PdtpLinkBatchRowStatus> = {
  ready: "ready",
  already_linked: "already_linked",
  conflict: "conflict",
  incompatible: "incompatible",
  forbidden: "forbidden",
  not_found: "not_found",
}

function activityLabel(context: LinkContext): string {
  return `${context.program.year} v${context.program.version} · N°${context.activity.n} ${context.activity.title}`
}

function instrumentLabel(instrument: PdtpInstrumentSummary): string {
  return [instrument.kindLabel, instrument.code, instrument.name].filter(Boolean).join(" · ")
}

function previewRowFor(row: PdtpLinkBatchRow, cache: EvaluationCache, evaluation: Evaluation): PdtpLinkBatchPreviewRow {
  const context = evaluation.context
  const instrument = cache.instruments.get(pdtpInstrumentKey(row.instrument)) ?? null
  const base = {
    activityId: row.activityId,
    instrument: row.instrument,
    worksiteId: row.worksiteId ?? null,
    activityLabel: context ? activityLabel(context) : null,
    instrumentLabel: instrument ? instrumentLabel(instrument) : null,
  }
  if (evaluation.outcome === "ready") {
    return { ...base, status: "ready", message: "Se vinculará.", fingerprint: evaluation.fingerprint }
  }
  if (evaluation.outcome === "already_linked") {
    return { ...base, status: "already_linked", message: "Ya estaba vinculado: no cambia nada.", fingerprint: evaluation.fingerprint }
  }
  return {
    ...base,
    status: OUTCOME_STATUS[evaluation.outcome],
    message: evaluation.message,
    // Una actividad fuera del alcance no revela ni su huella.
    fingerprint: context ? fingerprintOfContext(context) : null,
  }
}

function assertBatchSize(rows: readonly unknown[]): void {
  if (rows.length === 0) throw new PdtpLinkValidationError("Agrega al menos una fila al lote.")
  if (rows.length > MAX_BATCH_ROWS) throw new PdtpLinkValidationError(`Un lote admite hasta ${MAX_BATCH_ROWS} filas.`)
}

/**
 * Vista previa de un lote: qué pasaría con cada fila, sin escribir. Una fila
 * fuera del alcance de quien consulta se informa como no encontrada, sin
 * nombrar la actividad.
 */
export async function previewPdtpLinkBatch(
  rows: readonly PdtpLinkBatchRow[],
  actor: PdtpLinkActor,
  client: Client = db,
): Promise<PdtpLinkBatchPreviewRow[]> {
  assertBatchSize(rows)
  const cache = await buildEvaluationCache(client, rows, actor.access)
  const today = todayInChile()
  return rows.map((row) => previewRowFor(row, cache, evaluateLink(cache, row, actor, today)))
}

/**
 * Aplica un lote de forma atómica: se bloquean todas las actividades, se
 * revalidan permisos y huellas y, si alguna fila no puede aplicarse, no se
 * escribe ninguna. Las filas que ya estaban vinculadas no cuentan como error.
 */
export async function applyPdtpLinkBatch(input: PdtpLinkBatchApplyInput, actor: PdtpLinkActor): Promise<PdtpLinkBatchApplyResult> {
  assertBatchSize(input.rows)
  const reason = requireReason(input.reason, "del lote")

  return db.transaction(async (tx): Promise<PdtpLinkBatchApplyResult> => {
    await lockActivities(tx, input.rows.map((row) => row.activityId))
    const today = todayInChile()

    // Fase 1: validar todo contra el estado bloqueado, antes de escribir nada.
    const cache = await buildEvaluationCache(tx, input.rows, actor.access)
    const checked = input.rows.map((row) => {
      const evaluation = evaluateLink(cache, row, actor, today)
      if (evaluation.outcome === "ready" && row.expectedFingerprint && row.expectedFingerprint !== evaluation.fingerprint) {
        const stale: Evaluation = {
          outcome: "conflict",
          message: "Las vinculaciones de esta actividad cambiaron desde la vista previa. Revisa la fila y vuelve a confirmar.",
          context: evaluation.context,
        }
        return { row, evaluation: stale }
      }
      return { row, evaluation }
    })
    const failed = checked.some(({ evaluation }) => evaluation.outcome !== "ready" && evaluation.outcome !== "already_linked")
    if (failed) {
      return { ok: false, rows: checked.map(({ row, evaluation }) => previewRowFor(row, cache, evaluation)) }
    }

    // Fase 2: escribir. Se reevalúa cada fila con el estado ya modificado por las anteriores
    // (dos filas iguales no duplican: la segunda queda como ya vinculada). Los bloqueos siguen
    // tomados, así que lo validado en la fase 1 no puede haber cambiado.
    let applied = 0
    let unchanged = 0
    for (const row of input.rows) {
      const evaluation = evaluateLink(cache, row, actor, today)
      if (evaluation.outcome === "already_linked") {
        unchanged += 1
        continue
      }
      if (evaluation.outcome !== "ready") throwForEvaluation(evaluation)
      const { bindingId } = await insertOpenLink(tx, evaluation, actor, { origin: "batch", reason })
      // La compatibilidad recién creada no estaba en la caché: sin esto la fila repetida no se reconocería.
      if (!cache.bindings.some((binding) => binding.id === bindingId)) {
        cache.bindings.push({
          id: bindingId,
          sourceType: row.instrument.sourceType,
          sourceId: row.instrument.sourceId,
          eventType: row.instrument.eventType,
          catalogActivityId: evaluation.context.activity.catalogActivityId!,
          isActive: true,
        })
      }
      applied += 1
    }
    return { ok: true, applied, unchanged }
  })
}

/* ── Lecturas ──────────────────────────────────────────────────────────── */

/** Vínculos abiertos (y, si se pide, los cerrados) de una actividad, sólo de faenas del alcance. */
export async function listPdtpLinksForActivity(
  activityId: string,
  scope: PdtpScopeIds,
  options: { includeClosed?: boolean; permissions?: readonly string[]; client?: Client } = {},
): Promise<PdtpActivityLinkSummary[]> {
  const client = options.client ?? db
  const rows = await loadPdtpLinkRows(client, {
    where: eq(pdtpActivityInstrumentLinks.activityId, activityId),
    scope,
    includeClosed: options.includeClosed,
  })
  return summarizePdtpLinkRows(client, rows, { scope, permissions: options.permissions ?? [] })
}

/**
 * Vínculos de un instrumento: los operativos (por actividad) y los generales de
 * catálogo, que aplican en todo programa con la actividad y se muestran para
 * que nada quede oculto.
 */
export async function listPdtpLinksForInstrument(
  ref: PdtpInstrumentRef,
  scope: PdtpScopeIds,
  options: { includeClosed?: boolean; permissions?: readonly string[]; client?: Client } = {},
): Promise<{ links: PdtpActivityLinkSummary[]; catalogBindings: PdtpCatalogBindingSummary[] }> {
  const client = options.client ?? db
  const access: PdtpInstrumentAccess = { scope, permissions: options.permissions ?? [] }
  const rows = await loadPdtpLinkRows(client, {
    where: and(
      eq(pdtpAccreditationBindings.sourceType, ref.sourceType),
      eq(pdtpAccreditationBindings.sourceId, ref.sourceId),
      eq(pdtpAccreditationBindings.eventType, ref.eventType),
    ),
    scope,
    includeClosed: options.includeClosed,
  })
  const links = await summarizePdtpLinkRows(client, rows, access)

  const catalogRows = await client.select({
    bindingId: pdtpAccreditationBindings.id,
    catalogActivityId: pdtpAccreditationBindings.catalogActivityId,
    catalogCode: pdtpCatalogActivities.code,
    catalogTitle: pdtpCatalogActivityRevisions.title,
  }).from(pdtpAccreditationBindings)
    .innerJoin(pdtpCatalogActivities, eq(pdtpCatalogActivities.id, pdtpAccreditationBindings.catalogActivityId))
    .innerJoin(pdtpCatalogActivityRevisions, and(
      eq(pdtpCatalogActivityRevisions.catalogActivityId, pdtpCatalogActivities.id),
      eq(pdtpCatalogActivityRevisions.revision, pdtpCatalogActivities.currentRevision),
    ))
    .where(and(
      eq(pdtpAccreditationBindings.sourceType, ref.sourceType),
      eq(pdtpAccreditationBindings.sourceId, ref.sourceId),
      eq(pdtpAccreditationBindings.eventType, ref.eventType),
      eq(pdtpAccreditationBindings.isActive, true),
      eq(pdtpAccreditationBindings.applicationScope, "catalog"),
    ))
    .orderBy(asc(pdtpCatalogActivities.code))
  const instrument = (await describePdtpInstruments([ref], access, client)).get(pdtpInstrumentKey(ref))
  const catalogBindings: PdtpCatalogBindingSummary[] = instrument
    ? catalogRows.map((row) => ({ ...row, instrument }))
    : []
  return { links, catalogBindings }
}

/* ── Búsqueda de actividades candidatas ────────────────────────────────── */

const SEARCHABLE_PROGRAM_STATUSES = ["draft", "in_review", "active"] as const
const SEARCH_CAP_WITH_STATE_FILTER = 500
const DEFAULT_SEARCH_PAGE_SIZE = 20
const MAX_SEARCH_PAGE_SIZE = 50

/**
 * Por qué una actividad no admite este instrumento. `state` sólo viene cuando el
 * motivo es una falta de configuración: la actividad no puede mostrarse
 * «Configurada» junto a «todavía no tiene destino».
 */
function incompatibility(
  row: { connectorKey: string | null; catalogActivityId: string | null; accreditationMode: string | null },
  ref: PdtpInstrumentRef,
): { reason: string; state?: PdtpLinkState } | null {
  const modeReason = row.accreditationMode ? MODE_REASONS[row.accreditationMode] : undefined
  if (modeReason) return { reason: modeReason }
  const connector = getPdtpExecutionConnector(row.connectorKey)
  if (!connector) return { reason: NO_DESTINATION_SHORT, state: "invalid" }
  if (!row.catalogActivityId) return { reason: "No viene del catálogo del programa.", state: "invalid" }
  const admits = connector.instrumentKinds.some((kind) => kind.sourceType === ref.sourceType && kind.eventType === ref.eventType)
  if (admits) return null
  const resolved = resolvePdtpInstrumentKind(ref)
  const admitted = [...new Set(connector.instrumentKinds.map((kind) => kind.label))]
  return {
    reason: admitted.length > 0
      ? `Se acredita desde ${connector.label}, que admite ${admitted.join(" o ").toLowerCase()}${resolved ? `, no ${resolved.kind.label.toLowerCase()}` : ""}.`
      : `Se acredita desde ${connector.label}, que no tiene instrumentos que vincular.`,
  }
}

const NO_DESTINATION_SHORT = "Todavía no tiene un destino operativo configurado."

/**
 * Actividades a las que se puede vincular un instrumento, para el picker del
 * submódulo. Compatible = el destino de la actividad declara esa clase de
 * instrumento. Las incompatibles se devuelven (con su motivo) para que la
 * persona entienda por qué no puede elegirlas. Orden: compatibles primero,
 * después las que esperan vínculo, año y versión recientes primero. Paginado
 * en SQL; con filtro por estado derivado se evalúa sobre las primeras 500.
 */
export async function searchPdtpActivitiesForInstrument(
  input: PdtpActivitySearchInput,
  actor: PdtpLinkActor,
  client: Client = db,
): Promise<PdtpActivitySearchPage> {
  const scope = actor.access.scope
  const page = Math.max(1, Math.trunc(input.page ?? 1))
  const pageSize = Math.min(MAX_SEARCH_PAGE_SIZE, Math.max(1, Math.trunc(input.pageSize ?? DEFAULT_SEARCH_PAGE_SIZE)))
  const empty: PdtpActivitySearchPage = { items: [], page, hasMore: false }
  if (scope !== "all" && scope.length === 0) return empty
  const worksiteId = input.worksiteId ?? null
  if (worksiteId && scope !== "all" && !scope.includes(worksiteId)) return empty

  const stateFilter: PdtpLinkState | null = input.state && input.state !== "all" ? input.state : null
  const query = input.query?.trim() ?? ""
  const pattern = query ? `%${query.replace(/[\\%_]/g, (char) => `\\${char}`)}%` : null

  const compatibleKeys = listPdtpExecutionConnectors()
    .filter((connector) => connector.instrumentKinds.some((kind) => kind.sourceType === input.instrument.sourceType && kind.eventType === input.instrument.eventType))
    .map((connector) => connector.key)
  const compatibleRank = compatibleKeys.length > 0
    ? sql`CASE WHEN ${pdtpActivities.catalogActivityId} IS NOT NULL
      AND ${pdtpActivityExecutionConfigs.destinationConnectorKey} IN (${sql.join(compatibleKeys.map((key) => sql`${key}`), sql`, `)})
      AND (${pdtpActivityExecutionConfigs.accreditationMode} IS NULL OR ${pdtpActivityExecutionConfigs.accreditationMode} = 'instrument')
      THEN 0 ELSE 1 END`
    : sql`1`
  const pendingRank = sql`CASE WHEN ${pdtpActivityExecutionConfigs.accreditationMode} = 'instrument' AND NOT EXISTS (
    SELECT 1 FROM ${pdtpActivityInstrumentLinks} pl WHERE pl.activity_id = ${pdtpActivities.id} AND pl.valid_until IS NULL
  ) THEN 0 ELSE 1 END`

  const worksiteFilter = worksiteId
    ? sql`(
      (
        EXISTS (SELECT 1 FROM ${pdtpProgramWorksites} fw WHERE fw.program_id = ${pdtpActivities.programId} AND fw.is_active AND fw.worksite_id = ${worksiteId})
        OR (
          NOT EXISTS (SELECT 1 FROM ${pdtpProgramWorksites} fw2 WHERE fw2.program_id = ${pdtpActivities.programId} AND fw2.is_active)
          AND ${pdtpPrograms.appliesToAllWorksites}
        )
      )
      AND NOT EXISTS (SELECT 1 FROM ${pdtpActivityWorksiteExclusions} fx WHERE fx.activity_id = ${pdtpActivities.id} AND fx.worksite_id = ${worksiteId})
    )`
    : undefined

  const rows = await client.select({
    id: pdtpActivities.id,
    programId: pdtpActivities.programId,
    n: pdtpActivities.n,
    title: pdtpActivityDisplayTitleSql,
    catalogActivityId: pdtpActivities.catalogActivityId,
    catalogCode: pdtpCatalogActivities.code,
    programYear: pdtpPrograms.year,
    programVersion: pdtpPrograms.version,
    programStatus: pdtpPrograms.status,
    connectorKey: pdtpActivityExecutionConfigs.destinationConnectorKey,
    accreditationMode: pdtpActivityExecutionConfigs.accreditationMode,
  }).from(pdtpActivities)
    .innerJoin(pdtpPrograms, eq(pdtpPrograms.id, pdtpActivities.programId))
    .leftJoin(pdtpActivityExecutionConfigs, eq(pdtpActivityExecutionConfigs.activityId, pdtpActivities.id))
    .leftJoin(pdtpCatalogActivities, eq(pdtpCatalogActivities.id, pdtpActivities.catalogActivityId))
    .where(and(
      eq(pdtpActivities.status, "active"),
      inArray(pdtpPrograms.status, [...SEARCHABLE_PROGRAM_STATUSES]),
      input.year ? eq(pdtpPrograms.year, input.year) : undefined,
      input.programId ? eq(pdtpActivities.programId, input.programId) : undefined,
      pdtpProgramVisibleSql(scope, sql`${pdtpActivities.programId}`),
      worksiteFilter,
      pattern
        ? sql`(${pdtpActivityDisplayTitleSql} ILIKE ${pattern} OR ${pdtpActivities.activity} ILIKE ${pattern} OR ${pdtpCatalogActivities.code} ILIKE ${pattern} OR ${pdtpActivities.n}::text = ${query})`
        : undefined,
    ))
    .orderBy(
      compatibleRank,
      pendingRank,
      sql`${pdtpPrograms.year} DESC`,
      sql`${pdtpPrograms.version} DESC`,
      asc(pdtpActivities.n),
    )
    .limit(stateFilter ? SEARCH_CAP_WITH_STATE_FILTER : pageSize + 1)
    .offset(stateFilter ? 0 : (page - 1) * pageSize)

  const overviews = new Map((await loadPdtpActivityLinkOverviews(rows.map((row) => row.id), scope, {
    permissions: actor.access.permissions,
    client,
  })).map((overview) => [overview.activityId, overview]))

  const candidates: PdtpActivityCandidate[] = rows.flatMap((row) => {
    const overview = overviews.get(row.id)
    if (!overview) return []
    const incompatible = incompatibility(row, input.instrument)
    const worksiteList = overview.byWorksite.flatMap((entry) => entry.worksiteId ? [{ id: entry.worksiteId, name: entry.worksiteName ?? entry.worksiteId }] : [])
    return [{
      activityId: row.id,
      programId: row.programId,
      programYear: row.programYear,
      programVersion: row.programVersion,
      programStatus: row.programStatus,
      n: row.n,
      title: row.title,
      catalogCode: row.catalogCode,
      connectorKey: overview.connectorKey,
      connectorLabel: overview.connectorLabel,
      compatible: incompatible === null,
      incompatibleReason: incompatible?.reason ?? null,
      state: incompatible?.state ?? overview.state,
      alreadyLinked: overview.links.some((link) => samePdtpInstrument(link.instrument.ref, input.instrument)),
      worksites: worksiteList.length > 0 ? worksiteList : null,
      fingerprint: overview.fingerprint,
    }]
  })

  if (stateFilter) {
    const filtered = candidates.filter((candidate) => candidate.state === stateFilter)
    const start = (page - 1) * pageSize
    return { items: filtered.slice(start, start + pageSize), page, hasMore: filtered.length > start + pageSize }
  }
  return { items: candidates.slice(0, pageSize), page, hasMore: rows.length > pageSize }
}

/* ── A qué compromiso se imputa un hecho ───────────────────────────────── */

export type PdtpFactImputationInput = {
  instrument: PdtpInstrumentRef
  worksiteId: string
  /** AAAA-MM-DD; por omisión, hoy en Chile. */
  date?: string | null
}

export type PdtpFactImputationActivity = {
  activityId: string
  programId: string
  programYear: number
  n: number
  title: string
  /** Al Centro de vinculaciones, sólo para quien puede ver el programa de trabajo. */
  href: string | null
}

const VIEW_PERMISSION = "prevention:pdtp:view"
const FACT_PROGRAM_STATUSES = ["active", "draft", "in_review"] as const

/**
 * Qué actividades del programa contaría un hecho de este instrumento, en esa
 * faena y fecha (hoy, por omisión): la respuesta a «¿a qué compromiso se
 * imputa lo que voy a registrar?» antes de registrarlo.
 *
 * Es una explicación, no el motor: usa la misma regla de fondo —vínculo
 * operativo vigente en la fecha que cubra la faena, y, en una actividad
 * histórica, la compatibilidad de catálogo o los números heredados— sobre el
 * programa del año de la fecha. De ese año toma la versión activa; si todavía
 * no hay, la última en redacción o revisión (lo que se está planificando).
 * Las actividades que se acreditan con constancia o con un evento del sistema
 * no cuentan: no admiten instrumentos. Fuera del alcance de la persona, nada.
 */
export async function describePdtpFactImputation(
  input: PdtpFactImputationInput,
  access: PdtpLinkAccess,
  client: Client = db,
): Promise<PdtpFactImputationActivity[]> {
  const { instrument, worksiteId } = input
  if (access.scope !== "all" && !access.scope.includes(worksiteId)) return []
  const date = input.date?.trim() || todayInChile()
  if (!isRealDate(date)) throw new PdtpLinkValidationError("La fecha del hecho no es válida.")
  const year = Number(date.slice(0, 4))

  const [bindingRows, programs] = await Promise.all([
    client.select({
      id: pdtpAccreditationBindings.id,
      catalogActivityId: pdtpAccreditationBindings.catalogActivityId,
      applicationScope: pdtpAccreditationBindings.applicationScope,
      isActive: pdtpAccreditationBindings.isActive,
    }).from(pdtpAccreditationBindings).where(and(
      eq(pdtpAccreditationBindings.sourceType, instrument.sourceType),
      eq(pdtpAccreditationBindings.sourceId, instrument.sourceId),
      eq(pdtpAccreditationBindings.eventType, instrument.eventType),
    )),
    client.select({
      id: pdtpPrograms.id,
      year: pdtpPrograms.year,
      version: pdtpPrograms.version,
      status: pdtpPrograms.status,
      appliesToAllWorksites: pdtpPrograms.appliesToAllWorksites,
    }).from(pdtpPrograms).where(and(
      eq(pdtpPrograms.year, year),
      inArray(pdtpPrograms.status, [...FACT_PROGRAM_STATUSES]),
    )),
  ])
  const byVersion = [...programs].sort((a, b) => b.version - a.version)
  const program = byVersion.find((candidate) => candidate.status === "active") ?? byVersion[0]
  if (!program) return []

  const members = await client.select({ worksiteId: pdtpProgramWorksites.worksiteId }).from(pdtpProgramWorksites)
    .where(and(eq(pdtpProgramWorksites.programId, program.id), eq(pdtpProgramWorksites.isActive, true)))
  const operatesHere = members.length > 0 ? members.some((member) => member.worksiteId === worksiteId) : program.appliesToAllWorksites
  if (!operatesHere) return []

  const activities = await client.select({
    id: pdtpActivities.id,
    n: pdtpActivities.n,
    title: pdtpActivityDisplayTitleSql,
    catalogActivityId: pdtpActivities.catalogActivityId,
    accreditationMode: pdtpActivityExecutionConfigs.accreditationMode,
  }).from(pdtpActivities)
    .leftJoin(pdtpActivityExecutionConfigs, eq(pdtpActivityExecutionConfigs.activityId, pdtpActivities.id))
    .where(and(
      eq(pdtpActivities.programId, program.id),
      eq(pdtpActivities.status, "active"),
      // Una actividad excluida en la faena no recibe sus hechos.
      sql`NOT EXISTS (
        SELECT 1 FROM ${pdtpActivityWorksiteExclusions} imp_x
        WHERE imp_x.activity_id = ${pdtpActivities.id} AND imp_x.worksite_id = ${worksiteId}
      )`,
    ))
    .orderBy(asc(pdtpActivities.n))
  // Constancia y evento del sistema no admiten instrumentos; el modo `instrument` sólo cuenta por vínculo.
  const eligible = activities.filter((activity) => !activity.accreditationMode || activity.accreditationMode === "instrument")
  if (eligible.length === 0) return []

  const imputed = new Set<string>()

  // 1. Vínculo operativo vigente en la fecha que cubra la faena, sobre una compatibilidad activa de la misma actividad de catálogo.
  const activeBindings = new Map(bindingRows.filter((row) => row.isActive).map((row) => [row.id, row]))
  if (activeBindings.size > 0) {
    const openLinks = await client.select({
      activityId: pdtpActivityInstrumentLinks.activityId,
      bindingId: pdtpActivityInstrumentLinks.bindingId,
    }).from(pdtpActivityInstrumentLinks).where(and(
      inArray(pdtpActivityInstrumentLinks.activityId, eligible.map((activity) => activity.id)),
      inArray(pdtpActivityInstrumentLinks.bindingId, [...activeBindings.keys()]),
      sql`${pdtpActivityInstrumentLinks.validFrom} <= ${date}`,
      sql`(${pdtpActivityInstrumentLinks.validUntil} IS NULL OR ${pdtpActivityInstrumentLinks.validUntil} > ${date})`,
      sql`(${pdtpActivityInstrumentLinks.worksiteId} IS NULL OR ${pdtpActivityInstrumentLinks.worksiteId} = ${worksiteId})`,
    ))
    const catalogOfActivity = new Map(eligible.map((activity) => [activity.id, activity.catalogActivityId]))
    for (const link of openLinks) {
      if (activeBindings.get(link.bindingId)?.catalogActivityId === catalogOfActivity.get(link.activityId)) imputed.add(link.activityId)
    }
  }

  // 2. Actividad histórica: la compatibilidad de catálogo (aplica en todo programa con esa actividad de catálogo)...
  const catalogIds = new Set([...activeBindings.values()].filter((row) => row.applicationScope === "catalog").map((row) => row.catalogActivityId))
  for (const activity of eligible) {
    if (!activity.accreditationMode && activity.catalogActivityId && catalogIds.has(activity.catalogActivityId)) imputed.add(activity.id)
  }
  // ...y, si la fuente nunca tuvo un binding, los números que declaraba.
  if (bindingRows.length === 0) {
    const numbers = new Set(await loadPdtpLegacyActivityNumbers(client, instrument))
    for (const activity of eligible) {
      if (!activity.accreditationMode && numbers.has(activity.n)) imputed.add(activity.id)
    }
  }

  const canOpenCenter = access.permissions.includes(VIEW_PERMISSION)
  return eligible.filter((activity) => imputed.has(activity.id)).map((activity) => ({
    activityId: activity.id,
    programId: program.id,
    programYear: program.year,
    n: activity.n,
    title: activity.title,
    href: canOpenCenter
      ? `/prevencion/pdtp/${program.id}/habilitacion?pestana=actividades&actividad=${encodeURIComponent(activity.id)}`
      : null,
  }))
}

/* ── Copia de vínculos entre programas ─────────────────────────────────── */

/**
 * Arrastra los vínculos abiertos de un programa a otro, dentro de la
 * transacción de la copia.
 *
 * - `revision` (versión v+1 del mismo año): los mismos vínculos, con su misma
 *   vigencia, origen `revision`.
 * - `annual_copy` (programa del año siguiente): sólo los que siguen siendo
 *   válidos (compatibilidad activa, actividad de catálogo no retirada, faena
 *   todavía en el programa nuevo), con inicio en el comienzo del programa nuevo
 *   y origen `copy`.
 *
 * Nunca copia ejecuciones, firmas ni evidencias: sólo la relación.
 */
export async function copyPdtpInstrumentLinksTx(tx: Tx, input: {
  fromProgramId: string
  toProgramId: string
  mode: "revision" | "annual_copy"
  activityIdMap: Map<string, string>
  programStart: string
  actorUserId: string
}): Promise<{ copied: number; skipped: Array<{ activityN: number; reason: string }> }> {
  const sourceLinks = await tx.select({
    id: pdtpActivityInstrumentLinks.id,
    activityId: pdtpActivityInstrumentLinks.activityId,
    bindingId: pdtpActivityInstrumentLinks.bindingId,
    worksiteId: pdtpActivityInstrumentLinks.worksiteId,
    requirementKey: pdtpActivityInstrumentLinks.requirementKey,
    validFrom: pdtpActivityInstrumentLinks.validFrom,
    activityN: pdtpActivities.n,
    bindingActive: pdtpAccreditationBindings.isActive,
    bindingCatalogActivityId: pdtpAccreditationBindings.catalogActivityId,
    sourceType: pdtpAccreditationBindings.sourceType,
    sourceId: pdtpAccreditationBindings.sourceId,
    eventType: pdtpAccreditationBindings.eventType,
  }).from(pdtpActivityInstrumentLinks)
    .innerJoin(pdtpActivities, eq(pdtpActivities.id, pdtpActivityInstrumentLinks.activityId))
    .innerJoin(pdtpAccreditationBindings, eq(pdtpAccreditationBindings.id, pdtpActivityInstrumentLinks.bindingId))
    .where(and(eq(pdtpActivityInstrumentLinks.programId, input.fromProgramId), isNull(pdtpActivityInstrumentLinks.validUntil)))
    .orderBy(asc(pdtpActivities.n), asc(pdtpActivityInstrumentLinks.createdAt))
  const skipped: Array<{ activityN: number; reason: string }> = []
  if (sourceLinks.length === 0) return { copied: 0, skipped }

  const targetIds = [...new Set(sourceLinks.flatMap((link) => {
    const mapped = input.activityIdMap.get(link.activityId)
    return mapped ? [mapped] : []
  }))]
  const targetContexts = await loadContexts(tx, targetIds)
  const catalogIds = [...new Set(sourceLinks.map((link) => link.bindingCatalogActivityId))]
  const catalogRows = catalogIds.length === 0 ? [] : await tx.select({ id: pdtpCatalogActivities.id, status: pdtpCatalogActivities.status })
    .from(pdtpCatalogActivities).where(inArray(pdtpCatalogActivities.id, catalogIds))
  const retired = new Set(catalogRows.filter((row) => row.status === "retired").map((row) => row.id))
  const originLabel: PdtpLinkOrigin = input.mode === "revision" ? "revision" : "copy"
  const reason = input.mode === "revision"
    ? "Arrastrado desde la versión anterior del programa."
    : "Copiado desde el programa del año anterior."

  const instruments = await describePdtpInstruments(
    sourceLinks.map((link) => ({ sourceType: link.sourceType, sourceId: link.sourceId, eventType: link.eventType as PdtpBindingEventType })),
    { scope: "all", permissions: [] },
    tx,
  )

  let copied = 0
  const now = new Date().toISOString()
  for (const link of sourceLinks) {
    const targetId = input.activityIdMap.get(link.activityId)
    const target = targetId ? targetContexts.get(targetId) : undefined
    if (!targetId || !target) {
      skipped.push({ activityN: link.activityN, reason: "La actividad no se incluyó en el programa nuevo." })
      continue
    }
    // Una actividad que se acredita con constancia o con un evento del sistema no admite vínculos a instrumentos.
    if (target.accreditationMode && MODE_REASONS[target.accreditationMode]) {
      skipped.push({ activityN: link.activityN, reason: "La actividad del programa nuevo se acredita sin instrumento." }); continue
    }
    if (input.mode === "annual_copy") {
      if (!link.bindingActive) { skipped.push({ activityN: link.activityN, reason: "La compatibilidad del instrumento ya no está activa." }); continue }
      if (retired.has(link.bindingCatalogActivityId) || target.activity.status !== "active") {
        skipped.push({ activityN: link.activityN, reason: "La actividad de catálogo fue retirada." }); continue
      }
      if (target.activity.catalogActivityId !== link.bindingCatalogActivityId) {
        skipped.push({ activityN: link.activityN, reason: "La actividad del programa nuevo es otra actividad del catálogo." }); continue
      }
      if (link.worksiteId && !target.operatingWorksiteIds.includes(link.worksiteId)) {
        skipped.push({ activityN: link.activityN, reason: "La faena ya no forma parte del programa nuevo." }); continue
      }
      if (link.worksiteId && target.excludedWorksiteIds.has(link.worksiteId)) {
        skipped.push({ activityN: link.activityN, reason: "La actividad está excluida en esa faena del programa nuevo." }); continue
      }
      if (!instruments.has(pdtpInstrumentKey({ sourceType: link.sourceType, sourceId: link.sourceId, eventType: link.eventType as PdtpBindingEventType }))) {
        skipped.push({ activityN: link.activityN, reason: "El instrumento ya no existe." }); continue
      }
    }
    // Idempotente: si el destino ya tiene el vínculo abierto, no se repite.
    if (target.openLinks.some((open) => open.bindingId === link.bindingId && open.worksiteId === link.worksiteId)) continue

    const linkId = `pdtp-link-${nanoid()}`
    const validFrom = input.mode === "revision" ? link.validFrom : input.programStart
    await tx.insert(pdtpActivityInstrumentLinks).values({
      id: linkId,
      programId: input.toProgramId,
      activityId: targetId,
      bindingId: link.bindingId,
      worksiteId: link.worksiteId,
      requirementKey: link.requirementKey,
      validFrom,
      validUntil: null,
      origin: originLabel,
      reason,
      createdByUserId: input.actorUserId,
      createdAt: now,
    })
    target.openLinks.push({ id: linkId, bindingId: link.bindingId, worksiteId: link.worksiteId, requirementKey: link.requirementKey })
    await recordAudit({
      userId: input.actorUserId,
      action: "create",
      entityType: "pdtp_activity_instrument_link",
      entityId: linkId,
      entityCode: entityCode(target),
      newState: {
        programId: input.toProgramId,
        activityId: targetId,
        bindingId: link.bindingId,
        instrument: { sourceType: link.sourceType, sourceId: link.sourceId, eventType: link.eventType },
        worksiteId: link.worksiteId,
        validFrom,
        origin: originLabel,
        sourceLinkId: link.id,
      },
      reason,
      worksiteId: link.worksiteId,
    }, tx)
    copied += 1
  }
  return { copied, skipped }
}
