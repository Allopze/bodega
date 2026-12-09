/** «Chequeo del riesgo» del panel lateral (spec §5.4): un ítem por bloque, con los mensajes del validador. */
import { requiresProgramLink } from "./critical-control"
import type { CompletenessIssue } from "./completeness"
import type { EditorStep } from "./entry-navigation"
import { requiresResidual, type MiperEntryExtras } from "./entry-extras"
import type { ControlHierarchy, MiperEntrySnapshot } from "./snapshot"

export type RiskCheck = { key: "identificacion" | "evaluacion" | "controlado" | "medidas" | "residual" | "sensibles" | "programa"; label: string; ok: boolean; messages: string[]; step: EditorStep }

const BLOCKS: ReadonlyArray<Omit<RiskCheck, "ok" | "messages"> & { fields: readonly string[] }> = [
  { key: "identificacion", label: "Peligro, riesgo y daño definidos", step: "identificacion", fields: ["activity", "task", "position", "riskFactorId", "hazard", "risk", "probableDamage"] },
  { key: "evaluacion", label: "Evaluación P×C registrada", step: "evaluacion", fields: ["probability", "consequence"] },
  { key: "controlado", label: "«¿Está controlado?» indicado", step: "medidas", fields: ["controlledStatus"] },
  { key: "medidas", label: "Medidas de control suficientes", step: "medidas", fields: ["controls", "dueDate", "responsible", "description"] },
  { key: "residual", label: "Riesgo residual evaluado", step: "medidas", fields: ["residual"] },
  { key: "sensibles", label: "Medida diferenciada para personas sensibles", step: "medidas", fields: ["differentiatedMeasure"] },
  { key: "programa", label: "Medida vinculada al programa de trabajo", step: "seguimiento", fields: ["programLink"] },
]

export function riskChecks(entry: Pick<MiperEntrySnapshot, "classification" | "controlledStatus"> & MiperEntryExtras, issues: readonly CompletenessIssue[]): RiskCheck[] {
  return BLOCKS
    .filter((block) => block.key !== "programa" || requiresProgramLink(entry))
    // El residual sólo se chequea donde se exige (Importante e Intolerable) y la medida diferenciada, donde hay grupos marcados.
    .filter((block) => block.key !== "residual" || requiresResidual(entry.classification))
    .filter((block) => block.key !== "sensibles" || Boolean(entry.sensitiveGroups?.length))
    .map(({ fields, ...block }) => {
      const messages = issues.filter((issue) => issue.severity === "error" && fields.includes(issue.field)).map((issue) => issue.message)
      return { ...block, ok: messages.length === 0, messages }
    })
}

/**
 * Advertencias que no bloquean el envío: piden mirar el riesgo. Se muestran en
 * el editor (paso «Medidas» y «Evaluación»).
 */
export type RiskWarning = { key: "epp_administrativas" | "moderado_consecuencia_alta"; message: string }

/** Las medidas que eliminan, sustituyen o aplican ingeniería actúan sobre la fuente; las administrativas y el EPP, no. */
const SOURCE_LEVEL: ReadonlySet<ControlHierarchy> = new Set<ControlHierarchy>(["elimination", "substitution", "engineering"])

export const EPP_ADMINISTRATIVE_WARNING = "Este riesgo Importante o Intolerable se controla sólo con EPP o medidas administrativas. Primero evalúa eliminar el peligro, sustituirlo o aplicar controles de ingeniería (jerarquía de controles, arts. 9 y 12 DS 44)."
export const MODERATE_HIGH_CONSEQUENCE_WARNING = "Riesgo Moderado con consecuencia Alta: según el criterio del RE-04 requiere una acción posterior para precisar la probabilidad de daño y decidir si las medidas bastan."

export function riskWarnings(entry: Pick<MiperEntrySnapshot, "classification" | "consequence" | "controls">): RiskWarning[] {
  const warnings: RiskWarning[] = []
  const active = entry.controls.filter((control) => control.status !== "retired")
  if ((entry.classification === "important" || entry.classification === "intolerable") && active.length > 0 && !active.some((control) => SOURCE_LEVEL.has(control.hierarchy))) {
    warnings.push({ key: "epp_administrativas", message: EPP_ADMINISTRATIVE_WARNING })
  }
  if (entry.classification === "moderate" && entry.consequence === 4) warnings.push({ key: "moderado_consecuencia_alta", message: MODERATE_HIGH_CONSEQUENCE_WARNING })
  return warnings
}

/** Para la lista y los filtros (RIE-21): el riesgo Moderado cuya consecuencia es Alta (P1 × C4). */
export const isModerateHighConsequence = (entry: Pick<MiperEntrySnapshot, "classification" | "consequence">) => entry.classification === "moderate" && entry.consequence === 4
