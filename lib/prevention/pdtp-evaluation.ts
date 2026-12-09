/**
 * Constantes puras de la evaluación anual del programa (art. 14 DS 44), usables
 * desde componentes cliente sin arrastrar la capa de datos.
 */
export const PDTP_EVALUATION_MET_VALUES = ["si", "parcial", "no"] as const
export type PdtpEvaluationMet = (typeof PDTP_EVALUATION_MET_VALUES)[number]

export const PDTP_EVALUATION_MET_LABEL: Record<PdtpEvaluationMet, string> = {
  si: "Sí",
  parcial: "Parcialmente",
  no: "No",
}

export const PDTP_EVALUATION_CONCLUSIONS_MIN = 20
