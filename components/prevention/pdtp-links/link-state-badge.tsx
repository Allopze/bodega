import { MetaBadge } from "@/components/states/state-badge"
import {
  PDTP_LINK_STATE_LABELS,
  PDTP_LINK_STATE_TONES,
  type PdtpLinkState,
} from "@/lib/services/pdtp/instrument-links-contract"

/**
 * Tono de la insignia por estado. `neutral` y `info` del contrato caen en la variante que el
 * sistema de insignias ya tiene para «apagado» e «informativo».
 */
const BADGE_VARIANT = {
  success: "success",
  warning: "warning",
  neutral: "neutral",
  danger: "danger",
  info: "info",
} as const

/**
 * El estado de configuración de una actividad (o de un vínculo), con el mismo texto y el mismo
 * tono en el Centro de vinculaciones, en el panel de la actividad y en cada submódulo. El estado
 * se dice SIEMPRE con palabras y un punto: el color sólo lo refuerza (regla 8 de AGENTS.md).
 */
export function PdtpLinkStateBadge({ state, className }: { state: PdtpLinkState; className?: string }) {
  return (
    <MetaBadge
      meta={{ label: PDTP_LINK_STATE_LABELS[state], variant: BADGE_VARIANT[PDTP_LINK_STATE_TONES[state]] }}
      dot
      className={className}
    />
  )
}
