import { MANT_EQUIPMENT_FEATURES } from "../features"
import { formatReading } from "../format"
import { groupChecklist } from "../schedule"
import type { FleetRow } from "./fleet-view"
import type { FlowEnv } from "./flow"
import { stepsFor, type FlowDraft } from "./flow-types"
import { analyzeLecture, groupDone, validateStep, type FlowCtx } from "./flow-validate"

/**
 * Arma el entorno del reductor con el equipo y la fecha del momento. Al salir de
 * «Lectura» (preventiva) se fija la pauta que toca —con la versión del borrador— y
 * se descartan las marcas de ítems que ya no están en esa pauta.
 */
export function buildFlowEnv(ctx: FlowCtx): FlowEnv {
  return {
    validate: (draft, step) => validateStep(draft, step, ctx),
    leave: (draft, step) => (step === "lectura" && draft.kind === "P" ? leaveLectura(draft, ctx) : null),
  }
}

function leaveLectura(draft: FlowDraft, ctx: FlowCtx): Partial<FlowDraft> | null {
  const analysis = analyzeLecture(draft, ctx.row)
  if (analysis.intervalValue === null) return null
  const keep = new Set(analysis.items.map((item) => item.key))
  const marks = Object.fromEntries(Object.entries(draft.marks).filter(([key]) => keep.has(key)))
  const reasons = Object.fromEntries(Object.entries(draft.reasons).filter(([key]) => keep.has(key)))
  const next = { ...draft, checklist: analysis.items, marks, reasons }
  const groups = groupChecklist(analysis.items)
  return {
    checklist: analysis.items,
    // Las características se congelan con el checklist que arman (2026-12): lo que se firma es lo que se vio aquí. Si el catálogo no
    // las trae (formato anterior), el checklist usa TODAS, igual que el servidor cuando no reciben características.
    features: [...(ctx.row?.eq.features ?? MANT_EQUIPMENT_FEATURES)],
    intervalValue: analysis.intervalValue,
    suggestedIntervalValue: analysis.suggestion?.intervalValue ?? null,
    // El hito se congela con el resto: lo que se firma es lo que se vio aquí, aunque el catálogo cambie después.
    milestone: analysis.milestone?.covered ?? null,
    dueMilestone: analysis.milestone?.due ?? null,
    marks,
    reasons,
    openGroup: groups.findIndex((group) => !groupDone(next, group.items)),
  }
}

/**
 * Un borrador de preventiva guardado ANTES de los hitos (UI-PAN-6) tiene la pauta congelada pero no el hito. Al abrirlo, con la
 * fila del equipo a mano, se reconcilia (plan §7.3):
 * - si su servicio congelado es el del pendiente, se completa el hito y no se toca nada más;
 * - si no, vuelve al paso «Lectura» con el aviso de lo que tocaba, y conserva las marcas de los ítems que siguen en el checklist
 *   (`leaveLectura` ya las filtra al salir). Lo elegido a mano en otra época se descarta, salvo en el ancla.
 * Devuelve `null` si no hay nada que hacer (correctiva, borrador sin pauta congelada o que ya trae su hito).
 */
export function reconcileDraft(draft: FlowDraft, row: FleetRow | null): { patch: Partial<FlowDraft>; notice: string | null } | null {
  if (draft.kind !== "P" || draft.milestone !== null || draft.intervalValue === null || !row) return null
  const lectura = stepsFor("P").indexOf("lectura")
  if (draft.step <= lectura) return null
  const analysis = analyzeLecture({ ...draft, skipNext: false }, row)
  const milestone = analysis.milestone
  if (!milestone || analysis.value === null) return null
  const complete = { milestone: milestone.covered, dueMilestone: milestone.due, skipNext: false }
  if (milestone.mode !== "pendiente" || draft.intervalValue === analysis.intervalValue) return { patch: complete, notice: null }
  const unit = row.eq.unit
  return {
    patch: {
      step: lectura, ret: null, skipNext: false, intervalIndex: null, intervalOpen: false, intervalReason: "",
      milestone: null, dueMilestone: null, intervalValue: null, suggestedIntervalValue: null, checklist: [], features: null,
    },
    notice: `Revisa la pauta: tocaba la de ${formatReading(analysis.intervalValue ?? draft.intervalValue, unit)}.`,
  }
}
