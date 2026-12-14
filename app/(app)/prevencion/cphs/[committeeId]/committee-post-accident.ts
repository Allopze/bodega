/**
 * «Registrar también como reunión post accidente» (IR-10, F53): lo que el acta de una sesión por un incidente pasa a la
 * etapa 7 del expediente RE-20. Módulo puro. El estado vive en `extras` del borrador del acta (sólo texto), así que lo
 * tecleado sobrevive igual que el resto del acta.
 */

export const MEETING_PART_MAX = 620

export const PAM = {
  enabled: "pam",
  date: "pamDate",
  causes: "pamCauses",
  measures: "pamMeasures",
  reinstruction: "pamReinstruction",
} as const

export interface PostAccidentPayload {
  reintegrationDate: string
  causesReviewed: string
  newMeasures: string
  reinstruction: string
}

export const isPostAccidentEnabled = (extras: Record<string, string>) => extras[PAM.enabled] === "1"

/**
 * Lo que se precarga al marcar la casilla: la fecha del acta como fecha de reintegro, el acta como revisión de causas y las
 * acciones de los acuerdos como nuevas medidas. La reinstrucción de la persona no sale del acta: la escribe quien registra.
 * Todo es editable.
 */
export function postAccidentPrefill(args: { heldAt: string; minutes: string; agreementActions: string[] }): Record<string, string> {
  const clip = (text: string) => text.trim().slice(0, MEETING_PART_MAX)
  return {
    [PAM.enabled]: "1",
    [PAM.date]: /^\d{4}-\d{2}-\d{2}/.test(args.heldAt) ? args.heldAt.slice(0, 10) : "",
    [PAM.causes]: clip(args.minutes),
    [PAM.measures]: clip(args.agreementActions.map((action) => action.trim()).filter(Boolean).join("; ")),
  }
}

/** Qué falta para poder registrarla, dicho a quien la registra. `null` si está completa o no se pidió. */
export function postAccidentIssue(extras: Record<string, string>): string | null {
  if (!isPostAccidentEnabled(extras)) return null
  const missing = [
    !(extras[PAM.date] ?? "").trim() && "la fecha de reintegro",
    !(extras[PAM.causes] ?? "").trim() && "la revisión de causas",
    !(extras[PAM.measures] ?? "").trim() && "las nuevas medidas",
    !(extras[PAM.reinstruction] ?? "").trim() && "la reinstrucción de la persona",
  ].filter((item): item is string => Boolean(item))
  return missing.length > 0 ? `Falta ${missing.join(", ")}: complétalo o desmarca «Registrar también como reunión post accidente».` : null
}

export function buildPostAccidentPayload(extras: Record<string, string>): PostAccidentPayload | null {
  if (!isPostAccidentEnabled(extras)) return null
  return {
    reintegrationDate: (extras[PAM.date] ?? "").trim(),
    causesReviewed: (extras[PAM.causes] ?? "").trim(),
    newMeasures: (extras[PAM.measures] ?? "").trim(),
    reinstruction: (extras[PAM.reinstruction] ?? "").trim(),
  }
}

export interface PostAccidentResult {
  recorded: boolean
  message?: string
}

/** Lee lo que devolvió la acción sin confiar en su forma. `null`: no se pidió. */
export function readPostAccident(data: Record<string, unknown> | undefined): PostAccidentResult | null {
  const value = data?.postAccident
  if (typeof value !== "object" || value === null) return null
  const { recorded, message } = value as { recorded?: unknown; message?: unknown }
  return { recorded: recorded === true, ...(typeof message === "string" ? { message } : {}) }
}

/** La línea que acompaña al aviso de «acta cerrada»: nunca promete lo que no quedó registrado. */
export function postAccidentToastLine(result: PostAccidentResult | null): string | undefined {
  if (!result) return undefined
  return result.recorded
    ? "También quedó registrada la reunión post accidente en el expediente."
    : `El acta quedó cerrada, pero la reunión post accidente no se registró: ${result.message ?? "no se pudo registrar"} Regístrala desde la etapa 7 del expediente.`
}
