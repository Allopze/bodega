"use client"

import { CheckCircle, X } from "@phosphor-icons/react"
import { Button } from "@/components/ui/button"
import { PDTP_BATCH_APPROVAL_LIMIT } from "@/lib/prevention/pdtp"
import { countOf } from "@/lib/utils"

/**
 * Barra de las semanas elegidas. Mismo patrón que `aprobaciones/bulk-approve-bar.tsx`:
 * aparece sólo con selección, es `sticky` al pie del pozo del shell y aprueba con
 * un clic, sin confirmación (es la vía rápida de quien ya revisó la evidencia).
 */
export function BatchApprovalBar({ count, worksiteName, otherWorksites, pending, onApprove, onClear }: {
  count: number
  worksiteName: string
  /** Hay semanas de otras faenas en la lista: conviene decir por qué no se pueden marcar. */
  otherWorksites: boolean
  pending: boolean
  onApprove: () => void
  onClear: () => void
}) {
  const excess = count - PDTP_BATCH_APPROVAL_LIMIT
  const label = countOf(count, "semana elegida", "semanas elegidas")
  return (
    <>
      {/* Permanece montado: un `aria-live` recién creado no se anuncia. */}
      <p className="sr-only" role="status" aria-live="polite">{count > 0 ? `${label} de ${worksiteName}` : ""}</p>
      {count > 0 && (
        <div
          role="region"
          aria-label="Aprobar las semanas elegidas"
          className="sticky bottom-0 z-30 -mx-4 mt-2 border-t border-[var(--color-border)] bg-[var(--color-surface)] px-4 py-3 shadow-[var(--shadow-lg)] md:-mx-8 md:px-8"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0 text-sm text-[var(--color-text)]">
              <p><span className="font-medium">{label}</span> de {worksiteName}</p>
              {excess > 0 ? (
                <p className="text-xs text-[var(--color-warning-ink)]">Se aprueban hasta {PDTP_BATCH_APPROVAL_LIMIT} a la vez: desmarca {excess}.</p>
              ) : otherWorksites && (
                <p className="text-xs text-[var(--color-text-muted)]">Para elegir de otra faena, aprueba éstas o quita la selección.</p>
              )}
            </div>
            <div className="flex items-center gap-2">
              <Button type="button" variant="ghost" size="sm" disabled={pending} onClick={onClear}>
                <X size={14} />
                Quitar selección
              </Button>
              <Button type="button" variant="primary" size="sm" disabled={pending || excess > 0} onClick={onApprove}>
                <CheckCircle size={14} weight="bold" />
                {pending ? "Aprobando…" : `Aprobar ${count}`}
              </Button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
