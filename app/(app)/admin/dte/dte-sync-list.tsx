import { Archive } from "@phosphor-icons/react/dist/ssr"
import { formatDateTime } from "@/lib/utils"
import { syncStatusLabel } from "@/lib/services/billing/labels"
import { MetaBadge, type StateMetaInput } from "@/components/states/state-badge"
import { parseDteFailure } from "@/components/admin/dte-labels"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRoot, TableRow } from "@/components/ui/table"

export interface DteSyncRunRow {
  id: string
  periodo: string
  trigger: "manual" | "cron"
  status: "running" | "success" | "partial" | "failed"
  /** Motivo ya redactado de una corrida parcial o fallida. */
  error: string | null
  reconciliationStatus: "not_run" | "success" | "partial" | "failed"
  reconciliationError: string | null
  rowsSeen: number
  rowsInserted: number
  rowsUpdated: number
  startedAt: string
  finishedAt: string | null
}

const TRIGGER_LABELS = { manual: "Manual", cron: "Programado" } as const

export function DteSyncList({ runs }: { runs: DteSyncRunRow[] }) {
  if (runs.length === 0) {
    return (
      <section className="rounded-[var(--radius-xl)] border border-[var(--color-border)] bg-[var(--color-surface)] px-5 py-10 text-center shadow-[var(--shadow-card)]">
        <Archive size={32} className="mx-auto text-[var(--color-text-faint)]" />
        <h2 className="mt-3 text-h3 text-[var(--color-text)]">Sin corridas registradas</h2>
        <p className="mt-1 text-sm text-[var(--color-text-muted)]">
          Aparecerán aquí cuando se ejecute la sincronización (manual o por el cron mensual).
        </p>
      </section>
    )
  }
  return (
    <section className="overflow-hidden rounded-[var(--radius-xl)] border border-[var(--color-border)] bg-[var(--color-surface)] shadow-[var(--shadow-card)]">
      <div className="overflow-x-auto">
        <TableRoot framed={false}>
        <Table className="text-left">
          <caption className="sr-only">Corridas de sincronización DTE y su conciliación</caption>
          <TableHeader>
            <TableRow>
              <TableHead>Período</TableHead><TableHead>Fecha</TableHead><TableHead>Estado</TableHead><TableHead>Conciliación</TableHead>
              <TableHead>Origen</TableHead><TableHead>Vistos</TableHead><TableHead>Nuevos</TableHead><TableHead>Actualizados</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {runs.map((run) => {
              // Mismo vocabulario visual que /facturacion/sincronizacion
              // (UI/UX 2026-08-05, M3): un solo estilo de chip para el mismo concepto.
              const statusInfo = syncStatusLabel(run.status)
              return (
                <TableRow key={run.id} className="transition-colors duration-[var(--duration-fast)] hover:bg-[var(--color-primary-tint)]">
                  <TableCell className="whitespace-nowrap font-medium text-[var(--color-text)]">{run.periodo}</TableCell>
                  <TableCell className="whitespace-nowrap text-[var(--color-text-muted)]">{formatDateTime(run.startedAt)}</TableCell>
                  <TableCell>
                    <MetaBadge meta={statusInfo} />
                    <DteFailureText raw={run.error} />
                  </TableCell>
                  <TableCell className="whitespace-nowrap">
                    <MetaBadge meta={reconciliationMeta(run.reconciliationStatus)} />
                    <DteFailureText raw={run.reconciliationError} />
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-[var(--color-text-muted)]">{TRIGGER_LABELS[run.trigger]}</TableCell>
                  <TableCell className="whitespace-nowrap font-mono tabular-nums text-[var(--color-text-muted)]">{run.rowsSeen}</TableCell>
                  <TableCell className="whitespace-nowrap font-mono tabular-nums text-[var(--color-text)]">{run.rowsInserted}</TableCell>
                  <TableCell className="whitespace-nowrap font-mono tabular-nums text-[var(--color-text-muted)]">{run.rowsUpdated}</TableCell>
                </TableRow>
              )
            })}
          </TableBody>
        </Table>
        </TableRoot>
      </div>
    </section>
  )
}

/**
 * UIUX-33: la causa en español con la acción, y el código en el `title` (y no
 * en la celda). Un texto ya redactado se muestra tal cual.
 */
function DteFailureText({ raw }: { raw: string | null }) {
  const failure = parseDteFailure(raw)
  if (!failure) return null
  const { summary, action } = failure.label
  return (
    <p
      className="mt-1 max-w-[40ch] text-xs text-[var(--color-text-muted)]"
      title={failure.code ?? undefined}
    >
      {summary}
      {action && <span className="block text-[var(--color-text-subtle)]">{action}</span>}
    </p>
  )
}

function reconciliationMeta(status: DteSyncRunRow["reconciliationStatus"]): StateMetaInput {
  switch (status) {
    case "success": return { label: "Conciliada", variant: "success" }
    case "partial": return { label: "Parcial", variant: "warning" }
    case "failed": return { label: "Fallida", variant: "danger" }
    default: return { label: "No ejecutada", variant: "neutral" }
  }
}
