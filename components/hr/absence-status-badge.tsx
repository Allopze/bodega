import { MetaBadge, type StateMetaInput } from "@/components/states/state-badge"
import { ABSENCE_STATUS_LABELS } from "@/lib/hr/catalog"
import type { AbsenceStatus } from "@/lib/hr/types"

export const ABSENCE_STATUS_META: Record<AbsenceStatus, StateMetaInput> = {
  solicitada: { label: ABSENCE_STATUS_LABELS.solicitada, variant: "signal" },
  aprobada: { label: ABSENCE_STATUS_LABELS.aprobada, variant: "success" },
  rechazada: { label: ABSENCE_STATUS_LABELS.rechazada, variant: "danger" },
  anulada: { label: ABSENCE_STATUS_LABELS.anulada, variant: "neutral" },
}

/** Estado de una ausencia, igual en el teléfono y en el escritorio. */
export function AbsenceStatusBadge({ status, size }: { status: AbsenceStatus; size?: "sm" | "default" | "lg" }) {
  return <MetaBadge meta={ABSENCE_STATUS_META[status]} size={size} />
}
