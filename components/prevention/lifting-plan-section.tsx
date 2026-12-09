import { Callout } from "@/components/ui/callout"
import { getLiftingPlanForPermit, getLiftingPlanGaps, liftingUtilizationPct } from "@/lib/services/prevention-lifting"

/**
 * Sección «Plan de izaje» de la ficha de un permiso de trabajo de categoría
 * `izaje` (Tanda 3, CTL-01). Contrato del Paso 0: la línea 3-A la completa
 * (formulario, accesorios, operador/rigger/señalero) y la línea 3-B la monta en
 * la ficha del permiso con estas mismas props.
 *
 * Server Component asíncrono: carga su propio plan.
 */
export interface LiftingPlanSectionProps {
  permitId: string
  worksiteId: string | null
  /** `prevention:lifting:manage` en la faena del permiso. */
  canManage: boolean
  /** El permiso ya está habilitado o cerrado: el plan queda en solo lectura. */
  readOnly?: boolean
}

export async function LiftingPlanSection({ permitId }: LiftingPlanSectionProps) {
  const [plan, gaps] = await Promise.all([getLiftingPlanForPermit(permitId), getLiftingPlanGaps(permitId)])
  if (!plan) {
    return (
      <Callout tone="warning" title="Falta el plan de izaje">
        Sin plan de izaje el permiso no se puede habilitar.
      </Callout>
    )
  }
  const utilization = liftingUtilizationPct(plan)
  return (
    <section aria-label="Plan de izaje" className="space-y-2 text-sm">
      <p>
        {plan.craneDescription} · radio {plan.radiusM} m · utilización {utilization === null ? "sin dato" : `${utilization} %`}
      </p>
      {gaps.length > 0 ? (
        <Callout tone="danger" title="El plan de izaje no permite habilitar el permiso">
          {gaps.join("; ")}.
        </Callout>
      ) : null}
    </section>
  )
}
