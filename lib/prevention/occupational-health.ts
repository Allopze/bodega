import type { Permission } from "@/modules/permissions"

/* ── Salud ocupacional (RIE-19, INC-07) ─────────────────────────────────────
 * Reglas puras de las solicitudes al organismo administrador, el traslado de
 * puesto (art. 69 DS 44) y la DIEP del incidente.
 */

export const ADMIN_ORG_REQUEST_KINDS = [
  "evaluacion_ambiental",
  "evaluacion_puesto",
  "calificacion_enfermedad",
  "ingreso_vigilancia",
  "otro",
] as const
export type AdminOrgRequestKind = (typeof ADMIN_ORG_REQUEST_KINDS)[number]

export const ADMIN_ORG_REQUEST_KIND_LABELS: Record<AdminOrgRequestKind, string> = {
  evaluacion_ambiental: "Evaluación ambiental",
  evaluacion_puesto: "Evaluación de puesto de trabajo",
  calificacion_enfermedad: "Calificación de una enfermedad",
  ingreso_vigilancia: "Ingreso a vigilancia de la salud",
  otro: "Otra solicitud",
}

export const ADMIN_ORG_REQUEST_STATUS_LABELS: Record<string, string> = {
  enviada: "Enviada",
  en_curso: "En curso",
  respondida: "Respondida",
  cerrada: "Cerrada",
}

const STATUS_ORDER = ["enviada", "en_curso", "respondida", "cerrada"] as const

/** El trámite sólo avanza: una solicitud cerrada no se reabre ni se retrocede el estado. */
export function canRespondToAdminOrgRequest(current: string, next: string): boolean {
  const from = STATUS_ORDER.indexOf(current as (typeof STATUS_ORDER)[number])
  const to = STATUS_ORDER.indexOf(next as (typeof STATUS_ORDER)[number])
  if (from < 0 || to < 0) return false
  if (current === "cerrada") return false
  return to >= from
}

/**
 * Permisos de cada acción. La DIEP y las solicitudes no guardan diagnóstico:
 * basta evaluar higiene o administrar la vigilancia; investigar el incidente
 * también habilita la DIEP.
 */
export const OCCUPATIONAL_HEALTH_PERMISSIONS: Record<"view" | "request" | "transfer" | "diep" | "diepView" | "sensitive", Permission[]> = {
  view: ["prevention:hygiene:view", "prevention:health:manage_surveillance"],
  request: ["prevention:hygiene:assess", "prevention:health:manage_surveillance"],
  transfer: ["prevention:hygiene:assess", "prevention:health:manage_surveillance"],
  diep: ["prevention:hygiene:assess", "prevention:health:manage_surveillance", "prevention:incidents:investigate"],
  diepView: ["prevention:incidents:view", "prevention:hygiene:view", "prevention:health:manage_surveillance"],
  /**
   * Quién ve el dato nominativo y los textos libres (persona, respuesta del
   * organismo, motivo del traslado, síntomas). `view` y `diepView` son anchos
   * (CPHS, jefe de terreno, supervisor) y sólo alcanzan el estado del trámite.
   */
  sensitive: ["prevention:hygiene:assess", "prevention:health:manage_surveillance"],
}

/** Texto fijo de la pantalla del programa (art. 68 DS 44, skill §7.22). */
export const EXAM_WORK_TIME_NOTICE = "La asistencia a exámenes cuenta como tiempo trabajado (art. 68 DS 44)."

/** Aviso del traslado: sin diagnóstico en el motivo. */
export const TRANSFER_PRIVACY_NOTICE = "No escribas el diagnóstico: el dato clínico vive cifrado en el expediente de salud."
