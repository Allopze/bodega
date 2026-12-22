import Link from "next/link"
import { Card } from "@/components/ui/card"
import { MetaBadge } from "@/components/states/state-badge"
import { pdtpProgramStatusLabel, pdtpProgramStatusVariant } from "@/lib/prevention/pdtp"
import { formatDate } from "@/lib/utils"
import type { PdtpProgramVersionHistoryRow } from "@/lib/services/pdtp/program-history"

/**
 * PRG-18 (art. 8 inc. 3 DS 44; FUF 10 g): cada versión del programa con la
 * fecha en que rige y las decisiones de aprobación, con quién firmó y cuándo.
 * Reemplaza el «Aprobada» sin fecha de la ficha; el detalle de lo que cambió
 * en cada versión está en el control de cambios, al final de la página.
 */
export function ProgramVersionHistoryCard({
  rows,
  currentProgramId,
}: {
  rows: PdtpProgramVersionHistoryRow[]
  currentProgramId: string
}) {
  if (rows.length === 0) return null
  return (
    <Card as="section" aria-labelledby="program-version-history-title" className="p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="program-version-history-title" className="text-sm font-semibold text-[var(--color-text)]">
          Versiones del programa y sus firmas
        </h2>
        <a href="#control-de-cambios" className="inline-flex min-h-6 items-center text-xs font-medium text-[var(--color-primary-ink)] underline pointer-coarse:min-h-11">
          Ver historial de cambios
        </a>
      </div>
      {rows.length > 1 && (
        <p className="mt-1 text-sm text-[var(--color-text-muted)]">Cada versión conserva sus registros y sus firmas.</p>
      )}
      <ol className="mt-3 divide-y divide-[var(--color-border)]">
        {rows.map((row) => (
          <li key={row.programId} className="py-2.5 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-medium text-[var(--color-text)]">
                {row.programId === currentProgramId ? `Versión ${row.version}` : (
                  <Link href={`/prevencion/pdtp/${row.programId}`} className="underline">Versión {row.version}</Link>
                )}
              </span>
              <MetaBadge meta={{ label: pdtpProgramStatusLabel(row.status), variant: pdtpProgramStatusVariant(row.status) }} />
              <span className="text-xs text-[var(--color-text-muted)]">
                {row.activatedAt ? `Rige desde el ${formatDate(row.activatedAt)}` : `Creada el ${formatDate(row.createdAt)}`}
              </span>
            </div>
            {row.decisions.length === 0 ? (
              <p className="mt-1 text-xs text-[var(--color-text-muted)]">Sin firmas registradas todavía.</p>
            ) : (
              <ul className="mt-1 space-y-0.5 text-xs text-[var(--color-text-muted)]">
                {row.decisions.map((decision, index) => (
                  <li key={`${decision.stepLabel}-${decision.decidedAt}-${index}`}>
                    {decision.decision === "approved" ? "Aprobada" : "Rechazada"} en «{decision.stepLabel}» por {decision.actorName}
                    {decision.actingAs ? " como representante legal" : ""}, el {formatDate(decision.decidedAt)}.
                  </li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </ol>
    </Card>
  )
}
