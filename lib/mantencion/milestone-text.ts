import { formatDate } from "@/lib/utils"
import { formatReading } from "./format"
import { MILESTONE_REVIEW_LABELS, type MilestoneBasis, type MilestoneReviewCode } from "./milestones"
import type { MantUnit } from "./types"

/**
 * Cómo se dice el hito de una preventiva firmada en la hoja de vida, el detalle del registro y el
 * impreso (UI-PAN-6): una sola redacción para que un salto o un hito por confirmar se lea igual en
 * todas partes. Puro, sin base de datos.
 */
export interface MilestoneInfo {
  covered: number | null
  due: number | null
  basis: MilestoneBasis
  reviewCode: string | null
  reason: string | null
  decidedByName: string | null
  /** ISO. */
  decidedAt: string | null
}

/** «Cubre la de 120.000 km y la de 80.000 km (que tocaba) · decidido por Ana Pérez el 03-12-2026 · Motivo: …». */
function jumpText(info: MilestoneInfo, unit: MantUnit): string {
  const who = info.decidedByName ? ` · decidido por ${info.decidedByName}${info.decidedAt ? ` el ${formatDate(info.decidedAt)}` : ""}` : ""
  const reason = info.reason ? ` · Motivo: ${info.reason}` : ""
  return `Cubre la de ${formatReading(info.covered ?? 0, unit)} y la de ${formatReading(info.due ?? 0, unit)} (que tocaba)${who}${reason}`
}

/** Una línea corta para la hoja de vida y el impreso; `null` si no hay hito que decir. */
export function milestoneText(info: MilestoneInfo | null | undefined, unit: MantUnit): string | null {
  if (!info) return null
  switch (info.basis) {
    case "salto":
      return jumpText(info, unit)
    case "por_confirmar":
      return `Hito por confirmar${info.reviewCode ? `: ${MILESTONE_REVIEW_LABELS[info.reviewCode as MilestoneReviewCode] ?? info.reviewCode}` : ""}`
    case "confirmada": {
      const who = info.decidedByName ? ` por ${info.decidedByName}${info.decidedAt ? ` el ${formatDate(info.decidedAt)}` : ""}` : ""
      return `Hito de ${formatReading(info.covered ?? 0, unit)} confirmado${who}${info.reason ? ` · Motivo: ${info.reason}` : ""}`
    }
    default:
      return info.covered === null ? null : `Hito de ${formatReading(info.covered, unit)}`
  }
}

/** Para el impreso: «Hito: tocaba 80.000 km · cubrió 120.000 km (salto decidido por X el 03-12-2026: motivo)». */
export function milestonePrintLine(info: MilestoneInfo | null | undefined, unit: MantUnit): string | null {
  if (!info) return null
  if (info.basis === "por_confirmar") return `Hito: por confirmar por jefatura`
  if (info.covered === null) return null
  const covered = `cubrió ${formatReading(info.covered, unit)}`
  const due = info.due !== null && info.due !== info.covered ? `tocaba ${formatReading(info.due, unit)} · ` : ""
  const decided = info.basis === "salto" || info.basis === "confirmada"
    ? ` (${info.basis === "salto" ? "salto decidido" : "confirmado"}${info.decidedByName ? ` por ${info.decidedByName}` : ""}${info.decidedAt ? ` el ${formatDate(info.decidedAt)}` : ""}${info.reason ? `: ${info.reason}` : ""})`
    : ""
  return `Hito: ${due}${covered}${decided}`
}
