"use client"

import { Clock, CheckCircle, XCircle, CloudCheck, WarningCircle } from "@phosphor-icons/react/dist/ssr"
import { formatBytes } from "@/lib/format-bytes"
import { formatDateTime } from "@/lib/utils"
import { Tooltip } from "@/components/ui/tooltip"
import { DataTable } from "@/components/ui/data-table"
import type { ColumnDef } from "@/components/ui/data-table.types"
import { ResponsiveDataListCard, ResponsiveDataListField } from "@/components/ui/responsive-data-list"
import { TableCell, TableRow } from "@/components/ui/table"

interface BackupRow {
  id: string
  date: string
  startedAt: string
  completedAt: string | null
  status: "success" | "failed" | "running"
  trigger: "cron" | "manual" | "deploy"
  pgSizeBytes: number | null
  storageSizeBytes: number | null
  configSizeBytes: number | null
  totalSizeBytes: number | null
  cloudreveUploaded: boolean | null
  manifestSha256: string | null
  errorMessage: string | null
  appVersion: string | null
}

interface Props {
  backups: BackupRow[]
}

const STATUS_ICONS = {
  success: { icon: CheckCircle, color: "text-[var(--color-success-ink)]", label: "Exitoso" },
  failed: { icon: XCircle, color: "text-[var(--color-danger-ink)]", label: "Fallido" },
  running: { icon: Clock, color: "text-[var(--color-warning-ink)]", label: "En progreso" },
} as const

const TRIGGER_LABELS = {
  cron: "Programado",
  manual: "Manual",
  deploy: "Despliegue",
} as const

const COLUMNS: ColumnDef<BackupRow>[] = [
  { key: "startedAt", label: "Fecha", sortable: true },
  { key: "status", label: "Estado", sortable: true },
  { key: "trigger", label: "Origen", sortable: true },
  { key: "pgSizeBytes", label: "Base de datos", sortable: true },
  { key: "storageSizeBytes", label: "Archivos", sortable: true },
  { key: "totalSizeBytes", label: "Total", sortable: true },
  { key: "cloudreveUploaded", label: "En Cloudreve", sortable: false },
  { key: "manifestSha256", label: "Huella", sortable: false },
]

function StatusCell({ backup }: { backup: BackupRow }) {
  const statusInfo = STATUS_ICONS[backup.status]
  const StatusIcon = statusInfo.icon
  return (
    <>
      <span className="inline-flex items-center gap-1 text-sm">
        <StatusIcon size={14} className={statusInfo.color} aria-hidden />
        <span className={statusInfo.color}>{statusInfo.label}</span>
      </span>
      {backup.errorMessage && (
        /* La causa del fallo vivía **sólo** en el `title` de un icono: invisible
           con teclado y en un teléfono. Es un diagnóstico —lo que un
           administrador viene a buscar cuando un respaldo falla—, así que
           necesita ser alcanzable. `Tooltip` responde a foco, y el `button` lo
           hace enfocable con un nombre propio. */
        <Tooltip content={backup.errorMessage} side="top">
          <button
            type="button"
            aria-label={`Ver el error de este respaldo: ${backup.errorMessage}`}
            className="ml-1 inline-flex items-center rounded-(--radius-sm) text-xs text-[var(--color-text-muted)]"
          >
            <WarningCircle size={12} className="inline text-[var(--color-warning-ink)]" />
          </button>
        </Tooltip>
      )}
    </>
  )
}

function CloudreveCell({ backup }: { backup: BackupRow }) {
  return backup.cloudreveUploaded ? (
    <span className="inline-flex items-center gap-1 text-[var(--color-success-ink)]">
      <CloudCheck size={14} aria-hidden />
      <span className="sr-only">Subido a Cloudreve</span>
    </span>
  ) : (
    <span className="text-xs text-[var(--color-text-faint)]" aria-label="No subido a Cloudreve">—</span>
  )
}

export function BackupsList({ backups }: Props) {
  // Sin respaldos no hay historial que mostrar: el aviso de la página ya lo dice una sola vez.
  if (backups.length === 0) return null
  const rows = backups as (BackupRow & Record<string, unknown>)[]

  return (
    <DataTable
      caption="Respaldos ejecutados y su estado de almacenamiento"
      columns={COLUMNS}
      rows={rows}
      searchKeys={["startedAt", "status", "trigger"]}
      pageSize={10}
      hideDensityToggle
      renderMobileCard={(row) => {
        const b = row as BackupRow
        return (
          <ResponsiveDataListCard
            key={b.id}
            title={formatDateTime(b.startedAt)}
            status={<StatusCell backup={b} />}
          >
            <ResponsiveDataListField label="Origen">{TRIGGER_LABELS[b.trigger]}</ResponsiveDataListField>
            <ResponsiveDataListField label="Total">{formatBytes(b.totalSizeBytes)}</ResponsiveDataListField>
            <ResponsiveDataListField label="Base de datos">{formatBytes(b.pgSizeBytes)}</ResponsiveDataListField>
            <ResponsiveDataListField label="Archivos">{formatBytes(b.storageSizeBytes)}</ResponsiveDataListField>
            <ResponsiveDataListField label="En Cloudreve"><CloudreveCell backup={b} /></ResponsiveDataListField>
          </ResponsiveDataListCard>
        )
      }}
      renderRow={(row) => {
        const b = row as BackupRow
        return (
          <TableRow key={b.id} className="transition-colors duration-[var(--duration-fast)] hover:bg-[var(--color-primary-tint)]">
            <TableCell className="whitespace-nowrap font-medium text-[var(--color-text)]">
              {formatDateTime(b.startedAt)}
            </TableCell>
            <TableCell className="whitespace-nowrap"><StatusCell backup={b} /></TableCell>
            <TableCell className="whitespace-nowrap text-[var(--color-text-muted)]">{TRIGGER_LABELS[b.trigger]}</TableCell>
            <TableCell className="whitespace-nowrap text-[var(--color-text-muted)]">{formatBytes(b.pgSizeBytes)}</TableCell>
            <TableCell className="whitespace-nowrap text-[var(--color-text-muted)]">{formatBytes(b.storageSizeBytes)}</TableCell>
            <TableCell className="whitespace-nowrap font-medium text-[var(--color-text)]">{formatBytes(b.totalSizeBytes)}</TableCell>
            <TableCell className="whitespace-nowrap"><CloudreveCell backup={b} /></TableCell>
            <TableCell className="whitespace-nowrap">
              {b.manifestSha256 ? (
                <code className="rounded bg-[var(--color-surface-2)] px-1.5 py-0.5 font-mono text-xs text-[var(--color-text-muted)]">
                  {b.manifestSha256}…
                </code>
              ) : (
                <span className="text-xs text-[var(--color-text-faint)]">—</span>
              )}
            </TableCell>
          </TableRow>
        )
      }}
    />
  )
}
