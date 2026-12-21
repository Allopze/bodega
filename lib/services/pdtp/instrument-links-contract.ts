/**
 * lib/services/pdtp/instrument-links-contract.ts
 *
 * Contrato compartido de la vinculación bidireccional entre actividades del
 * PDTP e instrumentos de los submódulos (cursos, plantillas, planes, tipos
 * documentales). Sólo tipos, constantes y funciones puras: lo importan
 * componentes cliente, acciones de servidor y servicios por igual, así que no
 * puede tocar la base de datos ni `server-only`.
 *
 * Vocabulario (el mismo en el PDTP y en los submódulos):
 *
 * - **Compatibilidad** (`pdtp_accreditation_bindings`): un instrumento y un
 *   evento pueden acreditar una actividad de catálogo. Global.
 * - **Vínculo** (`pdtp_activity_instrument_links`): esa compatibilidad aplicada
 *   a una actividad anual, con faena opcional y vigencia. Es lo que la
 *   interfaz llama «vincular» desde cualquiera de los dos lados.
 * - **Instrumento**: el registro nativo que produce hechos (un curso, una
 *   plantilla). Se identifica con `PdtpInstrumentRef`, nunca con el id del
 *   vínculo, y nunca con el id del hecho (sesión, ejecución, simulacro).
 */

export const PDTP_BINDING_EVENT_TYPES = ["execute", "review", "publish", "acknowledge", "close", "complete_drill"] as const
export type PdtpBindingEventType = (typeof PDTP_BINDING_EVENT_TYPES)[number]

/* ── Intención de acreditación (firmada, esquema 21) ───────────────────── */

export const PDTP_ACCREDITATION_MODES = ["instrument", "native_event", "manual"] as const
export type PdtpAccreditationMode = (typeof PDTP_ACCREDITATION_MODES)[number]

export const PDTP_ACCREDITATION_MODE_LABELS: Record<PdtpAccreditationMode, string> = {
  instrument: "Con un instrumento del submódulo",
  native_event: "Con un evento del sistema",
  manual: "Con una constancia",
}

export const PDTP_COVERAGE_COUNTINGS = ["quantity", "distinct_subjects"] as const
export type PdtpCoverageCounting = (typeof PDTP_COVERAGE_COUNTINGS)[number]

/* ── Estado de configuración de una actividad (derivado, nunca guardado) ── */

export const PDTP_LINK_STATES = ["configured", "pending_link", "pending_enablement", "manual", "invalid"] as const
export type PdtpLinkState = (typeof PDTP_LINK_STATES)[number]

export const PDTP_LINK_STATE_LABELS: Record<PdtpLinkState, string> = {
  configured: "Configurada",
  pending_link: "Pendiente de vinculación",
  pending_enablement: "Pendiente de habilitación",
  manual: "Acreditación manual",
  invalid: "Configuración inválida",
}

/** Tono para `StateBadge`/`Badge`; el estado se dice siempre con texto. */
export const PDTP_LINK_STATE_TONES: Record<PdtpLinkState, "success" | "warning" | "neutral" | "danger" | "info"> = {
  configured: "success",
  pending_link: "warning",
  pending_enablement: "warning",
  manual: "info",
  invalid: "danger",
}

/** Orden de atención: lo que impide acreditar primero. */
export const PDTP_LINK_STATE_RANK: Record<PdtpLinkState, number> = {
  invalid: 0,
  pending_link: 1,
  pending_enablement: 2,
  manual: 3,
  configured: 4,
}

/* ── Instrumentos ──────────────────────────────────────────────────────── */

/** Identidad de un instrumento: tipo de fuente + id del registro nativo + evento. */
export type PdtpInstrumentRef = {
  sourceType: string
  sourceId: string
  eventType: PdtpBindingEventType
}

export function pdtpInstrumentKey(ref: PdtpInstrumentRef): string {
  return `${ref.sourceType}:${ref.sourceId}:${ref.eventType}`
}

export function samePdtpInstrument(a: PdtpInstrumentRef, b: PdtpInstrumentRef): boolean {
  return a.sourceType === b.sourceType && a.sourceId === b.sourceId && a.eventType === b.eventType
}

/** Una clase de instrumento que un destino admite (declarada en `connectors.ts`). */
export type PdtpInstrumentKind = {
  sourceType: string
  eventType: PdtpBindingEventType
  /** Nombre del trabajo diario, en singular: «Curso», «Plantilla de inspección». */
  label: string
  /** Cuándo aporta: «al cerrar una sesión del curso». */
  eventLabel: string
}

/**
 * `usable`: puede acreditar hoy. Los demás son vinculables (se reserva el
 * vínculo) pero no acreditan hasta quedar vigentes: la actividad queda
 * «Pendiente de habilitación».
 */
export type PdtpInstrumentStatus = "usable" | "draft" | "inactive" | "retired"

export type PdtpInstrumentSummary = {
  ref: PdtpInstrumentRef
  connectorKey: string
  kindLabel: string
  eventLabel: string
  code: string | null
  name: string
  versionLabel: string | null
  status: PdtpInstrumentStatus
  /** Texto del estado para la persona: «Aprobada», «Borrador», «Inactivo». */
  statusLabel: string
  /** Qué falta para que sea `usable`, si no lo es. */
  enablementHint: string | null
  /** `null` = corporativo (todas las faenas). */
  worksiteNames: string[] | null
  /** Vínculos vigentes visibles para quien consulta. */
  activeLinkCount: number
  /** Pantalla nativa del instrumento, ya resuelta en el servidor con permisos. */
  href: string | null
}

export type PdtpInstrumentSearchInput = {
  connectorKey: string
  /** Si se omite, busca en todas las clases que el destino admite. */
  sourceType?: string
  eventType?: PdtpBindingEventType
  query?: string
  /** 1 en adelante. */
  page?: number
  /** Tope 50 en el servidor. */
  pageSize?: number
  /** Prioriza (no filtra) los instrumentos de la faena. */
  worksiteId?: string | null
}

export type PdtpInstrumentSearchPage = {
  items: PdtpInstrumentSummary[]
  page: number
  hasMore: boolean
}

/* ── Vínculos ──────────────────────────────────────────────────────────── */

export type PdtpLinkOrigin = "manual" | "batch" | "copy" | "revision" | "legacy_migration"

export type PdtpActivityLinkSummary = {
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
  instrument: PdtpInstrumentSummary
  /** `null` = todas las faenas del programa donde la actividad aplica. */
  worksiteId: string | null
  worksiteName: string | null
  requirementKey: string | null
  validFrom: string
  validUntil: string | null
  origin: PdtpLinkOrigin
  createdAt: string
  createdByName: string | null
}

/**
 * Vínculo de catálogo histórico (`applicationScope = 'catalog'`): aplica a todo
 * programa con esa actividad de catálogo. Se muestra para que nada quede
 * oculto, con su editor nativo cuando existe.
 */
export type PdtpCatalogBindingSummary = {
  bindingId: string
  instrument: PdtpInstrumentSummary
  catalogActivityId: string
  catalogCode: string
  catalogTitle: string
}

export type PdtpLinkNextAction =
  | { kind: "link"; connectorKey: string; kindLabel: string }
  | { kind: "enable"; instrument: PdtpInstrumentSummary }
  | { kind: "fix"; message: string }
  | { kind: "manual"; href: string }
  | { kind: "request"; roleLabels: string[] }

export type PdtpLinkStateEntry = {
  activityId: string
  /** `null` = el estado vale para todas las faenas donde aplica. */
  worksiteId: string | null
  worksiteName: string | null
  state: PdtpLinkState
  /** Motivo en lenguaje de la persona, sin ids internos. */
  reason: string
  nextAction: PdtpLinkNextAction | null
}

export type PdtpActivityLinkOverview = {
  activityId: string
  programId: string
  n: number
  title: string
  connectorKey: string | null
  connectorLabel: string | null
  accreditationMode: PdtpAccreditationMode | null
  /** Estado agregado: el peor de `byWorksite`. */
  state: PdtpLinkState
  reason: string
  byWorksite: PdtpLinkStateEntry[]
  links: PdtpActivityLinkSummary[]
  catalogBindings: PdtpCatalogBindingSummary[]
  /** Huella de los vínculos abiertos, para el control de concurrencia. */
  fingerprint: string
  responsibleDisplay: string
  nextDueOn: string | null
}

/* ── Operaciones (mismo servicio desde los dos lados) ──────────────────── */

export type PdtpLinkInstrumentInput = {
  activityId: string
  instrument: PdtpInstrumentRef
  worksiteId?: string | null
  requirementKey?: string | null
  /** AAAA-MM-DD; por defecto, hoy en Chile. No puede caer en un período cerrado. */
  validFrom?: string | null
  reason?: string | null
  /** Huella que la persona vio; si cambió, la operación se rechaza sin escribir. */
  expectedFingerprint?: string | null
}

export type PdtpUnlinkInstrumentInput = {
  linkId: string
  reason: string
  expectedFingerprint?: string | null
}

export type PdtpReplaceInstrumentLinkInput = {
  linkId: string
  instrument: PdtpInstrumentRef
  reason: string
  expectedFingerprint?: string | null
}

export type PdtpLinkOperationResult = {
  linkId: string | null
  /** `false` cuando la petición repetida no cambió nada (idempotencia). */
  changed: boolean
  fingerprint: string
}

export type PdtpLinkBatchRow = {
  activityId: string
  instrument: PdtpInstrumentRef
  worksiteId?: string | null
}

export type PdtpLinkBatchRowStatus = "ready" | "already_linked" | "conflict" | "incompatible" | "forbidden" | "not_found"

export type PdtpLinkBatchPreviewRow = PdtpLinkBatchRow & {
  status: PdtpLinkBatchRowStatus
  message: string
  /** Huella de la actividad al previsualizar; se reenvía al confirmar. */
  fingerprint: string | null
  activityLabel: string | null
  instrumentLabel: string | null
}

export type PdtpLinkBatchApplyInput = {
  rows: Array<PdtpLinkBatchRow & { expectedFingerprint: string | null }>
  reason: string
}

/** Política del lote: atómica. Si una fila confirmada falla, no se escribe ninguna. */
export type PdtpLinkBatchApplyResult =
  | { ok: true; applied: number; unchanged: number }
  | { ok: false; rows: PdtpLinkBatchPreviewRow[] }

export type PdtpActivityCandidate = {
  activityId: string
  programId: string
  programYear: number
  programVersion: number
  programStatus: string
  n: number
  title: string
  catalogCode: string | null
  connectorKey: string | null
  connectorLabel: string | null
  compatible: boolean
  incompatibleReason: string | null
  state: PdtpLinkState
  alreadyLinked: boolean
  /** `null` = todas las faenas del programa. */
  worksites: Array<{ id: string; name: string }> | null
  fingerprint: string
}

export type PdtpActivitySearchInput = {
  instrument: PdtpInstrumentRef
  year?: number | null
  programId?: string | null
  worksiteId?: string | null
  query?: string | null
  state?: PdtpLinkState | "all" | null
  page?: number
  pageSize?: number
}

export type PdtpActivitySearchPage = {
  items: PdtpActivityCandidate[]
  page: number
  hasMore: boolean
}

/* ── Errores con mensaje para la persona ───────────────────────────────── */

export class PdtpLinkConflictError extends Error {
  constructor(message = "Las vinculaciones de esta actividad cambiaron mientras las editabas. Revisa los cambios y vuelve a intentar.") {
    super(message)
    this.name = "PdtpLinkConflictError"
  }
}

export class PdtpLinkForbiddenError extends Error {
  constructor(message = "No tienes permiso para cambiar esta vinculación.") {
    super(message)
    this.name = "PdtpLinkForbiddenError"
  }
}

export class PdtpLinkValidationError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "PdtpLinkValidationError"
  }
}

/* ── Cálculo («Ver cálculo») ───────────────────────────────────────────── */

export type PdtpCalculationRecordStatus = "accepted" | "rejected" | "duplicate" | "pending" | "revoked"

export const PDTP_CALCULATION_RECORD_LABELS: Record<PdtpCalculationRecordStatus, string> = {
  accepted: "Cuenta",
  rejected: "No cuenta",
  duplicate: "Repetido",
  pending: "Pendiente de revisión",
  revoked: "Anulado",
}

export type PdtpCalculationRecord = {
  id: string
  label: string
  occurredOn: string | null
  status: PdtpCalculationRecordStatus
  /** Por qué cuenta o no, en lenguaje de la persona. */
  reason: string | null
  /** Nombre del sujeto sólo si quien consulta puede verlo. */
  subjectLabel: string | null
  /** Registro de origen, sólo si quien consulta puede abrirlo. */
  href: string | null
}

export type PdtpCalculationEmptyReason = "no_cases" | "not_applicable" | "missing_data" | "overdue"

export type PdtpActivityCalculation = {
  activityId: string
  worksiteId: string | null
  year: number
  /** Período evaluado, AAAA-MM-DD. */
  periodStart: string
  periodEnd: string
  indicatorMode: string
  counting: PdtpCoverageCounting
  numerator: number
  denominator: number | null
  targetPercent: number | null
  /** Personas o unidades que exige la meta: ceil(población × meta / 100). */
  threshold: number | null
  realPercent: number | null
  met: boolean | null
  /** Aporte formal al cumplimiento del PDTP, separado de la cobertura real. */
  formal: { planned: number; executed: number } | null
  /** «18 de 20 conductores capacitados · Meta alcanzada · 2 pendientes». */
  summary: string
  /** `null` = sin permiso para ver a las personas. */
  pendingSubjects: Array<{ subjectKey: string; label: string }> | null
  pendingSubjectCount: number | null
  records: PdtpCalculationRecord[]
  emptyReason: PdtpCalculationEmptyReason | null
}

/* ── Entrada del creador/editor de actividades ─────────────────────────── */

export const PDTP_SUBJECT_SOURCE_KEYS = ["dotacion", "extintores", "expuestos_ges", "equipos", "trabajadores_nuevos", "trabajadores_capacidad"] as const
export type PdtpSubjectSourceKey = (typeof PDTP_SUBJECT_SOURCE_KEYS)[number]

/** Poblaciones con identidades (personas), las únicas que admiten `distinct_subjects`. */
export const PDTP_NOMINAL_SUBJECT_SOURCES: readonly PdtpSubjectSourceKey[] = ["dotacion", "trabajadores_capacidad"]

/** «¿Cómo se acredita?» tal como lo envía el formulario. */
export type PdtpActivityAccreditationInput = {
  mode: PdtpAccreditationMode
  /** Obligatorio con `native_event`: `<conector>:<evento>` del destino. */
  completionEventKey?: string | null
  /** «Vincular ahora»: se crea en la misma transacción que la actividad. */
  initialLink?: { instrument: PdtpInstrumentRef; worksiteId?: string | null } | null
}

/** «¿Cómo se mide?». Ausente al editar = se conserva lo guardado. */
export type PdtpActivityMeasurementInput = {
  indicatorMode: "planned_vs_completed" | "closed_on_time" | "coverage"
  coverageCounting?: PdtpCoverageCounting
  /** Meta en % (1–100) para `coverage`; `null` en los demás modos. */
  targetValue?: number | null
  subjectSource?: PdtpSubjectSourceKey | null
  subjectCapabilityCodes?: string[] | null
}

/** Destino resuelto de un hecho, tal como lo devuelve `resolvePdtpAccreditationTarget`. */
export type PdtpAccreditationTargetLike = {
  catalogActivityIds?: string[]
  activityNumbers?: number[]
  instrumentBindingIds?: string[]
}

/** Si un hecho tiene a dónde acreditar: catálogo, números heredados o vínculos operativos. */
export function hasPdtpAccreditationTarget(target: PdtpAccreditationTargetLike | null | undefined): boolean {
  return Boolean(target && (
    (target.catalogActivityIds?.length ?? 0) > 0
    || (target.activityNumbers?.length ?? 0) > 0
    || (target.instrumentBindingIds?.length ?? 0) > 0
  ))
}

/* ── Funciones puras compartidas ───────────────────────────────────────── */

/**
 * Cuántos sujetos exige la meta: el entero superior de población × meta / 100.
 * Sin meta, toda la población. La misma regla que `computePdtpIndicatorsFromInputs`
 * usa para el aporte formal de una cobertura.
 */
export function pdtpCoverageThreshold(population: number, targetPercent: number | null | undefined): number {
  if (!Number.isFinite(population) || population <= 0) return 0
  const pct = targetPercent === null || targetPercent === undefined || !Number.isFinite(targetPercent) ? 100 : targetPercent
  return Math.ceil((population * pct) / 100)
}

/**
 * Huella estable de un conjunto de vínculos abiertos (FNV-1a de 32 bits sobre
 * los ids ordenados). La envía el cliente con lo que vio; el servidor la
 * recalcula bajo bloqueo y rechaza si no coincide.
 */
export function pdtpLinkSetFingerprint(openLinkIds: readonly string[]): string {
  const input = [...openLinkIds].sort().join("|")
  let hash = 0x811c9dc5
  for (let index = 0; index < input.length; index++) {
    hash ^= input.charCodeAt(index)
    hash = Math.imul(hash, 0x01000193) >>> 0
  }
  return `l${openLinkIds.length}-${hash.toString(16).padStart(8, "0")}`
}

/** El peor estado de una lista (para el agregado por actividad). */
export function worstPdtpLinkState(states: readonly PdtpLinkState[]): PdtpLinkState {
  if (states.length === 0) return "configured"
  return [...states].sort((a, b) => PDTP_LINK_STATE_RANK[a] - PDTP_LINK_STATE_RANK[b])[0]!
}

/** Clave del evento de cumplimiento nativo: `<conector>:<evento>`. */
export function pdtpCompletionEventKey(connectorKey: string, eventKey: string): string {
  return `${connectorKey}:${eventKey}`
}

export function parsePdtpCompletionEventKey(value: string | null | undefined): { connectorKey: string; eventKey: string } | null {
  if (!value) return null
  const match = /^([a-z_]+):([a-z_]+)$/.exec(value)
  return match ? { connectorKey: match[1]!, eventKey: match[2]! } : null
}

/** Sujeto nominal de un hecho: una persona trabajadora. */
export function pdtpWorkerSubjectKey(workerId: string): string {
  return `worker:${workerId}`
}
