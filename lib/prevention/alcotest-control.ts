/**
 * Control de alcohol (PRG-09): reglas puras de lo que se registra además del
 * resultado: forma de selección, consentimiento, valor medido y reglamento que
 * lo regula; y cómo se muestra a una persona sin exponerla.
 *
 * Respaldo normativo (skill de prevención, §7.1 punto 10 y §7.21): el control
 * debe estar **regulado en el reglamento interno**, ser una medida general e
 * **impersonal** (sorteo aleatorio), contar con **autorización o consentimiento**
 * de la persona y guardar **reserva de los resultados** (Ord. DT 3032/047; art.
 * 154 inc. final y 154 bis CT; Dictamen SUSESO 92064-2025). Qué sanción o
 * consecuencia corresponde ante un rechazo o un positivo lo define el
 * reglamento, y la skill no lo detalla: no se inventa.
 */
import { z } from "zod"
import { signatureCaptureSchema } from "./signatures"

export const ALCOTEST_SELECTION_METHODS = ["sorteo", "sospecha_fundada", "programado"] as const
export type AlcotestSelectionMethod = (typeof ALCOTEST_SELECTION_METHODS)[number]
export const ALCOTEST_SELECTION_LABELS: Record<AlcotestSelectionMethod, string> = {
  sorteo: "Sorteo",
  sospecha_fundada: "Sospecha fundada",
  programado: "Programado",
}

export const ALCOTEST_CONSENTS = ["otorgado", "rechazado"] as const
export type AlcotestConsent = (typeof ALCOTEST_CONSENTS)[number]
export const ALCOTEST_CONSENT_LABELS: Record<AlcotestConsent, string> = {
  otorgado: "Otorgado",
  rechazado: "Rechazado",
}

export const ALCOTEST_RESULT_UNITS = ["mg_l", "g_l"] as const
export type AlcotestResultUnit = (typeof ALCOTEST_RESULT_UNITS)[number]
export const ALCOTEST_RESULT_UNIT_LABELS: Record<AlcotestResultUnit, string> = {
  mg_l: "mg/L",
  g_l: "g/L",
}

/** Lo que se muestra en un control hecho antes de que se registraran estos campos. */
export const ALCOTEST_LEGACY_LABEL = "No registrado (control anterior)"

export const ALCOTEST_NO_RIOHS_MESSAGE =
  "Para registrar controles de alcohol debe estar publicado el Reglamento Interno (RIOHS) que los regula."

export const ALCOTEST_REFUSAL_NOTE = "Lo que corresponde ante un rechazo lo define el RIOHS."

/**
 * Pasos ante un resultado positivo. Cada uno dice de dónde sale: lo que la
 * skill no respalda va con «Verificar» (quién es la jefatura y qué medida
 * corresponde los define el RIOHS de la empresa).
 */
export const ALCOTEST_POSITIVE_STEPS = [
  "Retira a la persona de la tarea mientras se aclara el resultado. Verificar en el RIOHS si corresponde y por cuánto tiempo.",
  "Avisa sólo a la jefatura que define el RIOHS. Verificar quién es esa jefatura.",
  "Guarda el resultado en reserva: no lo comentes ni lo reenvíes (Ord. DT 3032/047; art. 154 bis CT).",
] as const

/** Un positivo no abre la denuncia de Ley Karin: es otra materia. */
export const ALCOTEST_POSITIVE_NOT_KARIN_NOTE =
  "Un resultado positivo no es una denuncia de acoso o violencia: no se registra como caso de Ley Karin."

/** Campos que se suman al control (la parte de PRG-09 que viaja desde el formulario). */
export const alcotestControlExtraSchema = z.object({
  selectionMethod: z.enum(ALCOTEST_SELECTION_METHODS, { error: "Indica cómo se eligió a la persona." }),
  consent: z.enum(ALCOTEST_CONSENTS, { error: "Indica si la persona dio su consentimiento." }),
  /** Firma de la persona controlada; obligatoria sólo cuando el consentimiento fue otorgado. */
  signature: signatureCaptureSchema.nullable().optional(),
  numericResult: z.number().min(0, "El valor medido no puede ser negativo.").max(99, "Revisa el valor medido.").nullable().optional(),
  resultUnit: z.enum(ALCOTEST_RESULT_UNITS).nullable().optional(),
})
export type AlcotestControlExtra = z.infer<typeof alcotestControlExtraSchema>

type ControlFacts = {
  result: "negativo" | "positivo"
  consent: AlcotestConsent
  numericResult?: number | null
  resultUnit?: AlcotestResultUnit | null
  signature?: { method: string } | null
}

/**
 * Reglas de coherencia del control. Devuelve el mensaje del primer problema o
 * `null` si el control es coherente.
 *
 * - Consentimiento otorgado: firma de la persona, en pantalla o en papel
 *   («No pudo firmar» no basta: sin firma no hay consentimiento registrado).
 * - Consentimiento rechazado: no hay medición ni firma, y el resultado no puede
 *   ser positivo (no se midió).
 * - Un resultado positivo exige el valor medido y su unidad: un «positivo» sin
 *   cifra no se sostiene ante un reclamo. En un negativo el valor es opcional
 *   (se anota si el equipo lo muestra).
 * - El valor y su unidad van juntos.
 */
export function alcotestControlProblem(facts: ControlFacts): string | null {
  const hasValue = facts.numericResult !== null && facts.numericResult !== undefined
  const hasUnit = Boolean(facts.resultUnit)
  if (hasValue !== hasUnit) return "El valor medido y su unidad van juntos."
  if (facts.consent === "rechazado") {
    if (hasValue) return "Si la persona rechazó el control no hay valor medido."
    if (facts.result === "positivo") return "Si la persona rechazó el control no hay resultado positivo: no se midió."
    if (facts.signature) return "Si la persona rechazó el control no se registra su firma de consentimiento."
    return null
  }
  if (!facts.signature || facts.signature.method === "no_pudo_firmar") {
    return "El consentimiento otorgado necesita la firma de la persona controlada, en pantalla o en papel."
  }
  if (facts.result === "positivo" && !hasValue) return "Un resultado positivo necesita el valor medido y su unidad."
  return null
}

/** Iniciales de un nombre: «Juana Pérez Soto» → «J. P. S.». Sin nombre, «—». */
export function personInitials(fullName: string | null | undefined): string {
  const parts = (fullName ?? "").trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return "—"
  return parts.map((part) => `${part[0]!.toUpperCase()}.`).join(" ")
}

/** Los últimos cuatro caracteres de un id, para distinguir dos personas con las mismas iniciales. */
export function shortId(id: string | null | undefined): string {
  return id ? id.slice(-4).toUpperCase() : ""
}

/**
 * Cómo se nombra a la persona controlada en listas y gráficos: iniciales e ID
 * corto, nunca el nombre. El nombre completo sólo se muestra en el detalle, a
 * quien registra controles.
 */
export function alcotestSubjectLabel(input: { workerName?: string | null; thirdPartyName?: string | null; workerId?: string | null; testId: string }): string {
  if (input.workerId) return `${personInitials(input.workerName)} · ${shortId(input.workerId)}`
  return `Tercero ${personInitials(input.thirdPartyName)} · ${shortId(input.testId)}`
}

/** ¿El control es anterior a estos campos (no tiene método ni consentimiento)? */
export function isLegacyAlcotest(row: { selectionMethod: string | null; consent: string | null }): boolean {
  return row.selectionMethod === null && row.consent === null
}
