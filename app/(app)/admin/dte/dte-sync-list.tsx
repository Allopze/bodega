"use client"

import { formatDateTime } from "@/lib/utils"
import { syncStatusLabel } from "@/lib/services/billing/labels"
import { MetaBadge, type StateMetaInput } from "@/components/states/state-badge"
import { parseDteFailure } from "@/components/admin/dte-labels"
import { DataTable } from "@/components/ui/data-table"
import type { ColumnDef } from "@/components/ui/data-table.types"
import { EmptyState } from "@/components/ui/empty-state"
import { formatPeriodOption } from "@/components/ui/period-picker"
import { ResponsiveDataListCard, ResponsiveDataListField } from "@/components/ui/responsive-data-list"
import { TableCell, TableRow } from "@/components/ui/table"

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

const COLUMNS: ColumnDef<DteSyncRunRow>[] = [
  { key: "periodo", label: "Período", sortable: true },
  { key: "startedAt", label: "Fecha", sortable: true },
  { key: "status", label: "Estado", sortable: true },
  { key: "reconciliationStatus", label: "Conciliación", sortable: true },
  { key: "trigger", label: "Origen", sortable: true },
  { key: "rowsSeen", label: "Vistos", sortable: true, numeric: true },
  { key: "rowsInserted", label: "Nuevos", sortable: true, numeric: true },
  { key: "rowsUpdated", label: "Actualizados", sortable: true, numeric: true },
]

export function DteSyncList({ runs }: { runs: DteSyncRunRow[] }) {
  if (runs.length === 0) {
    return (
      <EmptyState
        title="Sin corridas registradas"
        description="Aparecerán aquí cuando se ejecute la sincronización, a mano o programada."
        className="rounded-[var(--radius-xl)] border border-[var(--color-border)] bg-[var(--color-surface)] shadow-[var(--shadow-card)]"
      />
    )
  }
  const rows = runs as (DteSyncRunRow & Record<string, unknown>)[]
  return (
    <DataTable
      caption="Corridas de sincronización DTE y su conciliación"
      columns={COLUMNS}
      rows={rows}
      searchKeys={["periodo", "status", "trigger"]}
      pageSize={10}
      hideDensityToggle
      renderMobileCard={(row) => {
        const run = row as DteSyncRunRow
        return (
          <ResponsiveDataListCard
            key={run.id}
            title={formatPeriodOption(run.periodo)}
            description={formatDateTime(run.startedAt)}
            status={<MetaBadge meta={syncStatusLabel(run.status)} />}
          >
            <ResponsiveDataListField label="Conciliación">
              <MetaBadge meta={reconciliationMeta(run.reconciliationStatus)} />
            </ResponsiveDataListField>
            <ResponsiveDataListField label="Origen">{TRIGGER_LABELS[run.trigger]}</ResponsiveDataListField>
            <ResponsiveDataListField label="Vistos">{run.rowsSeen}</ResponsiveDataListField>
            <ResponsiveDataListField label="Nuevos">{run.rowsInserted}</ResponsiveDataListField>
            <ResponsiveDataListField label="Actualizados">{run.rowsUpdated}</ResponsiveDataListField>
            {(run.error || run.reconciliationError) && (
              <div className="col-span-2">
                <DteFailureText raw={run.error} />
                <DteFailureText raw={run.reconciliationError} />
              </div>
            )}
          </ResponsiveDataListCard>
        )
      }}
      renderRow={(row) => {
        const run = row as DteSyncRunRow
        // Mismo vocabulario visual que /facturacion/sincronizacion
        // (UI/UX 2026-08-05, M3): un solo estilo de chip para el mismo concepto.
        const statusInfo = syncStatusLabel(run.status)
        return (
          <TableRow key={run.id} className="transition-colors duration-[var(--duration-fast)] hover:bg-[var(--color-primary-tint)]">
            {/* Mismo formato que el selector de mes de arriba («Julio de 2026»), no «2026-07». */}
            <TableCell className="whitespace-nowrap font-medium text-[var(--color-text)]">{formatPeriodOption(run.periodo)}</TableCell>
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
      }}
    />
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
