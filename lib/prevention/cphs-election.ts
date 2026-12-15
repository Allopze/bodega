/**
 * Reglas puras de la elección del CPHS, su registro ante la Dirección del
 * Trabajo y el curso de orientación de sus integrantes. Sin base de datos.
 *
 * Plazos [LEY] respaldados por la skill de prevención (§7.16 y calendario):
 * - acta de constitución registrada en la web de la DT dentro de 15 días
 *   hábiles desde la elección (art. 36 DS 44);
 * - curso de orientación en el primer semestre del mandato (art. 32 DS 44).
 */
import { addBusinessDays, businessDaysBetween } from "@/lib/prevention/miper/business-days"
import { addDaysToPlainDate } from "@/lib/utils"
import { isCivilDate } from "@/lib/validation/dates"

export const DT_REGISTRATION_BUSINESS_DAYS = 15
export const DT_REGISTRATION_LEGAL_BASIS = "Plazo legal: 15 días hábiles desde la elección (art. 36 DS 44)."

/** Meses del primer semestre del mandato para el curso de orientación. */
export const ORIENTATION_COURSE_MONTHS = 6
export const ORIENTATION_COURSE_LEGAL_BASIS = "Plazo legal: durante el primer semestre del mandato (art. 32 DS 44)."
export const ORIENTATION_COURSE_WARNING_DAYS = 30

function assertPlainDate(value: string): void {
  if (!isCivilDate(value)) throw new Error(`Fecha inválida: ${value}`)
}

function addDays(plainDate: string, days: number): string {
  const date = new Date(`${plainDate}T00:00:00.000Z`)
  date.setUTCDate(date.getUTCDate() + days)
  return date.toISOString().slice(0, 10)
}

/** Suma meses calendario a una fecha plana; si el día no existe, queda en el último del mes. */
export function addMonthsToPlainDate(plainDate: string, months: number): string {
  assertPlainDate(plainDate)
  const [year, month, day] = plainDate.split("-").map(Number) as [number, number, number]
  const totalMonths = year * 12 + (month - 1) + months
  const targetYear = Math.floor(totalMonths / 12)
  const targetMonth = totalMonths % 12
  const lastDay = new Date(Date.UTC(targetYear, targetMonth + 1, 0)).getUTCDate()
  const targetDay = Math.min(day, lastDay)
  return `${targetYear}-${String(targetMonth + 1).padStart(2, "0")}-${String(targetDay).padStart(2, "0")}`
}

/** Fecha límite del mandato de un comité constituido en `constitutedOn`: 2 años calendario. */
export function maxMandateEndsOn(constitutedOn: string): string {
  return addMonthsToPlainDate(constitutedOn, 24)
}

/** Vencimiento del registro del acta en la DT: 15 días hábiles después de la elección (feriados de Chile). */
export function dtRegistrationDueOn(heldOn: string): string {
  assertPlainDate(heldOn)
  return addBusinessDays(heldOn, DT_REGISTRATION_BUSINESS_DAYS)
}

export type DtRegistrationStatus = "pendiente" | "vencido" | "en_plazo" | "fuera_de_plazo" | "sin_plazo"

export interface DtRegistrationAssessment {
  status: DtRegistrationStatus
  label: string
  /** Días hábiles que quedan (≥ 0) o que lleva vencido (< 0); `null` si ya se registró o si el plazo guardado no es una fecha válida. */
  businessDaysLeft: number | null
  tone: "info" | "warning" | "danger" | "success"
}

const DT_PLAZO_ILEGIBLE: DtRegistrationAssessment = {
  status: "sin_plazo",
  label: "Plazo sin fecha válida",
  businessDaysLeft: null,
  tone: "warning",
}

/**
 * Estado del registro del acta ante la DT. Vence el día `dueOn` incluido: ese
 * día todavía está en plazo.
 *
 * Si `dueOn` o `today` no son fechas civiles reales (dato sintético de dev,
 * importación torcida) no se puede afirmar nada del plazo: devuelve
 * `sin_plazo`, sin días contables, en vez de dejar que el cálculo de días
 * hábiles tumbe la pantalla o el recordatorio. Antes una fecha `"demo-1"`
 * colgaba el servidor entero.
 */
export function assessDtRegistration(args: {
  dueOn: string
  registeredOn: string | null
  today: string
}): DtRegistrationAssessment {
  if (!isCivilDate(args.dueOn) || !isCivilDate(args.today)) return DT_PLAZO_ILEGIBLE
  try {
    return assessValidDtRegistration(args)
  } catch {
    // Fechas reales pero tan lejanas que el conteo de días hábiles pasa su tope.
    return DT_PLAZO_ILEGIBLE
  }
}

function assessValidDtRegistration(args: {
  dueOn: string
  registeredOn: string | null
  today: string
}): DtRegistrationAssessment {
  if (args.registeredOn) {
    const late = args.registeredOn > args.dueOn
    return {
      status: late ? "fuera_de_plazo" : "en_plazo",
      label: late ? "Registrado fuera de plazo" : "Registrado en plazo",
      businessDaysLeft: null,
      tone: late ? "warning" : "success",
    }
  }
  if (args.today > args.dueOn) {
    return {
      status: "vencido",
      label: "Plazo vencido",
      businessDaysLeft: -businessDaysBetween(addDaysToPlainDate(args.dueOn, 1), args.today),
      tone: "danger",
    }
  }
  return {
    status: "pendiente",
    label: "Pendiente de registrar",
    businessDaysLeft: args.today >= args.dueOn ? 0 : businessDaysBetween(addDaysToPlainDate(args.today, 1), args.dueOn),
    tone: "info",
  }
}

export type ElectionResultSeat = "titular" | "suplente"

export interface ElectionResultRow {
  workerId: string
  name: string
  votes: number
  seat: ElectionResultSeat
}

/** Valida votos y asientos de una elección; devuelve el primer problema o `null`. */
export function validateElectionResults(args: {
  eligibleVoters: number
  votesCast: number
  results: ElectionResultRow[]
}): string | null {
  if (!Number.isInteger(args.eligibleVoters) || args.eligibleVoters < 1) return "Indica cuántas personas estaban habilitadas para votar."
  if (!Number.isInteger(args.votesCast) || args.votesCast < 0) return "Indica cuántos votos se emitieron."
  if (args.votesCast > args.eligibleVoters) return "Los votos emitidos no pueden superar a las personas habilitadas."
  if (args.results.length === 0) return "Registra al menos una persona electa."
  const seen = new Set<string>()
  let total = 0
  for (const row of args.results) {
    if (seen.has(row.workerId)) return "Una persona no puede figurar dos veces en los resultados."
    seen.add(row.workerId)
    if (!Number.isInteger(row.votes) || row.votes < 0) return "Los votos de cada persona deben ser un número entero, cero o mayor."
    total += row.votes
  }
  // Cada persona vota por una; la suma de votos por candidatos no puede exceder lo emitido.
  if (total > args.votesCast) return "La suma de votos por persona supera los votos emitidos."
  return null
}

/** Inicio del mandato para contar el primer semestre: «electo el» y, si falta, la constitución del comité. */
export function orientationCourseStart(args: { electedOn: string | null; constitutedOn: string }): string {
  return args.electedOn ?? args.constitutedOn
}

export function orientationCourseDueOn(startOn: string): string {
  return addMonthsToPlainDate(startOn, ORIENTATION_COURSE_MONTHS)
}

export type OrientationCourseStatus = "pendiente" | "vence" | "cumplido" | "atrasado"

export interface OrientationCourseAssessment {
  status: OrientationCourseStatus
  label: string
  dueOn: string
  /** El curso se hizo, pero después del primer semestre. */
  late: boolean
  tone: "info" | "warning" | "danger" | "success"
}

/**
 * El curso se cumple sólo con fecha Y archivo. Sin archivo, la fecha sola deja
 * el requisito pendiente: no se marca cumplido a mano.
 */
export function assessOrientationCourse(args: {
  startOn: string
  courseOn: string | null
  hasEvidence: boolean
  today: string
}): OrientationCourseAssessment {
  const dueOn = orientationCourseDueOn(args.startOn)
  if (args.courseOn && args.hasEvidence) {
    const late = args.courseOn > dueOn
    return { status: "cumplido", label: late ? "Cumplido fuera de plazo" : "Cumplido", dueOn, late, tone: late ? "warning" : "success" }
  }
  if (args.today > dueOn) return { status: "atrasado", label: "Atrasado", dueOn, late: false, tone: "danger" }
  if (args.today >= addDays(dueOn, -ORIENTATION_COURSE_WARNING_DAYS)) {
    return { status: "vence", label: "Vence el", dueOn, late: false, tone: "warning" }
  }
  return { status: "pendiente", label: "Pendiente", dueOn, late: false, tone: "info" }
}
