/**
 * lib/services/pdtp/accreditation.ts
 *
 * Motor de auto-acreditación PDTP (Fase 2, Plan 2026-07-22).
 *
 * Convierte eventos operacionales reales (inspección completada, sesión de
 * capacitación cerrada, acta de EPP, reunión CPHS, simulacro de emergencia)
 * en ejecuciones PDTP idempotentes con `origin: 'integration'`.
 *
 * Principios:
 * - Solo se acredita cuando el evento está **confirmado** (no en borrador).
 * - La clave idempotente evita duplicados ante reintentos.
 * - Una ejecución ya `approved` no se toca (el aprobador manual prevalece).
 * - La reversión (`revokePdtpAccreditation`) pasa la ejecución a `draft`
 *   y anota el motivo en `sourceMetadataJson` para trazabilidad.
 * - Una actividad excluida de la faena (R4) no se acredita: se retorna
 *   vacío sin error.
 */

import { and, desc, eq, gt, inArray, isNull, lte, or, sql } from "drizzle-orm"
import { db, type DB, type Tx } from "@/db"
import {
  pdtpActivities,
  pdtpActivityExecutionConfigs,
  pdtpActivityInstrumentLinks,
  pdtpActivityWorksiteExclusions,
  pdtpExecutionDeviations,
  pdtpExecutions,
  pdtpProgramWorksites,
  pdtpPrograms,
} from "@/db/schema"
import { nanoid } from "@/lib/id"
import { logger } from "@/lib/logger"
import { todayInChile } from "@/lib/utils"
import { resolvePdtpVersionOwningPeriod } from "./version-window"
import { addPdtpChangeLogEntry } from "./helpers"
import { pdtpExecutionHistorySnapshot, recordPdtpExecutionHistory } from "./execution-history"
import { PDTP_DEVIATION_LABELS, type PdtpDeviationKind } from "./deviations"
import { syncPdtpScheduledInstanceFromExecution } from "./scheduled-execution"
import { isVerifiableIntegrationSource, storageEvidenceExists, verifyIntegrationEvidence } from "./integration-evidence"

type AccreditationClient = DB | Tx

// ── Tipos públicos ────────────────────────────────────────────────────────────

/** Fuentes operacionales que pueden auto-acreditar actividades PDTP. */
export type PdtpAccreditationSourceType =
  | "inspeccion"
  | "capacitacion"
  | "capacitacion_ocurrencia"
  /**
   * Sesión de un curso con nómina, o cada asistencia válida de esa sesión
   * (hecho nominal: lleva `subjectKey`). Cerrar la sesión con su nómina ya es
   * la validación del hecho, igual que cerrar una ocurrencia.
   */
  | "capacitacion_sesion"
  | "epp"
  | "cphs"
  | "emergencia"
  | "campana"
  | "incident"
  /**
   * Higiene industrial: la medición cuantitativa de exposición (N°45) y el
   * pronunciamiento sobre un protocolo MINSAL (N°46-49).
   */
  | "higiene"
  /** Vigilancia médica ocupacional: control efectivamente realizado (N°50). */
  | "vigilancia"
  /**
   * Acta de trabajador nuevo cerrada (`sst_evaluations`): habilitación de una
   * persona. Cierra la N°15, 18, 23, 52 y 63 según sus ítems conformes.
   */
  | "evaluacion_sst"
  /**
   * Documentación SST: una versión publicada (N°43) o los acuses de recibo de
   * una difusión (N°36). El número lo declara el tipo de documento.
   */
  | "documento"
  /** MIPER: la publicación de una revisión de la matriz de la faena (N°35). */
  | "miper"
  /** El propio ciclo de aprobación del programa (N°1: "Aprobar el Programa"). */
  | "aprobacion_programa"
  /**
   * Toma de conocimiento del programa: el padrón de responsables lo abrió
   * completo en la plataforma. Difusión a gerencias (N°2) y en faenas (N°3).
   */
  | "toma_conocimiento"
  /** Indicadores de faena: cierre del período mensual (N°7). */
  | "indicadores"
  /** Alcotest (G14, DO-48): un control (N°30/N°31) o un envío mensual de registros (N°32). */
  | "alcotest"
  /**
   * CGRD del DS 44 (G15): constitución del comité (N°79), publicación de la
   * matriz GRD (N°80) o acta de reunión cerrada (N°81).
   */
  | "cgrd"
  /**
   * Visitas y coordinación (`prevention_external_engagements`): cerrar una
   * coordinación del art. 20 con la empresa mandante cierra la N°20 (Task 12,
   * M2.5). Las fiscalizaciones y visitas del organismo administrador no
   * acreditan nada por esta vía — el conector las filtra antes de llegar acá.
   */
  | "engagement"
  /**
   * Carpeta de requisitos legales (N°19): la faena tuvo vigentes en
   * Documentación todos los documentos que la actividad declara. Una
   * acreditación por faena y mes (`carpeta:<actividad>:<faena>:<AAAA-MM>`).
   */
  | "carpeta_legal"

export type AccreditationResult = {
  /** Programa que el motor resolvió por faena y fecha efectiva. Nunca se toma
   * del `programId` opcional del conector: ese campo sólo documenta intención
   * y puede quedar obsoleto cuando una revisión v+1 toma el corte. */
  resolvedProgramId?: string
  /** Ejecuciones creadas o actualizadas (una por actividad acreditada). */
  accredited: Array<{ activityId: string; activityN: number; executionId: string; created: boolean }>
  /** Actividades omitidas porque están excluidas de la faena (R4). */
  skippedExcluded: number[]
  /** Actividades no encontradas en el programa activo (no error fatal, se registra en log). */
  skippedNotFound: number[]
  /** Identidades de catálogo que el programa aplicable todavía no incorpora. */
  skippedCatalogNotFound?: string[]
  /**
   * El evento ocurrió en un año que el programa resuelto no cubre. No se
   * acredita nada: una ejecución sellada con el año del programa mentiría
   * sobre cuándo ocurrió el trabajo, y sellada con el año real sería invisible
   * para `loadProgramScheduleAndExecutions`, que filtra por `program.year`.
   */
  skippedOutOfPeriod?: { occurredYear: number; programYear: number; activityNumbers: number[]; catalogActivityIds?: string[] }
  /**
   * PREV-C03.6: el programa del año del hecho existe, pero su año ya se cerró
   * formalmente (`yearClosedAt`). Un hecho tardío no se imputa a un año
   * cerrado: queda rechazado y visible en el libro de cumplimiento.
   */
  skippedYearClosed?: { occurredYear: number; programId: string; activityNumbers: number[]; catalogActivityIds?: string[] }
  /**
   * Actividades en modo `instrument` que el catálogo (o los números heredados)
   * alcanzaba pero que no tienen un vínculo vigente con el instrumento en la
   * fecha del hecho: sólo aceptan hechos de instrumentos vinculados, así que
   * el hecho no las acredita. Diagnóstico: es lo que explica un «no cuenta».
   */
  skippedNotLinked?: Array<{ activityId: string; activityN: number }>
  /**
   * El hecho trajo instrumentos (`instrumentBindingIds`) y ninguno tenía un
   * vínculo vigente —programa resuelto, faena, actividad activa y fecha del
   * hecho dentro de la vigencia— con una actividad. Diagnóstico: el instrumento
   * existía pero nadie lo había vinculado aún a este programa o faena.
   */
  noLinkForBindings?: string[]
  /**
   * Actividades descartadas por la regla de sujetos: un hecho con `subjectKey`
   * sólo acredita actividades `distinct_subjects`, y un hecho sin él nunca las
   * acredita.
   */
  skippedSubjectRule?: Array<{ activityId: string; activityN: number; reason: "subject_required" | "subject_not_applicable" }>
  /**
   * Actividades con un vínculo vigente que el motor ignoró porque su modo de
   * acreditación no acepta instrumentos (`manual`, `native_event`): sólo el modo
   * `instrument` y las actividades históricas (sin modo) aceptan vínculos. Un
   * cambio de modo posterior a vincular puede dejar un vínculo abierto que ya no
   * debe contar.
   */
  skippedLinkIgnored?: Array<{ activityId: string; activityN: number; mode: string }>
}

export type AccreditationInput = {
  sourceType: PdtpAccreditationSourceType
  /** ID del objeto real (run, session, delivery, meeting, drill…). */
  sourceId: string
  worksiteId: string
  /** Identidades corporativas estables a acreditar. */
  catalogActivityIds?: string[]
  /** @deprecated Snapshot/entrada compatible del primer despliegue. */
  activityNumbers?: number[]
  /**
   * Compatibilidades (`pdtp_accreditation_bindings.id`) del instrumento que
   * originó el hecho. El motor busca, entre los vínculos operativos
   * (`pdtp_activity_instrument_links`) del programa resuelto, los que apuntan a
   * alguna de ellas y cubren la faena y la fecha del hecho: esas actividades se
   * suman a las que resuelve el catálogo. Una actividad en modo `instrument`
   * sólo se acredita por esta vía.
   */
  instrumentBindingIds?: string[]
  /**
   * Sujeto de un hecho nominal (`worker:<id>`, ver `pdtpWorkerSubjectKey`). Con
   * él sólo se acreditan actividades `coverage_counting = 'distinct_subjects'`;
   * sin él, esas actividades nunca se acreditan. Se persiste en la ejecución.
   */
  subjectKey?: string | null
  /**
   * Restringe la acreditación a estas actividades anuales: las demás que el
   * hecho también alcance no se tocan. Lo usa la reconciliación de un vínculo
   * recién creado, que sólo debe contar el hecho en la actividad vinculada y
   * no reabrir lo que otras actividades ya resolvieron (una ejecución
   * rechazada por una revisión, por ejemplo).
   */
  onlyActivityIds?: string[]
  /**
   * Ignorado por la resolución. El programa destino siempre lo decide
   * `resolvePdtpActiveProgramForEvent` a partir de faena + fecha del evento +
   * membresía explícita, nunca de este campo — pasar un `programId` distinto
   * al que resultaría de esa resolución no lo redirige ni produce error. Se
   * conserva en el tipo porque `onPdtpProgramLegallyApproved` (en
   * `pdtp-accreditation-connectors.ts`) todavía lo pasa para documentar la
   * intención del conector; si en el futuro no queda ningún llamador, borrar
   * el campo.
   */
  programId?: string
  /** ISO timestamp del evento real — determina el mes/semana PDTP. */
  occurredAt: string
  /** Posición del cronograma fuente cuando el hecho se registra más tarde. */
  plannedPeriod?: { year: number; month: number; week: number }
  /** Año del cronograma fuente para actividades anuales sin mes/semana. */
  plannedYear?: number
  /** Cantidad ejecutada (default 1). */
  executedQuantity?: number
  /** URL o texto breve de evidencia para la ejecución. */
  evidenceRef?: string
  /** Metadatos adicionales que se persisten en sourceMetadataJson. */
  metadata?: Record<string, unknown>
  /**
   * El evento fuente ya constituye validación suficiente. Sólo lo aceptan las
   * fuentes de `AUTO_APPROVE_SOURCE_TYPES_UNCONDITIONAL` y
   * `AUTO_APPROVE_SOURCE_TYPES_WITH_REAL_EVIDENCE` (ver más abajo) — cualquier
   * otra hace que `accreditPdtpFromEvent` lance. Para las primeras (inspección,
   * ocurrencia de capacitación) el cierre del hecho ya es la validación, con o
   * sin archivo adjunto. Para las segundas (alcotest, simulacro de emergencia,
   * acta de CGRD, medición cuantitativa de higiene) además se exige
   * `isRealEvidence`: sin un artefacto real la ejecución nace/queda
   * `submitted` para revisión manual aunque el conector haya pasado este
   * campo.
   */
  autoApproveByUserId?: string
  /**
   * PRV-02 (auditoría 2026-09-28): quién registró el hecho en su módulo. Se
   * guarda como `executedByUserId` de la ejecución: sin él, la segregación de
   * `approvePdtpExecution` no veía a nadie y quien originó el hecho podía
   * aprobar su propio cumplimiento.
   */
  actorUserId?: string | null
}

// ── Helpers internos ──────────────────────────────────────────────────────────

const CHILE_MONTH_DAY_FORMAT = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Santiago",
  month: "numeric",
  day: "numeric",
})

const CHILE_YEAR_FORMAT = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Santiago",
  year: "numeric",
})

function periodSlot(occurredAt: string): { month: number; week: number } {
  const at = new Date(occurredAt)
  const parts = Object.fromEntries(
    CHILE_MONTH_DAY_FORMAT
      .formatToParts(at)
      .filter((p) => p.type !== "literal")
      .map((p) => [p.type, Number(p.value)]),
  )
  return { month: parts.month!, week: Math.min(4, Math.ceil(parts.day! / 7)) }
}

function yearOfOccurrence(occurredAt: string): number {
  const at = new Date(occurredAt)
  const parts = Object.fromEntries(
    CHILE_YEAR_FORMAT
      .formatToParts(at)
      .filter((p) => p.type !== "literal")
      .map((p) => [p.type, Number(p.value)]),
  )
  return parts.year!
}

/**
 * La celda (año, mes, semana) con la que el motor resuelve la versión del
 * programa dueña de un hecho: la planificada si el conector la trae; si no, la
 * semana en que ocurrió; y si el año planificado no es el real, el borde del año
 * planificado más cercano al hecho. Es la misma regla que usa
 * `resolvePdtpActiveProgramForEvent`; la comparte con quien necesite saber qué
 * versión recibiría un hecho (la reconciliación de vínculos) sin reimplementarla.
 */
export function pdtpFactPeriod(input: {
  occurredAt: string
  plannedPeriod?: { year: number; month: number; week: number } | null
  plannedYear?: number | null
}): { year: number; month: number; week: number } {
  const actualYear = yearOfOccurrence(input.occurredAt)
  const year = input.plannedPeriod?.year ?? input.plannedYear ?? actualYear
  if (input.plannedPeriod) return { year, month: input.plannedPeriod.month, week: input.plannedPeriod.week }
  if (year !== actualYear) return year < actualYear ? { year, month: 12, week: 4 } : { year, month: 1, week: 1 }
  const slot = periodSlot(input.occurredAt)
  return { year, month: slot.month, week: slot.week }
}

const CIVIL_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/

/**
 * Día civil chileno (AAAA-MM-DD) en que ocurrió el hecho: contra él se mide la
 * vigencia de un vínculo operativo. Una fecha ya civil se respeta tal cual; un
 * instante se lleva a la hora de Chile (a las 21:00 de Santiago el día UTC ya
 * es el siguiente).
 */
function civilDateOfFact(occurredAt: string): string {
  if (CIVIL_DATE_PATTERN.test(occurredAt)) return occurredAt
  const parsed = Date.parse(occurredAt)
  return Number.isFinite(parsed) ? todayInChile(parsed) : occurredAt.slice(0, 10)
}

/** Construye la clave idempotente para una acreditación por evento. */
export function accreditationKey(
  activityId: string,
  worksiteId: string,
  sourceType: string,
  sourceId: string,
): string {
  return `pdtp-accredit:${activityId}:${worksiteId}:${sourceType}:${sourceId}`
}

// ── Resolución compartida de programa y actividades ─────────────────────────

/**
 * No hay un programa PDTP activo que cubra este evento: o no existe ninguno, o
 * el que existe sigue en borrador.
 *
 * Es una clase propia porque **no es lo mismo que una inconsistencia**. Un
 * número de actividad inexistente o una faena fuera del programa son errores
 * que hay que corregir; "el programa todavía no se activa" es el estado normal
 * de la plataforma hasta que Prevención lo firma, y no puede impedir que el
 * trabajo de terreno se registre.
 */
export class PdtpNoActiveProgramError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "PdtpNoActiveProgramError"
  }
}

/**
 * La faena del hecho no es miembro del programa (PREV-I07). Tipada para que
 * los conectores de barrido la distingan de una falla real: para ellos es "no
 * aplica", igual que la falta de programa activo.
 */
export class PdtpWorksiteNotInProgramError extends Error {
  /** Programa contra el que se resolvió el hecho y faena que no es miembro (PREV-I16). */
  readonly programId: string | null
  readonly worksiteId: string | null
  constructor(message: string, details?: { programId: string; worksiteId: string }) {
    super(message)
    this.name = "PdtpWorksiteNotInProgramError"
    this.programId = details?.programId ?? null
    this.worksiteId = details?.worksiteId ?? null
  }
}

type ResolvedProgramEvent =
  | { ok: true; program: typeof pdtpPrograms.$inferSelect; occurredYear: number; slot: { month: number; week: number } }
  // El programa existe y está activo, pero no cubre el año del evento. Se
  // conserva `programYear` para que el caller (accreditPdtpFromEvent) pueda
  // seguir reportando `skippedOutOfPeriod` con el dato real, no un relleno.
  | { ok: false; reason: "out_of_period"; occurredYear: number; programYear: number }
  // PREV-C03.6: la versión del año existe, pero el año se cerró formalmente.
  | { ok: false; reason: "year_closed"; occurredYear: number; programYear: number; programId: string }

/**
 * Resuelve el programa activo aplicable a un evento (faena + fecha), con las
 * mismas reglas que usaba `accreditPdtpFromEvent`: activo, con la faena
 * dentro de su membresía explícita (si declara alguna), y del año del evento.
 * Compartida con `resolvePdtpActivityIdsForNumbers`, que además la usan las
 * obligaciones a demanda (Fase 3) para resolver a qué actividad apuntan.
 *
 * Lanza para "sin programa", "programa no activo" o "faena fuera del
 * programa" — son errores de configuración, no un caso normal. "Fuera del
 * año del programa" no lanza: devuelve `{ ok: false }` y deja rastro en el
 * log, porque ahí el trabajo sí ocurrió y no hay plan vigente que lo
 * contemple.
 *
 * Los dos primeros lanzan `PdtpNoActiveProgramError` y no un `Error` pelado,
 * para que un caller transaccional pueda distinguir "todavía no hay programa"
 * —que es el estado normal de todo el año antes de activarlo— de una
 * inconsistencia real de configuración. Ver el comentario de
 * `onInspectionCompleted`.
 */
async function resolvePdtpActiveProgramForEvent(
  input: { worksiteId: string; occurredAt: string; programId?: string; sourceType: string; sourceId: string; plannedYear?: number; plannedPeriod?: { year: number; month: number; week: number } },
  client: AccreditationClient,
): Promise<ResolvedProgramEvent> {
  const actualOccurredYear = yearOfOccurrence(input.occurredAt)
  const occurredYear = input.plannedPeriod?.year ?? input.plannedYear ?? actualOccurredYear
  const slot = input.plannedPeriod
    ? { month: input.plannedPeriod.month, week: input.plannedPeriod.week }
    : periodSlot(input.occurredAt)
  if (
    (input.plannedPeriod && (
      !Number.isInteger(input.plannedPeriod.year)
      || !Number.isInteger(input.plannedPeriod.month)
      || !Number.isInteger(input.plannedPeriod.week)
      || input.plannedPeriod.year < 2024
      || input.plannedPeriod.year > 2100
      || input.plannedPeriod.month < 1
      || input.plannedPeriod.month > 12
      || input.plannedPeriod.week < 1
      || input.plannedPeriod.week > 4
    ))
  ) {
    throw new Error("El período planificado de la capacitación no es válido.")
  }
  if (
    input.plannedYear !== undefined
    && (!Number.isInteger(input.plannedYear) || input.plannedYear < 2024 || input.plannedYear > 2100)
  ) {
    throw new Error("El año planificado de la capacitación no es válido.")
  }
  if (input.plannedPeriod && input.plannedYear !== undefined && input.plannedPeriod.year !== input.plannedYear) {
    throw new Error("El año planificado no coincide con el período de la capacitación.")
  }

  // 1. Resolver la versión vigente EN LA FECHA DEL HECHO. Cuando v2 cierra a
  // v1, v1 deja de estar `active`, pero conserva evidencia y sigue siendo el
  // destino correcto para reintentos de eventos anteriores al corte.
  // `input.programId`, si lo trae el conector, no se lee en ningún punto de
  // esta función: no es una pista ni una autorización, es un campo inerte.
  // Reescribir el corte por versión a partir de lo que diga el conector
  // reabriría exactamente el problema que este comentario describe.
  const programs = await client.select().from(pdtpPrograms)
    .where(inArray(pdtpPrograms.status, ["active", "closed"]))
    .orderBy(desc(pdtpPrograms.year), desc(pdtpPrograms.version))
  const memberships = programs.length === 0 ? [] : await client
    .select({ programId: pdtpProgramWorksites.programId, worksiteId: pdtpProgramWorksites.worksiteId })
    .from(pdtpProgramWorksites)
    .where(and(
      inArray(pdtpProgramWorksites.programId, programs.map((candidate) => candidate.id)),
      eq(pdtpProgramWorksites.isActive, true),
    ))
  const membersByProgram = new Map<string, string[]>()
  for (const member of memberships) {
    const current = membersByProgram.get(member.programId) ?? []
    current.push(member.worksiteId)
    membersByProgram.set(member.programId, current)
  }
  const applicable = programs.filter((candidate) => {
    const members = membersByProgram.get(candidate.id) ?? []
    return members.length > 0
      ? members.includes(input.worksiteId)
      : candidate.appliesToAllWorksites
  })
  const sameYear = programs.filter((candidate) => candidate.year === occurredYear)
  /*
   * PREV-C05-B (T6): la versión se resuelve por el **período** del hecho —la
   * celda planificada si el conector la trae, si no la semana en que
   * ocurrió—, con la misma ventana que usan las escrituras manuales
   * (`version-window.ts`): cada versión es dueña desde su semana de
   * activación hasta la de su sucesora, y la primera es la línea de base del
   * año (los hechos anteriores a toda activación también son suyos). Antes se
   * comparaba el instante del hecho con el de la activación: una capacitación
   * planificada en marzo y cerrada en septiembre caía en la v2, que no tenía
   * esa celda en su ventana, y un hecho del lunes de la semana de activación
   * caía en la v1, que ya no era dueña de esa semana.
   */
  // Un año planificado distinto del real (anual sin celda, hecho fuera de su
  // año): el período dueño es el borde del año planificado más cercano al hecho.
  const ownerPeriod = pdtpFactPeriod(input)
  const owner = resolvePdtpVersionOwningPeriod(sameYear, ownerPeriod)
  const effectiveForDate = owner ? [owner] : []
  // El corte temporal fija una sola versión: la última que ya estaba vigente
  // cuando ocurrió el hecho. No se busca una versión anterior que sí cubra la
  // faena, porque eso permitiría que un evento posterior a v2 volviera a v1
  // sólo porque v2 restringió su alcance. La validación de membresía de abajo
  // debe explicar ese rechazo y dejar el evento en el libro de cumplimiento.
  // Si no existe una versión del año, conservamos un programa de otro año sólo
  // para devolver `skippedOutOfPeriod` con contexto, como antes.
  const fallbackProgram = sameYear.length === 0 ? applicable[0] ?? null : null
  /*
   * PREV-C03.5: el hecho es de un año POSTERIOR al del programa vigente más
   * reciente. Es el caso de todo enero mientras el programa del año nuevo se
   * redacta o se firma: no hay que imputarlo al año anterior ni descartarlo,
   * hay que esperar. `PdtpNoActiveProgramError` deja el evento reintentable
   * (libro en `error` con la marca `[no-active-program]`, y en la rama
   * transaccional del conector de inspecciones, `pending`), y el reconciliador
   * lo acredita cuando se activa el programa de su año. Antes devolvía
   * `ok:false`: el libro lo marcaba `rejected` —terminal— y el conector de
   * inspecciones revertía el cierre del run.
   */
  if (!effectiveForDate[0] && fallbackProgram && occurredYear > fallbackProgram.year) {
    throw new PdtpNoActiveProgramError(
      `Aún no hay programa PDTP activo para ${occurredYear}; el hecho ${input.sourceType}:${input.sourceId} se acreditará al activarlo.`,
    )
  }
  const candidateProgram = effectiveForDate[0] ?? fallbackProgram

  if (!candidateProgram) {
    throw new PdtpNoActiveProgramError(
      `Sin programa PDTP activo para el evento ${input.sourceType}:${input.sourceId} en faena ${input.worksiteId}.`,
    )
  }

  /*
   * PREV-C03.5/C03.6 (T3): la fila del programa se toma `FOR SHARE`, en serie
   * con el `FOR UPDATE` de `closePdtpProgramYear`. Con la lectura simple de
   * arriba, en READ COMMITTED un hecho tardío no esperaba al cierre anual en
   * curso, veía el año abierto y escribía su ejecución en un año que se estaba
   * cerrando. Es la misma corrección que `reopenPdtpPeriod`. Sólo protege si
   * la escritura va en la misma transacción: por eso `accreditPdtpFromEvent`
   * abre una. El estado y el cierre se releen de la fila bloqueada.
   */
  const [lockedProgram] = await client.select({ status: pdtpPrograms.status, yearClosedAt: pdtpPrograms.yearClosedAt })
    .from(pdtpPrograms).where(eq(pdtpPrograms.id, candidateProgram.id)).limit(1).for("share")
  const program = lockedProgram ? { ...candidateProgram, ...lockedProgram } : candidateProgram

  if (program.status !== "active" && program.status !== "closed") {
    throw new PdtpNoActiveProgramError(`El programa ${program.id} no está vigente para acreditar hechos (estado: ${program.status}).`)
  }

  const explicitMemberships = await client
    .select({ worksiteId: pdtpProgramWorksites.worksiteId })
    .from(pdtpProgramWorksites)
    .where(and(
      eq(pdtpProgramWorksites.programId, program.id),
      eq(pdtpProgramWorksites.isActive, true),
    ))
  if (explicitMemberships.length > 0 && !explicitMemberships.some((member) => member.worksiteId === input.worksiteId)) {
    throw new PdtpWorksiteNotInProgramError(
      `La faena ${input.worksiteId} no pertenece al programa ${program.id}.`,
      { programId: program.id, worksiteId: input.worksiteId },
    )
  }
  if (explicitMemberships.length === 0 && !program.appliesToAllWorksites) {
    throw new Error(`El programa ${program.id} no declara alcance corporativo ni una membresía de faena.`)
  }

  // El programa resuelto tiene que cubrir el año en que ocurrió el evento. La
  // selección de arriba cae al programa activo más reciente cuando no hay uno
  // del año del evento, y antes eso acreditaba igual sellando la fila con
  // `program.year`: una capacitación de enero 2027 quedaba archivada como
  // ejecución de 2026, mes 1, indistinguible de una real de ese mes.
  // Preferimos no acreditar y dejar rastro: el trabajo ocurrió, pero no hay
  // plan vigente que lo contemple.
  if (program.year !== occurredYear) {
    logger.warn(
      {
        sourceType: input.sourceType, sourceId: input.sourceId, worksiteId: input.worksiteId,
        programId: program.id, programYear: program.year, occurredYear,
      },
      "[resolvePdtpActiveProgramForEvent] El evento ocurrió fuera del año del programa activo.",
    )
    return { ok: false, reason: "out_of_period", occurredYear, programYear: program.year }
  }

  // PREV-C03.6: un año cerrado formalmente no admite hechos tardíos. Se
  // comprueba después de la membresía para que una faena ajena siga
  // explicándose como tal.
  if (program.yearClosedAt) {
    logger.warn(
      { sourceType: input.sourceType, sourceId: input.sourceId, worksiteId: input.worksiteId, programId: program.id, occurredYear },
      "[resolvePdtpActiveProgramForEvent] El año del hecho ya está cerrado formalmente.",
    )
    return { ok: false, reason: "year_closed", occurredYear, programYear: program.year, programId: program.id }
  }

  return { ok: true, program, occurredYear, slot }
}

/**
 * Resuelve el programa activo y mapea números de actividad a sus ids, para
 * quien necesite el destino sin pasar por `accreditPdtpFromEvent` — hoy,
 * `createPdtpObligation` desde el conector de incidentes (Fase 3).
 *
 * Devuelve `null` si el evento cae fuera del año del programa (mismo criterio
 * tolerante que el motor); lanza para el resto de las condiciones de
 * configuración, porque ahí sí es un error, no un caso normal.
 *
 * `plannedPeriod` fija el año por la celda del cronograma en vez de por
 * `occurredAt`, igual que en `accreditPdtpFromEvent`: lo usa el conector de
 * casillas, cuyo "no aplica" se declara sobre la celda de la casilla y no
 * sobre la fecha en que alguien lo escribió.
 */
export async function resolvePdtpActivityIdsForNumbers(
  input: {
    worksiteId: string
    occurredAt: string
    activityNumbers: number[]
    programId?: string
    sourceType: string
    sourceId: string
    plannedPeriod?: { year: number; month: number; week: number }
  },
  client: AccreditationClient = db,
): Promise<{ programId: string; activityIdByN: Map<number, string>; skippedNotFound: number[] } | null> {
  const resolved = await resolvePdtpActiveProgramForEvent(input, client)
  if (!resolved.ok) return null

  const activityRows = await client
    .select({ id: pdtpActivities.id, n: pdtpActivities.n })
    .from(pdtpActivities)
    .where(and(
      eq(pdtpActivities.programId, resolved.program.id),
      inArray(pdtpActivities.n, input.activityNumbers),
    ))
  const activityIdByN = new Map(activityRows.map((a) => [a.n, a.id]))
  const skippedNotFound = input.activityNumbers.filter((n) => !activityIdByN.has(n))
  return { programId: resolved.program.id, activityIdByN, skippedNotFound }
}

// ── Función principal ─────────────────────────────────────────────────────────

/**
 * Fuentes cuyo propio cierre ya es la validación completa del hecho: se
 * auto-aprueban con `autoApproveByUserId` sin exigir un artefacto de
 * evidencia real. La inspección firmada y la ocurrencia de capacitación
 * certificada no dejan de ser válidas por no traer además un archivo.
 */
const AUTO_APPROVE_SOURCE_TYPES_UNCONDITIONAL: readonly PdtpAccreditationSourceType[] = [
  "inspeccion",
  "capacitacion_ocurrencia",
  // Cerrar la sesión con su nómina es la validación de cada asistencia.
  "capacitacion_sesion",
]

/**
 * Fuentes que auto-aprueban sólo si el evento trae evidencia real (M0.4,
 * 2026-09-22; `higiene` se sumó en la ronda de corrección de Task 11 porque la
 * N°45 ya cumple la misma condición: casilla propia más informe de laboratorio
 * real, igual que un simulacro sin casilla asociada; `engagement` se sumó en
 * Task 12 con el mismo criterio — el acta o correo de la reunión con el
 * mandante es la evidencia real, y sin ella no hay por qué eximir del paso
 * manual): un control de alcotest, un simulacro, un acta de CGRD, una
 * medición de higiene o el cierre de una coordinación con el mandante sin
 * artefacto real quedan `submitted` para revisión manual, igual que antes de
 * este cambio — la diferencia es que con evidencia real ya no requieren ese
 * paso manual.
 */
const AUTO_APPROVE_SOURCE_TYPES_WITH_REAL_EVIDENCE: readonly PdtpAccreditationSourceType[] = [
  "alcotest",
  "emergencia",
  "cgrd",
  "higiene",
  "engagement",
]

/**
 * Acredita automáticamente las actividades PDTP indicadas a partir de un
 * evento operacional real. Es idempotente: si ya existe una ejecución con
 * la misma clave, la retorna sin crear una nueva (a menos que esté en estado
 * `draft` o `rejected`, en cuyo caso la actualiza a `submitted`, o a
 * `approved` cuando el hecho constituye validación suficiente, con o sin
 * evidencia real según la fuente — ver `AUTO_APPROVE_SOURCE_TYPES_*`).
 *
 * Una aprobación manual nunca se modifica aquí. Cada evento de integración
 * conserva una fila propia, incluso cuando comparte período con otro evento.
 */
export async function accreditPdtpFromEvent(
  input: AccreditationInput,
  client: AccreditationClient = db,
): Promise<AccreditationResult> {
  // PREV-C03.5 (T3): resolución y escritura van en una sola transacción (un
  // savepoint si el conector ya trae la suya), para que el `FOR SHARE` del
  // programa se sostenga hasta escribir la ejecución. De paso, las escrituras
  // de varias actividades de un mismo hecho quedan atómicas.
  return client.transaction((tx) => accreditPdtpFromEventInTransaction(input, tx as Tx))
}

async function accreditPdtpFromEventInTransaction(
  input: AccreditationInput,
  client: Tx,
): Promise<AccreditationResult> {
  const isAutoApproveEligibleSourceType = AUTO_APPROVE_SOURCE_TYPES_UNCONDITIONAL.includes(input.sourceType)
    || AUTO_APPROVE_SOURCE_TYPES_WITH_REAL_EVIDENCE.includes(input.sourceType)
  if (input.autoApproveByUserId && !isAutoApproveEligibleSourceType) {
    throw new Error(
      "Sólo las inspecciones, las ocurrencias y sesiones de capacitación, el alcotest, los simulacros de emergencia, las actas del CGRD, las mediciones de higiene y el cierre de coordinaciones con el mandante pueden aprobar automáticamente su cumplimiento.",
    )
  }
  const activityNumbers = input.activityNumbers ?? []
  const catalogActivityIds = input.catalogActivityIds ?? []
  if (activityNumbers.length > 0 && catalogActivityIds.length > 0) {
    throw new Error("La acreditación debe indicar identidades de catálogo o números legados, no ambos.")
  }
  const instrumentBindingIds = [...new Set((input.instrumentBindingIds ?? []).filter(Boolean))]
  if (activityNumbers.length === 0 && catalogActivityIds.length === 0 && instrumentBindingIds.length === 0) {
    return { accredited: [], skippedExcluded: [], skippedNotFound: [] }
  }
  const subjectKey = input.subjectKey?.trim() || null

  const executedQuantity = input.executedQuantity ?? 1
  const now = new Date().toISOString()

  // Un `evidenceRef` que sea un artefacto real (ruta de storage o URL) cuenta
  // como evidencia entregada; un rótulo descriptivo ("Inspección completada: …")
  // no lo es.
  const isStorageRef = input.evidenceRef?.startsWith("storage/") ?? false
  // PRV-01 (auditoría 2026-09-28): la evidencia se verifica, no se deduce del
  // texto. Para las fuentes que se auto-aprueban con evidencia real, el archivo
  // tiene que existir, tener fila de dueño de la misma faena y conservar su
  // sha256 (`verifyIntegrationEvidence`). Para las demás, al menos tiene que
  // existir. Una URL externa ya no cuenta como evidencia entregada.
  const evidenceCheck = isVerifiableIntegrationSource(input.sourceType)
    ? await verifyIntegrationEvidence({ ref: input.evidenceRef, sourceType: input.sourceType, worksiteId: input.worksiteId }, client)
    : null
  const isRealEvidence = evidenceCheck
    ? evidenceCheck.verified
    : await storageEvidenceExists(input.evidenceRef)

  /*
   * M0.4 (2026-09-22): las fuentes "condicionadas" (alcotest, emergencia,
   * cgrd) sólo auto-aprueban cuando además hay evidencia real — si el
   * conector pasó `autoApproveByUserId` pero el evento no trae artefacto, la
   * ejecución nace/queda `submitted` para revisión manual, igual que si el
   * conector no lo hubiera pasado. Las fuentes "incondicionales" (inspección,
   * ocurrencia de capacitación) no llevan esta segunda condición: su propio
   * cierre ya era, desde antes de este cambio, la validación completa.
   */
  const canAutoApprove = Boolean(input.autoApproveByUserId) && (
    AUTO_APPROVE_SOURCE_TYPES_UNCONDITIONAL.includes(input.sourceType)
    || (AUTO_APPROVE_SOURCE_TYPES_WITH_REAL_EVIDENCE.includes(input.sourceType) && isRealEvidence)
  )

  /*
   * PDTP-001 (auditoría 2026-09-14), patrón P4: sin artefacto real, la ejecución
   * quedaba siempre en `not_required` —«esta actividad no pedía evidencia»—, que
   * es una afirmación distinta y más fuerte que la verdadera: «el conector no
   * trajo documento». El enum ya tenía `pending` y ningún camino automático lo
   * escribía nunca.
   *
   * La diferencia importa donde se mide: una actividad cuyo enunciado exige
   * documentar —la N°62, «registrar la entrega de los EPP y **dejar documentada**
   * su entrega» (`ENT-001`)— quedaba fuera del indicador de evidencia faltante,
   * así que quien aprueba no veía nada que le llamara la atención.
   *
   * Quien sabe si hay que documentar es la actividad, no el conector: su
   * `evidenceRequirement` es justamente esa declaración.
   */
  const evidenceStatusFor = (evidenceRequirement: string | null) => {
    if (isRealEvidence) return "provided" as const
    return (evidenceRequirement ?? "").trim().length > 0 ? "pending" as const : "not_required" as const
  }

  const resolved = await resolvePdtpActiveProgramForEvent(
    {
      worksiteId: input.worksiteId,
      occurredAt: input.occurredAt,
      programId: input.programId,
      sourceType: input.sourceType,
      sourceId: input.sourceId,
      plannedYear: input.plannedYear,
      plannedPeriod: input.plannedPeriod,
    },
    client,
  )
  if (!resolved.ok && resolved.reason === "year_closed") {
    return {
      accredited: [],
      skippedExcluded: [],
      skippedNotFound: [],
      skippedYearClosed: {
        occurredYear: resolved.occurredYear,
        programId: resolved.programId,
        activityNumbers,
        ...(catalogActivityIds.length > 0 ? { catalogActivityIds } : {}),
      },
    }
  }
  if (!resolved.ok) {
    return {
      accredited: [],
      skippedExcluded: [],
      skippedNotFound: [],
      skippedOutOfPeriod: {
        occurredYear: resolved.occurredYear,
        programYear: resolved.programYear,
        activityNumbers,
        ...(catalogActivityIds.length > 0 ? { catalogActivityIds } : {}),
      },
    }
  }
  const { program, occurredYear, slot } = resolved

  // 2. Resolver las actividades del programa.
  //
  //   (a) Por identidad corporativa (catálogo) o, en el despliegue 1, por los
  //       números heredados. Las actividades en modo `instrument` se descartan
  //       de esta vía: sólo aceptan hechos de instrumentos vinculados.
  //   (b) Por vínculo operativo: las actividades del programa resuelto con un
  //       vínculo (`pdtp_activity_instrument_links`) a alguna de las
  //       compatibilidades del hecho, de la faena (o de todas) y vigente en la
  //       fecha civil chilena del hecho. La vigencia es por fecha: un vínculo
  //       cerrado después del hecho todavía lo cubre al reprocesarlo.
  //
  // Unión sin duplicados; una actividad histórica (modo nulo) suma sus
  // vínculos a lo que ya resolvía por catálogo, sin perder nada.
  const factDate = civilDateOfFact(input.occurredAt)
  const candidateSelect = {
    id: pdtpActivities.id,
    n: pdtpActivities.n,
    catalogActivityId: pdtpActivities.catalogActivityId,
    // PDTP-001: se trae `evidenceRequirement` porque es la actividad, y no el
    // conector, la que declara si hay que documentar.
    evidenceRequirement: pdtpActivities.evidenceRequirement,
    coverageCounting: pdtpActivities.coverageCounting,
    accreditationMode: pdtpActivityExecutionConfigs.accreditationMode,
  }
  const onlyActivityIds = input.onlyActivityIds?.length ? new Set(input.onlyActivityIds) : null
  const catalogRowsResolved = activityNumbers.length === 0 && catalogActivityIds.length === 0
    ? []
    : await client
      .select(candidateSelect)
      .from(pdtpActivities)
      .leftJoin(pdtpActivityExecutionConfigs, eq(pdtpActivityExecutionConfigs.activityId, pdtpActivities.id))
      .where(
        and(
          eq(pdtpActivities.programId, program.id),
          catalogActivityIds.length > 0
            ? inArray(pdtpActivities.catalogActivityId, catalogActivityIds)
            : inArray(pdtpActivities.n, activityNumbers),
        ),
      )
  const linkRowsResolved = instrumentBindingIds.length === 0
    ? []
    : await client
      .select({ ...candidateSelect, linkId: pdtpActivityInstrumentLinks.id })
      .from(pdtpActivityInstrumentLinks)
      .innerJoin(pdtpActivities, eq(pdtpActivities.id, pdtpActivityInstrumentLinks.activityId))
      .leftJoin(pdtpActivityExecutionConfigs, eq(pdtpActivityExecutionConfigs.activityId, pdtpActivities.id))
      .where(and(
        eq(pdtpActivityInstrumentLinks.programId, program.id),
        eq(pdtpActivities.programId, program.id),
        eq(pdtpActivities.status, "active"),
        inArray(pdtpActivityInstrumentLinks.bindingId, instrumentBindingIds),
        or(isNull(pdtpActivityInstrumentLinks.worksiteId), eq(pdtpActivityInstrumentLinks.worksiteId, input.worksiteId)),
        lte(pdtpActivityInstrumentLinks.validFrom, factDate),
        or(isNull(pdtpActivityInstrumentLinks.validUntil), gt(pdtpActivityInstrumentLinks.validUntil, factDate)),
      ))
      .orderBy(pdtpActivityInstrumentLinks.id)
  // `onlyActivityIds` acota lo que se acredita, no lo que se «encontró»: los
  // números y el catálogo no encontrados se siguen informando sobre el total.
  const catalogRows = onlyActivityIds ? catalogRowsResolved.filter((row) => onlyActivityIds.has(row.id)) : catalogRowsResolved
  const linkRowsInScope = onlyActivityIds ? linkRowsResolved.filter((row) => onlyActivityIds.has(row.id)) : linkRowsResolved
  // Sólo el modo `instrument` y las actividades históricas (sin modo) aceptan vínculos.
  const linkRows = linkRowsInScope.filter((row) => row.accreditationMode === null || row.accreditationMode === "instrument")
  const linkRowsIgnored = linkRowsInScope.filter((row) => row.accreditationMode !== null && row.accreditationMode !== "instrument")

  type CandidateActivity = {
    id: string
    n: number
    catalogActivityId: string | null
    evidenceRequirement: string | null
    coverageCounting: string
    /** Un vínculo operativo vigente la alcanzó (para dejar el rastro en la ejecución). */
    instrumentLinkId: string | null
    /** La resolvió también el catálogo (o los números heredados), con independencia del vínculo. */
    viaCatalog: boolean
  }
  const candidates = new Map<string, CandidateActivity>()
  const instrumentModeReachedByCatalog = new Map<string, { activityId: string; activityN: number }>()
  for (const row of catalogRows) {
    if (row.accreditationMode === "instrument") {
      instrumentModeReachedByCatalog.set(row.id, { activityId: row.id, activityN: row.n })
      continue
    }
    candidates.set(row.id, {
      id: row.id,
      n: row.n,
      catalogActivityId: row.catalogActivityId,
      evidenceRequirement: row.evidenceRequirement,
      coverageCounting: row.coverageCounting,
      instrumentLinkId: null,
      viaCatalog: true,
    })
  }
  for (const row of linkRows) {
    const known = candidates.get(row.id)
    if (known) {
      known.instrumentLinkId ??= row.linkId
      continue
    }
    candidates.set(row.id, {
      id: row.id,
      n: row.n,
      catalogActivityId: row.catalogActivityId,
      evidenceRequirement: row.evidenceRequirement,
      coverageCounting: row.coverageCounting,
      instrumentLinkId: row.linkId,
      viaCatalog: false,
    })
  }
  // Diagnóstico que acompaña a todos los resultados de esta resolución.
  const diagnostics: Pick<AccreditationResult, "skippedNotLinked" | "noLinkForBindings" | "skippedSubjectRule" | "skippedLinkIgnored"> = {}
  const skippedNotLinked = [...instrumentModeReachedByCatalog.values()].filter((entry) => !candidates.has(entry.activityId))
  if (skippedNotLinked.length > 0) diagnostics.skippedNotLinked = skippedNotLinked
  // Sólo cuando nada resolvió una actividad: si el catálogo la acreditó, que el
  // instrumento no tuviera vínculo no explica nada.
  if (instrumentBindingIds.length > 0 && linkRows.length === 0 && candidates.size === 0) diagnostics.noLinkForBindings = instrumentBindingIds
  const skippedLinkIgnored = [...new Map(linkRowsIgnored.filter((row) => !candidates.has(row.id)).map((row) => [
    row.id, { activityId: row.id, activityN: row.n, mode: row.accreditationMode ?? "" },
  ])).values()]
  if (skippedLinkIgnored.length > 0) diagnostics.skippedLinkIgnored = skippedLinkIgnored

  const foundNs = new Set(catalogRowsResolved.map((a) => a.n))
  const skippedNotFound = activityNumbers.filter((n) => !foundNs.has(n))
  const foundCatalogIds = new Set(catalogRowsResolved.map((activity) => activity.catalogActivityId).filter(Boolean))
  const skippedCatalogNotFound = catalogActivityIds.filter((id) => !foundCatalogIds.has(id))
  if (skippedNotFound.length > 0) {
    logger.warn(
      { programId: program.id, skippedNotFound, sourceType: input.sourceType, sourceId: input.sourceId },
      "[accreditPdtpFromEvent] Actividades no encontradas en el programa; se omiten.",
    )
  }

  // Regla de sujetos: un hecho nominal sólo acredita coberturas por personas
  // distintas, y un hecho sin sujeto nunca las acredita (contaría una cantidad
  // donde la meta pide personas).
  const skippedSubjectRule: NonNullable<AccreditationResult["skippedSubjectRule"]> = []
  const activityRows: CandidateActivity[] = []
  for (const candidate of candidates.values()) {
    const distinctSubjects = candidate.coverageCounting === "distinct_subjects"
    if (subjectKey && !distinctSubjects) {
      skippedSubjectRule.push({ activityId: candidate.id, activityN: candidate.n, reason: "subject_not_applicable" })
    } else if (!subjectKey && distinctSubjects) {
      skippedSubjectRule.push({ activityId: candidate.id, activityN: candidate.n, reason: "subject_required" })
    } else {
      activityRows.push(candidate)
    }
  }
  if (skippedSubjectRule.length > 0) diagnostics.skippedSubjectRule = skippedSubjectRule

  if (activityRows.length === 0) {
    return {
      resolvedProgramId: program.id,
      accredited: [], skippedExcluded: [], skippedNotFound,
      ...(catalogActivityIds.length > 0 ? { skippedCatalogNotFound } : {}),
      ...diagnostics,
    }
  }

  // 3. Filtrar actividades excluidas de esta faena (R4)
  const exclusionRows = await client
    .select({ activityId: pdtpActivityWorksiteExclusions.activityId })
    .from(pdtpActivityWorksiteExclusions)
    .where(
      and(
        inArray(
          pdtpActivityWorksiteExclusions.activityId,
          activityRows.map((a) => a.id),
        ),
        eq(pdtpActivityWorksiteExclusions.worksiteId, input.worksiteId),
      ),
    )
  const excludedIds = new Set(exclusionRows.map((e) => e.activityId))
  const skippedExcluded = activityRows.filter((a) => excludedIds.has(a.id)).map((a) => a.n)
  const eligibleActivities = activityRows.filter((a) => !excludedIds.has(a.id))

  if (eligibleActivities.length === 0) {
    return {
      resolvedProgramId: program.id,
      accredited: [], skippedExcluded, skippedNotFound,
      ...(catalogActivityIds.length > 0 ? { skippedCatalogNotFound } : {}),
      ...diagnostics,
    }
  }

  // 4. Upsert idempotente para cada actividad elegible
  const accredited: AccreditationResult["accredited"] = []

  /**
   * Retira el desvío activo (cualquiera de los tres tipos) sobre la celda que
   * esta acreditación va a escribir.
   *
   * `withdrawnByUserId` no admite NULL mientras el CHECK
   * `pdtp_execution_deviations_withdrawn_check` exija actor, y una
   * acreditación por integración no siempre trae uno (sólo las que aprueban
   * automáticamente): se cae al autor del desvío como titular formal del
   * retiro. Quién lo retiró de verdad —nadie: el motor, a partir de un hecho
   * del módulo de origen— queda dicho en el motivo y en el changelog, que se
   * escribe sin `changedByUserId`, igual que `pdtp_executions` deja
   * `executed_by_user_id` en NULL para `origin = 'integration'`.
   */
  const withdrawDeviationForAccreditedCell = async (activity: { id: string; n: number }) => {
    const [activeDeviation] = await client
      .select({
        id: pdtpExecutionDeviations.id,
        kind: pdtpExecutionDeviations.kind,
        status: pdtpExecutionDeviations.status,
        createdByUserId: pdtpExecutionDeviations.createdByUserId,
      })
      .from(pdtpExecutionDeviations)
      .where(and(
        eq(pdtpExecutionDeviations.activityId, activity.id),
        eq(pdtpExecutionDeviations.worksiteId, input.worksiteId),
        eq(pdtpExecutionDeviations.year, occurredYear),
        eq(pdtpExecutionDeviations.month, slot.month),
        eq(pdtpExecutionDeviations.week, slot.week),
        // PREV-C07: un "No aplica" en revisión también cae: la evidencia
        // prueba que la semana sí aplicaba.
        inArray(pdtpExecutionDeviations.status, ["active", "pending_review"]),
      ))
      .limit(1)
    if (!activeDeviation) return

    const label = PDTP_DEVIATION_LABELS[activeDeviation.kind as PdtpDeviationKind] ?? activeDeviation.kind
    const withdrawReason = `Retirado automáticamente: la acreditación por integración desde ${input.sourceType} (${input.sourceId}) registró evidencia real en esta celda.`
    const [withdrawn] = await client
      .update(pdtpExecutionDeviations)
      .set({
        status: "withdrawn",
        withdrawnByUserId: input.autoApproveByUserId ?? activeDeviation.createdByUserId,
        withdrawnAt: now,
        withdrawReason,
      })
      .where(and(
        eq(pdtpExecutionDeviations.id, activeDeviation.id),
        // Condición de escritura, no lectura previa: si otro flujo lo retiró
        // en el intertanto, este UPDATE no hace nada y no se anota nada.
        eq(pdtpExecutionDeviations.status, activeDeviation.status),
      ))
      .returning({ id: pdtpExecutionDeviations.id })
    if (!withdrawn) return

    await addPdtpChangeLogEntry(
      program.id,
      program.version,
      input.autoApproveByUserId ?? null,
      `deviation:${activity.n}`,
      { status: activeDeviation.status, kind: activeDeviation.kind, year: occurredYear, month: slot.month, week: slot.week },
      { status: "withdrawn", reason: withdrawReason },
      `Desvío "${label}" retirado automáticamente para actividad ${activity.n}: acreditación por integración desde ${input.sourceType} (${input.sourceId}).`,
      client,
    )
  }

  for (const activity of eligibleActivities) {
    const idempotencyKey = accreditationKey(
      activity.id,
      input.worksiteId,
      input.sourceType,
      input.sourceId,
    )

    // ── La evidencia gana ─────────────────────────────────────────────────
    // Una acreditación por integración entra a la costura única
    // (`loadProgramScheduleAndExecutions`) con `obligationId` nulo, así que un
    // desvío activo sobre esta celda dejaría el cálculo incoherente: un
    // `not_applicable`/`reprogrammed` la sacó del denominador y acá aterriza
    // ejecutado > 0 contra planificado 0; un `not_performed` afirma que no se
    // hizo, y el módulo de origen acaba de probar que sí.
    //
    // Nunca se falla por el desvío: `accreditPdtpFromEvent` la invocan
    // conectores cuyo flujo propio (cerrar un hallazgo, una inspección, una
    // capacitación) no puede romperse por una declaración operacional del
    // PDTP. Se retira el desvío, con motivo explícito que nombra la fuente y
    // su entrada de changelog, en la misma unidad de trabajo que escribe la
    // ejecución (`client` es la transacción del conector cuando la hay).
    await withdrawDeviationForAccreditedCell(activity)

    // Verificar si ya existe. La fila completa: su foto va al historial.
    const [existing] = await client
      .select()
      .from(pdtpExecutions)
      .where(eq(pdtpExecutions.idempotencyKey, idempotencyKey))
      .limit(1)

    if (existing?.status === "approved") {
      // Respetamos la aprobación manual: retornamos como ya procesado
      accredited.push({ activityId: activity.id, activityN: activity.n, executionId: existing.id, created: false })
      continue
    }

    const executionId = existing?.id ?? `pdtp-accredit-${nanoid()}`
    const sourceMetadata: Record<string, unknown> = {
      sourceType: input.sourceType,
      sourceId: input.sourceId,
      occurredAt: input.occurredAt,
      ...(input.plannedYear !== undefined ? { plannedYear: input.plannedYear } : {}),
      ...(input.plannedPeriod ? { plannedPeriod: input.plannedPeriod } : {}),
      ...(evidenceCheck?.verified ? { evidenceSha256: evidenceCheck.sha256 } : {}),
      ...(evidenceCheck && !evidenceCheck.verified && input.evidenceRef ? { evidenceRejection: evidenceCheck.reason } : {}),
      ...(canAutoApprove ? {
        approvalMode: "automatic_source_event",
        automaticApprovedByUserId: input.autoApproveByUserId,
        automaticApprovalActors: { [idempotencyKey]: input.autoApproveByUserId },
      } : {}),
      // Rastro de por qué cuenta: acreditó por el vínculo operativo y no (sólo)
      // por la compatibilidad de catálogo. Sin él, «Ver cálculo» no podría decir
      // cuál de los dos caminos aportó la ejecución.
      ...(activity.instrumentLinkId
        ? { accreditedVia: activity.viaCatalog ? "catalog_and_instrument_link" : "instrument_link", instrumentLinkId: activity.instrumentLinkId }
        : {}),
      ...(input.metadata ?? {}),
    }

    if (existing) {
      // Actualizar ejecución existente (estaba en draft/rejected/submitted)
      const [updated] = await client
        .update(pdtpExecutions)
        .set({
          executedQuantity,
          status: canAutoApprove ? "approved" : "submitted",
          approvedByUserId: canAutoApprove ? input.autoApproveByUserId! : null,
          approvedAt: canAutoApprove ? now : null,
          evidenceText: isStorageRef ? null : (input.evidenceRef ?? null),
          evidenceUrl: isStorageRef ? input.evidenceRef : null,
          evidenceStatus: evidenceStatusFor(activity.evidenceRequirement),
          sourceMetadataJson: sourceMetadata,
          subjectKey,
          ...(input.actorUserId ? { executedByUserId: input.actorUserId, executedAt: input.occurredAt } : {}),
          updatedAt: now,
        })
        .where(
          and(
            eq(pdtpExecutions.id, existing.id),
            // Nunca degradar una aprobación (doble-check en escritura)
            sql`${pdtpExecutions.status} <> 'approved'`,
          ),
        )
        .returning()
      if (updated) {
        await recordAccreditationHistory(client, input, { before: existing, after: updated })
        accredited.push({ activityId: activity.id, activityN: activity.n, executionId: existing.id, created: false })
      }
    } else {
      // Crear nueva ejecución de integración
      const [created] = await client
        .insert(pdtpExecutions)
        .values({
          id: executionId,
          activityId: activity.id,
          worksiteId: input.worksiteId,
          // Igual a `program.year` por el guard de arriba; se escribe el año de
          // ocurrencia para que la invariante quede explícita en el código.
          year: occurredYear,
          month: slot.month,
          week: slot.week,
          executedQuantity,
          status: canAutoApprove ? "approved" : "submitted",
          approvedByUserId: canAutoApprove ? input.autoApproveByUserId! : null,
          approvedAt: canAutoApprove ? now : null,
          evidenceText: isStorageRef ? null : (input.evidenceRef ?? null),
          evidenceUrl: isStorageRef ? input.evidenceRef : null,
          evidencePhotos: [],
          origin: "integration",
          executedByUserId: input.actorUserId ?? null,
          executedAt: input.actorUserId ? input.occurredAt : null,
          sourceType: input.sourceType,
          sourceId: input.sourceId,
          idempotencyKey,
          sourceMetadataJson: sourceMetadata,
          subjectKey,
          evidenceStatus: evidenceStatusFor(activity.evidenceRequirement),
          createdAt: now,
          updatedAt: now,
        })
        // La única colisión posible entre integraciones es la clave idempotente:
        // cada evento tiene su propia fila y puede coexistir con cargas manuales.
        .onConflictDoNothing()
        .returning()

      if (created) {
        await recordAccreditationHistory(client, input, { before: null, after: created })
        accredited.push({ activityId: activity.id, activityN: activity.n, executionId: created.id, created: true })
      } else {
        // El mismo evento entró en paralelo: la clave única decide y releemos.
        const [concurrent] = await client
          .select({ id: pdtpExecutions.id, status: pdtpExecutions.status })
          .from(pdtpExecutions)
          .where(eq(pdtpExecutions.idempotencyKey, idempotencyKey))
          .limit(1)
        if (!concurrent) throw new Error("La acreditación colisionó sin una ejecución idempotente recuperable.")
        accredited.push({ activityId: activity.id, activityN: activity.n, executionId: concurrent.id, created: false })
      }
    }
  }

  logger.info(
    {
      sourceType: input.sourceType,
      sourceId: input.sourceId,
      worksiteId: input.worksiteId,
      programId: program.id,
      accreditedCount: accredited.length,
      skippedExcluded: skippedExcluded.length,
      skippedNotFound: skippedNotFound.length,
    },
    "[accreditPdtpFromEvent] Acreditación completada.",
  )

  return {
    resolvedProgramId: program.id,
    accredited, skippedExcluded, skippedNotFound,
    ...(catalogActivityIds.length > 0 ? { skippedCatalogNotFound } : {}),
    ...diagnostics,
  }
}

// ── Reversión ─────────────────────────────────────────────────────────────────

export type RevocationResult = {
  revoked: Array<{ activityId: string; executionId: string }>
  /** Subconjunto de `revoked` que una persona había aprobado (PREV-B01). */
  revertedApproved: Array<{ activityId: string; executionId: string }>
}

/**
 * Revierte las ejecuciones acreditadas por un evento dado: pasan a `draft`
 * con nota de reversión en `sourceMetadataJson`.
 *
 * PREV-B01 (auditoría 2026-09-26): antes una aprobación manual se saltaba
 * ("deshacer una aprobación humana es una decisión humana") y el libro
 * marcaba el evento como `revoked` sin que nadie se enterara: la actividad
 * seguía cumplida con un registro anulado. Ahora también se revierte, pero
 * no en silencio: conserva quién la había aprobado y deja una entrada en el
 * control de cambios del programa.
 *
 * Llamar desde el flujo de cancelación del evento original (inspección
 * cancelada, sesión cancelada, etc.).
 */
export type RevocationInput = {
  sourceType: PdtpAccreditationSourceType
  sourceId: string
  worksiteId: string
  programId?: string
  revokedBy?: string
  reason?: string
  /**
   * B01-BACKFILL: sólo estas ejecuciones del origen. Lo usa la corrección de
   * las aprobaciones que la revocación anterior a B01 saltó, para no volver a
   * escribir `revokedAt`/`revocationReason` sobre las filas del mismo origen
   * que ya estaban revertidas (se perdería su traza original).
   */
  onlyExecutionIds?: string[]
}

/** Variante transaccional para callers que ya poseen la transacción fuente. */
export async function revokePdtpAccreditationWithClient(
  input: RevocationInput,
  client: Tx,
): Promise<RevocationResult> {
  // Las filas nuevas son una por evento. `accreditedKeys` se conserva sólo para
  // poder revertir correctamente filas históricas que agregaban varias
  // inspecciones antes de separar las integraciones del índice de período.
  const executions = await client
    .select({
      id: pdtpExecutions.id,
      activityId: pdtpExecutions.activityId,
      status: pdtpExecutions.status,
      executedQuantity: pdtpExecutions.executedQuantity,
      approvedByUserId: pdtpExecutions.approvedByUserId,
      idempotencyKey: pdtpExecutions.idempotencyKey,
      sourceType: pdtpExecutions.sourceType,
      sourceId: pdtpExecutions.sourceId,
      sourceMetadataJson: pdtpExecutions.sourceMetadataJson,
      evidenceUrl: pdtpExecutions.evidenceUrl,
      evidencePhotos: pdtpExecutions.evidencePhotos,
      evidenceText: pdtpExecutions.evidenceText,
      scheduledInstanceId: pdtpExecutions.scheduledInstanceId,
    })
    .from(pdtpExecutions)
    .where(
      and(
        eq(pdtpExecutions.worksiteId, input.worksiteId),
        eq(pdtpExecutions.origin, "integration"),
      ),
    )
    .orderBy(pdtpExecutions.id)
    .for("update")

  const matching = executions.filter((execution) => {
    const metadata = (execution.sourceMetadataJson ?? {}) as Record<string, unknown>
    const keys = Array.isArray(metadata.accreditedKeys) ? metadata.accreditedKeys as string[] : []
    const targetKey = accreditationKey(execution.activityId, input.worksiteId, input.sourceType, input.sourceId)
    const sameSource = (execution.sourceType === input.sourceType && execution.sourceId === input.sourceId)
      || keys.includes(targetKey)
    return sameSource && (!input.onlyExecutionIds || input.onlyExecutionIds.includes(execution.id))
  })

  const revoked: RevocationResult["revoked"] = []
  const revertedApproved: RevocationResult["revertedApproved"] = []
  const now = new Date().toISOString()

  for (const execution of matching) {
    const prevMetadata = (execution.sourceMetadataJson ?? {}) as Record<string, unknown>
    const contributed = Array.isArray(prevMetadata.accreditedKeys) ? prevMetadata.accreditedKeys as string[] : []
    const targetKey = accreditationKey(execution.activityId, input.worksiteId, input.sourceType, input.sourceId)
    const automaticallyApproved = execution.status === "approved"
      && prevMetadata.approvalMode === "automatic_source_event"
      && ((prevMetadata.sourceType === input.sourceType && prevMetadata.sourceId === input.sourceId)
        || contributed.includes(targetKey))
    const manuallyApproved = execution.status === "approved" && !automaticallyApproved

    const remainingKeys = contributed.filter((key) => key !== targetKey)
    if (automaticallyApproved && contributed.includes(targetKey) && remainingKeys.length > 0) {
      const actors = prevMetadata.automaticApprovalActors && typeof prevMetadata.automaticApprovalActors === "object"
        ? prevMetadata.automaticApprovalActors as Record<string, string>
        : {}
      const remainingActors = Object.fromEntries(remainingKeys.flatMap((key) => actors[key] ? [[key, actors[key]]] : []))
      const nextPrimaryKey = execution.idempotencyKey === targetKey ? remainingKeys[0]! : execution.idempotencyKey
      const sourcePrefix = `pdtp-accredit:${execution.activityId}:${input.worksiteId}:${input.sourceType}:`
      const nextSourceId = execution.sourceId === input.sourceId && nextPrimaryKey?.startsWith(sourcePrefix)
        ? nextPrimaryKey.slice(sourcePrefix.length)
        : execution.sourceId
      const nextApprover = remainingActors[nextPrimaryKey ?? ""] ?? Object.values(remainingActors)[0] ?? execution.approvedByUserId
      const [updated] = await client.update(pdtpExecutions).set({
        executedQuantity: Math.max(0, execution.executedQuantity - 1),
        approvedByUserId: nextApprover,
        idempotencyKey: nextPrimaryKey,
        sourceId: nextSourceId,
        sourceMetadataJson: {
          ...prevMetadata,
          sourceId: nextSourceId,
          accreditedKeys: remainingKeys,
          automaticApprovalActors: remainingActors,
          revokedAt: now,
          revokedBy: input.revokedBy ?? null,
          revocationReason: input.reason ?? "Evento fuente cancelado o anulado.",
        },
        updatedAt: now,
      }).where(and(
        eq(pdtpExecutions.id, execution.id),
        eq(pdtpExecutions.status, "approved"),
      )).returning()
      if (updated) {
        revoked.push({ activityId: execution.activityId, executionId: execution.id })
        await recordRevocationHistory(client, input, execution, updated)
      }
      continue
    }

    const [updated] = await client
      .update(pdtpExecutions)
      .set({
        status: "draft",
        approvedByUserId: null,
        approvedAt: null,
        sourceMetadataJson: {
          ...prevMetadata,
          revokedAt: now,
          revokedBy: input.revokedBy ?? null,
          revocationReason: input.reason ?? "Evento fuente cancelado o anulado.",
          ...(manuallyApproved ? { previousApprovedByUserId: execution.approvedByUserId } : {}),
        },
        updatedAt: now,
      })
      .where(
        and(
          eq(pdtpExecutions.id, execution.id),
          eq(pdtpExecutions.status, execution.status),
        ),
      )
      .returning()
    if (!updated) continue
    revoked.push({ activityId: execution.activityId, executionId: execution.id })
    await recordRevocationHistory(client, input, execution, updated)
    if (execution.scheduledInstanceId) await reopenScheduledInstanceForRevocation(client, input, execution.id)
    if (manuallyApproved) {
      revertedApproved.push({ activityId: execution.activityId, executionId: execution.id })
      const [context] = await client.select({
        programId: pdtpActivities.programId,
        n: pdtpActivities.n,
        version: pdtpPrograms.version,
      })
        .from(pdtpActivities)
        .innerJoin(pdtpPrograms, eq(pdtpPrograms.id, pdtpActivities.programId))
        .where(eq(pdtpActivities.id, execution.activityId))
        .limit(1)
      if (context) {
        const reason = input.reason ?? "Evento fuente cancelado o anulado."
        await addPdtpChangeLogEntry(
          context.programId, context.version, input.revokedBy ?? null, `execution:${execution.id}`,
          { status: "approved", approvedByUserId: execution.approvedByUserId },
          { status: "draft", sourceType: input.sourceType, sourceId: input.sourceId, reason },
          `Acreditación aprobada de la actividad N°${context.n} revertida: el registro de origen (${input.sourceType}) fue anulado. Motivo: ${reason}`,
          client,
        )
      }
    }
  }

  logger.info(
    {
      sourceType: input.sourceType,
      sourceId: input.sourceId,
      worksiteId: input.worksiteId,
      revokedCount: revoked.length,
      revertedApproved: revertedApproved.length,
    },
    "[revokePdtpAccreditation] Reversión completada.",
  )

  return { revoked, revertedApproved }
}

/**
 * PREV-I08-b: la ocurrencia programada enlazada a una ejecución revertida se
 * reabre y se desenlaza. Va en un savepoint y una falla sólo se registra: la
 * revocación corre dentro de la transacción del módulo de origen (reabrir o
 * cancelar una inspección) y el PDTP no debe revertir ese flujo por la
 * ocurrencia. Aun si falla, el indicador queda correcto: la ejecución ya está
 * en borrador y una ocurrencia sólo cuenta con su ejecución aprobada (D19).
 * La ejecución ya está bloqueada acá, así que el orden ejecución → ocurrencia
 * se conserva.
 */
async function reopenScheduledInstanceForRevocation(client: Tx, input: RevocationInput, executionId: string) {
  try {
    await client.transaction((savepoint) => syncPdtpScheduledInstanceFromExecution(savepoint as Tx, {
      executionId,
      trigger: "revocation",
      userId: input.revokedBy ?? null,
      reason: input.reason ?? "Evento fuente cancelado o anulado.",
    }))
  } catch (err) {
    logger.warn(
      { err, executionId, sourceType: input.sourceType, sourceId: input.sourceId },
      "[revokePdtpAccreditation] No se pudo reabrir la ocurrencia programada enlazada.",
    )
  }
}

/**
 * PREV-I04 (D10): la reversión cambia lo que el programa declara cumplido y
 * nadie la tecleó en el PDTP; sin esta fila, una acreditación anulada no dejaba
 * rastro en la historia de la ejecución.
 */
async function recordRevocationHistory(
  client: Tx,
  input: RevocationInput,
  before: { status: string; executedQuantity: number; evidenceUrl: string | null; evidencePhotos: unknown; evidenceText: string | null; sourceMetadataJson: unknown },
  after: typeof pdtpExecutions.$inferSelect,
) {
  await recordPdtpExecutionHistory(client, {
    executionId: after.id,
    worksiteId: input.worksiteId,
    changeType: "revoked",
    actorUserId: input.revokedBy ?? null,
    reason: input.reason ?? "Evento fuente cancelado o anulado.",
    before: pdtpExecutionHistorySnapshot(before),
    after: pdtpExecutionHistorySnapshot(after),
  })
}

/**
 * Revisión final 2026-09-27 (hallazgo 4, T4 × T3): cada escritura de la
 * acreditación deja su entrada en el historial de envíos (PREV-I04), en la
 * misma transacción. Una sola entrada por transición, con el formato de T4:
 *
 * - nace o vuelve `approved` (aprobación automática de la fuente): `approved`,
 *   con quien la fuente declara como aprobador (`autoApproveByUserId`, el mismo
 *   que queda en `approved_by_user_id`);
 * - nace `submitted`: `submitted`; vuelve a `submitted` desde un borrador o un
 *   rechazo: `resubmitted`. El actor es la integración, no una persona
 *   (`actorUserId: null`, igual que los barridos de cron).
 *
 * El motivo nombra la fuente y su registro, que es lo que explica el hecho.
 */
async function recordAccreditationHistory(
  client: Tx,
  input: AccreditationInput,
  change: { before: typeof pdtpExecutions.$inferSelect | null; after: typeof pdtpExecutions.$inferSelect },
) {
  const approved = change.after.status === "approved"
  const before = change.before ? pdtpExecutionHistorySnapshot(change.before) : null
  const after = pdtpExecutionHistorySnapshot(change.after)
  // El mismo evento reentregado sobre un envío que sigue igual no es una
  // transición: no agrega una entrada por cada reintento del conector.
  if (before && JSON.stringify(before) === JSON.stringify(after)) return
  await recordPdtpExecutionHistory(client, {
    executionId: change.after.id,
    worksiteId: change.after.worksiteId,
    changeType: approved ? "approved" : change.before ? "resubmitted" : "submitted",
    actorUserId: approved ? (change.after.approvedByUserId ?? null) : null,
    reason: `Acreditación por integración desde ${input.sourceType} (${input.sourceId})${approved ? ", aprobada automáticamente por la fuente" : ""}.`,
    before,
    after,
  })
}

export async function revokePdtpAccreditation(input: RevocationInput): Promise<RevocationResult> {
  return db.transaction((tx) => revokePdtpAccreditationWithClient(input, tx))
}
