/**
 * Reglas puras del curso de prevención del art. 16 DS 44 y de la capacitación
 * de EPP del art. 13 (plan Prevención normativa, PER-03 / PER-04).
 *
 * Sin base de datos ni React: las usan el servicio, la tarjeta de la ficha y la
 * tabla de «sin curso o vencido», y deben contestar lo mismo.
 *
 * Respaldo (skill de prevención, §6.2 y §7.10 / §7.11):
 *  - curso de 8 horas como mínimo; periodicidad no superior a 2 años;
 *  - módulos completados en 3 meses como máximo desde el inicio, si no se
 *    entiende no realizado (Res. Ex. 1.117/2026, vigente desde el 01-11-2026);
 *  - cursos del organismo administrador hechos desde el 01-02-2025 valen 2 años
 *    desde su realización (Res. Ex. 1.117/2026, num. 2.3 y 6.4);
 *  - EPP: 1 hora como mínimo, con reforzamiento anual (art. 13; FUF 18).
 * La alerta a 60 días antes del vencimiento NO es un plazo legal: es una
 * decisión de la plataforma [BP].
 */

export const ART16_MIN_MINUTES = 8 * 60
export const ART16_WINDOW_MONTHS = 3
export const ART16_VALIDITY_YEARS = 2
/** Un curso previo del organismo administrador sólo vale si se hizo desde esta fecha (skill §7.10, fila 6). */
export const ART16_PRIOR_RECORD_FROM = "2025-02-01"
/**
 * Vigencia de la Res. Ex. 1.117/2026 (la regla de los 3 meses entre módulos).
 * Antes de esa fecha la ventana no se aplica; el estado se rotula «Verificar
 * con Prevención» porque la skill no dice qué rige para un módulo iniciado antes.
 */
export const ART16_WINDOW_RULE_FROM = "2026-11-01"
export const ART16_ALERT_DAYS = 60
export const EPP_MIN_MINUTES = 60
export const EPP_REFRESH_MONTHS = 12

/** Los 7 temas del art. 16 (skill §7.10, ítem 2). */
export const ART16_TOPICS = [
  { id: "factores_riesgo", label: "Factores de riesgo del lugar de trabajo" },
  { id: "efectos_salud", label: "Efectos en la salud y enfermedades profesionales" },
  { id: "medidas_preventivas", label: "Medidas preventivas" },
  { id: "prestaciones_ley_16744", label: "Prestaciones de la Ley 16.744 y centro asistencial del organismo administrador" },
  { id: "plan_emergencia", label: "Plan de emergencia, catástrofe o desastre" },
  { id: "senaletica", label: "Señalética" },
  { id: "incendios_extintores", label: "Prevención de incendios y uso de extintores" },
] as const

/**
 * Cada módulo con objetivo, contenidos y evaluación es exigencia de la guía
 * técnica, cuyo texto detallado no está en la skill: la lista de arriba es la
 * del art. 16 y la correspondencia con los módulos de la guía se rotula así.
 */
export const ART16_TOPICS_NOTE = "Temas del art. 16 DS 44. Verificar contra los módulos de la Res. Ex. 1.117/2026."

export const COURSE_KINDS = ["curso_art16", "epp_art13", "especifica", "orientacion_cphs"] as const
export type CourseKind = (typeof COURSE_KINDS)[number]
export const COURSE_KIND_LABELS: Record<CourseKind, string> = {
  curso_art16: "Curso de prevención (art. 16)",
  epp_art13: "Capacitación de EPP (art. 13)",
  especifica: "Capacitación específica",
  orientacion_cphs: "Orientación del comité paritario",
}

export const COURSE_MODALITIES = ["presencial", "e_learning", "mixta"] as const
export type CourseModality = (typeof COURSE_MODALITIES)[number]
export const COURSE_MODALITY_LABELS: Record<CourseModality, string> = {
  presencial: "Presencial",
  e_learning: "E-learning",
  mixta: "Mixta",
}

export const COURSE_EXECUTOR_TYPES = ["empresa", "otec", "organismo_administrador"] as const
export type CourseExecutorType = (typeof COURSE_EXECUTOR_TYPES)[number]
export const COURSE_EXECUTOR_LABELS: Record<CourseExecutorType, string> = {
  empresa: "La propia empresa",
  otec: "OTEC acreditada",
  organismo_administrador: "Organismo administrador",
}

export const EVALUATION_RESULTS = ["aprobado", "reprobado", "no_aplica"] as const
export type EvaluationResult = (typeof EVALUATION_RESULTS)[number]
export const EVALUATION_RESULT_LABELS: Record<EvaluationResult, string> = {
  aprobado: "Aprobado",
  reprobado: "Reprobado",
  no_aplica: "No aplica",
}

export type CourseStatus =
  | "vigente"
  | "por_vencer"
  | "vencido"
  | "en_curso"
  | "no_completado_a_tiempo"
  | "sin_curso"

export const COURSE_STATUS_LABELS: Record<CourseStatus, string> = {
  vigente: "Vigente",
  por_vencer: "Por vencer",
  vencido: "Vencido",
  en_curso: "En curso",
  no_completado_a_tiempo: "No completado a tiempo",
  sin_curso: "Sin curso",
}

export const COURSE_STATUS_META: Record<CourseStatus, { label: string; variant: "success" | "warning" | "danger" | "info" | "neutral" }> = {
  vigente: { label: COURSE_STATUS_LABELS.vigente, variant: "success" },
  por_vencer: { label: COURSE_STATUS_LABELS.por_vencer, variant: "warning" },
  vencido: { label: COURSE_STATUS_LABELS.vencido, variant: "danger" },
  en_curso: { label: COURSE_STATUS_LABELS.en_curso, variant: "info" },
  no_completado_a_tiempo: { label: COURSE_STATUS_LABELS.no_completado_a_tiempo, variant: "danger" },
  sin_curso: { label: COURSE_STATUS_LABELS.sin_curso, variant: "neutral" },
}

/** Estados que dejan a la persona sin curso efectivo: entran en la tabla de pendientes. */
export const COURSE_GAP_STATUSES: readonly CourseStatus[] = ["sin_curso", "vencido", "no_completado_a_tiempo"]

/** Una participación de la persona en una sesión (ya sin sesiones anuladas). */
export interface CourseModuleInput {
  /** `YYYY-MM-DD`. */
  startsOn: string
  endsOn?: string | null
  minutes: number
  attended: boolean
  isPriorRecord?: boolean
  /** Si la evaluación formativa se reprobó el módulo no suma. */
  evaluationResult?: string | null
}

export interface Art16Evaluation {
  status: CourseStatus
  /** Minutos que suman en el ciclo evaluado. */
  totalMinutes: number
  /** Inicio del ciclo evaluado. */
  startedOn: string | null
  /** Fecha del módulo que cerró las 8 h (o la del curso previo). */
  completedOn: string | null
  /** Hasta cuándo vale (2 años desde el último módulo). */
  expiresOn: string | null
  /** Último día para completar los módulos del ciclo en curso. */
  windowEndsOn: string | null
  /** Días hasta el vencimiento (negativo si ya venció). */
  daysToExpire: number | null
  /** Minutos que faltan para las 8 h en el ciclo en curso. */
  missingMinutes: number
  isPriorRecord: boolean
  /** El ciclo empezó antes del 01-11-2026: la ventana de 3 meses no se aplicó. Mostrar «Verificar con Prevención». */
  verifyWindow?: boolean
}

export const VERIFY_WITH_PREVENTION_LABEL = "Verificar con Prevención"

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/

function parseDate(value: string): Date {
  const match = DATE_RE.exec(value)
  if (!match) throw new Error(`Fecha inválida: ${value}`)
  return new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])))
}

function formatIso(date: Date): string {
  return date.toISOString().slice(0, 10)
}

/** Suma meses a un `YYYY-MM-DD`; el día se acota al último del mes de llegada. */
export function addMonthsIso(value: string, months: number): string {
  const base = parseDate(value)
  const target = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth() + months, 1))
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate()
  target.setUTCDate(Math.min(base.getUTCDate(), lastDay))
  return formatIso(target)
}

export function daysBetweenIso(from: string, to: string): number {
  return Math.round((parseDate(to).getTime() - parseDate(from).getTime()) / 86_400_000)
}

function moduleDate(entry: CourseModuleInput): string {
  return entry.endsOn && entry.endsOn >= entry.startsOn ? entry.endsOn : entry.startsOn
}

function countsTowardCourse(entry: CourseModuleInput): boolean {
  return entry.attended && entry.minutes > 0 && entry.evaluationResult !== "reprobado"
}

interface Cycle {
  startedOn: string
  /** `null`: ciclo anterior a la vigencia de la regla de 3 meses; no hay plazo que vencer. */
  windowEndsOn: string | null
  lastOn: string
  completedOn: string | null
  minutes: number
}

function expiryStatus(expiresOn: string, today: string): { status: CourseStatus; daysToExpire: number } {
  const daysToExpire = daysBetweenIso(today, expiresOn)
  if (daysToExpire < 0) return { status: "vencido", daysToExpire }
  if (daysToExpire <= ART16_ALERT_DAYS) return { status: "por_vencer", daysToExpire }
  return { status: "vigente", daysToExpire }
}

/**
 * Estado del curso del art. 16 de una persona.
 *
 * Los módulos se agrupan en ciclos: un ciclo abre con el primer módulo y admite
 * los siguientes hasta 3 meses después; uno posterior abre otro ciclo. Un ciclo
 * con 480 minutos o más está completo y vale 2 años desde su último módulo; un
 * curso previo acreditado (`isPriorRecord`) es un ciclo completo por sí solo,
 * fechado en su realización. Gana el ciclo completo más reciente; sin ninguno,
 * el último ciclo dice «En curso» dentro de la ventana y «No completado a
 * tiempo» fuera de ella.
 */
export function evaluateArt16Course(modules: readonly CourseModuleInput[], today: string): Art16Evaluation {
  const usable = modules.filter(countsTowardCourse)
  const empty: Art16Evaluation = {
    status: "sin_curso",
    totalMinutes: 0,
    startedOn: null,
    completedOn: null,
    expiresOn: null,
    windowEndsOn: null,
    daysToExpire: null,
    missingMinutes: ART16_MIN_MINUTES,
    isPriorRecord: false,
  }
  if (usable.length === 0) return empty

  // Un curso previo sólo equivale al curso completo si es del 01-02-2025 en adelante y dura 8 h o más;
  // si no, cuenta como un módulo más (sus minutos suman a un ciclo).
  const qualifiesAsPrior = (entry: CourseModuleInput) =>
    Boolean(entry.isPriorRecord) && entry.startsOn >= ART16_PRIOR_RECORD_FROM && entry.minutes >= ART16_MIN_MINUTES
  const prior = usable.filter(qualifiesAsPrior)
  const regular = usable.filter((entry) => !qualifiesAsPrior(entry)).sort((a, b) => a.startsOn.localeCompare(b.startsOn))

  const cycles: Cycle[] = []
  for (const entry of regular) {
    const date = moduleDate(entry)
    let cycle = cycles[cycles.length - 1]
    // La ventana de 3 meses no se aplica entre módulos iniciados antes de la vigencia de la regla.
    const closesCycle = cycle
      && entry.startsOn > addMonthsIso(cycle.startedOn, ART16_WINDOW_MONTHS)
      && !(entry.startsOn < ART16_WINDOW_RULE_FROM && cycle.startedOn < ART16_WINDOW_RULE_FROM)
    if (!cycle || closesCycle) {
      const windowEndsOn = entry.startsOn < ART16_WINDOW_RULE_FROM ? null : addMonthsIso(entry.startsOn, ART16_WINDOW_MONTHS)
      cycle = { startedOn: entry.startsOn, windowEndsOn, lastOn: date, completedOn: null, minutes: 0 }
      cycles.push(cycle)
    }
    cycle.minutes += entry.minutes
    if (date > cycle.lastOn) cycle.lastOn = date
    if (!cycle.completedOn && cycle.minutes >= ART16_MIN_MINUTES) cycle.completedOn = date
  }

  // Candidatos completos: ciclos con las 8 h y cursos previos. Vale desde el
  // último módulo del ciclo o desde la fecha del curso previo.
  const completed: Array<{ startedOn: string; validFrom: string; completedOn: string; minutes: number; isPriorRecord: boolean; verifyWindow: boolean }> = [
    ...cycles.filter((cycle) => cycle.completedOn).map((cycle) => ({
      startedOn: cycle.startedOn,
      validFrom: cycle.lastOn,
      completedOn: cycle.completedOn as string,
      minutes: cycle.minutes,
      isPriorRecord: false,
      verifyWindow: cycle.windowEndsOn === null,
    })),
    ...prior.map((entry) => ({
      startedOn: entry.startsOn,
      validFrom: moduleDate(entry),
      completedOn: moduleDate(entry),
      minutes: entry.minutes,
      isPriorRecord: true,
      verifyWindow: false,
    })),
  ].sort((a, b) => a.validFrom.localeCompare(b.validFrom))

  const best = completed[completed.length - 1]
  if (best) {
    const expiresOn = addMonthsIso(best.validFrom, ART16_VALIDITY_YEARS * 12)
    const { status, daysToExpire } = expiryStatus(expiresOn, today)
    return {
      status,
      totalMinutes: best.minutes,
      startedOn: best.startedOn,
      completedOn: best.completedOn,
      expiresOn,
      windowEndsOn: null,
      daysToExpire,
      missingMinutes: 0,
      isPriorRecord: best.isPriorRecord,
      verifyWindow: best.verifyWindow,
    }
  }

  const last = cycles[cycles.length - 1] as Cycle
  const open = last.windowEndsOn === null || today <= last.windowEndsOn
  return {
    status: open ? "en_curso" : "no_completado_a_tiempo",
    totalMinutes: last.minutes,
    startedOn: last.startedOn,
    completedOn: null,
    expiresOn: null,
    windowEndsOn: last.windowEndsOn,
    daysToExpire: null,
    missingMinutes: Math.max(0, ART16_MIN_MINUTES - last.minutes),
    isPriorRecord: false,
    verifyWindow: last.windowEndsOn === null,
  }
}

export type EppTrainingStatus = "vigente" | "refuerzo_pendiente" | "sin_capacitacion"

export const EPP_TRAINING_LABELS: Record<EppTrainingStatus, string> = {
  vigente: "Al día",
  refuerzo_pendiente: "Refuerzo anual pendiente",
  sin_capacitacion: "Sin capacitación de EPP",
}

/** Última capacitación de EPP (≥ 1 h) y si ya toca el refuerzo anual. */
export function evaluateEppTraining(
  sessions: readonly { startsOn: string; minutes: number; attended: boolean; evaluationResult?: string | null }[],
  today: string,
): { status: EppTrainingStatus; lastOn: string | null; refreshDueOn: string | null } {
  const valid = sessions
    .filter((entry) => entry.attended && entry.minutes >= EPP_MIN_MINUTES && entry.evaluationResult !== "reprobado")
    .sort((a, b) => a.startsOn.localeCompare(b.startsOn))
  const last = valid[valid.length - 1]
  if (!last) return { status: "sin_capacitacion", lastOn: null, refreshDueOn: null }
  const refreshDueOn = addMonthsIso(last.startsOn, EPP_REFRESH_MONTHS)
  return { status: today > refreshDueOn ? "refuerzo_pendiente" : "vigente", lastOn: last.startsOn, refreshDueOn }
}

/** «8 h 30 min» a partir de minutos. */
export function formatMinutes(minutes: number): string {
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  if (hours === 0) return `${rest} min`
  return rest === 0 ? `${hours} h` : `${hours} h ${rest} min`
}
