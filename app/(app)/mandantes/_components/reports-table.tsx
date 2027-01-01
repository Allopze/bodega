"use client"

import * as React from "react"
import { Badge } from "@/components/ui/badge"
import { cardSurface } from "@/components/ui/card"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { DataTable, type ColumnDef } from "@/components/ui/data-table"
import { RowActions } from "@/components/ui/row-actions"
import { TableCell, TableRow } from "@/components/ui/table"
import { formatBytes } from "@/lib/format-bytes"
import { useOperation } from "@/lib/hooks/use-operation"
import type { StaffReport } from "@/lib/services/client-portal/reports"
import { cn, formatDate, formatDateTime } from "@/lib/utils"
import { withdrawReportAction } from "../actions"

const COLUMNS: ColumnDef<StaffReport>[] = [
  { key: "title", label: "Informe", sortable: true },
  { key: "scopeLabel", label: "Corresponde a", sortable: true },
  { key: "publishedAt", label: "Subido", sortable: true },
  { key: "openings", label: "Quién lo abrió", sortable: true, sortValue: (row) => row.openings[0]?.lastAt },
  { key: "actions", label: "", toggleable: false, width: "w-12" },
]

function Title({ report }: { report: StaffReport }) {
  return (
    <>
      <span className="flex flex-wrap items-center gap-2">
        <a href={`/api/mandantes/informes/${report.id}`} target="_blank" rel="noopener noreferrer" className="text-sm font-medium text-[var(--color-text)] hover:underline">{report.title}</a>
        {report.withdrawnAt && <Badge variant="outline" size="sm">Retirado el {formatDate(report.withdrawnAt)}</Badge>}
      </span>
      <span className="block text-xs break-words text-[var(--color-text-muted)]">{report.fileName} ({formatBytes(report.fileSize)})</span>
    </>
  )
}

function Openings({ openings }: { openings: StaffReport["openings"] }) {
  if (openings.length === 0) return <p className="text-sm text-[var(--color-text-subtle)]">Nadie todavía</p>
  return (
    <ul className="space-y-0.5 text-sm text-[var(--color-text)]">
      {openings.map((opening) => <li key={opening.name}>{opening.name}, <span className="tabular-nums text-[var(--color-text-muted)]">{formatDateTime(opening.lastAt)}</span></li>)}
    </ul>
  )
}

/** `canUpload` = arriba está el botón «Subir informe»; sin él, `canPublish` todavía puede retirar los que hay. */
export function ReportsTable({ reports, canPublish, canUpload, clientName }: { reports: StaffReport[]; canPublish: boolean; canUpload: boolean; clientName: string }) {
  const [withdrawing, setWithdrawing] = React.useState<StaffReport | null>(null)
  const operation = useOperation({ feedback: "toast" })
  const actions = (report: StaffReport) => (
    <RowActions
      label={`informe ${report.title}`}
      actions={[{ label: "Retirar del portal", tone: "danger", hidden: !canPublish || !!report.withdrawnAt, onSelect: () => setWithdrawing(report) }]}
    />
  )

  return (
    <>
      <DataTable
        caption="Informes"
        columns={COLUMNS}
        rows={reports}
        searchKeys={["title", "fileName", "scopeLabel"]}
        explainEmptySearch
        emptyTitle="Todavía no hay informes"
        emptyDescription={canUpload ? "Sube el primero con el botón de arriba: el mandante lo ve al instante." : `${clientName} no ha recibido ninguno.`}
        renderRow={(report) => (
          <TableRow key={report.id}>
            <TableCell><Title report={report} /></TableCell>
            <TableCell>{report.scopeLabel}</TableCell>
            <TableCell>
              <p className="tabular-nums">{formatDate(report.publishedAt)}</p>
              <p className="text-xs text-[var(--color-text-muted)]">{report.publishedByName}</p>
            </TableCell>
            <TableCell><Openings openings={report.openings} /></TableCell>
            <TableCell>{actions(report)}</TableCell>
          </TableRow>
        )}
        renderMobileCard={(report) => (
          <div key={report.id} className={cn(cardSurface(), "flex items-start justify-between gap-3 p-4")}>
            <div className="min-w-0 space-y-2">
              <div><Title report={report} /></div>
              <p className="text-sm text-[var(--color-text-muted)]">{report.scopeLabel}. Subido el {formatDate(report.publishedAt)}.</p>
              <Openings openings={report.openings} />
            </div>
            {actions(report)}
          </div>
        )}
      />
      <ConfirmDialog
        open={withdrawing !== null}
        onOpenChange={(open) => { if (!open) setWithdrawing(null) }}
        title="Retirar el informe"
        description={`${clientName} deja de ver «${withdrawing?.title ?? ""}» en su portal. Quien ya lo descargó conserva su copia.`}
        confirmLabel="Retirar"
        loading={operation.pending}
        onConfirm={() => operation.run(() => withdrawReportAction(withdrawing!.id), () => setWithdrawing(null))}
      />
    </>
  )
}
