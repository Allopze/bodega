/**
 * Datos del riesgo que se suman a la foto RE-04 (Tanda 2, RIE-04 y RIE-06): el
 * riesgo RESIDUAL (P y C después de las medidas) y las personas especialmente
 * sensibles con su medida diferenciada.
 *
 * Todo es opcional a propósito: una foto sellada antes de esta tanda no los trae
 * (`undefined`) y una foto nueva los lleva siempre (`null` o `[]`). La diferencia
 * importa: la completitud sólo exige el residual cuando la foto lo soporta, así
 * una versión ya sellada no se vuelve «incompleta» con el tiempo.
 */
import { z } from "zod"
import { criticalityOf, classify, isScaleValue, type MiperScaleValue, type RiskClassification } from "./methodology"
import type { MiperEntrySnapshot } from "./snapshot"
import type { RiskLevel } from "@/lib/prevention/risk-levels"


export const SENSITIVE_GROUPS = ["embarazo_lactancia", "menores_18", "discapacidad", "adultos_mayores", "otro"] as const
export type SensitiveGroup = typeof SENSITIVE_GROUPS[number]

/** Etiquetas en el lenguaje de la app (casos de la skill de Prevención §3: embarazo, lactancia, discapacidad, adolescentes, adultos mayores). */
export const SENSITIVE_GROUP_LABEL: Record<SensitiveGroup, string> = {
  embarazo_lactancia: "Embarazo o lactancia",
  menores_18: "Menores de 18 años",
  discapacidad: "Personas con discapacidad",
  adultos_mayores: "Personas adultas mayores",
  otro: "Otro grupo especialmente sensible",
}

export const DIFFERENTIATED_MEASURE_MIN = 5
export const DIFFERENTIATED_MEASURE_MAX = 2000

/** RIE-05: tipo de riesgo (columna `risk_kind`) y código ISP del riesgo (`isp_risk_code`). */
export const RISK_KINDS = ["seguridad", "higienico", "emergencia", "psicosocial"] as const
export type RiskKind = typeof RISK_KINDS[number]
export const RISK_KIND_LABEL: Record<RiskKind, string> = {
  seguridad: "Seguridad", higienico: "Higiénico", emergencia: "Emergencia", psicosocial: "Psicosocial",
}
export const ISP_RISK_CODE_MAX = 40
/** Tipo de riesgo por su rótulo o su valor (importador y Excel), sin tildes ni mayúsculas. */
export function parseRiskKind(raw: unknown): RiskKind | null {
  if (typeof raw !== "string") return null
  const key = raw.trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")
  return (RISK_KINDS as readonly string[]).includes(key) ? key as RiskKind : null
}

export type MiperEntryExtras = {
  ispRiskCode?: string | null
  riskKind?: RiskKind | null
  residualProbability?: MiperScaleValue | null
  residualConsequence?: MiperScaleValue | null
  sensitiveGroups?: SensitiveGroup[]
  differentiatedMeasure?: string | null
}

/** La fila del editor: la foto RE-04 más los datos de esta tanda. */
export type MiperEntryView = MiperEntrySnapshot & MiperEntryExtras

const scale = z.union([z.literal(1), z.literal(2), z.literal(4)], { message: "Usa Baja (1), Media (2) o Alta (4)." })

/** Las claves que el guardado del riesgo acepta además de las de `miperEntryValuesSchema`. */
export const miperEntryExtrasShape = {
  ispRiskCode: z.string().trim().max(ISP_RISK_CODE_MAX, `El código ISP admite hasta ${ISP_RISK_CODE_MAX} caracteres.`).nullable().optional(),
  riskKind: z.enum(RISK_KINDS, { message: "Tipo de riesgo no reconocido." }).nullable().optional(),
  residualProbability: scale.nullable().optional(),
  residualConsequence: scale.nullable().optional(),
  sensitiveGroups: z.array(z.enum(SENSITIVE_GROUPS, { message: "Grupo no reconocido." })).max(SENSITIVE_GROUPS.length)
    .refine((groups) => new Set(groups).size === groups.length, { message: "Hay grupos repetidos." }).optional(),
  differentiatedMeasure: z.string().trim().max(DIFFERENTIATED_MEASURE_MAX).nullable().optional(),
}

/** Una persona escribe P y C residuales juntas: guardar una sola dejaría un residual a medias. */
export const RESIDUAL_PAIR_MESSAGE = "Registra la probabilidad y la consecuencia residuales juntas."
export const DIFFERENTIATED_MEASURE_MESSAGE = `Describe la medida diferenciada (mínimo ${DIFFERENTIATED_MEASURE_MIN} caracteres) para los grupos sensibles marcados.`

export function hasDifferentiatedMeasure(groups: readonly string[] | null | undefined, measure: string | null | undefined): boolean {
  if (!groups || groups.length === 0) return true
  return (measure?.trim().length ?? 0) >= DIFFERENTIATED_MEASURE_MIN
}

export type ResidualResult = { classification: RiskClassification; magnitude: number; level: RiskLevel }

/** El residual se evalúa con la MISMA metodología que el riesgo inherente (P × C, 1-2-4). */
export function residualOf(probability: unknown, consequence: unknown): ResidualResult | null {
  if (!isScaleValue(probability) || !isScaleValue(consequence)) return null
  const classification = classify(probability, consequence)!
  return { classification, magnitude: probability * consequence, level: criticalityOf(classification) }
}

/** ¿El riesgo (por su nivel inherente) debe registrar el residual? Importante e Intolerable. */
export const requiresResidual = (classification: RiskClassification | null | undefined) => classification === "important" || classification === "intolerable"

/** Lo que guarda la fila para el residual: las columnas que ya leen el mapa de calor (`residual_level`) y el historial. */
export function residualColumns(probability: MiperScaleValue | null, consequence: MiperScaleValue | null) {
  const result = residualOf(probability, consequence)
  if (!result) return { residualDimensions: null, residualScore: null, residualLevel: null }
  return {
    residualDimensions: { probability, consequence, classification: result.classification },
    residualScore: result.magnitude,
    residualLevel: result.level,
  }
}
