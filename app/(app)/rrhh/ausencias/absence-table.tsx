"use client"

import Link from "next/link"
import { AbsenceStatusBadge } from "@/components/hr/absence-status-badge"
import { MetaBadge } from "@/components/states/state-badge"
import { DataTable } from "@/components/ui/data-table"
import type { ColumnDef } from "@/components/ui/data-table.types"
import { TableCell, TableRow } from "@/components/ui/table"
import { absenceLength, absencePeriod } from "@/lib/hr/format"
import type { AbsenceView } from "@/lib/hr/types"
import { formatDate, formatDateRelative } from "@/lib/utils"
import { AskCertificateButton, PendingRowActions } from "./absence-actions"

const BASE_COLUMNS: ColumnDef<AbsenceView>[] = [
  { key: "workerName", label: "Persona" },
  { key: "worksiteName", label: "Faena" },
  { key: "label", label: "Tipo" },
  { key: "startsOn", label: "Cuándo" },
  { key: "businessDays", label: "Duración" },
]

function Identity({ row }: { row: AbsenceView }) {
  return (
    <>
      <Link href={`/rrhh/ausencias/${row.id}`} className="font-medium text-[var(--color-text)] underline-offset-2 hover:underline">
        {row.workerName}
      </Link>
      {row.positionName && <span className="block text-xs text-[var(--color-text-subtle)]">{row.positionName}</span>}
    </>
  )
}

function Waiting({ row }: { row: AbsenceView }) {
  if (!row.requestedAt) return null
  return <span title={formatDate(row.requestedAt)}>{formatDateRelative(row.requestedAt)}</span>
}

function Certificate({ row, canManage }: { row: AbsenceView; canManage: boolean }) {
  if (!row.needsCertificate) return null
  return (
    <span className="mt-1 flex flex-wrap items-center gap-2">
      <MetaBadge meta={{ label: "Falta certificado", variant: "signal" }} size="sm" />
      {canManage && row.can.attachCertificate && <AskCertificateButton absence={row} />}
    </span>
  )
}

export function AbsenceTable({ rows, pending, canManage, pageSize, emptyTitle, emptyDescription, toolbar }: {
  rows: AbsenceView[]
  /** La barra de filtros de la página, para que comparta fila con los controles de la tabla. */
  toolbar?: React.ReactNode
  /** La bandeja «Por resolver»: con desde cuándo esperan y las acciones. */
  pending: boolean
  canManage: boolean
  pageSize: number
  emptyTitle: string
  emptyDescription: string
}) {
  const columns: ColumnDef<AbsenceView>[] = [
    ...BASE_COLUMNS,
    ...(pending
      ? [{ key: "requestedAt", label: "Espera desde" }, { key: "actions", label: "Acciones" }]
      : [{ key: "status", label: "Estado" }]),
  ]

  return (
    <DataTable<AbsenceView>
      toolbar={toolbar}
      caption={pending ? "Ausencias por resolver" : "Ausencias"}
      columns={columns}
      rows={rows}
      searchKeys={["workerName"]}
      disableInternalSearch
      disableSort
      pageSize={pageSize}
      emptyTitle={emptyTitle}
      emptyDescription={emptyDescription}
      renderRow={(row) => (
        <TableRow key={row.id}>
          <TableCell><Identity row={row} /></TableCell>
          <TableCell>{row.worksiteName}</TableCell>
          <TableCell>{row.label}<Certificate row={row} canManage={canManage} /></TableCell>
          <TableCell className="whitespace-nowrap">{absencePeriod(row)}</TableCell>
          <TableCell className="whitespace-nowrap">{absenceLength(row)}</TableCell>
          {pending ? (
            <>
              <TableCell className="whitespace-nowrap"><Waiting row={row} /></TableCell>
              <TableCell><PendingRowActions absence={row} /></TableCell>
            </>
          ) : (
            <TableCell><AbsenceStatusBadge status={row.status} /></TableCell>
          )}
        </TableRow>
      )}
      renderMobileCard={(row) => (
        <div key={row.id} className="space-y-2 rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-4 text-sm">
          <div className="flex items-start justify-between gap-2">
            <div><Identity row={row} /></div>
            {!pending && <AbsenceStatusBadge status={row.status} size="sm" />}
          </div>
          <p>{row.label} <span className="block text-[var(--color-text-muted)]">{absencePeriod(row)}</span></p>
          <p className="text-xs text-[var(--color-text-subtle)]">
            {row.worksiteName}, {absenceLength(row)}
            {pending && row.requestedAt && <>, pedida {formatDateRelative(row.requestedAt).toLowerCase()}</>}
          </p>
          <Certificate row={row} canManage={canManage} />
          {pending && <PendingRowActions absence={row} />}
        </div>
      )}
    />
  )
}
