/**
 * lib/services/pdtp/link-state.ts
 *
 * Estado de configuración de una actividad frente a sus instrumentos: se
 * DERIVA siempre (nunca se guarda) de cómo se acredita la actividad, del
 * destino y de los vínculos operativos abiertos, por faena.
 *
 *   configured          acredita hoy.
 *   pending_link        falta vincular un instrumento para esa faena.
 *   pending_enablement  hay vínculo, pero ningún instrumento está vigente aún.
 *   manual              se acredita con constancia, sin instrumento.
 *   invalid             la configuración no puede acreditar (hay que corregirla).
 *
 * La función pura `derivePdtpActivityLinkState` no toca la base; los cargadores
 * en lote (`loadPdtpProgramLinkOverview`, `loadPdtpActivityLinkOverviews`)
 * arman sus entradas con un número fijo de consultas, sin N+1.
 */

import { and, asc, eq, inArray, isNull, sql, type SQL } from "drizzle-orm"
import { db, type DB, type Tx } from "@/db"
import {
  pdtpAccreditationBindings,
  pdtpActivities,
  pdtpActivityExecutionConfigs,
  pdtpActivityInstrumentLinks,
  pdtpActivityWorksiteExclusions,
  pdtpCatalogActivities,
  pdtpCatalogActivityRevisions,
  pdtpObligations,
  pdtpProgramWorksites,
  pdtpPrograms,
  pdtpScheduledInstances,
  users,
  worksites,
} from "@/db/schema"
import { instrumentNoun, withDefiniteArticle } from "@/lib/prevention/pdtp/accreditation-preview"
import { todayInChile } from "@/lib/utils"
import { getPdtpExecutionConnector, type PdtpExecutionConnector } from "./connectors"
import {
  describePdtpInstruments,
  pdtpLinkWorksiteVisibleSql,
  pdtpProgramVisibleSql,
  type PdtpInstrumentAccess,
  type PdtpScopeIds,
} from "./instrument-catalog"
import {
  PDTP_LINK_STATE_RANK,
  pdtpCompletionEventKey,
  pdtpInstrumentKey,
  pdtpLinkSetFingerprint,
  worstPdtpLinkState,
  type PdtpAccreditationMode,
  type PdtpActivityLinkOverview,
  type PdtpActivityLinkSummary,
  type PdtpBindingEventType,
  type PdtpCatalogBindingSummary,
  type PdtpInstrumentRef,
  type PdtpInstrumentSummary,
  type PdtpLinkOrigin,
  type PdtpLinkState,
  type PdtpLinkStateEntry,
} from "./instrument-links-contract"
import { pdtpActivityDisplayTitleSql } from "./activity-title-sql"
import type { PdtpFulfillmentCoverageIssue } from "./fulfillment"

type Client = DB | Tx

/* ── Derivación pura ───────────────────────────────────────────────────── */

export type PdtpLinkStateLinkInput = {
  linkId: string
  /** `null` = todas las faenas donde la actividad aplica. */
  worksiteId: string | null
  bindingActive: boolean
  bindingCatalogActivityId: string
  instrument: PdtpInstrumentRef
  /** `null` = el instrumento ya no existe. */
  summary: PdtpInstrumentSummary | null
}

/**
 * Un problema de la compuerta de cobertura (`assertPdtpFulfillmentCoverage`)
 * de una actividad, ya clasificado. `blocks` es `pdtpCoverageIssueBlocksLifecycle`
 * aplicado a su `status`: lo calcula quien carga (ver
 * `loadPdtpActivityLinkOverviews`), para que esta derivación siga siendo pura y
 * no repita la regla.
 */
export type PdtpGateIssueInput = {
  status: string
  reason: string
  blocks: boolean
}

export type DerivePdtpActivityLinkStateInput = {
  activityId: string
  catalogActivityId: string | null
  /** `pdtp_activities.mechanism`: `constancia` implica acreditación manual en una actividad histórica. */
  mechanism: string
  accreditationMode: PdtpAccreditationMode | null
  completionEventKey: string | null
  connectorKey: string | null
  /** Faenas donde la actividad aplica y que quien consulta puede ver. */
  worksites: ReadonlyArray<{ id: string; name: string }>
  /** Vínculos abiertos de la actividad. */
  links: readonly PdtpLinkStateLinkInput[]
  /**
   * Diagnóstico de la compuerta para esta actividad. Sólo cuenta en actividades
   * históricas (modo sin definir): ahí el estado no se puede derivar de un modo
   * explícito y debe decir lo mismo que la pestaña «Problemas». Sin él, o con
   * una lista vacía, el comportamiento es el de siempre.
   */
  coverageIssues?: readonly PdtpGateIssueInput[]
}

export type DerivedPdtpActivityLinkState = {
  state: PdtpLinkState
  reason: string
  byWorksite: PdtpLinkStateEntry[]
}

const MANUAL_HREF = "/prevencion/constancias"
const NO_DESTINATION_REASON = "Esta actividad todavía no tiene un destino operativo configurado."

function kindsText(connector: PdtpExecutionConnector): string {
  const noun = instrumentNoun(connector.instrumentKinds)
  return noun.charAt(0).toLocaleUpperCase("es-CL") + noun.slice(1)
}

function admitsKind(connector: PdtpExecutionConnector, ref: PdtpInstrumentRef): boolean {
  return connector.instrumentKinds.some((kind) => kind.sourceType === ref.sourceType && kind.eventType === ref.eventType)
}

type LinkProblem = { link: PdtpLinkStateLinkInput; message: string }

function linkProblem(
  link: PdtpLinkStateLinkInput,
  catalogActivityId: string | null,
  connector: PdtpExecutionConnector,
): string | null {
  const name = link.summary ? `«${link.summary.name}»` : "El instrumento vinculado"
  if (!link.summary) return "El instrumento vinculado ya no existe."
  if (!link.bindingActive) return `La compatibilidad de ${name} con esta actividad está desactivada.`
  if (catalogActivityId && link.bindingCatalogActivityId !== catalogActivityId) {
    return `${name} está vinculado a otra actividad del catálogo.`
  }
  if (!admitsKind(connector, link.instrument)) {
    return `${name} ya no es una clase de instrumento admitida por ${connector.label}.`
  }
  return null
}

function namesText(names: readonly string[]): string {
  const quoted = names.map((name) => `«${name}»`)
  if (quoted.length <= 1) return quoted[0] ?? ""
  return `${quoted.slice(0, -1).join(", ")} y ${quoted[quoted.length - 1]}`
}

type WorksiteEvaluation = Pick<PdtpLinkStateEntry, "state" | "reason" | "nextAction">

/** Lo que la compuerta dice de una actividad histórica, reducido a lo que cambia su estado. */
type GateDiagnosis = { kind: "blocking" | "pending_link" | "pending_enablement" | "decision"; reason: string }

/**
 * El problema que manda: primero el que frena el ciclo de vida, luego el que
 * deja la actividad sin vincular (`link_required`, `config_required`), luego el
 * instrumento no vigente (`instrument_required`) y al final la decisión de
 * padrón. `segregated_valid` y `ready` no son problemas.
 */
function diagnoseGate(issues: readonly PdtpGateIssueInput[] | undefined): GateDiagnosis | null {
  if (!issues || issues.length === 0) return null
  const blocking = issues.find((issue) => issue.blocks)
  if (blocking) return { kind: "blocking", reason: blocking.reason }
  const unlinked = issues.find((issue) => issue.status === "link_required" || issue.status === "config_required")
  if (unlinked) return { kind: "pending_link", reason: unlinked.reason }
  const unusable = issues.find((issue) => issue.status === "instrument_required")
  if (unusable) return { kind: "pending_enablement", reason: unusable.reason }
  const decision = issues.find((issue) => issue.status === "decision_required")
  if (decision) return { kind: "decision", reason: decision.reason }
  return null
}

/** Estado de una actividad histórica con un problema no bloqueante de la compuerta; `null` si no cambia nada. */
function evaluateGateNonBlocking(
  gate: GateDiagnosis | null,
  connector: PdtpExecutionConnector | undefined,
  covering: readonly PdtpLinkStateLinkInput[],
): WorksiteEvaluation | null {
  if (!gate) return null
  if (gate.kind === "pending_link") {
    return {
      state: "pending_link",
      reason: gate.reason,
      nextAction: connector ? { kind: "link", connectorKey: connector.key, kindLabel: kindsText(connector) } : null,
    }
  }
  if (gate.kind === "pending_enablement") {
    // La acción de habilitar sólo existe si un vínculo ya apunta al instrumento que falta habilitar.
    const pending = covering.find((link) => link.summary && link.summary.status !== "usable")?.summary ?? null
    return { state: "pending_enablement", reason: gate.reason, nextAction: pending ? { kind: "enable", instrument: pending } : null }
  }
  if (gate.kind === "decision") {
    return { state: "configured", reason: gate.reason, nextAction: null }
  }
  return null
}

function evaluateWorksite(
  input: DerivePdtpActivityLinkStateInput,
  connector: PdtpExecutionConnector | undefined,
  covering: readonly PdtpLinkStateLinkInput[],
): WorksiteEvaluation {
  const mode = input.accreditationMode
  // Actividad histórica: el diagnóstico de la compuerta es la fuente de verdad de «Problemas», y el Centro
  // no puede decir «Configurada» de lo que esa pestaña cuenta como problema.
  const gate = mode === null ? diagnoseGate(input.coverageIssues) : null
  if (gate?.kind === "blocking") {
    return {
      state: "invalid",
      reason: gate.reason,
      nextAction: { kind: "fix", message: "Corrígelo en el editor del programa: la actividad no puede acreditar así." },
    }
  }
  const isManual = mode === "manual" || (mode === null && input.mechanism === "constancia")
  if (isManual) {
    return {
      state: "manual",
      reason: "Alguien deja una constancia al cumplirla.",
      nextAction: { kind: "manual", href: `${MANUAL_HREF}?actividad=${encodeURIComponent(input.activityId)}` },
    }
  }

  if (mode === "native_event") {
    const event = connector?.supportedEvents.find((item) => pdtpCompletionEventKey(connector.key, item.key) === input.completionEventKey)
    if (connector && event) {
      return { state: "configured", reason: `Se acredita con el evento «${event.label}» de ${connector.label}.`, nextAction: null }
    }
    return {
      state: "invalid",
      reason: connector
        ? `El evento de cumplimiento elegido ya no está disponible en ${connector.label}.`
        : NO_DESTINATION_REASON,
      nextAction: { kind: "fix", message: "Elige el evento de cumplimiento en la configuración de la actividad." },
    }
  }

  if (!connector) {
    if (mode === "instrument") {
      return {
        state: "invalid",
        reason: NO_DESTINATION_REASON,
        nextAction: { kind: "fix", message: "Configura el destino operativo de la actividad." },
      }
    }
    // Histórica sin destino: se acredita por catálogo y números heredados, como siempre.
    return evaluateGateNonBlocking(gate, connector, covering)
      ?? { state: "configured", reason: "Se acredita por su configuración histórica.", nextAction: null }
  }

  const problems: LinkProblem[] = []
  const healthy: PdtpLinkStateLinkInput[] = []
  for (const link of covering) {
    const message = linkProblem(link, input.catalogActivityId, connector)
    if (message) problems.push({ link, message })
    else healthy.push(link)
  }
  if (problems.length > 0) {
    return {
      state: "invalid",
      reason: problems[0]!.message,
      nextAction: { kind: "fix", message: "Desvincula o cambia el instrumento con problemas." },
    }
  }

  if (mode === null) {
    const fromGate = evaluateGateNonBlocking(gate, connector, healthy)
    if (fromGate) return fromGate
    return {
      state: "configured",
      reason: healthy.length > 0
        ? "Se acredita por su configuración histórica y por los instrumentos vinculados."
        : "Se acredita por su configuración histórica.",
      nextAction: null,
    }
  }

  // mode === "instrument"
  if (healthy.length === 0) {
    return {
      state: "pending_link",
      reason: `Falta elegir ${withDefiniteArticle(instrumentNoun(connector.instrumentKinds))}.`,
      nextAction: { kind: "link", connectorKey: connector.key, kindLabel: kindsText(connector) },
    }
  }
  const usable = healthy.filter((link) => link.summary!.status === "usable")
  if (usable.length === 0) {
    const first = healthy[0]!.summary!
    return {
      state: "pending_enablement",
      reason: `«${first.name}» todavía no está vigente${first.enablementHint ? `: ${first.enablementHint}` : "."}`,
      nextAction: { kind: "enable", instrument: first },
    }
  }
  return {
    state: "configured",
    reason: `Se acredita con ${namesText(usable.map((link) => link.summary!.name))}.`,
    nextAction: null,
  }
}

/**
 * Motivo del estado agregado. Con un vínculo parcial el peor estado sigue siendo
 * «pendiente de vinculación», pero el motivo de una sola faena («falta vincular
 * un instrumento») contradiría lo que la persona ve: dice en cuántas está
 * vinculada y en cuántas falta.
 */
function aggregateReason(state: PdtpLinkState, worst: PdtpLinkStateEntry, byWorksite: readonly PdtpLinkStateEntry[]): string {
  if (state !== "pending_link" || byWorksite.length < 2) return worst.reason
  const missing = byWorksite.filter((entry) => entry.state === "pending_link").length
  if (missing === byWorksite.length) return worst.reason
  return `Vinculada en ${byWorksite.length - missing} de ${byWorksite.length} faenas: falta en ${missing}.`
}

/**
 * Estado de una actividad, por faena aplicable y agregado (el peor).
 *
 * Reglas:
 *  - `manual`: modo manual, o actividad histórica de mecanismo `constancia`.
 *  - `native_event`: `configured` si el evento está entre los `supportedEvents`
 *    del destino; si no, `invalid`.
 *  - `instrument`: `pending_link` si ningún vínculo cubre la faena (los de
 *    «todas las faenas» la cubren); `invalid` si algún vínculo que la cubre
 *    tiene la compatibilidad desactivada, es de otra actividad de catálogo o su
 *    clase ya no la admite el destino; `pending_enablement` si ninguno de los
 *    que la cubren está vigente; `configured` en otro caso.
 *  - Modo `null` (histórica): `configured` salvo vínculos con problema y salvo lo
 *    que diga la compuerta de cobertura, si quien llama la pasa
 *    (`coverageIssues`): un problema que frena el ciclo de vida → `invalid` con
 *    su motivo; `link_required` o `config_required` → `pending_link`;
 *    `instrument_required` → `pending_enablement`; `decision_required` →
 *    `configured` con el motivo de la compuerta. Los modos explícitos no cambian.
 */
export function derivePdtpActivityLinkState(input: DerivePdtpActivityLinkStateInput): DerivedPdtpActivityLinkState {
  const connector = getPdtpExecutionConnector(input.connectorKey)
  const targets: Array<{ id: string | null; name: string | null }> = input.worksites.length > 0
    ? input.worksites.map((worksite) => ({ id: worksite.id, name: worksite.name }))
    : [{ id: null, name: null }]

  const byWorksite: PdtpLinkStateEntry[] = targets.map((target) => {
    const covering = target.id === null
      ? input.links
      : input.links.filter((link) => link.worksiteId === null || link.worksiteId === target.id)
    return {
      activityId: input.activityId,
      worksiteId: target.id,
      worksiteName: target.name,
      ...evaluateWorksite(input, connector, covering),
    }
  })

  const state = worstPdtpLinkState(byWorksite.map((entry) => entry.state))
  const worst = byWorksite.find((entry) => entry.state === state) ?? byWorksite[0]!
  return { state, reason: aggregateReason(state, worst, byWorksite), byWorksite }
}

/** Orden de atención de una lista de estados (lo que impide acreditar primero). */
export function comparePdtpLinkStates(a: PdtpLinkState, b: PdtpLinkState): number {
  return PDTP_LINK_STATE_RANK[a] - PDTP_LINK_STATE_RANK[b]
}

/* ── Resúmenes de vínculos (compartidos con el servicio de vínculos) ───── */

export type PdtpOpenLinkRow = {
  linkId: string
  bindingId: string
  programId: string
  programYear: number
  programVersion: number
  programStatus: string
  activityId: string
  activityN: number
  activityTitle: string
  catalogActivityId: string | null
  worksiteId: string | null
  worksiteName: string | null
  requirementKey: string | null
  validFrom: string
  validUntil: string | null
  origin: string
  createdAt: string
  createdByName: string | null
  sourceType: string
  sourceId: string
  eventType: string
}

/**
 * Vínculos (abiertos por omisión) con su programa, actividad, faena y
 * compatibilidad, ya filtrados por el alcance de quien consulta. Una sola
 * consulta; el instrumento se describe aparte, en lote.
 */
export async function loadPdtpLinkRows(
  client: Client,
  options: { where?: SQL; scope: PdtpScopeIds; includeClosed?: boolean },
): Promise<PdtpOpenLinkRow[]> {
  if (options.scope !== "all" && options.scope.length === 0) return []
  const rows = await client.select({
    linkId: pdtpActivityInstrumentLinks.id,
    bindingId: pdtpActivityInstrumentLinks.bindingId,
    programId: pdtpActivityInstrumentLinks.programId,
    programYear: pdtpPrograms.year,
    programVersion: pdtpPrograms.version,
    programStatus: pdtpPrograms.status,
    activityId: pdtpActivityInstrumentLinks.activityId,
    activityN: pdtpActivities.n,
    activityTitle: pdtpActivityDisplayTitleSql,
    catalogActivityId: pdtpActivities.catalogActivityId,
    worksiteId: pdtpActivityInstrumentLinks.worksiteId,
    worksiteName: worksites.name,
    requirementKey: pdtpActivityInstrumentLinks.requirementKey,
    validFrom: pdtpActivityInstrumentLinks.validFrom,
    validUntil: pdtpActivityInstrumentLinks.validUntil,
    origin: pdtpActivityInstrumentLinks.origin,
    createdAt: pdtpActivityInstrumentLinks.createdAt,
    createdByName: users.name,
    sourceType: pdtpAccreditationBindings.sourceType,
    sourceId: pdtpAccreditationBindings.sourceId,
    eventType: pdtpAccreditationBindings.eventType,
  }).from(pdtpActivityInstrumentLinks)
    .innerJoin(pdtpAccreditationBindings, eq(pdtpAccreditationBindings.id, pdtpActivityInstrumentLinks.bindingId))
    .innerJoin(pdtpActivities, eq(pdtpActivities.id, pdtpActivityInstrumentLinks.activityId))
    .innerJoin(pdtpPrograms, eq(pdtpPrograms.id, pdtpActivityInstrumentLinks.programId))
    .leftJoin(worksites, eq(worksites.id, pdtpActivityInstrumentLinks.worksiteId))
    .leftJoin(users, eq(users.id, pdtpActivityInstrumentLinks.createdByUserId))
    .where(and(
      options.where,
      options.includeClosed ? undefined : isNull(pdtpActivityInstrumentLinks.validUntil),
      pdtpLinkWorksiteVisibleSql(options.scope, sql`${pdtpActivityInstrumentLinks.worksiteId}`),
      pdtpProgramVisibleSql(options.scope, sql`${pdtpActivityInstrumentLinks.programId}`),
    ))
    .orderBy(
      asc(pdtpPrograms.year),
      asc(pdtpPrograms.version),
      asc(pdtpActivities.n),
      asc(pdtpActivityInstrumentLinks.createdAt),
    )
  return rows
}

/** Convierte filas de vínculo en resúmenes con su instrumento descrito en lote; omite los de instrumentos inexistentes. */
export async function summarizePdtpLinkRows(
  client: Client,
  rows: readonly PdtpOpenLinkRow[],
  access: PdtpInstrumentAccess,
  described?: ReadonlyMap<string, PdtpInstrumentSummary>,
): Promise<PdtpActivityLinkSummary[]> {
  if (rows.length === 0) return []
  const instruments = described ?? await describePdtpInstruments(
    rows.map((row) => ({ sourceType: row.sourceType, sourceId: row.sourceId, eventType: row.eventType as PdtpBindingEventType })),
    access,
    client,
  )
  const summaries: PdtpActivityLinkSummary[] = []
  for (const row of rows) {
    const instrument = instruments.get(pdtpInstrumentKey({ sourceType: row.sourceType, sourceId: row.sourceId, eventType: row.eventType as PdtpBindingEventType }))
    if (!instrument) continue
    summaries.push({
      linkId: row.linkId,
      bindingId: row.bindingId,
      programId: row.programId,
      programYear: row.programYear,
      programVersion: row.programVersion,
      programStatus: row.programStatus,
      activityId: row.activityId,
      activityN: row.activityN,
      activityTitle: row.activityTitle,
      catalogActivityId: row.catalogActivityId,
      instrument,
      worksiteId: row.worksiteId,
      worksiteName: row.worksiteName,
      requirementKey: row.requirementKey,
      validFrom: row.validFrom,
      validUntil: row.validUntil,
      origin: row.origin as PdtpLinkOrigin,
      createdAt: row.createdAt,
      createdByName: row.createdByName,
    })
  }
  return summaries
}

/** Un instrumento que quien consulta no puede ver: conserva lo que el estado necesita (clase, vigencia) y nada que lo identifique. */
function redactPdtpInstrumentSummary(summary: PdtpInstrumentSummary): PdtpInstrumentSummary {
  return {
    ...summary,
    code: null,
    name: "Instrumento de otra faena",
    versionLabel: null,
    worksiteNames: null,
    activeLinkCount: 0,
    href: null,
  }
}

/* ── Cargadores en lote ────────────────────────────────────────────────── */

/** Lo que se usa de un problema de la compuerta de cobertura (`PdtpFulfillmentCoverageIssue`). */
export type PdtpCoverageIssueInput = Pick<PdtpFulfillmentCoverageIssue, "activityId" | "status" | "reason">

export type PdtpLinkOverviewOptions = {
  /** Permisos de quien consulta, para resolver los `href` de los instrumentos. Sin ellos, `null`. */
  permissions?: readonly string[]
  client?: Client
  /**
   * Problemas de cobertura por actividad, ya calculados por quien los tenga
   * (`getPdtpCoverageReport(...).groups[].issues`): la compuerta es la fuente de
   * verdad de «Problemas», y el estado de una actividad histórica (sin modo de
   * acreditación) debe decir lo mismo. Sin ellos, o vacíos, el estado es el de
   * siempre. No cambian las actividades con modo explícito.
   */
  coverageIssues?: readonly PdtpCoverageIssueInput[]
}

/** Agrupa los problemas por actividad y marca los que frenan el ciclo de vida con la regla del servicio. */
async function groupGateIssues(issues: readonly PdtpCoverageIssueInput[] | undefined): Promise<Map<string, PdtpGateIssueInput[]>> {
  const byActivity = new Map<string, PdtpGateIssueInput[]>()
  if (!issues || issues.length === 0) return byActivity
  // Import perezoso: el ciclo de vida arrastra el grafo completo de las compuertas y este módulo lo cargan
  // servicios que ese grafo también importa. Sólo se paga cuando alguien pasa problemas.
  const { pdtpCoverageIssueBlocksLifecycle } = await import("./lifecycle")
  for (const issue of issues) {
    byActivity.set(issue.activityId, [
      ...(byActivity.get(issue.activityId) ?? []),
      { status: issue.status, reason: issue.reason, blocks: pdtpCoverageIssueBlocksLifecycle(issue.status) },
    ])
  }
  return byActivity
}

/** Próximo vencimiento de cada actividad: la instancia programada pendiente más próxima o la obligación abierta más antigua. */
async function loadNextDueByActivity(client: Client, activityIds: string[], scope: PdtpScopeIds): Promise<Map<string, string>> {
  const result = new Map<string, string>()
  if (activityIds.length === 0) return result
  const today = todayInChile()
  const scopeIds = scope === "all" ? null : scope
  const [instances, obligations] = await Promise.all([
    client.select({
      activityId: pdtpScheduledInstances.activityId,
      next: sql<string>`min(${pdtpScheduledInstances.scheduledFor})::text`,
    }).from(pdtpScheduledInstances).where(and(
      inArray(pdtpScheduledInstances.activityId, activityIds),
      inArray(pdtpScheduledInstances.status, ["pending", "in_progress"]),
      sql`${pdtpScheduledInstances.scheduledFor} >= ${today}`,
      scopeIds ? inArray(pdtpScheduledInstances.worksiteId, scopeIds) : undefined,
    )).groupBy(pdtpScheduledInstances.activityId),
    client.select({
      activityId: pdtpObligations.activityId,
      next: sql<string>`to_char(min(${pdtpObligations.dueAt}) AT TIME ZONE 'America/Santiago', 'YYYY-MM-DD')`,
    }).from(pdtpObligations).where(and(
      inArray(pdtpObligations.activityId, activityIds),
      inArray(pdtpObligations.status, ["pending", "overdue"]),
      sql`${pdtpObligations.dueAt} IS NOT NULL`,
      scopeIds ? inArray(pdtpObligations.worksiteId, scopeIds) : undefined,
    )).groupBy(pdtpObligations.activityId),
  ])
  for (const row of instances) if (row.next) result.set(row.activityId, row.next.slice(0, 10))
  for (const row of obligations) {
    if (!row.next) continue
    const current = result.get(row.activityId)
    if (!current || row.next < current) result.set(row.activityId, row.next)
  }
  return result
}

/** Vínculos generales de catálogo (`applicationScope = 'catalog'`) de las actividades de catálogo dadas. */
async function loadCatalogBindings(
  client: Client,
  catalogActivityIds: string[],
  access: PdtpInstrumentAccess,
): Promise<Map<string, PdtpCatalogBindingSummary[]>> {
  const byCatalogId = new Map<string, PdtpCatalogBindingSummary[]>()
  if (catalogActivityIds.length === 0) return byCatalogId
  const rows = await client.select({
    bindingId: pdtpAccreditationBindings.id,
    sourceType: pdtpAccreditationBindings.sourceType,
    sourceId: pdtpAccreditationBindings.sourceId,
    eventType: pdtpAccreditationBindings.eventType,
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
      inArray(pdtpAccreditationBindings.catalogActivityId, catalogActivityIds),
      eq(pdtpAccreditationBindings.isActive, true),
      eq(pdtpAccreditationBindings.applicationScope, "catalog"),
    ))
  if (rows.length === 0) return byCatalogId
  const instruments = await describePdtpInstruments(
    rows.map((row) => ({ sourceType: row.sourceType, sourceId: row.sourceId, eventType: row.eventType as PdtpBindingEventType })),
    access,
    client,
  )
  for (const row of rows) {
    const instrument = instruments.get(pdtpInstrumentKey({ sourceType: row.sourceType, sourceId: row.sourceId, eventType: row.eventType as PdtpBindingEventType }))
    if (!instrument) continue
    byCatalogId.set(row.catalogActivityId, [
      ...(byCatalogId.get(row.catalogActivityId) ?? []),
      { bindingId: row.bindingId, instrument, catalogActivityId: row.catalogActivityId, catalogCode: row.catalogCode, catalogTitle: row.catalogTitle },
    ])
  }
  return byCatalogId
}

/**
 * Estado y vínculos de varias actividades a la vez. Un número fijo de
 * consultas sin importar cuántas actividades: actividades con su programa y
 * destino, vínculos abiertos, instrumentos descritos, faenas (miembros,
 * activas y exclusiones), vínculos de catálogo y próximos vencimientos.
 *
 * Sólo muestra faenas del alcance. La `fingerprint` cubre TODOS los vínculos
 * abiertos de la actividad (también los de faenas que quien consulta no ve):
 * es la que el servidor recalcula al escribir.
 */
export async function loadPdtpActivityLinkOverviews(
  activityIds: readonly string[],
  scope: PdtpScopeIds,
  options: PdtpLinkOverviewOptions = {},
): Promise<PdtpActivityLinkOverview[]> {
  const client = options.client ?? db
  const ids = [...new Set(activityIds)]
  if (ids.length === 0) return []
  if (scope !== "all" && scope.length === 0) return []
  const access: PdtpInstrumentAccess = { scope, permissions: options.permissions ?? [] }
  const gateIssuesByActivity = await groupGateIssues(options.coverageIssues)

  const activities = await client.select({
    id: pdtpActivities.id,
    programId: pdtpActivities.programId,
    n: pdtpActivities.n,
    title: pdtpActivityDisplayTitleSql,
    catalogActivityId: pdtpActivities.catalogActivityId,
    responsibleDisplay: pdtpActivities.responsibleDisplay,
    mechanism: pdtpActivities.mechanism,
    appliesToAllWorksites: pdtpPrograms.appliesToAllWorksites,
    connectorKey: pdtpActivityExecutionConfigs.destinationConnectorKey,
    accreditationMode: pdtpActivityExecutionConfigs.accreditationMode,
    completionEventKey: pdtpActivityExecutionConfigs.completionEventKey,
  }).from(pdtpActivities)
    .innerJoin(pdtpPrograms, eq(pdtpPrograms.id, pdtpActivities.programId))
    .leftJoin(pdtpActivityExecutionConfigs, eq(pdtpActivityExecutionConfigs.activityId, pdtpActivities.id))
    .where(and(
      inArray(pdtpActivities.id, ids),
      pdtpProgramVisibleSql(scope, sql`${pdtpActivities.programId}`),
    ))
  if (activities.length === 0) return []

  const programIds = [...new Set(activities.map((activity) => activity.programId))]
  const catalogIds = [...new Set(activities.flatMap((activity) => activity.catalogActivityId ? [activity.catalogActivityId] : []))]

  const [allLinkRows, members, activeWorksites, exclusions, catalogBindings, nextDue] = await Promise.all([
    client.select({
      linkId: pdtpActivityInstrumentLinks.id,
      activityId: pdtpActivityInstrumentLinks.activityId,
      bindingId: pdtpActivityInstrumentLinks.bindingId,
      worksiteId: pdtpActivityInstrumentLinks.worksiteId,
      bindingActive: pdtpAccreditationBindings.isActive,
      bindingCatalogActivityId: pdtpAccreditationBindings.catalogActivityId,
      sourceType: pdtpAccreditationBindings.sourceType,
      sourceId: pdtpAccreditationBindings.sourceId,
      eventType: pdtpAccreditationBindings.eventType,
    }).from(pdtpActivityInstrumentLinks)
      .innerJoin(pdtpAccreditationBindings, eq(pdtpAccreditationBindings.id, pdtpActivityInstrumentLinks.bindingId))
      .where(and(inArray(pdtpActivityInstrumentLinks.activityId, ids), isNull(pdtpActivityInstrumentLinks.validUntil))),
    client.select({ programId: pdtpProgramWorksites.programId, worksiteId: pdtpProgramWorksites.worksiteId })
      .from(pdtpProgramWorksites)
      .where(and(inArray(pdtpProgramWorksites.programId, programIds), eq(pdtpProgramWorksites.isActive, true))),
    client.select({ id: worksites.id, name: worksites.name }).from(worksites).where(eq(worksites.isActive, true)).orderBy(asc(worksites.name)),
    client.select({ activityId: pdtpActivityWorksiteExclusions.activityId, worksiteId: pdtpActivityWorksiteExclusions.worksiteId })
      .from(pdtpActivityWorksiteExclusions).where(inArray(pdtpActivityWorksiteExclusions.activityId, ids)),
    loadCatalogBindings(client, catalogIds, access),
    loadNextDueByActivity(client, ids, scope),
  ])

  // El estado se deriva con el dato real de TODOS los vínculos abiertos, aunque el instrumento sea de una
  // faena que quien consulta no ve (un plan de otra faena no es «un instrumento que ya no existe»).
  // Lo que se muestra (vínculos, textos de estado) pasa por el alcance: lo invisible se redacta.
  const linkRefs = allLinkRows.map((row) => ({ sourceType: row.sourceType, sourceId: row.sourceId, eventType: row.eventType as PdtpBindingEventType }))
  const describedAll = await describePdtpInstruments(linkRefs, access, client, { ignoreScope: true })
  const describedVisible = scope === "all" ? describedAll : await describePdtpInstruments(linkRefs, access, client)
  const describedForState = new Map<string, PdtpInstrumentSummary>()
  for (const [key, summary] of describedAll) {
    describedForState.set(key, describedVisible.has(key) ? summary : redactPdtpInstrumentSummary(summary))
  }
  const visibleLinkRows = await loadPdtpLinkRows(client, {
    where: inArray(pdtpActivityInstrumentLinks.activityId, ids),
    scope,
  })
  const visibleSummaries = await summarizePdtpLinkRows(client, visibleLinkRows, access, describedVisible)
  const summariesByActivity = new Map<string, PdtpActivityLinkSummary[]>()
  for (const summary of visibleSummaries) {
    summariesByActivity.set(summary.activityId, [...(summariesByActivity.get(summary.activityId) ?? []), summary])
  }

  const activeById = new Map(activeWorksites.map((worksite) => [worksite.id, worksite]))
  const membersByProgram = new Map<string, string[]>()
  for (const member of members) {
    membersByProgram.set(member.programId, [...(membersByProgram.get(member.programId) ?? []), member.worksiteId])
  }
  const excludedByActivity = new Map<string, Set<string>>()
  for (const exclusion of exclusions) {
    const set = excludedByActivity.get(exclusion.activityId) ?? new Set<string>()
    set.add(exclusion.worksiteId)
    excludedByActivity.set(exclusion.activityId, set)
  }
  const linksByActivity = new Map<string, typeof allLinkRows>()
  for (const row of allLinkRows) {
    linksByActivity.set(row.activityId, [...(linksByActivity.get(row.activityId) ?? []), row])
  }

  const order = new Map(ids.map((id, index) => [id, index]))
  const sorted = [...activities].sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0))

  return sorted.map((activity): PdtpActivityLinkOverview => {
    const memberIds = membersByProgram.get(activity.programId) ?? []
    const operatingIds = memberIds.length > 0
      ? memberIds.filter((id) => activeById.has(id))
      : activity.appliesToAllWorksites ? [...activeById.keys()] : []
    const excluded = excludedByActivity.get(activity.id) ?? new Set<string>()
    const applicable = operatingIds
      .filter((id) => !excluded.has(id) && (scope === "all" || scope.includes(id)))
      .map((id) => ({ id, name: activeById.get(id)!.name }))
      .sort((a, b) => a.name.localeCompare(b.name, "es"))

    const rawLinks = linksByActivity.get(activity.id) ?? []
    const derived = derivePdtpActivityLinkState({
      activityId: activity.id,
      catalogActivityId: activity.catalogActivityId,
      mechanism: activity.mechanism,
      accreditationMode: (activity.accreditationMode as PdtpAccreditationMode | null) ?? null,
      completionEventKey: activity.completionEventKey ?? null,
      connectorKey: activity.connectorKey ?? null,
      worksites: applicable,
      coverageIssues: gateIssuesByActivity.get(activity.id),
      links: rawLinks.map((row) => {
        const instrument = { sourceType: row.sourceType, sourceId: row.sourceId, eventType: row.eventType as PdtpBindingEventType }
        return {
          linkId: row.linkId,
          worksiteId: row.worksiteId,
          bindingActive: row.bindingActive,
          bindingCatalogActivityId: row.bindingCatalogActivityId,
          instrument,
          summary: describedForState.get(pdtpInstrumentKey(instrument)) ?? null,
        }
      }),
    })
    const connector = getPdtpExecutionConnector(activity.connectorKey)
    return {
      activityId: activity.id,
      programId: activity.programId,
      n: activity.n,
      title: activity.title,
      connectorKey: connector?.key ?? null,
      connectorLabel: connector?.label ?? null,
      accreditationMode: (activity.accreditationMode as PdtpAccreditationMode | null) ?? null,
      state: derived.state,
      reason: derived.reason,
      byWorksite: derived.byWorksite,
      links: summariesByActivity.get(activity.id) ?? [],
      catalogBindings: activity.catalogActivityId ? catalogBindings.get(activity.catalogActivityId) ?? [] : [],
      fingerprint: pdtpLinkSetFingerprint(rawLinks.map((row) => row.linkId)),
      responsibleDisplay: activity.responsibleDisplay,
      nextDueOn: nextDue.get(activity.id) ?? null,
    }
  })
}

/** Estado y vínculos de las actividades activas de un programa, en el orden del programa. */
export async function loadPdtpProgramLinkOverview(
  programId: string,
  scope: PdtpScopeIds,
  options: PdtpLinkOverviewOptions = {},
): Promise<PdtpActivityLinkOverview[]> {
  const client = options.client ?? db
  const rows = await client.select({ id: pdtpActivities.id }).from(pdtpActivities)
    .where(and(eq(pdtpActivities.programId, programId), eq(pdtpActivities.status, "active")))
    .orderBy(asc(pdtpActivities.displayOrder), asc(pdtpActivities.n))
  return loadPdtpActivityLinkOverviews(rows.map((row) => row.id), scope, options)
}

/** Estado y vínculos de una actividad, o `null` si no existe. */
export async function loadPdtpActivityLinkOverview(
  activityId: string,
  scope: PdtpScopeIds,
  options: PdtpLinkOverviewOptions = {},
): Promise<PdtpActivityLinkOverview | null> {
  const [overview] = await loadPdtpActivityLinkOverviews([activityId], scope, options)
  return overview ?? null
}
