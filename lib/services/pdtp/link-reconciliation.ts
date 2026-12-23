/**
 * lib/services/pdtp/link-reconciliation.ts
 *
 * Reconciliación de un vínculo (`pdtp_activity_instrument_links`) con los
 * hechos anteriores a su creación.
 *
 * Un vínculo rige desde `validFrom` y el motor sólo cuenta los hechos que ocurren
 * mientras rige (`accreditation.ts`). Pero Prevención puede vincular el
 * instrumento DESPUÉS de haberlo usado —una plantilla ya ejecutada, un curso ya
 * dictado— y fechar el vínculo en el pasado dentro de un mes abierto. Esos
 * hechos existen y son verificables; sólo no contaron porque, cuando ocurrieron,
 * el instrumento no estaba vinculado. Este servicio los muestra y, con
 * autorización y motivo, los cuenta.
 *
 * Reglas:
 *
 * - **Nunca se fabrica una ejecución.** Sólo se cuenta un hecho real: uno que ya
 *   está en el libro de cumplimiento (`pdtp_fulfillment_events`) o un registro
 *   nativo verificable que el proveedor del submódulo lista (`PdtpNativeFactProvider`).
 * - **Sólo períodos abiertos.** Un mes con cierre vigente de esa faena
 *   (`pdtp_period_closures`) nunca se toca, ni con permiso: queda `closed_period`.
 * - **Sólo lo que el vínculo cubre**: faena del vínculo (o cualquiera si es de
 *   todas), día civil del hecho dentro de `[validFrom, validUntil)`, año del
 *   programa y actividad aplicable en esa faena.
 * - **Sólo lo que falta**: un hecho que ya tiene su ejecución de esa actividad
 *   queda `already_counted`; repetir la operación no duplica ni acredita dos veces.
 * - **Sólo en el alcance de quien reconcilia**: una faena fuera de su alcance es
 *   `out_of_scope` (se cuenta, sin revelar nada más) y no se toca.
 * - **Sólo la versión dueña del período**: cada versión del programa es dueña de
 *   una ventana de períodos del año (`version-window.ts`) y una revisión v+1 copia
 *   los vínculos con la misma compatibilidad. Un hecho de la ventana de otra versión
 *   queda `other_version` y lo cuenta el vínculo de esa versión.
 * - **Sólo la actividad vinculada**: el hecho se cuenta en esa actividad y no
 *   reabre lo que otras ya resolvieron (`onlyActivityIds` del motor).
 *
 * Permisos de aplicar, los mismos que para vincular: `prevention:pdtp:program:manage`,
 * el `configurePermission` del destino de la actividad y el alcance de faena (un
 * vínculo de todas las faenas exige alcance global). Consultar la vista previa
 * exige `prevention:pdtp:view` y sólo muestra lo que el alcance permite.
 *
 * ## Proveedores nativos (`registerPdtpNativeFactProvider`)
 *
 * Un hecho que nunca entró al libro —se cerró cuando la plantilla no declaraba
 * ningún destino— no deja rastro que reencolar. Cada submódulo registra, por
 * `sourceType` del instrumento, un proveedor que lo lista desde sus propios
 * registros verificables y sabe emitirlo por su conector normal:
 *
 * ```ts
 * registerPdtpNativeFactProvider("capacitacion_ocurrencia", {
 *   async listFacts({ instrument, bindingId, worksiteId, from, to }, client) {
 *     return [{ factKey, occurredAt, worksiteId, label, emit: () => emitSessionFact(...) }]
 *   },
 * })
 * ```
 *
 * `factKey` es el `sourceId` del hecho tal como el conector lo emitirá (la clave
 * idempotente de la ejecución sale de él); `factSourceType` es su `sourceType`
 * cuando difiere del instrumento (la sesión `capacitacion_sesion` frente al curso
 * `capacitacion_ocurrencia`). `from` es inclusivo y `to` exclusivo (AAAA-MM-DD, día
 * civil de Chile; `to` nulo = sin fin). `emit` debe ser idempotente y limitarse a
 * `instrumentBindingIds: [bindingId]`, sin catálogo ni números: así sólo cuenta en
 * lo que este vínculo cubre. El de inspecciones viene registrado; el de sesiones de
 * Capacitación lo registra su conector.
 *
 * Si la fuente del hecho ya tiene una fila en el libro puesta por OTRO evento del
 * mismo origen (una inspección ejecutada y luego revisada comparten fila: la clave es
 * una por tipo e id de fuente), esa fila lleva la fecha de la última escritura y no la
 * de este instrumento. Por eso el hecho no se reprocesa por la fila: el proveedor da
 * `accreditation` (cómo lo acreditaría su conector, con la fecha PROPIA del evento) y
 * la reconciliación lo cuenta con el motor sin reescribir esa fila. Sin `accreditation`
 * esos hechos no se ofrecen.
 */

import { and, asc, eq, gte, inArray, lt, sql } from "drizzle-orm"
import { db, type DB, type Tx } from "@/db"
import {
  pdtpAccreditationBindings,
  pdtpActivities,
  pdtpActivityExecutionConfigs,
  pdtpActivityInstrumentLinks,
  pdtpActivityWorksiteExclusions,
  pdtpExecutions,
  pdtpFulfillmentEvents,
  pdtpPeriodClosures,
  pdtpProgramWorksites,
  pdtpPrograms,
  preventionInspectionRuns,
  worksites,
} from "@/db/schema"
import { recordAudit } from "@/lib/audit"
import { chileDayStartInstant, todayInChile } from "@/lib/utils"
import { onInspectionCompleted } from "@/lib/services/pdtp-adapters/pdtp-accreditation-connectors"
import {
  accreditationKey,
  accreditPdtpFromEvent,
  pdtpFactPeriod,
  PdtpNoActiveProgramError,
  PdtpWorksiteNotInProgramError,
  type AccreditationInput,
  type AccreditationResult,
} from "./accreditation"
import { getPdtpExecutionConnector, type PdtpExecutionConnector } from "./connectors"
import {
  linkPdtpScheduledInstancesToFulfillment,
  reprocessPdtpFulfillmentEventForActivity,
  type PdtpFulfillmentResultJson,
} from "./fulfillment"
import { describePdtpInstruments, type PdtpInstrumentAccess } from "./instrument-catalog"
import {
  PdtpLinkForbiddenError,
  PdtpLinkValidationError,
  type PdtpBindingEventType,
  type PdtpInstrumentRef,
} from "./instrument-links-contract"
import { resolvePdtpVersionOwningPeriod } from "./version-window"
import { pdtpActivityDisplayTitleSql } from "./activity-title-sql"

type Client = DB | Tx

const MANAGE_PERMISSION = "prevention:pdtp:program:manage"
const MIN_REASON_LENGTH = 10
const MAX_REASON_LENGTH = 1000
/** Tope de registros que se revisan y se reconcilian por pasada; si hay más, se repite. */
export const PDTP_RECONCILIATION_MAX_ITEMS = 500
const SAMPLE_SIZE = 10
const NOT_VISIBLE = "El vínculo no existe o está fuera de tu alcance."

/* ── Tipos públicos ────────────────────────────────────────────────────── */

/**
 * - `eligible`: se puede contar en la actividad vinculada.
 * - `closed_period`: su mes tiene un cierre vigente (o el año del programa está cerrado); no se toca.
 * - `already_counted`: la actividad ya tiene la ejecución de ese hecho.
 * - `other_version`: el hecho pertenece a otra versión del programa (una revisión v+1 copia el
 *   vínculo, pero cada versión es dueña de su ventana de períodos); lo cuenta el vínculo de esa versión.
 * - `out_of_scope`: su faena está fuera del alcance de quien mira; sólo se cuenta.
 */
export type PdtpReconciliationStatus = "eligible" | "closed_period" | "already_counted" | "other_version" | "out_of_scope"

export const PDTP_RECONCILIATION_STATUS_LABELS: Record<PdtpReconciliationStatus, string> = {
  eligible: "Se puede contar",
  closed_period: "Período cerrado",
  already_counted: "Ya cuenta",
  other_version: "Otra versión del programa",
  out_of_scope: "Fuera de tu alcance",
}

export type PdtpReconciliationCounts = Record<PdtpReconciliationStatus, number>

/** Una fila de la muestra: fecha, faena y origen, sin datos de personas. */
export type PdtpReconciliationSampleRow = {
  kind: "ledger" | "native"
  /** Id del evento del libro, o `factKey` del hecho nativo. */
  key: string
  /** Día civil del hecho, AAAA-MM-DD. */
  occurredOn: string
  worksiteName: string | null
  origin: string
  status: PdtpReconciliationStatus
}

export type PdtpLinkReconciliationPreview = {
  linkId: string
  programId: string
  activityId: string
  activityLabel: string
  instrumentLabel: string
  worksiteId: string | null
  worksiteName: string | null
  /** Tramo que se revisó: `from` inclusivo, `to` exclusivo (nulo = sin fin). */
  range: { from: string; to: string | null }
  ledger: { counts: PdtpReconciliationCounts; eligibleEventIds: string[]; sample: PdtpReconciliationSampleRow[] }
  native: { available: boolean; counts: PdtpReconciliationCounts; eligibleFactKeys: string[]; sample: PdtpReconciliationSampleRow[] }
  eligibleTotal: number
  /** Había más registros que el tope: aplicar y volver a mirar trae el resto. */
  truncated: boolean
  /** `false` con el motivo en `denial` cuando quien mira no puede aplicar. */
  canApply: boolean
  denial: string | null
}

export type PdtpLinkReconciliationInput = {
  linkId: string
  eventIds?: string[]
  nativeFactKeys?: string[]
  reason: string
}

export type PdtpReconciliationSkip = { kind: "ledger" | "native"; key: string; reason: string }

export type PdtpLinkReconciliationResult = {
  linkId: string
  /** Hechos que quedaron contados en la actividad por esta operación. */
  applied: { ledger: number; native: number }
  /** Pedidos que ya contaban: repetir la operación no duplica. */
  alreadyCounted: number
  skipped: PdtpReconciliationSkip[]
  before: { executions: number }
  after: { executions: number }
}

/** Un hecho de un submódulo que nunca entró al libro y que el proveedor sabe listar y emitir. */
export type PdtpNativeFact = {
  /** `sourceId` del hecho tal como lo emitirá el conector. */
  factKey: string
  /** `sourceType` del hecho cuando difiere del instrumento; por defecto, el del instrumento. */
  factSourceType?: string
  occurredAt: string
  worksiteId: string
  /** Rótulo legible del origen («Inspección INS-0042»), sin datos de personas. */
  label: string
  /** Emite el hecho por el conector normal del submódulo. Idempotente. */
  emit: () => Promise<void>
  /**
   * Cómo acreditaría el conector este hecho (fecha PROPIA del hecho, quien lo cerró, evidencia),
   * sin destino: la reconciliación agrega `instrumentBindingIds: [bindingId]` y `onlyActivityIds`.
   * Se usa cuando la fuente del hecho ya tiene una fila en el libro puesta por OTRO evento del
   * mismo origen (una inspección ejecutada y luego revisada comparten fila): reprocesar esa fila
   * contaría el hecho con la fecha de la última escritura y reescribiría datos que no son suyos.
   * Si el proveedor no lo da, esos hechos no se ofrecen.
   */
  // `subjectKey` viaja: una asistencia reconciliada debe contar a su persona
  // (cobertura por personas distintas), igual que en la emisión normal.
  accreditation?: Omit<AccreditationInput, "catalogActivityIds" | "activityNumbers" | "instrumentBindingIds" | "onlyActivityIds" | "programId">
}

export type PdtpNativeFactQuery = {
  instrument: PdtpInstrumentRef
  /** Compatibilidad del vínculo: `emit` la pasa como `instrumentBindingIds: [bindingId]`. */
  bindingId: string
  /** `null` = cualquier faena. */
  worksiteId: string | null
  from: string
  to: string | null
}

export interface PdtpNativeFactProvider {
  listFacts(query: PdtpNativeFactQuery, client: Client): Promise<PdtpNativeFact[]>
}

/* ── Registro de proveedores ───────────────────────────────────────────── */

const nativeFactProviders = new Map<string, PdtpNativeFactProvider>()

/** Registra (o reemplaza) el proveedor de hechos nativos de los instrumentos de un `sourceType`. */
export function registerPdtpNativeFactProvider(sourceType: string, provider: PdtpNativeFactProvider): void {
  nativeFactProviders.set(sourceType, provider)
}

export function getPdtpNativeFactProvider(sourceType: string): PdtpNativeFactProvider | undefined {
  return nativeFactProviders.get(sourceType)
}

/**
 * Inspecciones: los runs cerrados de la plantilla en el rango. Ejecutar cuenta
 * los `completed`/`reviewed` por su fecha de ejecución; revisar, los `reviewed` por
 * su fecha de revisión. Sin quien lo cerró no es verificable y no se lista.
 */
const inspectionNativeFactProvider: PdtpNativeFactProvider = {
  async listFacts(query, client) {
    const review = query.instrument.eventType === "review"
    const dateColumn = review ? preventionInspectionRuns.reviewedAt : preventionInspectionRuns.executedAt
    const rows = await client.select({
      id: preventionInspectionRuns.id,
      code: preventionInspectionRuns.code,
      worksiteId: preventionInspectionRuns.worksiteId,
      executedAt: preventionInspectionRuns.executedAt,
      executedByUserId: preventionInspectionRuns.executedByUserId,
      reviewedAt: preventionInspectionRuns.reviewedAt,
      reviewedByUserId: preventionInspectionRuns.reviewedByUserId,
    }).from(preventionInspectionRuns).where(and(
      eq(preventionInspectionRuns.templateId, query.instrument.sourceId),
      query.worksiteId ? eq(preventionInspectionRuns.worksiteId, query.worksiteId) : undefined,
      review ? eq(preventionInspectionRuns.status, "reviewed") : inArray(preventionInspectionRuns.status, ["completed", "reviewed"]),
      gte(dateColumn, chileDayStartInstant(query.from)),
      query.to ? lt(dateColumn, chileDayStartInstant(query.to)) : undefined,
    )).orderBy(asc(dateColumn), asc(preventionInspectionRuns.id)).limit(PDTP_RECONCILIATION_MAX_ITEMS + 1)

    return rows.flatMap((row) => {
      const occurredAt = review ? row.reviewedAt : row.executedAt
      const completedByUserId = review ? row.reviewedByUserId : row.executedByUserId
      if (!occurredAt || !completedByUserId) return []
      return [{
        factKey: row.id,
        factSourceType: "inspeccion",
        occurredAt,
        worksiteId: row.worksiteId,
        label: `Inspección ${row.code}`,
        // Sólo la compatibilidad de este vínculo: no reabre las demás actividades de la plantilla.
        emit: () => onInspectionCompleted({
          runId: row.id,
          worksiteId: row.worksiteId,
          completedAt: occurredAt,
          completedByUserId,
          instrumentBindingIds: [query.bindingId],
        }),
        // Lo mismo que acredita `onInspectionCompleted`, con la fecha de ESTE evento del run
        // (ejecución o revisión), que no es la de la fila compartida del libro.
        accreditation: {
          actorUserId: completedByUserId,
          sourceType: "inspeccion" as const,
          sourceId: row.id,
          worksiteId: row.worksiteId,
          occurredAt,
          executedQuantity: 1,
          evidenceRef: `Inspección completada: ${row.id}`,
          autoApproveByUserId: completedByUserId,
        },
      }]
    })
  },
}
registerPdtpNativeFactProvider("inspeccion", inspectionNativeFactProvider)

/* ── El vínculo y su contexto ──────────────────────────────────────────── */

type ReconcilableLink = {
  id: string
  programId: string
  programYear: number
  programVersion: number
  yearClosed: boolean
  activityId: string
  activityN: number
  activityTitle: string
  activityStatus: string
  bindingId: string
  worksiteId: string | null
  validFrom: string
  validUntil: string | null
  instrument: PdtpInstrumentRef
  connectorKey: string | null
  /** `null` = todas las faenas activas (programa corporativo sin membresía explícita). */
  operatingWorksiteIds: Set<string> | null
  excludedWorksiteIds: Set<string>
}

export type PdtpLinkActorForReconciliation = {
  userId: string
  userEmail?: string
  access: PdtpInstrumentAccess
}

async function loadLink(client: Client, linkId: string): Promise<ReconcilableLink | null> {
  const [row] = await client.select({
    id: pdtpActivityInstrumentLinks.id,
    programId: pdtpActivityInstrumentLinks.programId,
    programYear: pdtpPrograms.year,
    programVersion: pdtpPrograms.version,
    yearClosedAt: pdtpPrograms.yearClosedAt,
    appliesToAllWorksites: pdtpPrograms.appliesToAllWorksites,
    activityId: pdtpActivityInstrumentLinks.activityId,
    activityN: pdtpActivities.n,
    activityTitle: pdtpActivityDisplayTitleSql,
    activityStatus: pdtpActivities.status,
    bindingId: pdtpActivityInstrumentLinks.bindingId,
    worksiteId: pdtpActivityInstrumentLinks.worksiteId,
    validFrom: pdtpActivityInstrumentLinks.validFrom,
    validUntil: pdtpActivityInstrumentLinks.validUntil,
    sourceType: pdtpAccreditationBindings.sourceType,
    sourceId: pdtpAccreditationBindings.sourceId,
    eventType: pdtpAccreditationBindings.eventType,
    connectorKey: pdtpActivityExecutionConfigs.destinationConnectorKey,
  }).from(pdtpActivityInstrumentLinks)
    .innerJoin(pdtpPrograms, eq(pdtpPrograms.id, pdtpActivityInstrumentLinks.programId))
    .innerJoin(pdtpActivities, eq(pdtpActivities.id, pdtpActivityInstrumentLinks.activityId))
    .innerJoin(pdtpAccreditationBindings, eq(pdtpAccreditationBindings.id, pdtpActivityInstrumentLinks.bindingId))
    .leftJoin(pdtpActivityExecutionConfigs, eq(pdtpActivityExecutionConfigs.activityId, pdtpActivityInstrumentLinks.activityId))
    .where(eq(pdtpActivityInstrumentLinks.id, linkId))
    .limit(1)
  if (!row) return null

  const [members, exclusions] = await Promise.all([
    client.select({ worksiteId: pdtpProgramWorksites.worksiteId }).from(pdtpProgramWorksites)
      .where(and(eq(pdtpProgramWorksites.programId, row.programId), eq(pdtpProgramWorksites.isActive, true))),
    client.select({ worksiteId: pdtpActivityWorksiteExclusions.worksiteId }).from(pdtpActivityWorksiteExclusions)
      .where(eq(pdtpActivityWorksiteExclusions.activityId, row.activityId)),
  ])
  return {
    id: row.id,
    programId: row.programId,
    programYear: row.programYear,
    programVersion: row.programVersion,
    yearClosed: row.yearClosedAt !== null,
    activityId: row.activityId,
    activityN: row.activityN,
    activityTitle: row.activityTitle,
    activityStatus: row.activityStatus,
    bindingId: row.bindingId,
    worksiteId: row.worksiteId,
    validFrom: row.validFrom,
    validUntil: row.validUntil,
    instrument: { sourceType: row.sourceType, sourceId: row.sourceId, eventType: row.eventType as PdtpBindingEventType },
    connectorKey: row.connectorKey ?? null,
    operatingWorksiteIds: members.length > 0
      ? new Set(members.map((member) => member.worksiteId))
      : row.appliesToAllWorksites ? null : new Set(),
    excludedWorksiteIds: new Set(exclusions.map((item) => item.worksiteId)),
  }
}

/* ── Permisos (los mismos que vincular) ────────────────────────────────── */

function inScope(access: PdtpInstrumentAccess, worksiteId: string): boolean {
  return access.scope === "all" || access.scope.includes(worksiteId)
}

/** El vínculo se ve si alguna faena donde opera su programa está en el alcance de quien mira. */
function linkVisible(link: ReconcilableLink, access: PdtpInstrumentAccess): boolean {
  if (access.scope === "all") return true
  if (link.worksiteId !== null) return access.scope.includes(link.worksiteId)
  if (link.operatingWorksiteIds === null) return access.scope.length > 0
  return [...link.operatingWorksiteIds].some((id) => access.scope.includes(id))
}

/** Motivo de rechazo para aplicar, o `null` si puede. */
function applyDenial(access: PdtpInstrumentAccess, connector: PdtpExecutionConnector | undefined, link: ReconcilableLink): string | null {
  if (!access.permissions.includes(MANAGE_PERMISSION)) {
    return "No tienes permiso para administrar el programa de trabajo, así que no puedes reconciliar sus vinculaciones."
  }
  if (connector && !access.permissions.includes(connector.configurePermission)) {
    return `No tienes permiso para configurar ${connector.label}, así que no puedes reconciliar la vinculación de sus instrumentos.`
  }
  if (link.worksiteId === null) {
    return access.scope === "all"
      ? null
      : "Reconciliar un vínculo de todas las faenas requiere alcance sobre todas ellas."
  }
  return inScope(access, link.worksiteId) ? null : "Esa faena está fuera de tu alcance."
}

/* ── Análisis ──────────────────────────────────────────────────────────── */

type AnalysisItem = {
  kind: "ledger" | "native"
  /** Id del evento del libro, o `factKey` del hecho nativo. */
  key: string
  occurredAt: string
  worksiteId: string
  originType: string
  originId: string
  /** Rótulo legible dado por el proveedor (hechos que lo listó el submódulo). */
  label: string | null
  status: PdtpReconciliationStatus
  /** Hecho nativo cuya fuente ya tiene fila en el libro: se cuenta con el motor y su propia fecha. */
  viaEngine: boolean
  accreditation: PdtpNativeFact["accreditation"] | null
  emit: (() => Promise<void>) | null
}

type Analysis = {
  range: { from: string; to: string | null }
  items: AnalysisItem[]
  truncated: boolean
  providerAvailable: boolean
}

const ORIGIN_LABELS: Record<string, string> = {
  inspeccion: "Inspección",
  capacitacion_ocurrencia: "Capacitación",
  capacitacion_sesion: "Sesión de capacitación",
  documento: "Documento",
  emergencia: "Simulacro de emergencia",
}

function rangeOf(link: ReconcilableLink): { from: string; to: string | null } {
  const yearStart = `${link.programYear}-01-01`
  const nextYearStart = `${link.programYear + 1}-01-01`
  const from = link.validFrom > yearStart ? link.validFrom : yearStart
  const to = link.validUntil !== null && link.validUntil < nextYearStart ? link.validUntil : nextYearStart
  return { from, to }
}

function civilDate(instant: string): string {
  return todayInChile(Date.parse(instant))
}

function resultMentionsMissingLink(result: PdtpFulfillmentResultJson, link: ReconcilableLink): boolean {
  if (result.noLinkForBindings?.includes(link.bindingId)) return true
  return Boolean(result.skippedNotLinked?.some((entry) => entry.activityId === link.activityId))
}

function worksiteIsApplicable(link: ReconcilableLink, worksiteId: string): boolean {
  if (link.worksiteId !== null && link.worksiteId !== worksiteId) return false
  if (link.excludedWorksiteIds.has(worksiteId)) return false
  return link.operatingWorksiteIds === null || link.operatingWorksiteIds.has(worksiteId)
}

type PlannedPeriod = { year: number; month: number; week: number }

/** Un candidato antes de clasificarlo. `updatedAt` es el de la fila del libro de la que depende, si hay una. */
type Candidate = Omit<AnalysisItem, "status"> & { updatedAt: string | null; plannedPeriod: PlannedPeriod | null }

async function analyze(client: Client, link: ReconcilableLink, access: PdtpInstrumentAccess): Promise<Analysis> {
  const range = rangeOf(link)
  const empty: Analysis = { range, items: [], truncated: false, providerAvailable: nativeFactProviders.has(link.instrument.sourceType) }
  if (range.to !== null && range.from >= range.to) return empty
  const bindingJson = JSON.stringify([link.bindingId])

  /* 1. Hechos del libro con la compatibilidad del vínculo. Una fila lleva las compatibilidades de su
   *    ÚLTIMO evento (ejecutar o revisar), así que la fecha de la fila es la de este instrumento. */
  const ledgerRows = await client.select().from(pdtpFulfillmentEvents).where(and(
    eq(pdtpFulfillmentEvents.eventType, "completed"),
    inArray(pdtpFulfillmentEvents.status, ["rejected", "accredited"]),
    sql`${pdtpFulfillmentEvents.instrumentBindingIds} @> ${bindingJson}::jsonb`,
    link.worksiteId ? eq(pdtpFulfillmentEvents.worksiteId, link.worksiteId) : undefined,
    gte(pdtpFulfillmentEvents.occurredAt, chileDayStartInstant(range.from)),
    range.to ? lt(pdtpFulfillmentEvents.occurredAt, chileDayStartInstant(range.to)) : undefined,
  )).orderBy(asc(pdtpFulfillmentEvents.occurredAt), asc(pdtpFulfillmentEvents.id)).limit(PDTP_RECONCILIATION_MAX_ITEMS + 1)
  let truncated = ledgerRows.length > PDTP_RECONCILIATION_MAX_ITEMS

  const candidates = new Map<string, Candidate>()
  for (const row of ledgerRows.slice(0, PDTP_RECONCILIATION_MAX_ITEMS)) {
    const result = (row.resultJson ?? {}) as PdtpFulfillmentResultJson
    const lacksActivity = row.status === "rejected"
      ? resultMentionsMissingLink(result, link)
      : !(result.accredited ?? []).some((entry) => entry.activityId === link.activityId)
    if (!lacksActivity) continue
    const plannedYear = row.periodOverrideJson?.year ?? row.plannedYear
    if (plannedYear != null && plannedYear !== link.programYear) continue
    candidates.set(`ledger:${row.id}`, {
      kind: "ledger", key: row.id, occurredAt: row.occurredAt, worksiteId: row.worksiteId,
      originType: row.sourceType, originId: row.sourceId, label: null, viaEngine: false, accreditation: null,
      updatedAt: row.updatedAt, plannedPeriod: row.periodOverrideJson ?? null, emit: null,
    })
  }

  /* 2. Hechos que lista el submódulo, con su propia fecha. Sin fila en el libro son «nativos» y los
   *    emite su conector. Con una fila que no trae la compatibilidad del vínculo (otro evento del mismo
   *    origen la escribió) se cuentan con el motor y la fecha del hecho, sin tocar esa fila. */
  const provider = nativeFactProviders.get(link.instrument.sourceType)
  if (provider) {
    const facts = await provider.listFacts({
      instrument: link.instrument, bindingId: link.bindingId, worksiteId: link.worksiteId, from: range.from, to: range.to,
    }, client)
    truncated ||= facts.length > PDTP_RECONCILIATION_MAX_ITEMS
    const inRange = facts.slice(0, PDTP_RECONCILIATION_MAX_ITEMS).filter((fact) => {
      const date = civilDate(fact.occurredAt)
      return date >= range.from && (range.to === null || date < range.to)
    })
    const keys = inRange.map((fact) => fact.factKey)
    const ledgerOfFacts = keys.length === 0 ? [] : await client.select({
      sourceType: pdtpFulfillmentEvents.sourceType,
      sourceId: pdtpFulfillmentEvents.sourceId,
      status: pdtpFulfillmentEvents.status,
      updatedAt: pdtpFulfillmentEvents.updatedAt,
      instrumentBindingIds: pdtpFulfillmentEvents.instrumentBindingIds,
    }).from(pdtpFulfillmentEvents).where(and(
      eq(pdtpFulfillmentEvents.eventType, "completed"),
      inArray(pdtpFulfillmentEvents.sourceId, keys),
    ))
    for (const fact of inRange) {
      const sourceType = fact.factSourceType ?? link.instrument.sourceType
      const row = ledgerOfFacts.find((item) => item.sourceType === sourceType && item.sourceId === fact.factKey)
      const base = {
        kind: "native" as const, key: fact.factKey, occurredAt: fact.occurredAt, worksiteId: fact.worksiteId,
        originType: sourceType, originId: fact.factKey, label: fact.label, plannedPeriod: null,
      }
      if (!row) {
        candidates.set(`native:${fact.factKey}`, { ...base, viaEngine: false, accreditation: null, updatedAt: null, emit: fact.emit })
        continue
      }
      // Ya está en el libro con la compatibilidad: lo trajo el paso 1 (o no le falta nada).
      if ((row.instrumentBindingIds ?? []).includes(link.bindingId)) continue
      // En cola (pending/error) lo procesa el reintento normal. Sin cómo acreditarlo con su propia fecha, no se ofrece.
      if ((row.status !== "accredited" && row.status !== "rejected") || !fact.accreditation) continue
      candidates.set(`native:${fact.factKey}`, { ...base, viaEngine: true, accreditation: fact.accreditation, updatedAt: row.updatedAt, emit: null })
    }
  }

  const applicable = [...candidates.values()].filter((candidate) => worksiteIsApplicable(link, candidate.worksiteId))
  if (applicable.length === 0) return { ...empty, truncated }

  /* 3. Un hecho cuyo origen se revocó después no se cuenta (la última intención manda). */
  const dependent = applicable.filter((candidate) => candidate.updatedAt !== null)
  const revocations = dependent.length === 0 ? [] : await client.select({
    sourceType: pdtpFulfillmentEvents.sourceType,
    sourceId: pdtpFulfillmentEvents.sourceId,
    updatedAt: pdtpFulfillmentEvents.updatedAt,
  }).from(pdtpFulfillmentEvents).where(and(
    eq(pdtpFulfillmentEvents.eventType, "revoked"),
    inArray(pdtpFulfillmentEvents.sourceId, dependent.map((candidate) => candidate.originId)),
  ))
  const notRevoked = applicable.filter((candidate) => candidate.updatedAt === null || !revocations.some((revocation) =>
    revocation.sourceType === candidate.originType
    && revocation.sourceId === candidate.originId
    && revocation.updatedAt >= candidate.updatedAt!))
  if (notRevoked.length === 0) return { ...empty, truncated }

  /* 4. Clasificar: alcance, versión dueña del período, ya contado, período cerrado, elegible. */
  const keyOf = (candidate: Candidate) => accreditationKey(link.activityId, candidate.worksiteId, candidate.originType, candidate.originId)
  const counted = new Set((await client.select({ key: pdtpExecutions.idempotencyKey }).from(pdtpExecutions).where(and(
    eq(pdtpExecutions.activityId, link.activityId),
    inArray(pdtpExecutions.idempotencyKey, notRevoked.map(keyOf)),
  ))).map((row) => row.key))
  const closedMonths = new Set((await client.select({
    worksiteId: pdtpPeriodClosures.worksiteId, year: pdtpPeriodClosures.year, month: pdtpPeriodClosures.month,
  }).from(pdtpPeriodClosures).where(and(
    eq(pdtpPeriodClosures.programId, link.programId),
    eq(pdtpPeriodClosures.status, "closed"),
  ))).map((row) => `${row.worksiteId}:${row.year}:${row.month}`))
  // Las versiones del año: cada una es dueña de una ventana de períodos (`version-window.ts`), y el
  // motor sólo aplica un vínculo de la versión dueña del período del hecho. Una revisión v+1 copia
  // los vínculos con la misma compatibilidad, así que sin esto el vínculo de v1 «vería» hechos de v2.
  const versions = await client.select({
    id: pdtpPrograms.id, year: pdtpPrograms.year, version: pdtpPrograms.version, status: pdtpPrograms.status, activatedAt: pdtpPrograms.activatedAt,
  }).from(pdtpPrograms).where(and(
    eq(pdtpPrograms.year, link.programYear),
    inArray(pdtpPrograms.status, ["active", "closed"]),
  ))

  const items: AnalysisItem[] = notRevoked.map((candidate) => {
    const period = pdtpFactPeriod({ occurredAt: candidate.occurredAt, plannedPeriod: candidate.plannedPeriod })
    let status: PdtpReconciliationStatus
    if (!inScope(access, candidate.worksiteId)) status = "out_of_scope"
    else if (resolvePdtpVersionOwningPeriod(versions, period)?.id !== link.programId) status = "other_version"
    else if (counted.has(keyOf(candidate))) status = "already_counted"
    else if (link.yearClosed || closedMonths.has(`${candidate.worksiteId}:${link.programYear}:${period.month}`)) status = "closed_period"
    else status = "eligible"
    const { updatedAt: _updatedAt, plannedPeriod: _plannedPeriod, ...item } = candidate
    void _updatedAt
    void _plannedPeriod
    return { ...item, status }
  })
  return { range, items, truncated, providerAvailable: empty.providerAvailable }
}

function countByStatus(items: readonly AnalysisItem[]): PdtpReconciliationCounts {
  const counts: PdtpReconciliationCounts = { eligible: 0, closed_period: 0, already_counted: 0, other_version: 0, out_of_scope: 0 }
  for (const item of items) counts[item.status]++
  return counts
}

/* ── Vista previa ──────────────────────────────────────────────────────── */

const SAMPLE_ORDER: Record<PdtpReconciliationStatus, number> = { eligible: 0, closed_period: 1, other_version: 2, already_counted: 3, out_of_scope: 4 }

async function sampleOf(client: Client, items: readonly AnalysisItem[]): Promise<PdtpReconciliationSampleRow[]> {
  // Lo de otras faenas no se muestra: sólo se cuenta.
  const visible = items
    .filter((item) => item.status !== "out_of_scope")
    .sort((a, b) => SAMPLE_ORDER[a.status] - SAMPLE_ORDER[b.status] || a.occurredAt.localeCompare(b.occurredAt))
    .slice(0, SAMPLE_SIZE)
  if (visible.length === 0) return []
  const worksiteIds = [...new Set(visible.map((item) => item.worksiteId))]
  const names = new Map((await client.select({ id: worksites.id, name: worksites.name }).from(worksites)
    .where(inArray(worksites.id, worksiteIds))).map((row) => [row.id, row.name]))
  const runIds = visible.filter((item) => item.label === null && item.originType === "inspeccion").map((item) => item.originId)
  const runCodes = runIds.length === 0 ? new Map<string, string>() : new Map((await client.select({
    id: preventionInspectionRuns.id, code: preventionInspectionRuns.code,
  }).from(preventionInspectionRuns).where(inArray(preventionInspectionRuns.id, runIds))).map((row) => [row.id, row.code]))
  return visible.map((item) => ({
    kind: item.kind,
    key: item.key,
    occurredOn: civilDate(item.occurredAt),
    worksiteName: names.get(item.worksiteId) ?? null,
    origin: item.label
      ?? (item.originType === "inspeccion" && runCodes.has(item.originId) ? `Inspección ${runCodes.get(item.originId)}` : null)
      ?? ORIGIN_LABELS[item.originType]
      ?? "Registro del sistema",
    status: item.status,
  }))
}

function requireVisibleLink(link: ReconcilableLink | null, access: PdtpInstrumentAccess): ReconcilableLink {
  if (!link || !linkVisible(link, access)) throw new PdtpLinkValidationError(NOT_VISIBLE)
  return link
}

/**
 * Qué hechos anteriores al vínculo se pueden contar ahora, sin escribir nada.
 * Devuelve conteos por clase y una muestra legible (fecha, faena, origen).
 */
export async function previewPdtpLinkReconciliation(
  input: { linkId: string },
  actor: PdtpLinkActorForReconciliation,
): Promise<PdtpLinkReconciliationPreview> {
  const link = requireVisibleLink(await loadLink(db, input.linkId), actor.access)
  const analysis = await analyze(db, link, actor.access)
  const ledgerItems = analysis.items.filter((item) => item.kind === "ledger")
  const nativeItems = analysis.items.filter((item) => item.kind === "native")
  const connector = getPdtpExecutionConnector(link.connectorKey)
  const denial = applyDenial(actor.access, connector, link)

  const [instrument, [site]] = await Promise.all([
    describePdtpInstruments([link.instrument], actor.access, db).then((map) => [...map.values()][0] ?? null).catch(() => null),
    link.worksiteId ? db.select({ name: worksites.name }).from(worksites).where(eq(worksites.id, link.worksiteId)).limit(1) : Promise.resolve([]),
  ])
  const eligibleEventIds = ledgerItems.filter((item) => item.status === "eligible").map((item) => item.key)
  const eligibleFactKeys = nativeItems.filter((item) => item.status === "eligible").map((item) => item.key)
  return {
    linkId: link.id,
    programId: link.programId,
    activityId: link.activityId,
    activityLabel: `N°${link.activityN} ${link.activityTitle}`,
    instrumentLabel: instrument?.name ?? ORIGIN_LABELS[link.instrument.sourceType] ?? "Instrumento",
    worksiteId: link.worksiteId,
    worksiteName: site?.name ?? null,
    range: analysis.range,
    ledger: { counts: countByStatus(ledgerItems), eligibleEventIds, sample: await sampleOf(db, ledgerItems) },
    native: {
      available: analysis.providerAvailable,
      counts: countByStatus(nativeItems),
      eligibleFactKeys,
      sample: await sampleOf(db, nativeItems),
    },
    eligibleTotal: eligibleEventIds.length + eligibleFactKeys.length,
    truncated: analysis.truncated,
    canApply: denial === null,
    denial,
  }
}

/* ── Aplicar ───────────────────────────────────────────────────────────── */

const SKIP_MESSAGES: Record<string, string> = {
  not_candidate: "Ya no es un candidato de este vínculo (cambió desde la vista previa).",
  closed_period: "Su mes está cerrado: un período cerrado no se modifica.",
  other_version: "Pertenece a otra versión del programa: lo cuenta el vínculo de esa versión.",
  out_of_scope: "Está fuera de tu alcance.",
  not_found: "El registro ya no existe.",
  not_completed: "El registro ya no está en un estado que se pueda reprocesar.",
  revoked: "Su origen fue anulado después: no se cuenta.",
  year_closed: "El año del programa ya se cerró.",
  out_of_period: "Ocurrió fuera del año del programa.",
  excluded: "La actividad está excluida en esa faena.",
  subject_rule: "No corresponde a la regla de personas distintas de la actividad.",
  not_linked: "El vínculo no lo cubre en esa fecha y faena.",
  no_active_program: "No hay un programa activo que lo reciba.",
  outside_program: "La faena no pertenece al programa.",
  not_accredited: "El conector no lo dejó contado en la actividad.",
  emit_failed: "No se pudo emitir el hecho; intenta nuevamente.",
}

/** Un evento que el motor no contó: deshace su savepoint y se informa con su motivo. */
class NotApplied extends Error {
  constructor(readonly reason: string) {
    super(reason)
    this.name = "NotApplied"
  }
}

/** Por qué el motor no contó el hecho en la actividad, a partir de su resultado. */
function notAppliedReason(result: AccreditationResult): string {
  if (result.skippedYearClosed) return "year_closed"
  if (result.skippedOutOfPeriod) return "out_of_period"
  if (result.skippedExcluded.length > 0) return "excluded"
  if (result.skippedSubjectRule?.length) return "subject_rule"
  return "not_linked"
}

async function countExecutions(client: Client, link: ReconcilableLink): Promise<number> {
  const [row] = await client.select({ total: sql<number>`count(*)::int` }).from(pdtpExecutions).where(and(
    eq(pdtpExecutions.activityId, link.activityId),
    link.worksiteId ? eq(pdtpExecutions.worksiteId, link.worksiteId) : undefined,
  ))
  return row?.total ?? 0
}

function uniqueIds(values: readonly string[] | undefined, what: string): string[] {
  const list = [...new Set((values ?? []).map((value) => value.trim()).filter(Boolean))]
  if (list.length > PDTP_RECONCILIATION_MAX_ITEMS) {
    throw new PdtpLinkValidationError(`Se pueden reconciliar hasta ${PDTP_RECONCILIATION_MAX_ITEMS} ${what} por vez.`)
  }
  return list
}

/**
 * Cuenta en la actividad vinculada los hechos elegidos, revalidándolo todo al
 * confirmar: lo que dejó de ser elegible desde la vista previa se omite con su
 * motivo. Repetir la operación no duplica.
 *
 * - Eventos del libro: se reprocesan contra esa única actividad
 *   (`reprocessPdtpFulfillmentEventForActivity`), en una transacción que bloquea la
 *   actividad. Conservan su fecha, faena, evidencia y clave.
 * - Hechos nativos sin fila en el libro: se emiten por el conector normal del
 *   submódulo, que escribe en el libro y acredita con sus propias claves idempotentes.
 * - Hechos nativos cuya fuente ya tiene fila en el libro de otro evento (ejecutar y
 *   revisar una inspección comparten fila): se cuentan con el motor y la fecha propia
 *   del hecho, y esa fila no se reescribe.
 *
 * Deja auditoría con el motivo, el alcance y los conteos antes y después.
 */
export async function applyPdtpLinkReconciliation(
  input: PdtpLinkReconciliationInput,
  actor: PdtpLinkActorForReconciliation,
): Promise<PdtpLinkReconciliationResult> {
  const reason = (input.reason?.trim() ?? "").slice(0, MAX_REASON_LENGTH)
  if (reason.length < MIN_REASON_LENGTH) {
    throw new PdtpLinkValidationError(`Escribe el motivo de la reconciliación (al menos ${MIN_REASON_LENGTH} caracteres).`)
  }
  const eventIds = uniqueIds(input.eventIds, "registros del libro")
  const nativeFactKeys = uniqueIds(input.nativeFactKeys, "registros nativos")
  if (eventIds.length + nativeFactKeys.length === 0) {
    throw new PdtpLinkValidationError("Elige al menos un registro para reconciliar.")
  }

  const first = requireVisibleLink(await loadLink(db, input.linkId), actor.access)
  const denial = applyDenial(actor.access, getPdtpExecutionConnector(first.connectorKey), first)
  if (denial) throw new PdtpLinkForbiddenError(denial)

  const skipped: PdtpReconciliationSkip[] = []
  let alreadyCounted = 0
  let appliedLedger = 0
  let appliedNative = 0
  const before = await countExecutions(db, first)

  /* Una transacción con la actividad bloqueada: revalida todo y cuenta los eventos del libro y los
   * hechos que se cuentan con el motor. Los que emite el conector del submódulo se emiten al confirmar. */
  const toEmit: AnalysisItem[] = []
  const link = await db.transaction(async (tx) => {
    await tx.execute(sql`SELECT id FROM ${pdtpActivities} WHERE id = ${first.activityId} FOR UPDATE`)
    const current = requireVisibleLink(await loadLink(tx, input.linkId), actor.access)
    const currentDenial = applyDenial(actor.access, getPdtpExecutionConnector(current.connectorKey), current)
    if (currentDenial) throw new PdtpLinkForbiddenError(currentDenial)

    const analysis = await analyze(tx, current, actor.access)
    const ledgerByKey = new Map(analysis.items.filter((item) => item.kind === "ledger").map((item) => [item.key, item]))
    const nativeByKey = new Map(analysis.items.filter((item) => item.kind === "native").map((item) => [item.key, item]))

    /** Decide si un pedido se puede aplicar ahora; si no, lo cuenta como ya contado u lo omite con su motivo. */
    const checkRequested = (kind: "ledger" | "native", key: string, item: AnalysisItem | undefined): item is AnalysisItem => {
      if (!item) {
        skipped.push({ kind, key, reason: SKIP_MESSAGES.not_candidate! })
        return false
      }
      if (item.status === "already_counted") {
        alreadyCounted++
        return false
      }
      if (item.status !== "eligible") {
        skipped.push({ kind, key, reason: SKIP_MESSAGES[item.status] ?? SKIP_MESSAGES.not_candidate! })
        return false
      }
      return true
    }
    const skipForError = (kind: "ledger" | "native", key: string, error: unknown) => {
      let reason = SKIP_MESSAGES.emit_failed!
      if (error instanceof NotApplied) reason = SKIP_MESSAGES[error.reason] ?? SKIP_MESSAGES.not_linked!
      else if (error instanceof PdtpNoActiveProgramError) reason = SKIP_MESSAGES.no_active_program!
      else if (error instanceof PdtpWorksiteNotInProgramError) reason = SKIP_MESSAGES.outside_program!
      skipped.push({ kind, key, reason })
    }

    for (const eventId of eventIds) {
      const item = ledgerByKey.get(eventId)
      if (!checkRequested("ledger", eventId, item)) continue
      try {
        await tx.transaction(async (savepoint) => {
          const result = await reprocessPdtpFulfillmentEventForActivity({ eventId, activityId: current.activityId }, savepoint as Tx)
          // Lo que el motor no contó no deja nada escrito.
          if (result.outcome !== "accredited") throw new NotApplied(result.reason)
        })
        appliedLedger++
      } catch (error) {
        skipForError("ledger", eventId, error)
      }
    }

    for (const factKey of nativeFactKeys) {
      const item = nativeByKey.get(factKey)
      if (!checkRequested("native", factKey, item)) continue
      if (!item.viaEngine) {
        toEmit.push(item)
        continue
      }
      // La fuente ya tiene fila en el libro de otro evento del mismo origen: se cuenta con la fecha
      // propia del hecho y esa fila no se reescribe.
      try {
        await tx.transaction(async (savepoint) => {
          const accreditation: AccreditationInput = {
            ...item.accreditation!,
            instrumentBindingIds: [current.bindingId],
            onlyActivityIds: [current.activityId],
          }
          const result = await accreditPdtpFromEvent(accreditation, savepoint as Tx)
          if (!result.accredited.some((entry) => entry.activityId === current.activityId)) throw new NotApplied(notAppliedReason(result))
          await linkPdtpScheduledInstancesToFulfillment(accreditation, result, savepoint as Tx)
        })
        appliedNative++
      } catch (error) {
        skipForError("native", factKey, error)
      }
    }
    return current
  })

  /* Hechos que nunca entraron al libro: los emite el conector del submódulo (cada uno es idempotente por su clave). */
  for (const item of toEmit) {
    try {
      await item.emit!()
    } catch {
      skipped.push({ kind: "native", key: item.key, reason: SKIP_MESSAGES.emit_failed! })
      continue
    }
    // El conector no lanza ni informa: se comprueba que la ejecución quedó.
    const [execution] = await db.select({ id: pdtpExecutions.id }).from(pdtpExecutions).where(and(
      eq(pdtpExecutions.activityId, link.activityId),
      eq(pdtpExecutions.idempotencyKey, accreditationKey(link.activityId, item.worksiteId, item.originType, item.originId)),
    )).limit(1)
    if (execution) appliedNative++
    else skipped.push({ kind: "native", key: item.key, reason: SKIP_MESSAGES.not_accredited! })
  }

  const after = await countExecutions(db, link)
  await recordAudit({
    userId: actor.userId,
    userEmail: actor.userEmail,
    action: "update",
    entityType: "pdtp_activity_instrument_link",
    entityId: link.id,
    entityCode: `PDTP ${link.programYear} v${link.programVersion} · N°${link.activityN}`,
    oldState: { reconciliation: "before", executions: before },
    newState: {
      reconciliation: "applied",
      executions: after,
      scope: link.worksiteId ?? "all_worksites",
      range: rangeOf(link),
      requested: { ledger: eventIds.length, native: nativeFactKeys.length },
      applied: { ledger: appliedLedger, native: appliedNative },
      alreadyCounted,
      skipped: skipped.length,
    },
    reason,
    worksiteId: link.worksiteId,
  })

  return {
    linkId: link.id,
    applied: { ledger: appliedLedger, native: appliedNative },
    alreadyCounted,
    skipped,
    before: { executions: before },
    after: { executions: after },
  }
}
