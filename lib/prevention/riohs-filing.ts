/**
 * Tramitación del Reglamento Interno (GOB-02): reglas puras de fechas y
 * validación de lo que se registra en cada paso.
 *
 * Qué dice la norma (skill de Prevención, art. 56-57 DS 44, FUF 49-51):
 * - el reglamento se remite al Comité Paritario o Delegado de SST, a los
 *   sindicatos y a las personas trabajadoras **30 días antes** de que rija;
 * - quienes reciben tienen **10 días corridos** para hacer observaciones
 *   fundadas, y las aceptadas se incorporan;
 * - se ingresa en la web de la Dirección del Trabajo (el ingreso en la DT vale
 *   como ingreso en la SEREMI de Salud);
 * - se revisa una vez al año.
 *
 * Las fechas son texto `YYYY-MM-DD` (día civil, sin zona): se operan en UTC
 * sobre esa misma fecha, nunca sobre el reloj. «Hoy» lo entrega quien llama
 * (`todayInChile()`).
 */
import { z } from "zod"

export const RIOHS_OBSERVATIONS_DAYS = 10
export const RIOHS_REMISSION_LEAD_DAYS = 30
export const RIOHS_REVIEW_ALERT_DAYS = 30

export const RIOHS_CONSULTATION_RECIPIENTS = ["cphs_delegado", "sindicatos", "personas_trabajadoras"] as const
export type RiohsConsultationRecipient = (typeof RIOHS_CONSULTATION_RECIPIENTS)[number]
export const RIOHS_CONSULTATION_RECIPIENT_LABELS: Record<RiohsConsultationRecipient, string> = {
  cphs_delegado: "Comité Paritario o Delegado de SST",
  sindicatos: "Sindicatos",
  personas_trabajadoras: "Personas trabajadoras",
}

export const RIOHS_CONSULTATION_MEDIUMS = ["correo_electronico", "entrega_personal", "correo_certificado", "plataforma", "otro"] as const
export type RiohsConsultationMedium = (typeof RIOHS_CONSULTATION_MEDIUMS)[number]
export const RIOHS_CONSULTATION_MEDIUM_LABELS: Record<RiohsConsultationMedium, string> = {
  correo_electronico: "Correo electrónico",
  entrega_personal: "Entrega en persona",
  correo_certificado: "Carta certificada",
  plataforma: "Plataforma",
  otro: "Otro medio",
}

/** Medios con los que se deja constancia de la entrega a una persona (coinciden con el CHECK de la base). */
export const RIOHS_EXEMPTION_MEDIUMS = ["entrega_personal", "correo_certificado", "correo_electronico", "otro"] as const
export type RiohsExemptionMedium = (typeof RIOHS_EXEMPTION_MEDIUMS)[number]
export const RIOHS_EXEMPTION_MEDIUM_LABELS: Record<RiohsExemptionMedium, string> = {
  entrega_personal: "Entrega en persona",
  correo_certificado: "Carta certificada",
  correo_electronico: "Correo electrónico",
  otro: "Otro medio",
}

export const RIOHS_OBSERVATION_RESOLUTIONS = ["sin_observaciones", "incorporadas", "rechazadas"] as const
export type RiohsObservationResolution = (typeof RIOHS_OBSERVATION_RESOLUTIONS)[number]
export const RIOHS_OBSERVATION_RESOLUTION_LABELS: Record<RiohsObservationResolution, string> = {
  sin_observaciones: "Sin observaciones",
  incorporadas: "Observaciones incorporadas",
  rechazadas: "Observaciones rechazadas con fundamento",
}

export const RIOHS_THIRTY_DAYS_WARNING = "Rige antes de los 30 días de remisión (art. 57 DS 44)"
export const RIOHS_DT_SEREMI_NOTE =
  "El ingreso en la Dirección del Trabajo vale también como ingreso en la SEREMI de Salud."

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/

function parts(iso: string): [number, number, number] | null {
  const match = ISO_DATE.exec(iso)
  if (!match) return null
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const probe = new Date(Date.UTC(year, month - 1, day))
  if (probe.getUTCFullYear() !== year || probe.getUTCMonth() !== month - 1 || probe.getUTCDate() !== day) return null
  return [year, month, day]
}

export function isIsoDate(value: unknown): value is string {
  return typeof value === "string" && parts(value) !== null
}

function format(date: Date): string {
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}-${String(date.getUTCDate()).padStart(2, "0")}`
}

/** Suma días corridos a un día civil. */
export function addCalendarDays(iso: string, days: number): string {
  const p = parts(iso)
  if (!p) throw new Error(`Fecha inválida: ${iso}`)
  return format(new Date(Date.UTC(p[0], p[1] - 1, p[2] + days)))
}

/** Suma años civiles; el 29 de febrero cae el 28 en un año no bisiesto. */
export function addCalendarYears(iso: string, years: number): string {
  const p = parts(iso)
  if (!p) throw new Error(`Fecha inválida: ${iso}`)
  const [year, month, day] = p
  const target = year + years
  const lastDay = new Date(Date.UTC(target, month, 0)).getUTCDate()
  return format(new Date(Date.UTC(target, month - 1, Math.min(day, lastDay))))
}

/** Días corridos de `from` a `to` (negativo si `to` es anterior). */
export function daysBetween(from: string, to: string): number {
  const a = parts(from)
  const b = parts(to)
  if (!a || !b) throw new Error("Fecha inválida")
  return Math.round((Date.UTC(b[0], b[1] - 1, b[2]) - Date.UTC(a[0], a[1] - 1, a[2])) / 86_400_000)
}

/** Fechas que salen de la remisión: «Observaciones hasta» (+10) y «Puede regir desde» (+30). */
export function consultationDates(sentOn: string): { observationsDueOn: string; earliestEffectiveFrom: string } {
  return {
    observationsDueOn: addCalendarDays(sentOn, RIOHS_OBSERVATIONS_DAYS),
    earliestEffectiveFrom: addCalendarDays(sentOn, RIOHS_REMISSION_LEAD_DAYS),
  }
}

/** Próxima revisión sugerida: un año después de que rige. */
export function suggestedNextReviewOn(effectiveFrom: string): string {
  return addCalendarYears(effectiveFrom, 1)
}

/** ¿Rige antes de los 30 días de la remisión? Se acepta, pero se advierte. */
export function effectiveBeforeThirtyDays(sentOn: string | null | undefined, effectiveFrom: string | null | undefined): boolean {
  if (!sentOn || !effectiveFrom || !isIsoDate(sentOn) || !isIsoDate(effectiveFrom)) return false
  return effectiveFrom < consultationDates(sentOn).earliestEffectiveFrom
}

export type RiohsReviewAlert = {
  status: "al_dia" | "por_vencer" | "vencida"
  /** Días que faltan (negativo si ya pasó). */
  daysLeft: number
}

/** Alerta de la revisión anual: «por vencer» dentro de los 30 días previos, «vencida» después. */
export function riohsReviewAlert(nextReviewDueOn: string | null | undefined, today: string): RiohsReviewAlert | null {
  if (!nextReviewDueOn || !isIsoDate(nextReviewDueOn)) return null
  const daysLeft = daysBetween(today, nextReviewDueOn)
  if (daysLeft < 0) return { status: "vencida", daysLeft }
  if (daysLeft <= RIOHS_REVIEW_ALERT_DAYS) return { status: "por_vencer", daysLeft }
  return { status: "al_dia", daysLeft }
}

export type RiohsFilingLike = {
  consultationSentOn: string | null
  consultationRecipients?: unknown
  observationsDueOn: string | null
  observationsResolution: string | null
  dtFiledOn: string | null
  nextReviewDueOn: string | null
}

export type RiohsStepKey = "remision" | "observaciones" | "ingreso_dt" | "revision"
export type RiohsStepStatus = "pendiente" | "completo" | "alerta"

export const RIOHS_STEP_LABELS: Record<RiohsStepKey, string> = {
  remision: "Remisión para observaciones",
  observaciones: "Observaciones",
  ingreso_dt: "Ingreso a la Dirección del Trabajo",
  revision: "Próxima revisión anual",
}

/** Estado de cada paso de la tramitación. La revisión anual está «completa» cuando hay fecha y no está vencida. */
export function riohsFilingSteps(filing: RiohsFilingLike | null, today: string): Array<{ key: RiohsStepKey; label: string; status: RiohsStepStatus }> {
  const sent = Boolean(filing?.consultationSentOn)
  const observationsDone = Boolean(filing?.observationsResolution)
  const observationsLate = sent && !observationsDone && Boolean(filing?.observationsDueOn) && today > filing!.observationsDueOn!
  const review = riohsReviewAlert(filing?.nextReviewDueOn, today)
  const statuses: Record<RiohsStepKey, RiohsStepStatus> = {
    remision: sent ? "completo" : "pendiente",
    observaciones: observationsDone ? "completo" : observationsLate ? "alerta" : "pendiente",
    ingreso_dt: filing?.dtFiledOn ? "completo" : "pendiente",
    revision: !review ? "pendiente" : review.status === "al_dia" ? "completo" : "alerta",
  }
  return (Object.keys(RIOHS_STEP_LABELS) as RiohsStepKey[]).map((key) => ({ key, label: RIOHS_STEP_LABELS[key], status: statuses[key] }))
}

/* ── Validación de lo que se registra ────────────────────────────────────── */

const isoDate = (message: string) => z.string().trim().refine(isIsoDate, message)
const optionalIsoDate = (message: string) => z.preprocess(
  (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
  isoDate(message).optional(),
)

export const riohsConsultationSchema = z.object({
  consultationSentOn: isoDate("Indica la fecha en que se remitió el reglamento."),
  recipients: z.array(z.enum(RIOHS_CONSULTATION_RECIPIENTS)).min(1, "Marca a quién se remitió."),
  medium: z.enum(RIOHS_CONSULTATION_MEDIUMS, { message: "Indica el medio de la remisión." }),
  effectiveFrom: optionalIsoDate("La fecha desde la que rige no es válida."),
}).superRefine((value, ctx) => {
  if (value.effectiveFrom && isIsoDate(value.consultationSentOn) && value.effectiveFrom < value.consultationSentOn) {
    ctx.addIssue({ code: "custom", path: ["effectiveFrom"], message: "La fecha desde la que rige no puede ser anterior a la remisión." })
  }
})
export type RiohsConsultationInput = z.infer<typeof riohsConsultationSchema>

export const riohsObservationsSchema = z.object({
  resolution: z.enum(RIOHS_OBSERVATION_RESOLUTIONS, { message: "Indica qué pasó con las observaciones." }),
  summary: z.string().trim().max(2000, "El resumen es demasiado largo.").optional(),
}).superRefine((value, ctx) => {
  if (value.resolution !== "sin_observaciones" && (value.summary ?? "").length < 10) {
    ctx.addIssue({ code: "custom", path: ["summary"], message: "Resume las observaciones y cómo se resolvieron (al menos 10 caracteres)." })
  }
})
export type RiohsObservationsInput = z.infer<typeof riohsObservationsSchema>

export const riohsDtFilingSchema = z.object({
  dtFiledOn: isoDate("Indica la fecha de ingreso en la Dirección del Trabajo."),
  dtFilingReference: z.string().trim().min(3, "Anota el folio o número de ingreso de la Dirección del Trabajo.").max(120),
  evidencePath: z.string().trim().optional(),
})
export type RiohsDtFilingInput = z.infer<typeof riohsDtFilingSchema>

export const riohsReviewSchema = z.object({
  nextReviewDueOn: isoDate("Indica la fecha de la próxima revisión."),
})
export type RiohsReviewInput = z.infer<typeof riohsReviewSchema>

/** Constancia de entrega a una persona: el medio y el archivo van juntos. */
export const riohsExemptionConstancySchema = z.object({
  medium: z.enum(RIOHS_EXEMPTION_MEDIUMS, { message: "Indica cómo se entregó el reglamento." }),
  evidencePath: z.string().trim().min(1, "Adjunta la constancia de entrega (acta o planilla firmada)."),
})
