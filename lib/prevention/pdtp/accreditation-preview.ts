/**
 * lib/prevention/pdtp/accreditation-preview.ts
 *
 * Reglas puras del creador y editor de actividades del PDTP para las dos
 * preguntas, «¿Cómo sabremos que se cumplió?» y «¿Qué se exige?»:
 *
 * - qué opciones ofrece cada submódulo según lo que declara su conector
 *   (`instrumentKinds`, `supportedEvents`);
 * - cómo se arma lo que se envía al servidor (`accreditation` y `measurement`);
 * - la vista previa en lenguaje de la persona (qué contará y qué meta exige);
 * - «Qué cambiará» al editar (antes → después).
 *
 * Sin React ni base de datos: la usan el formulario y sus pruebas. El contrato
 * de datos es `lib/services/pdtp/instrument-links-contract.ts`.
 */

import {
  PDTP_NOMINAL_SUBJECT_SOURCES,
  parsePdtpCompletionEventKey,
  pdtpCompletionEventKey,
  pdtpCoverageThreshold,
  type PdtpAccreditationMode,
  type PdtpActivityAccreditationInput,
  type PdtpActivityMeasurementInput,
  type PdtpCoverageCounting,
  type PdtpInstrumentKind,
  type PdtpInstrumentRef,
  type PdtpSubjectSourceKey,
} from "@/lib/services/pdtp/instrument-links-contract"
import { MONTH_NAMES } from "@/lib/utils"
import { ACCREDITATION_CHOICE_TITLES, MEASUREMENT_CHOICE_COPY } from "./creator-copy"

/* ── Vocabulario ───────────────────────────────────────────────────────── */

export type PdtpScheduleModeKey = "scheduled" | "on_demand" | "triggered"

/** Las tres formas de medir que ofrece la interfaz. */
export type PdtpMeasurementMode = "planned_vs_completed" | "closed_on_time" | "coverage"

/**
 * Lo que la persona elige en «¿Cómo se acredita?». `link_now` y `link_later`
 * sólo existen al crear (los dos son el modo «instrumento»: uno con el vínculo
 * incluido y otro sin él); al editar, el vínculo se administra en su panel y
 * queda `instrument`. `historical` es una actividad anterior al modelo nuevo
 * (`accreditation_mode` nulo): se muestra, pero no se envía nada si no se toca.
 */
export type PdtpAccreditationChoice = "link_now" | "link_later" | "instrument" | "native_event" | "manual" | "historical"

export type AccreditationConnector = {
  key: string
  label: string
  instrumentKinds?: readonly PdtpInstrumentKind[]
  supportedEvents: ReadonlyArray<{ key: string; label: string }>
  /** Eventos que acreditan solos; si falta, se usan `supportedEvents`. */
  completionEvents?: ReadonlyArray<{ key: string; label: string }>
}

function completionEventsOf(connector: AccreditationConnector): ReadonlyArray<{ key: string; label: string }> {
  return connector.completionEvents ?? connector.supportedEvents
}

export const MEASUREMENT_MODE_LABELS: Record<PdtpMeasurementMode, string> = {
  planned_vs_completed: MEASUREMENT_CHOICE_COPY.planned_vs_completed.title,
  coverage: MEASUREMENT_CHOICE_COPY.coverage.title,
  closed_on_time: MEASUREMENT_CHOICE_COPY.closed_on_time.title,
}

export const MEASUREMENT_MODE_DESCRIPTIONS: Record<PdtpMeasurementMode, string> = {
  planned_vs_completed: MEASUREMENT_CHOICE_COPY.planned_vs_completed.description,
  coverage: MEASUREMENT_CHOICE_COPY.coverage.description,
  closed_on_time: MEASUREMENT_CHOICE_COPY.closed_on_time.description,
}

/** Modos guardados que la interfaz no ofrece pero sabe mostrar y conservar. */
const LEGACY_MEASUREMENT_LABELS: Record<string, string> = {
  completed_count: "Cantidad ejecutada",
  not_applicable: "No aplica",
}

export function measurementModeLabel(mode: string): string {
  return (MEASUREMENT_MODE_LABELS as Record<string, string>)[mode] ?? LEGACY_MEASUREMENT_LABELS[mode] ?? mode
}

export function isMeasurementMode(value: string): value is PdtpMeasurementMode {
  return value === "planned_vs_completed" || value === "closed_on_time" || value === "coverage"
}

export const SUBJECT_SOURCE_LABELS: Record<PdtpSubjectSourceKey, string> = {
  dotacion: "Dotación de la faena",
  trabajadores_capacidad: "Personas con capacidades",
  expuestos_ges: "Personas expuestas a un agente",
  equipos: "Equipos de la faena",
  extintores: "Extintores de la faena",
  trabajadores_nuevos: "Trabajadores nuevos del período",
}

/** Sujeto de un padrón en singular, para «cada …». */
const SUBJECT_SOURCE_UNIT: Record<PdtpSubjectSourceKey, string> = {
  dotacion: "trabajador de la dotación",
  trabajadores_capacidad: "trabajador con las capacidades elegidas",
  expuestos_ges: "persona expuesta a un agente",
  equipos: "equipo de la faena",
  extintores: "extintor de la faena",
  trabajadores_nuevos: "trabajador nuevo del período",
}

/** Las poblaciones que se ofrecen al crear: personas. */
export const OFFERED_SUBJECT_SOURCES: readonly PdtpSubjectSourceKey[] = ["dotacion", "trabajadores_capacidad"]

export const NO_SUBJECT_SOURCE_LABEL = "Lista cargada por faena"

export function isNominalSubjectSource(source: string | null | undefined): boolean {
  return Boolean(source) && (PDTP_NOMINAL_SUBJECT_SOURCES as readonly string[]).includes(source!)
}

/* ── Gramática mínima ──────────────────────────────────────────────────── */

/** «Curso», «Plantilla de inspección (revisión)» → «curso», «plantilla de inspección». */
export function instrumentNoun(kinds: readonly PdtpInstrumentKind[] | undefined): string {
  const first = kinds?.[0]
  if (!first) return "instrumento"
  const sameSource = kinds!.every((kind) => kind.sourceType === first.sourceType)
  const base = (sameSource ? first.label : "instrumento").replace(/\s*\(.*\)\s*$/, "").trim()
  return base.charAt(0).toLocaleLowerCase("es-CL") + base.slice(1)
}

function isFeminine(noun: string): boolean {
  const head = noun.trim().split(/\s+/)[0] ?? ""
  return /a$/i.test(head)
}

export function withIndefiniteArticle(noun: string): string {
  return `${isFeminine(noun) ? "una" : "un"} ${noun}`
}

export function withDefiniteArticle(noun: string): string {
  return `${isFeminine(noun) ? "la" : "el"} ${noun}`
}

function lowerFirst(text: string): string {
  return text.charAt(0).toLocaleLowerCase("es-CL") + text.slice(1)
}

/* ── Opciones de «¿Cómo se acredita?» ──────────────────────────────────── */

export type AccreditationChoiceOption = {
  value: PdtpAccreditationChoice
  title: string
  description: string
}

export function choiceToMode(choice: PdtpAccreditationChoice): PdtpAccreditationMode | null {
  switch (choice) {
    case "link_now":
    case "link_later":
    case "instrument":
      return "instrument"
    case "native_event":
      return "native_event"
    case "manual":
      return "manual"
    case "historical":
      return null
  }
}

export function modeToChoice(mode: PdtpAccreditationMode | null | undefined, editing: boolean): PdtpAccreditationChoice {
  if (mode === "instrument") return editing ? "instrument" : "link_later"
  if (mode === "native_event") return "native_event"
  if (mode === "manual") return "manual"
  return editing ? "historical" : "manual"
}

/**
 * Las opciones que el submódulo permite, en el orden en que se muestran.
 *
 * - «Sí, elegirlo ahora» y «Todavía no, lo elijo después» sólo si el destino declara
 *   instrumentos (`instrumentKinds`); «ahora» además exige poder elegir una
 *   faena de alcance (`canLinkNow`).
 * - «Se marca sola cuando ocurre» sólo si el destino emite eventos propios.
 * - «Alguien deja constancia» siempre.
 *
 * Al editar, las dos primeras son una: «Con un curso» (o plantilla…), porque los
 * vínculos se administran en su panel y no se rehace la actividad.
 */
export function accreditationChoiceOptions(
  connector: AccreditationConnector,
  options: { editing: boolean; canLinkNow: boolean; historical?: boolean },
): AccreditationChoiceOption[] {
  const kinds = connector.instrumentKinds ?? []
  const noun = instrumentNoun(kinds)
  const result: AccreditationChoiceOption[] = []
  if (options.editing && options.historical) {
    result.push({
      value: "historical",
      title: "Como hasta ahora",
      description: "Se marca como hasta ahora, con lo que ya tenía el programa.",
    })
  }
  if (kinds.length > 0) {
    if (options.editing) {
      result.push({
        value: "instrument",
        title: `Con ${withIndefiniteArticle(noun)}`,
        description: `Se elige ${withDefiniteArticle(noun)} y se cambia aquí mismo.`,
      })
    } else {
      if (options.canLinkNow) {
        result.push({
          value: "link_now",
          title: ACCREDITATION_CHOICE_TITLES.link_now,
          description: `Elige ${withIndefiniteArticle(noun)} que ya exista.`,
        })
      }
      result.push({
        value: "link_later",
        title: ACCREDITATION_CHOICE_TITLES.link_later,
        description: `Queda «Pendiente de vinculación»: falta elegir ${withDefiniteArticle(noun)}.`,
      })
    }
  }
  if (completionEventsOf(connector).length > 0) {
    result.push({
      value: "native_event",
      title: ACCREDITATION_CHOICE_TITLES.native_event,
      description: `Cuando queda registrado en ${connector.label}, se da por cumplida.`,
    })
  }
  result.push({
    value: "manual",
    title: ACCREDITATION_CHOICE_TITLES.manual,
    description: "Quien la realiza deja constancia con su evidencia.",
  })
  return result
}

/**
 * Dónde se crea el instrumento que falta, en su pantalla nativa. Para un curso
 * lleva la ruta de regreso (al volver, el borrador del creador sigue ahí) y el
 * año del programa: sin él, el alta proponía el año en curso.
 */
export function instrumentCreateLink(connectorKey: string, returnTo: string | null, year?: number): { href: string; label: string } | null {
  switch (connectorKey) {
    case "training": {
      const back = returnTo ? `&volver=${encodeURIComponent(returnTo)}` : ""
      return { href: `/prevencion/capacitacion?vista=cursos${year ? `&anio=${year}` : ""}&nuevo=1${back}`, label: "Crear curso" }
    }
    case "inspections":
      return { href: "/prevencion/inspecciones/plantillas", label: "Crear plantilla de inspección" }
    case "emergencies":
      return { href: "/prevencion/emergencias", label: "Crear plan de emergencia" }
    case "documentation":
      return { href: "/admin/taxonomia-sst", label: "Crear tipo de documento" }
    default:
      return null
  }
}

/** La opción con que parte una actividad según lo que el submódulo permite. */
export function defaultAccreditationChoice(connector: AccreditationConnector, editing: boolean): PdtpAccreditationChoice {
  return (connector.instrumentKinds?.length ?? 0) > 0 ? (editing ? "instrument" : "link_later") : "manual"
}

export type AccreditationDraftState = {
  choice: PdtpAccreditationChoice
  /** Clave del evento propio del destino (sin el conector), o vacío. */
  eventKey: string
  instrument: { ref: PdtpInstrumentRef; name: string } | null
}

/**
 * Qué conserva el formulario al cambiar de submódulo. Nada se borra en
 * silencio: lo que el destino nuevo no admite se quita y `notices` dice qué y
 * por qué.
 */
export function reconcileAccreditationForConnector<T extends AccreditationDraftState>(
  draft: T,
  connector: AccreditationConnector,
  options: { editing: boolean; canLinkNow: boolean; historical?: boolean },
): { draft: T; notices: string[] } {
  const notices: string[] = []
  let next = draft
  const available = accreditationChoiceOptions(connector, options)
  const kinds = connector.instrumentKinds ?? []

  if (next.instrument) {
    const { sourceType, eventType } = next.instrument.ref
    const supported = kinds.some((kind) => kind.sourceType === sourceType && kind.eventType === eventType)
    if (!supported) {
      notices.push(kinds.length === 0
        ? `Quitamos «${next.instrument.name}» porque en ${connector.label} no hay nada que elegir.`
        : `Quitamos «${next.instrument.name}» porque ${connector.label} no usa esa clase de registro.`)
      next = { ...next, instrument: null }
    }
  }

  if (next.eventKey && !completionEventsOf(connector).some((event) => event.key === next.eventKey)) {
    notices.push(`Quitamos lo que habías elegido que ocurra porque ${connector.label} no lo registra.`)
    next = { ...next, eventKey: "" }
  }

  if (!available.some((option) => option.value === next.choice)) {
    const fallback = defaultAccreditationChoice(connector, options.editing)
    // «Todavía no» es la respuesta de partida: si no la eligió la persona, cambiarla no es noticia.
    if (next.choice !== "link_later") notices.push(`«${choiceTitle(next.choice)}» no se puede con ${connector.label}; quedó «${choiceTitle(fallback)}».`)
    next = { ...next, choice: fallback }
  }
  return { draft: next, notices }
}

/** Cada forma guardada de dar por cumplida, cuando no se sabe de qué destino es. */
const MODE_TEXT: Record<PdtpAccreditationMode, string> = {
  instrument: "Con un curso, plantilla u otro registro",
  native_event: ACCREDITATION_CHOICE_TITLES.native_event,
  manual: ACCREDITATION_CHOICE_TITLES.manual,
}

function choiceTitle(choice: PdtpAccreditationChoice): string {
  switch (choice) {
    case "link_now": return ACCREDITATION_CHOICE_TITLES.link_now
    case "link_later": return ACCREDITATION_CHOICE_TITLES.link_later
    case "instrument": return MODE_TEXT.instrument
    case "native_event": return ACCREDITATION_CHOICE_TITLES.native_event
    case "manual": return ACCREDITATION_CHOICE_TITLES.manual
    case "historical": return "Como hasta ahora"
  }
}

/* ── Qué se envía: «accreditation» ─────────────────────────────────────── */

export type AccreditationInputDraft = AccreditationDraftState & {
  connectorKey: string
  /** `null` = «Todas las faenas». */
  worksiteId: string | null
}

/** `null` = no se envía (actividad anterior sin tocar). */
export function buildAccreditationInput(draft: AccreditationInputDraft): PdtpActivityAccreditationInput | null {
  switch (draft.choice) {
    case "historical":
      return null
    case "link_now":
      return draft.instrument
        ? { mode: "instrument", initialLink: { instrument: draft.instrument.ref, worksiteId: draft.worksiteId } }
        : { mode: "instrument" }
    case "link_later":
    case "instrument":
      return { mode: "instrument" }
    case "native_event":
      return { mode: "native_event", completionEventKey: pdtpCompletionEventKey(draft.connectorKey, draft.eventKey) }
    case "manual":
      return { mode: "manual" }
  }
}

/** Lo guardado de una actividad, para saber si «¿Cómo se acredita?» cambió. */
export type AccreditationSaved = { mode: PdtpAccreditationMode | null; completionEventKey: string | null }

export function accreditationChanged(saved: AccreditationSaved, draft: AccreditationInputDraft): boolean {
  const input = buildAccreditationInput(draft)
  if (input === null) return saved.mode !== null
  if (input.mode !== saved.mode) return true
  if (input.mode === "native_event") return (input.completionEventKey ?? null) !== saved.completionEventKey
  return false
}

export function eventKeyFromCompletionKey(value: string | null | undefined): string {
  return parsePdtpCompletionEventKey(value)?.eventKey ?? ""
}

export type AccreditationErrors = { instrument?: string; event?: string }

/** Lo que falta para poder guardar «¿Cómo se acredita?». */
export function validateAccreditationDraft(draft: AccreditationDraftState, connector: AccreditationConnector): AccreditationErrors {
  const errors: AccreditationErrors = {}
  if (draft.choice === "native_event" && !draft.eventKey) {
    errors.event = "Elige qué tiene que ocurrir para darla por cumplida."
  }
  if (draft.choice === "link_now" && !draft.instrument) {
    errors.instrument = `Elige ${withDefiniteArticle(instrumentNoun(connector.instrumentKinds))} o marca «${ACCREDITATION_CHOICE_TITLES.link_later}».`
  }
  return errors
}

/* ── «¿Cómo se mide?» ──────────────────────────────────────────────────── */

export type MeasurementDraft = {
  /** `legacy`: la actividad guarda un modo que la interfaz no ofrece; se conserva. */
  mode: PdtpMeasurementMode | "legacy"
  legacyMode: string
  /** `""` = sin fuente (padrón declarado por faena). */
  subjectSource: string
  capabilityCodes: string[]
  /** Texto del campo: la persona puede dejarlo vacío mientras escribe. */
  targetPercent: string
  /** Contar a cada persona una sola vez (sólo con padrón nominal). */
  countDistinct: boolean
}

/** Las formas de medir que admite el calendario elegido; la guardada siempre se muestra. */
export function measurementModesFor(scheduleMode: PdtpScheduleModeKey, saved?: string | null): PdtpMeasurementMode[] {
  const base: PdtpMeasurementMode[] = scheduleMode === "scheduled"
    ? ["planned_vs_completed", "coverage"]
    // Sin fechas en el calendario no hay mes en que exigir una meta de personas: sólo se muestra si ya estaba guardada.
    : ["closed_on_time"]
  if (saved && isMeasurementMode(saved) && !base.includes(saved)) base.splice(scheduleMode === "scheduled" ? base.length - 1 : base.length, 0, saved)
  return base
}

export function defaultMeasurementMode(scheduleMode: PdtpScheduleModeKey): PdtpMeasurementMode {
  return scheduleMode === "scheduled" ? "planned_vs_completed" : "closed_on_time"
}

/** Al cambiar el calendario, una forma de medir que ya no corresponde pasa a la propia del calendario nuevo. */
export function reconcileMeasurementForSchedule(
  draft: MeasurementDraft,
  scheduleMode: PdtpScheduleModeKey,
  /** La actividad ya tenía guardada una meta de personas: se conserva y el formulario lo advierte. */
  keepCoverage = false,
): MeasurementDraft {
  if (draft.mode === "legacy" || (draft.mode === "coverage" && keepCoverage)) return draft
  const allowed = measurementModesFor(scheduleMode)
  return allowed.includes(draft.mode) ? draft : { ...draft, mode: defaultMeasurementMode(scheduleMode) }
}

export function emptyMeasurementDraft(scheduleMode: PdtpScheduleModeKey): MeasurementDraft {
  return {
    mode: defaultMeasurementMode(scheduleMode),
    legacyMode: "",
    // Sin preselección: un grupo o una meta puestos solos se guardaban sin mirarlos.
    subjectSource: "",
    capabilityCodes: [],
    targetPercent: "",
    countDistinct: true,
  }
}

/** Lo guardado de la actividad, tal como lo lee el formulario al editar. */
export type MeasurementSaved = {
  indicatorMode: string
  coverageCounting?: PdtpCoverageCounting | null
  targetValue?: number | null
  subjectSource?: string | null
  subjectCapabilityCodes?: readonly string[] | null
}

export function measurementDraftFromSaved(saved: MeasurementSaved): MeasurementDraft {
  const mode: MeasurementDraft["mode"] = isMeasurementMode(saved.indicatorMode) ? saved.indicatorMode : "legacy"
  return {
    mode,
    legacyMode: mode === "legacy" ? saved.indicatorMode : "",
    subjectSource: saved.subjectSource ?? "",
    capabilityCodes: [...(saved.subjectCapabilityCodes ?? [])],
    targetPercent: saved.targetValue === null || saved.targetValue === undefined ? "" : String(saved.targetValue),
    countDistinct: saved.coverageCounting === "distinct_subjects",
  }
}

export function parseTargetPercent(text: string): number | null {
  const trimmed = text.trim().replace(",", ".")
  if (!trimmed) return null
  const value = Number(trimmed)
  return Number.isFinite(value) ? value : null
}

/** `null` = no se envía (modo anterior que no se tocó). */
export function buildMeasurementInput(draft: MeasurementDraft): PdtpActivityMeasurementInput | null {
  if (draft.mode === "legacy") return null
  if (draft.mode !== "coverage") {
    return { indicatorMode: draft.mode, coverageCounting: "quantity", targetValue: null, subjectSource: null, subjectCapabilityCodes: null }
  }
  const source = draft.subjectSource ? (draft.subjectSource as PdtpSubjectSourceKey) : null
  return {
    indicatorMode: "coverage",
    coverageCounting: draft.countDistinct && isNominalSubjectSource(source) ? "distinct_subjects" : "quantity",
    targetValue: parseTargetPercent(draft.targetPercent),
    subjectSource: source,
    subjectCapabilityCodes: source === "trabajadores_capacidad" ? [...draft.capabilityCodes] : null,
  }
}

function sameCodes(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && [...left].sort().every((code, index) => code === [...right].sort()[index])
}

/** ¿Cambió lo que se enviaría? Un modo anterior sin tocar nunca cuenta como cambio. */
export function measurementChanged(saved: MeasurementDraft, draft: MeasurementDraft): boolean {
  const before = buildMeasurementInput(saved)
  const after = buildMeasurementInput(draft)
  if (after === null) return false
  if (before === null) return true
  return before.indicatorMode !== after.indicatorMode
    || before.coverageCounting !== after.coverageCounting
    || (before.targetValue ?? null) !== (after.targetValue ?? null)
    || (before.subjectSource ?? null) !== (after.subjectSource ?? null)
    || !sameCodes(before.subjectCapabilityCodes ?? [], after.subjectCapabilityCodes ?? [])
}

export type MeasurementErrors = { source?: string; capabilities?: string; target?: string }

export function validateMeasurementDraft(draft: MeasurementDraft): MeasurementErrors {
  const errors: MeasurementErrors = {}
  if (draft.mode !== "coverage") return errors
  if (!draft.subjectSource) {
    errors.source = "Elige el grupo de personas que se mide."
  }
  if (draft.subjectSource === "trabajadores_capacidad" && draft.capabilityCodes.length === 0) {
    errors.capabilities = "Elige al menos una capacidad para armar el grupo de personas."
  }
  const target = parseTargetPercent(draft.targetPercent)
  if (target === null || target < 1 || target > 100) {
    errors.target = "Ingresa una meta entre 1 y 100 %."
  }
  return errors
}

/**
 * Las poblaciones que se muestran: las que se ofrecen más la guardada, si es
 * otra. Una cobertura anterior sin población declarada (padrón cargado a mano
 * por faena) no se ofrece como opción: el servidor exige elegir una al cambiar
 * la medición, y mientras no se toque se conserva tal cual.
 */
export function subjectSourceOptions(savedSource: string | null | undefined, editing: boolean): Array<{ value: string; label: string }> {
  const options = OFFERED_SUBJECT_SOURCES.map((source) => ({ value: source as string, label: SUBJECT_SOURCE_LABELS[source] }))
  if (!editing) return options
  if (savedSource && !(OFFERED_SUBJECT_SOURCES as readonly string[]).includes(savedSource)) {
    const label = SUBJECT_SOURCE_LABELS[savedSource as PdtpSubjectSourceKey] ?? savedSource
    return [...options, { value: savedSource, label }]
  }
  return options
}

/* ── Padrón conocido ───────────────────────────────────────────────────── */

export type PopulationHints = {
  /** Trabajadores activos por faena. */
  dotacion?: Record<string, number>
  /** Trabajadores con una capacidad (una sola), por código y faena. */
  capability?: Record<string, Record<string, number>>
}

/**
 * Cuántas personas tiene el padrón en UNA faena, si se conoce. Con más de una
 * faena la meta se calcula por separado en cada una: no hay una cifra única y
 * la vista previa no inventa ninguna.
 */
export function knownPopulation(
  hints: PopulationHints | undefined,
  source: string,
  capabilityCodes: readonly string[],
  worksiteIds: readonly string[],
): number | null {
  if (!hints || worksiteIds.length !== 1) return null
  const worksiteId = worksiteIds[0]!
  if (source === "dotacion") return hints.dotacion?.[worksiteId] ?? null
  if (source === "trabajadores_capacidad" && capabilityCodes.length === 1) {
    return hints.capability?.[capabilityCodes[0]!]?.[worksiteId] ?? null
  }
  return null
}

/* ── Vista previa en lenguaje natural ──────────────────────────────────── */

export type AccreditationPreviewInput = {
  connectorLabel: string
  kinds?: readonly PdtpInstrumentKind[]
  scheduleMode: PdtpScheduleModeKey
  choice: PdtpAccreditationChoice
  instrument?: { name: string; kindLabel: string; eventLabel: string; sourceType: string } | null
  /** Etiqueta del evento propio del destino, para «Usar evento del sistema». */
  eventLabel?: string | null
  /** Alcance del vínculo; `null` = todas las faenas. */
  scopeWorksiteName?: string | null
  measurement: MeasurementDraft
  /** Nombres (no códigos) de las capacidades elegidas. */
  capabilityNames?: readonly string[]
  /** Personas del padrón en la faena, si se conocen. */
  population: number | null
  /** Fecha límite (AAAA-MM-DD), si es una sola: la meta cuenta hasta el cierre de ese mes. */
  deadline?: string | null
  /** ¿La vista previa habla de una sola faena? («En esta faena» / «En cada faena»). */
  singleWorksite: boolean
}

export type AccreditationPreview = {
  accreditation: string
  measurement: string
}

function quoted(names: readonly string[]): string {
  return names.map((name) => `«${name}»`).join(", ")
}

function accreditationSentence(input: AccreditationPreviewInput): string {
  const noun = instrumentNoun(input.kinds)
  switch (input.choice) {
    case "link_now": {
      if (!input.instrument) {
        return `Falta elegir ${withDefiniteArticle(noun)}; sin él la actividad quedaría «Pendiente de vinculación».`
      }
      const scope = input.scopeWorksiteName ? ` Vale sólo para ${input.scopeWorksiteName}.` : " Vale para todas las faenas del programa."
      return `Se acreditará con «${input.instrument.name}» (${lowerFirst(input.instrument.kindLabel)}) ${input.instrument.eventLabel}.${scope}`
    }
    case "link_later":
      return `Quedará «Pendiente de vinculación» hasta que se elija ${withIndefiniteArticle(noun)}. El programa se puede tramitar igual.`
    case "instrument":
      return `Se acredita con ${withIndefiniteArticle(noun)} de la actividad, que se elige y se cambia en esta misma página.`
    case "native_event": {
      const base = input.eventLabel
        ? `Se acreditará sola cuando ocurra «${input.eventLabel}» en ${input.connectorLabel}.`
        : `Se acreditará sola cuando ocurra lo que elijas en ${input.connectorLabel}.`
      return input.scheduleMode === "triggered"
        ? `${base} Si ese evento corresponde al mismo caso que abrió la obligación, la cierra.`
        : base
    }
    case "manual":
      return "Se acreditará con una constancia: quien ejecuta registra lo realizado y su evidencia."
    case "historical":
      return "Se acredita como hasta ahora, con lo que ya tenía configurado el programa. Elige otra opción para cambiarlo."
  }
}

/** Lo que tiene que hacer cada persona para contar, según cómo se acredita. */
function completionPhrase(input: AccreditationPreviewInput): string {
  const noun = instrumentNoun(input.kinds)
  const training = input.kinds?.[0]?.sourceType.startsWith("capacitacion") ?? false
  switch (input.choice) {
    case "link_now":
    case "link_later":
    case "instrument":
      if (training) return input.instrument && input.choice === "link_now" ? `complete el curso «${input.instrument.name}»` : "complete el curso que se elija"
      return input.instrument && input.choice === "link_now" ? `cumpla «${input.instrument.name}»` : `cumpla ${withDefiniteArticle(noun)} que se elija`
    case "native_event":
      return input.eventLabel ? `figure en «${input.eventLabel}»` : "figure en lo que elijas que ocurra"
    case "manual":
      return "tenga su constancia"
    case "historical":
      return "cumpla la actividad"
  }
}

function populationPhrase(source: string, capabilityNames: readonly string[]): string {
  if (source === "trabajadores_capacidad") {
    if (capabilityNames.length === 0) return "trabajador con las capacidades que elijas"
    return capabilityNames.length === 1
      ? `trabajador con la capacidad «${capabilityNames[0]}»`
      : `trabajador con alguna de las capacidades ${quoted(capabilityNames)}`
  }
  if (!source) return "unidad de la lista de cada faena"
  return SUBJECT_SOURCE_UNIT[source as PdtpSubjectSourceKey] ?? "unidad de la lista"
}

function measurementSentence(input: AccreditationPreviewInput): string {
  const { measurement } = input
  switch (measurement.mode) {
    case "planned_vs_completed":
      return "Se mide contra lo planificado: cada fecha del calendario debe quedar cumplida."
    case "closed_on_time":
      return "Se mide por casos: cuenta cada caso que se cierra dentro de su plazo."
    case "legacy":
      return `Se mantiene la forma de medir actual: ${lowerFirst(measurementModeLabel(measurement.legacyMode))}.`
    case "coverage": {
      // Sin grupo elegido todavía no se sabe cómo se cuenta: callar es mejor que explicar otra cosa.
      if (!measurement.subjectSource) return ""
      const prefix = input.singleWorksite ? "En esta faena" : "En cada faena"
      const target = parseTargetPercent(measurement.targetPercent)
      const nominal = isNominalSubjectSource(measurement.subjectSource)
      const lead = measurement.countDistinct && nominal
        ? `${prefix}, se contará una vez a cada ${populationPhrase(measurement.subjectSource, input.capabilityNames ?? [])} que ${completionPhrase(input)} ${input.deadline ? `hasta fines de ${MONTH_NAMES[Number(input.deadline.slice(5, 7)) - 1]?.toLocaleLowerCase("es-CL")} de ${input.deadline.slice(0, 4)}` : "dentro del año del programa"}.`
        : `${prefix}, se suman las ejecuciones registradas y se comparan con el total del grupo; una misma persona puede contar más de una vez.`
      if (target === null) return lead
      if (input.population !== null && input.population > 0) {
        const required = pdtpCoverageThreshold(input.population, target)
        return `${lead} La meta requiere ${required} de ${input.population}.`
      }
      return `${lead} La meta es el ${formatPercent(target)} % del grupo.`
    }
  }
}

function formatPercent(value: number): string {
  return Number.isInteger(value) ? String(value) : String(value).replace(".", ",")
}

export function describeAccreditationPreview(input: AccreditationPreviewInput): AccreditationPreview {
  return { accreditation: accreditationSentence(input), measurement: measurementSentence(input) }
}

/* ── «Qué cambiará» al editar ──────────────────────────────────────────── */

export type AccreditationSnapshot = {
  mode: PdtpAccreditationMode | null
  /** Etiqueta del evento propio, si el modo es «evento del sistema». */
  eventLabel: string | null
  measurement: MeasurementDraft
  capabilityNames: readonly string[]
}

export type AccreditationChange = { label: string; before: string; after: string }

export type AccreditationChangeSet = {
  changes: AccreditationChange[]
  notes: string[]
}

function accreditationModeText(snapshot: AccreditationSnapshot): string {
  if (snapshot.mode === null) return "Como hasta ahora"
  const label = MODE_TEXT[snapshot.mode]
  return snapshot.mode === "native_event" && snapshot.eventLabel ? `${label} («${snapshot.eventLabel}»)` : label
}

function measurementModeText(measurement: MeasurementDraft): string {
  return measurement.mode === "legacy" ? measurementModeLabel(measurement.legacyMode) : MEASUREMENT_MODE_LABELS[measurement.mode]
}

function populationText(snapshot: AccreditationSnapshot): string {
  const { measurement } = snapshot
  const base = measurement.subjectSource
    ? SUBJECT_SOURCE_LABELS[measurement.subjectSource as PdtpSubjectSourceKey] ?? measurement.subjectSource
    : NO_SUBJECT_SOURCE_LABEL
  return measurement.subjectSource === "trabajadores_capacidad" && snapshot.capabilityNames.length > 0
    ? `${base}: ${snapshot.capabilityNames.join(", ")}`
    : base
}

/** Antes → después de lo que el formulario cambia en la actividad. Vacío = sin cambios. */
export function describeAccreditationChanges(before: AccreditationSnapshot, after: AccreditationSnapshot): AccreditationChangeSet {
  const changes: AccreditationChange[] = []
  const notes: string[] = []

  if (before.mode !== after.mode || (after.mode === "native_event" && before.eventLabel !== after.eventLabel)) {
    changes.push({ label: "Cómo sabremos que se cumplió", before: accreditationModeText(before), after: accreditationModeText(after) })
    if (before.mode === "instrument" && after.mode !== "instrument") {
      notes.push("Lo que ya está elegido (cursos, plantillas u otros) se conserva y sigue contando mientras no uses «Desvincular».")
    }
  }

  const bm = before.measurement
  const am = after.measurement
  if (measurementModeText(bm) !== measurementModeText(am)) {
    changes.push({ label: "Qué se exige", before: measurementModeText(bm), after: measurementModeText(am) })
  }
  if (bm.mode === "coverage" || am.mode === "coverage") {
    if (am.mode === "coverage" && populationText(before) !== populationText(after)) {
      changes.push({ label: "Qué personas", before: bm.mode === "coverage" ? populationText(before) : "Sin grupo", after: populationText(after) })
    }
    const beforeTarget = bm.mode === "coverage" ? parseTargetPercent(bm.targetPercent) : null
    const afterTarget = am.mode === "coverage" ? parseTargetPercent(am.targetPercent) : null
    if (beforeTarget !== afterTarget) {
      changes.push({
        label: "Meta",
        before: beforeTarget === null ? "Sin meta" : `${formatPercent(beforeTarget)} %`,
        after: afterTarget === null ? "Sin meta" : `${formatPercent(afterTarget)} %`,
      })
    }
    if (am.mode === "coverage" && bm.mode === "coverage" && bm.countDistinct !== am.countDistinct) {
      changes.push({
        label: "Cómo se cuenta",
        before: bm.countDistinct ? "Una vez por persona" : "Suma de ejecuciones",
        after: am.countDistinct ? "Una vez por persona" : "Suma de ejecuciones",
      })
    }
  }
  return { changes, notes }
}
