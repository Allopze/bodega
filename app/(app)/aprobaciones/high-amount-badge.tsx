import { MetaBadge } from "@/components/states/state-badge"
import type { ApprovalHighAmount } from "./types"

/**
 * Marca de «monto alto»: el monto cae en un tramo que gerencia configuró en
 * `/admin/parametros/compras` y que exige un permiso más allá del de este flujo.
 * No hay un umbral propio de la pantalla: lo que marca es lo que después aplica la aprobación.
 * Si quien mira no tiene ese permiso, lo dice aquí en vez de dejar que lo descubra al aprobar.
 */
export function HighAmountBadge({ mark }: { mark: ApprovalHighAmount }) {
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5" title={`Tramo configurado: ${mark.rangeLabel}`}>
      <MetaBadge meta={{ label: "Monto alto", variant: "warning" }} className="shrink-0" />
      {!mark.allowed && (
        <span className="text-2xs text-[var(--color-warning-ink)]">
          Tu perfil no aprueba este monto; pídeselo a un administrador.
        </span>
      )}
    </span>
  )
}
