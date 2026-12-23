"use client"

import * as React from "react"
import Link from "next/link"
import type { PdtpSheetView } from "@/lib/services/prevention-pdtp"
import type { PdtpPeriod } from "@/lib/services/pdtp/period"
import { countOf, MONTH_LABELS } from "@/lib/utils"
import { PdtpEvidenceThumbs } from "./pdtp-evidence-thumbs"
import { MetaBadge } from "@/components/states/state-badge"
import { PdtpExecutionStatusBadge } from "./pdtp-sheet-table-ui"

type Execution = PdtpSheetView["activities"][number]["executions"][number]

/** Lo que el formulario de verificación dejó por resolver en esta ejecución. */
function PdtpExecutionBadges({ exec }: { exec: Pick<Execution, "noCumpleCount" | "actionsPending" | "actionsOverdue"> }) {
  return (
    <>
      {exec.noCumpleCount > 0 && <MetaBadge meta={{ label: countOf(exec.noCumpleCount, "ítem no cumple", "ítems no cumplen"), variant: "warning" }} />}
      {exec.actionsOverdue > 0 && <MetaBadge meta={{ label: countOf(exec.actionsOverdue, "acción vencida", "acciones vencidas"), variant: "danger" }} />}
      {exec.actionsPending > 0 && <MetaBadge meta={{ label: countOf(exec.actionsPending, "acción pendiente", "acciones pendientes"), variant: "outline" }} />}
    </>
  )
}

function ExecutionRecord({ exec, programId }: { exec: Execution; programId: string }) {
  const month = MONTH_LABELS[exec.month - 1]
  return (
    <div className="rounded border border-[var(--color-border)] bg-[var(--color-surface-2)] px-2 py-1.5">
      <div className="mb-1 flex items-center gap-2 text-2xs text-[var(--color-text-subtle)]">
        <span className="font-mono">{month} · Sem {exec.week}</span>
        <span>·</span>
        <span>{exec.executedQuantity}</span>
        <PdtpExecutionStatusBadge status={exec.status} />
      </div>
      {exec.status === "rejected" && exec.rejectionReason && (
        <p className="mb-1 line-clamp-2 text-2xs text-[var(--color-text)]" title={exec.rejectionReason}>Motivo: {exec.rejectionReason}</p>
      )}
      <PdtpEvidenceThumbs evidenceUrl={exec.evidenceUrl} evidencePhotos={exec.evidencePhotos} evidenceText={exec.evidenceText} />
      <div className="mt-1 flex flex-wrap items-center gap-1.5">
        <Link
          href={`/prevencion/pdtp/${programId}/ejecucion/${exec.id}`}
          className="inline-flex min-h-6 items-center text-2xs font-medium text-[var(--color-primary)] hover:underline pointer-coarse:min-h-11"
        >
          Ver verificación<span className="sr-only"> de {month} semana {exec.week}</span><span aria-hidden>&nbsp;→</span>
        </Link>
        <PdtpExecutionBadges exec={exec} />
      </div>
    </div>
  )
}

/**
 * Registros de una actividad bajo su nombre. Con `period` (vista semanal) deja a
 * la vista los de esa semana y los rechazados, que alguien tiene que corregir;
 * el resto del año va plegado. Con un programa real una actividad semanal junta
 * cuarenta registros y la vista «Esta semana» medía miles de píxeles.
 */
export function PdtpExecutionRecords({ executions, programId, period, defaultOpen = false }: {
  executions: Execution[]
  programId: string
  period?: Pick<PdtpPeriod, "month" | "week">
  /** Quien llegó a ver los registros de esta actividad no tiene que desplegarlos. */
  defaultOpen?: boolean
}) {
  const isOpen = (exec: Execution) => period !== undefined
    && (exec.status === "rejected" || (exec.month === period.month && exec.week === period.week))
  // Lo rechazado va primero: es lo único de la lista que pide hacer algo.
  const ordered = [...executions].sort((a, b) => Number(b.status === "rejected") - Number(a.status === "rejected"))
  const visible = ordered.filter(isOpen)
  const folded = ordered.filter((exec) => !isOpen(exec))
  // Lo plegado no se dibuja hasta abrirlo: la lista va dos veces (fila y tarjeta) y una actividad semanal junta cuarenta.
  const [open, setOpen] = React.useState(defaultOpen)
  if (executions.length === 0) return null
  return (
    <div className="mt-2 space-y-2">
      {visible.map((exec) => <ExecutionRecord key={exec.id} exec={exec} programId={programId} />)}
      {folded.length > 0 && (
        <details className="text-2xs" open={open} onToggle={(event) => setOpen(event.currentTarget.open)}>
          <summary className="cursor-pointer py-1 text-[var(--color-text-muted)] hover:text-[var(--color-text)] pointer-coarse:py-3.5">
            Ver {countOf(folded.length, "registro")}{visible.length > 0 ? " más" : ""} del año
          </summary>
          {open && (
            <div className="mt-1 space-y-2">
              {folded.map((exec) => <ExecutionRecord key={exec.id} exec={exec} programId={programId} />)}
            </div>
          )}
        </details>
      )}
    </div>
  )
}
