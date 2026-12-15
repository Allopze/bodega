/**
 * Ley Karin (Ley 21.643): reglas puras de plazos, etapas y semestres de los
 * casos reservados. Sin acceso a la base ni a datos de personas.
 *
 * Respaldo normativo (skill de prevención, §6.2 y §7.17):
 * - investigación por escrito y en reserva, concluida en **30 días**
 *   (art. 211-C CT; art. 17 DS 21/2024);
 * - derivación a la Inspección del Trabajo en **3 días** si no se investiga
 *   internamente (art. 211-C CT; art. 17 DS 21/2024). La skill no dice si son
 *   hábiles o corridos: se cuentan corridos y se rotula «Verificar»;
 * - remisión del informe a la Dirección del Trabajo;
 * - información **semestral** de los canales de denuncia (art. 211-A CT).
 *
 * Todas las fechas son días civiles de Chile (`YYYY-MM-DD`).
 */
import { addDaysToPlainDate, chileDayStartInstant, todayInChile } from "@/lib/utils"

/** Plazo de la investigación, desde la recepción de la denuncia (art. 211-C CT). */
export const KARIN_INVESTIGATION_DAYS = 30
/** Plazo para derivar a la Inspección del Trabajo si no se investiga internamente (art. 211-C CT). */
export const KARIN_DERIVATION_DAYS = 3
/** La skill no distingue hábiles de corridos: se cuenta corrido y se avisa. */
export const KARIN_DERIVATION_VERIFY_NOTE = "Verificar si son hábiles o corridos"

export const KARIN_CATEGORIES = ["ley_karin", "denuncia_reservada", "investigacion_interna"] as const
export type KarinCaseCategory = (typeof KARIN_CATEGORIES)[number]
export const CASE_CATEGORY_LABELS: Record<KarinCaseCategory, string> = {
  ley_karin: "Ley Karin",
  denuncia_reservada: "Denuncia reservada",
  investigacion_interna: "Investigación interna",
}

/** Tipos de denuncia que ofrece el formulario. Van dentro del contenido cifrado, nunca en claro. */
export const KARIN_REPORT_KINDS = ["acoso_laboral", "acoso_sexual", "violencia_trabajo"] as const
export type KarinReportKind = (typeof KARIN_REPORT_KINDS)[number]
export const KARIN_REPORT_KIND_LABELS: Record<KarinReportKind, string> = {
  acoso_laboral: "Acoso laboral",
  acoso_sexual: "Acoso sexual",
  violencia_trabajo: "Violencia en el trabajo",
}

export const KARIN_CHANNELS = ["presencial", "correo", "formulario", "telefono", "otro"] as const
export type KarinChannel = (typeof KARIN_CHANNELS)[number]
export const KARIN_CHANNEL_LABELS: Record<KarinChannel, string> = {
  presencial: "Presencial",
  correo: "Correo electrónico",
  formulario: "Formulario de la plataforma",
  telefono: "Teléfono",
  otro: "Otro medio",
}
/** Canales que puede elegir quien registra una denuncia recibida fuera de la plataforma. */
export const KARIN_MANUAL_CHANNELS = ["presencial", "correo", "telefono", "otro"] as const

export const KARIN_STAGES = ["recibida", "derivada_it", "investigacion_interna", "informe_dt", "cerrada"] as const
export type KarinStage = (typeof KARIN_STAGES)[number]
export const KARIN_STAGE_LABELS: Record<KarinStage, string> = {
  recibida: "Recibida",
  derivada_it: "Derivada a la Inspección del Trabajo",
  investigacion_interna: "En investigación interna",
  informe_dt: "Informe enviado a la DT",
  cerrada: "Cerrada",
}

/** Pasos que registra quien investiga, con el rótulo del botón. */
export const KARIN_STEPS = ["derivacion_it", "inicio_investigacion", "medidas_resguardo", "informe_dt", "cierre"] as const
export type KarinStep = (typeof KARIN_STEPS)[number]
export const KARIN_STEP_LABELS: Record<KarinStep, string> = {
  derivacion_it: "Registrar derivación a la IT",
  inicio_investigacion: "Registrar inicio de la investigación interna",
  medidas_resguardo: "Registrar medidas de resguardo",
  informe_dt: "Registrar envío del informe a la DT",
  cierre: "Cerrar caso",
}

type StageFacts = {
  status: string
  derivedToDtAt: string | null
  reportSentToDtAt: string | null
  closedAt: string | null
}

/** Etapa actual del caso, a partir de lo registrado. */
export function karinCaseStage(facts: StageFacts): KarinStage {
  if (facts.closedAt || facts.status === "cerrado" || facts.status === "archivado") return "cerrada"
  if (facts.reportSentToDtAt) return "informe_dt"
  if (facts.status === "en_investigacion") return "investigacion_interna"
  if (facts.derivedToDtAt) return "derivada_it"
  return "recibida"
}

/** Qué falta hacer, con verbo en infinitivo (TB3). `null` si el caso está cerrado. */
export function karinNextAction(stage: KarinStage): string | null {
  switch (stage) {
    case "recibida": return "Derivar a la IT o iniciar la investigación"
    case "investigacion_interna": return "Enviar el informe a la DT"
    case "derivada_it":
    case "informe_dt": return "Cerrar el caso"
    case "cerrada": return null
  }
}

/** Día civil de Chile de un instante (o de una fecha plana, que se devuelve igual). */
export function plainDay(value: string): string {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : todayInChile(new Date(value))
}

/** Días corridos de `from` a `to` (ambas `YYYY-MM-DD`). Negativo si `to` es anterior. */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000)
}

export type KarinDeadlines = {
  /** Día en que vence la derivación a la IT (si no se investiga internamente). */
  derivationDueOn: string
  /** Día en que vence la investigación (30 días desde la recepción). */
  investigationDueOn: string
}

/** Plazos desde la recepción. `receivedOn` es el día civil de Chile (o un instante). */
export function karinDeadlines(receivedOn: string): KarinDeadlines {
  const day = plainDay(receivedOn)
  return {
    derivationDueOn: addDaysToPlainDate(day, KARIN_DERIVATION_DAYS),
    investigationDueOn: addDaysToPlainDate(day, KARIN_INVESTIGATION_DAYS),
  }
}

/** Los plazos como instantes (00:00 de Chile del día de vencimiento), listos para guardar en `timestamptz`. */
export function karinDeadlineInstants(receivedOn: string): { derivationDueAt: string; investigationDueAt: string } {
  const due = karinDeadlines(receivedOn)
  return {
    derivationDueAt: chileDayStartInstant(due.derivationDueOn),
    investigationDueAt: chileDayStartInstant(due.investigationDueOn),
  }
}

export type KarinCountdown = {
  /** Días que quedan (0 = vence hoy; negativo = vencido). */
  days: number
  overdue: boolean
  label: string
}

/** Cuenta regresiva hasta un vencimiento. `dueAt` es el instante guardado o una fecha plana. */
export function karinCountdown(dueAt: string, today: string = todayInChile()): KarinCountdown {
  const days = daysBetween(today, plainDay(dueAt))
  if (days < 0) {
    const late = Math.abs(days)
    return { days, overdue: true, label: `Vencido hace ${late} ${late === 1 ? "día" : "días"}` }
  }
  if (days === 0) return { days, overdue: false, label: "Vence hoy" }
  return { days, overdue: false, label: `Quedan ${days} ${days === 1 ? "día" : "días"}` }
}

/**
 * Cuenta regresiva que muestra la lista: sólo cuenta el reloj de los 30 días
 * mientras el caso Ley Karin se investiga o espera decisión. Derivado, con
 * informe enviado o cerrado, el reloj ya no corre.
 */
export function karinListCountdown(row: StageFacts & { category: string; investigationDueAt: string | null }, today: string = todayInChile()): KarinCountdown | null {
  if (row.category !== "ley_karin" || !row.investigationDueAt) return null
  const stage = karinCaseStage(row)
  if (stage !== "recibida" && stage !== "investigacion_interna") return null
  return karinCountdown(row.investigationDueAt, today)
}

/**
 * F102: ¿el caso todavía espera decidir entre derivar a la IT o investigar? Sólo entonces tiene sentido mostrar «Derivar a
 * la IT hasta»: un caso derivado, en investigación, con informe enviado a la DT o cerrado ya no tiene esa fecha pendiente.
 */
export function karinAwaitsDerivation(facts: StageFacts): boolean {
  return karinCaseStage(facts) === "recibida"
}

/** ¿Venció la derivación a la IT sin decidir? Sólo aplica mientras el caso sigue «recibida». */
export function karinDerivationOverdue(row: StageFacts & { derivationDueAt: string | null }, today: string = todayInChile()): boolean {
  if (!row.derivationDueAt || karinCaseStage(row) !== "recibida") return false
  return daysBetween(today, plainDay(row.derivationDueAt)) < 0
}

/** Los semestres de la difusión de canales (art. 211-A CT): S1 = enero–junio, S2 = julio–diciembre. */
export type KarinSemester = { period: string; year: number; half: 1 | 2; startsOn: string; endsOn: string; label: string }

export function karinSemesterOf(plainDate: string): KarinSemester {
  const day = plainDay(plainDate)
  const [yearText, monthText] = day.split("-")
  const year = Number(yearText)
  const half: 1 | 2 = Number(monthText) <= 6 ? 1 : 2
  return {
    period: `${year}-S${half}`,
    year,
    half,
    startsOn: half === 1 ? `${year}-01-01` : `${year}-07-01`,
    endsOn: half === 1 ? `${year}-06-30` : `${year}-12-31`,
    label: half === 1 ? `1.er semestre ${year} (enero a junio)` : `2.º semestre ${year} (julio a diciembre)`,
  }
}

export function currentKarinSemester(today: string = todayInChile()): KarinSemester {
  return karinSemesterOf(today)
}

/** El semestre inmediatamente anterior, para mostrar si quedó sin difundir. */
export function previousKarinSemester(semester: KarinSemester): KarinSemester {
  return karinSemesterOf(addDaysToPlainDate(semester.startsOn, -1))
}

export const KARIN_NOTICE_MEDIUMS = ["correo", "intranet", "diario_mural", "reunion", "otro"] as const
export type KarinNoticeMedium = (typeof KARIN_NOTICE_MEDIUMS)[number]
export const KARIN_NOTICE_MEDIUM_LABELS: Record<KarinNoticeMedium, string> = {
  correo: "Correo electrónico",
  intranet: "Intranet",
  diario_mural: "Diario mural",
  reunion: "Reunión o charla",
  otro: "Otro medio",
}

/** Aviso de la lista cuando nadie ha sido designado para recibir denuncias en la faena. */
export const KARIN_NO_RECIPIENTS_MESSAGE =
  "Aún no hay personas designadas para recibir denuncias en esta faena. Tu denuncia quedó registrada; avisa a Gerencia Legal y RRHH."
