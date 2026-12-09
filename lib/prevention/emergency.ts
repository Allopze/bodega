export const EMERGENCY_PLAN_STATUS_LABELS: Record<string, string> = {
  draft: "En preparación",
  approved: "Aprobado",
  archived: "Archivado",
}

/**
 * Los escenarios que un plan de emergencia puede declarar.
 *
 * Dos vocabularios en una sola lista, y a propósito:
 *
 * - Las **quince primeras** son las amenazas del protocolo de respuesta que la
 *   empresa ya usa (`DO-41`, hoja `Plan_Respuesta`), que a su vez sigue el
 *   catálogo de SENAPRED. Cinco de ellas son obligatorias para todo centro de
 *   trabajo y tres se declaran sólo si el Visor Territorial las detecta; esa
 *   distinción vive en `EMERGENCY_THREAT_CATALOG`.
 * - Las **cinco últimas** son escenarios operacionales de una faena de residuos
 *   industriales. No son amenazas territoriales, pero tienen procedimiento
 *   propio (DO-28 control de derrames, DO-16 transporte RESPEL) y un plan que no
 *   pudiera declararlos sería más pobre que el papel.
 *
 * Salieron `incendio` —el protocolo lo parte en estructural y forestal—, `clima`
 * —lo cubren nevada, marejada e inundación— y `otro`, renombrado
 * `otra_amenaza` para que se lea como lo que es.
 *
 * La lista conserva los tipos base y sus códigos estables para las reglas de
 * amenazas territoriales, sembrado inicial y compatibilidad histórica. Los
 * selectores de la aplicación leen el catálogo administrable en base de datos.
 */
export const EMERGENCY_SCENARIO_TYPES = [
  "sismo",
  "tsunami",
  "aluvion",
  "incendio_estructural",
  "incendio_forestal",
  "asalto_robo",
  "erupcion_volcanica",
  "inundacion_lluvia",
  "inundacion_cauce",
  "nevada",
  "marejada",
  "corte_energia",
  "corte_agua",
  "desorden_publico",
  "otra_amenaza",
  "derrame",
  "fuga",
  "volcamiento",
  "exposicion",
  "rescate",
  // Tanda 3 (RIE-13): escenarios mínimos de Chome. Mismos códigos que siembra la 0419.
  "calor_extremo",
  "accidente_vehicular_ruta",
  "emergencia_faena_mandante",
] as const

export type EmergencyScenarioType = (typeof EMERGENCY_SCENARIO_TYPES)[number]

export const EMERGENCY_SCENARIO_TYPE_LABELS: Record<EmergencyScenarioType, string> = {
  sismo: "Sismo",
  tsunami: "Tsunami o maremoto",
  aluvion: "Aluvión",
  incendio_estructural: "Incendio estructural",
  incendio_forestal: "Incendio forestal",
  asalto_robo: "Asalto o robo",
  erupcion_volcanica: "Erupción volcánica",
  inundacion_lluvia: "Inundación por lluvia",
  inundacion_cauce: "Inundación por crecida de cauce",
  nevada: "Nevada",
  marejada: "Marejada",
  corte_energia: "Corte de energía eléctrica",
  corte_agua: "Corte de agua potable",
  desorden_publico: "Desorden público",
  otra_amenaza: "Otra amenaza",
  derrame: "Derrame",
  fuga: "Fuga",
  volcamiento: "Volcamiento",
  exposicion: "Exposición",
  rescate: "Rescate",
  calor_extremo: "Calor extremo (art. 98 bis DS 594)",
  accidente_vehicular_ruta: "Accidente vehicular en ruta",
  emergencia_faena_mandante: "Emergencia en la faena del mandante",
}

/**
 * Etiqueta de un tipo de escenario que viene de la base.
 *
 * La columna es `text`, así que el valor leído es `string` y no el union: si
 * una fila trae algo que este catálogo no conoce —una migración a medio
 * aplicar, un valor retirado— se muestra el valor crudo en vez de `undefined`.
 * Un plan de emergencia que dice "sismo_raro" es feo; uno que dice "undefined"
 * es un error de la pantalla.
 */
export function emergencyScenarioTypeLabel(type: string): string {
  return EMERGENCY_SCENARIO_TYPE_LABELS[type as EmergencyScenarioType] ?? type
}

export const EMERGENCY_RESOURCE_STATUS_LABELS: Record<string, string> = {
  operational: "Operativo",
  needs_maintenance: "Requiere mantención",
  out_of_service: "Fuera de servicio",
}

export function emergencyResourceStatusVariant(status: string): "success" | "warning" | "danger" {
  if (status === "operational") return "success"
  if (status === "out_of_service") return "danger"
  return "warning"
}

export const EMERGENCY_DRILL_STATUS_LABELS: Record<string, string> = {
  scheduled: "Programado",
  completed: "Realizado",
  cancelled: "Cancelado",
}

export const EMERGENCY_DRILL_OUTCOME_LABELS: Record<string, string> = {
  satisfactory: "Satisfactorio",
  needs_improvement: "Requiere mejora",
}

export function emergencyPlanStatusBadgeVariant(status: string): "success" | "warning" | "outline" {
  if (status === "approved") return "success"
  if (status === "draft") return "warning"
  return "outline"
}

export interface PlanReadinessInput {
  scenarios: { id: string }[]
  roles: { id: string }[]
}

/**
 * Escenarios mínimos de Chome (RIE-12; art. 19 DS 44, art. 98 bis DS 594): los
 * siete que el plan de toda faena debe cubrir o justificar por escrito por qué
 * no aplican. Los códigos son los del catálogo (`EMERGENCY_SCENARIO_TYPES`).
 */
export const MINIMUM_EMERGENCY_SCENARIOS = [
  { code: "incendio_estructural", label: "Incendio estructural" },
  { code: "sismo", label: "Sismo" },
  { code: "incendio_forestal", label: "Incendio forestal" },
  { code: "derrame", label: "Derrame de sustancias peligrosas o lodos" },
  { code: "accidente_vehicular_ruta", label: "Accidente vehicular en ruta" },
  { code: "emergencia_faena_mandante", label: "Emergencia en la faena del mandante" },
  { code: "calor_extremo", label: "Calor extremo (art. 98 bis DS 594)" },
] as const

export interface MinimumScenarioCoverage {
  code: string
  label: string
  covered: boolean
}

/** Cuáles de los escenarios mínimos declara el plan (por código de tipo). */
export function minimumScenarioCoverage(scenarioTypes: readonly string[]): MinimumScenarioCoverage[] {
  const declared = new Set(scenarioTypes)
  return MINIMUM_EMERGENCY_SCENARIOS.map((item) => ({ ...item, covered: declared.has(item.code) }))
}

export const MISSING_SCENARIOS_JUSTIFICATION_MIN = 15

/**
 * Bloqueo blando al aprobar: si faltan escenarios mínimos, se aprueba sólo con
 * la justificación escrita («No aplica en esta faena porque…»). Devuelve el
 * bloqueo, o `null` si no falta nada o ya viene justificado.
 */
export function assessMissingScenarios(
  scenarioTypes: readonly string[],
  justification: string | null | undefined,
): { missing: MinimumScenarioCoverage[]; blocker: string | null } {
  const missing = minimumScenarioCoverage(scenarioTypes).filter((item) => !item.covered)
  if (missing.length === 0) return { missing, blocker: null }
  const text = (justification ?? "").trim()
  if (text.length >= MISSING_SCENARIOS_JUSTIFICATION_MIN) return { missing, blocker: null }
  return {
    missing,
    blocker: `Faltan escenarios mínimos de Chome: ${missing.map((item) => item.label.toLowerCase()).join(", ")}. Decláralos o escribe por qué no aplican en esta faena (mínimo ${MISSING_SCENARIOS_JUSTIFICATION_MIN} caracteres).`,
  }
}

/** Valores que admite la magnitud P × C de la MIPER (probabilidad y consecuencia 1, 2 o 4). */
export const VEP_VALUES = [1, 2, 4, 8, 16] as const
export type VepValue = (typeof VEP_VALUES)[number]

/** VEP = P × C (RE-04). `null` si el riesgo aún no tiene ambos valores o el producto no es válido. */
export function vepFromRisk(probability: number | null | undefined, consequence: number | null | undefined): VepValue | null {
  if (probability == null || consequence == null) return null
  const product = probability * consequence
  return (VEP_VALUES as readonly number[]).includes(product) ? (product as VepValue) : null
}

/** Rol tipificado de un contacto del plan (RIE-13). Mismos códigos que el CHECK de la 0419. */
export const EMERGENCY_CONTACT_ROLE_CODES = [
  "mandante_coordinador",
  "organismo_administrador",
  "bomberos",
  "carabineros",
  "samu",
  "seremi",
  "inspeccion_trabajo",
  "otro",
] as const
export type EmergencyContactRoleCode = (typeof EMERGENCY_CONTACT_ROLE_CODES)[number]

export const EMERGENCY_CONTACT_ROLE_LABELS: Record<EmergencyContactRoleCode, string> = {
  mandante_coordinador: "Mandante — coordinador de emergencias",
  organismo_administrador: "Organismo administrador",
  bomberos: "Bomberos",
  carabineros: "Carabineros",
  samu: "SAMU",
  seremi: "SEREMI de Salud",
  inspeccion_trabajo: "Inspección del Trabajo",
  otro: "Otro",
}

export function emergencyContactRoleLabel(code: string | null | undefined): string | null {
  if (!code) return null
  return EMERGENCY_CONTACT_ROLE_LABELS[code as EmergencyContactRoleCode] ?? code
}

/** Medios en que se difunde el plan a las personas trabajadoras (RIE-13; art. 15 y 19 DS 44). */
export const PLAN_DIFFUSION_MEDIA = ["charla", "reunion", "correo", "panel", "otro"] as const
export type PlanDiffusionMedium = (typeof PLAN_DIFFUSION_MEDIA)[number]
export const PLAN_DIFFUSION_MEDIUM_LABELS: Record<PlanDiffusionMedium, string> = {
  charla: "Charla a la dotación",
  reunion: "Reunión de la faena",
  correo: "Correo a la dotación",
  panel: "Panel informativo en la faena",
  otro: "Otro medio",
}
export function planDiffusionMediumLabel(medium: string | null | undefined): string | null {
  if (!medium) return null
  return PLAN_DIFFUSION_MEDIUM_LABELS[medium as PlanDiffusionMedium] ?? medium
}

export interface PlanReadinessResult {
  ready: boolean
  blockers: string[]
}

/**
 * Un plan de emergencia sin escenarios ni organigrama no es un plan operable,
 * es un documento en blanco: aprobar exige ambos. La cantidad exacta de
 * escenarios y roles depende de la faena y la define Prevención; el software
 * sólo sostiene que exista al menos uno de cada uno.
 */
export function assessPlanReadiness(input: PlanReadinessInput): PlanReadinessResult {
  const blockers: string[] = []
  if (input.scenarios.length === 0) {
    blockers.push("El plan no declara ningún escenario de emergencia.")
  }
  if (input.roles.length === 0) {
    blockers.push("El plan no declara ningún rol del organigrama de emergencia.")
  }
  return { ready: blockers.length === 0, blockers }
}

export interface DrillParticipantInput {
  workerId: string | null
  name: string
}

/**
 * Cantidad de participantes de un simulacro (RIE-14). Es la de la nómina si
 * hay; si sólo se declaró un número (simulacro con asistentes sin nombrar), el
 * número no puede ser menor que los nombrados.
 */
export function resolveParticipantsCount(participants: readonly DrillParticipantInput[], declared: number | null | undefined): number | null {
  if (participants.length === 0) return declared ?? null
  return Math.max(participants.length, declared ?? 0)
}

export interface DrillCompletionInput {
  activeEvidenceCount: number
  evacuationSeconds: number | null
  outcome: "satisfactory" | "needs_improvement" | null
}

export interface DrillCompletionResult {
  ready: boolean
  blockers: string[]
}

/**
 * Completar un simulacro exige evidencia y un resultado explícito: un simulacro
 * "completado" sin acta ni conclusión no deja aprendizaje verificable, que es
 * justamente lo que el DS 44 pide.
 *
 * El gate era «al menos un participante presente» hasta el 2026-09-19. Esa
 * lista se escribía y nadie la leía nunca, así que lo único que respaldaba el
 * hecho era un dato que ninguna consulta miraba. Ahora lo respalda el acta.
 */
export function assessDrillCompletion(input: DrillCompletionInput): DrillCompletionResult {
  const blockers: string[] = []
  if (input.activeEvidenceCount < 1) {
    blockers.push("El simulacro no tiene ninguna evidencia adjunta.")
  }
  if (!input.outcome) {
    blockers.push("El simulacro no declara un resultado (satisfactorio o requiere mejora).")
  }
  return { ready: blockers.length === 0, blockers }
}
