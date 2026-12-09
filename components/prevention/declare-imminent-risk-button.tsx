import Link from "next/link"
import { Warning } from "@phosphor-icons/react/dist/ssr"
import { Button } from "@/components/ui/button"

/**
 * «Declarar riesgo grave e inminente» (RIE-15): acceso directo al formulario
 * corto de `/prevencion/riesgo-inminente/declarar`, que se usa desde el teléfono.
 *
 * Lo monta quien ya comprobó el permiso `prevention:imminent_risk:declare`: el
 * botón no es la autorización (la acción y la página la exigen de nuevo). Con
 * `worksiteId` o `riskEntryId` el formulario parte con la faena y el riesgo de
 * la MIPER elegidos.
 *
 * Componente de servidor: es sólo un enlace con aspecto de botón.
 */
export function DeclareImminentRiskButton({
  worksiteId,
  riskEntryId,
  variant = "destructive",
  className,
}: {
  worksiteId?: string | null
  riskEntryId?: string | null
  variant?: "destructive" | "secondary"
  className?: string
}) {
  const params = new URLSearchParams()
  if (worksiteId) params.set("faena", worksiteId)
  if (riskEntryId) params.set("riesgo", riskEntryId)
  const query = params.toString()
  return (
    <Button asChild variant={variant} className={className}>
      <Link href={`/prevencion/riesgo-inminente/declarar${query ? `?${query}` : ""}`}>
        <Warning size={16} weight="bold" aria-hidden />
        Declarar riesgo grave e inminente
      </Link>
    </Button>
  )
}
