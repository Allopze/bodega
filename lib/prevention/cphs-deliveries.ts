/**
 * Constantes puras de las entregas al comité y de las reuniones extraordinarias.
 * Sin base de datos: las usan el servicio y la ficha del comité (cliente).
 */

export const COMMITTEE_DELIVERY_KINDS = ["miper", "programa", "pts", "riohs", "informe_mensual", "acta", "otro"] as const
export type CommitteeDeliveryKind = (typeof COMMITTEE_DELIVERY_KINDS)[number]

export const COMMITTEE_DELIVERY_KIND_LABEL: Record<CommitteeDeliveryKind, string> = {
  miper:           "Matriz de riesgos (MIPER)",
  programa:        "Programa de trabajo preventivo",
  pts:             "Procedimiento de trabajo seguro",
  riohs:           "Reglamento interno (RIOHS)",
  informe_mensual: "Informe mensual de avance del programa",
  acta:            "Acta",
  otro:            "Otro documento",
}

export const EXTRAORDINARY_MEETING_REASONS = ["accidente_grave", "accidente_fatal", "riesgo_grave_inminente", "peticion_conjunta"] as const
export type ExtraordinaryMeetingReason = (typeof EXTRAORDINARY_MEETING_REASONS)[number]

export const EXTRAORDINARY_MEETING_REASON_LABEL: Record<ExtraordinaryMeetingReason, string> = {
  accidente_grave:        "Accidente grave",
  accidente_fatal:        "Accidente fatal",
  riesgo_grave_inminente: "Riesgo grave e inminente",
  peticion_conjunta:      "Petición conjunta",
}

