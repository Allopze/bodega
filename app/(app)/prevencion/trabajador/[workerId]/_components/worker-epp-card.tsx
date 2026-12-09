import Link from "next/link"
import { MetaBadge } from "@/components/states/state-badge"
import { Card } from "@/components/ui/card"
import { EmptyState } from "@/components/ui/empty-state"
import { EPP_GAP_TYPE_LABELS, eppEnforcementLabel, type EppCoverageGap } from "@/lib/prevention/epp"
import { SIGNATURE_METHOD_LABELS } from "@/lib/prevention/signatures"
import type { WorkerEppDeliveryLine } from "@/lib/services/prevention-worker-folder"
import { formatDate } from "@/lib/utils"

/**
 * PER-11: EPP de la persona en la ficha, sin salir de ella: lo que le falta
 * contra los requisitos que le aplican y lo que se le ha entregado, con marca,
 * modelo, certificación y la firma de quien recibió (PER-09). Se arma con los
 * datos que ya trae la ficha; no consulta nada por su cuenta.
 */
export function WorkerEppCard({ gaps, deliveries, canViewRequirements }: {
  gaps: EppCoverageGap[] | null
  deliveries: WorkerEppDeliveryLine[] | null
  canViewRequirements: boolean
}) {
  return (
    <Card variant="floating" as="section" id="epp" aria-labelledby="worker-epp-title" className="mb-4 scroll-mt-4 p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h2 id="worker-epp-title" className="text-base font-semibold text-[var(--color-text)]">EPP de la persona</h2>
        {canViewRequirements && (
          <Link href="/prevencion/epp-preventivo" className="inline-flex min-h-11 items-center text-xs font-medium text-[var(--color-primary-ink)] underline-offset-2 hover:underline sm:min-h-0">
            Ver requisitos de EPP
          </Link>
        )}
      </div>

      {gaps && (
        <div className="mt-3">
          <h3 className="text-sm font-medium text-[var(--color-text)]">Brechas contra los requisitos</h3>
          {gaps.length === 0 ? (
            <p className="mt-1 text-xs text-[var(--color-text-muted)]">Sin brechas: tiene vigente el EPP de los requisitos que le aplican. Si esperabas ver una, revisa que su cargo esté en el catálogo de cargos.</p>
          ) : (
            <ul className="mt-1 divide-y divide-[var(--color-border)]">
              {gaps.map((gap) => (
                <li key={gap.requirementId} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-1.5 text-xs">
                  <span className="min-w-0">
                    <span className="font-medium text-[var(--color-text)]">{gap.eppTypeLabel}</span>
                    <span className="ml-2 text-[var(--color-text-muted)]">
                      {EPP_GAP_TYPE_LABELS[gap.gapType]}{gap.lastDeliveredAt ? ` · última entrega ${formatDate(gap.lastDeliveredAt)}` : ""}
                    </span>
                  </span>
                  <MetaBadge meta={{ label: eppEnforcementLabel(gap.enforcement), variant: gap.enforcement === "blocking" ? "danger" : "warning" }} />
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {deliveries && (
        <div className="mt-4">
          <h3 className="text-sm font-medium text-[var(--color-text)]">EPP entregado</h3>
          {deliveries.length === 0 ? (
            <EmptyState title="Sin entregas de EPP registradas" description="Cuando Bodega le entregue EPP quedará aquí, con su marca, modelo, certificación y firma." />
          ) : (
            <ul className="mt-1 divide-y divide-[var(--color-border)]">
              {deliveries.map((line) => (
                <li key={`${line.deliveryId}-${line.productName}`} className="py-1.5 text-xs">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5">
                    <span className="font-medium text-[var(--color-text)]">{line.productName} × {line.quantity}</span>
                    <span className="text-[var(--color-text-muted)]">{formatDate(line.deliveredAt)} · {line.code}</span>
                  </div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[var(--color-text-muted)]">
                    <span>{[line.brand, line.model].filter(Boolean).join(" · ") || "Sin marca ni modelo registrados"}</span>
                    {line.certification?.trim()
                      ? <span>Certificación: {line.certification}</span>
                      : <MetaBadge meta={{ label: "EPP sin certificación registrada", variant: "warning" }} />}
                    {line.initialLoad && <MetaBadge meta={{ label: "Carga inicial", variant: "outline" }} />}
                    {line.signatureMethod
                      ? <span>Firma: {SIGNATURE_METHOD_LABELS[line.signatureMethod]}</span>
                      : !line.initialLoad && <span>Firma: sin registro (entrega anterior a la firma)</span>}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </Card>
  )
}
