"use client"

import Link from "next/link"
import { StateBadge } from "@/components/states/state-badge"
import { DataTable, type ColumnDef } from "@/components/ui/data-table"
import { ResponsiveDataListCard, ResponsiveDataListField } from "@/components/ui/responsive-data-list"
import { TableCell, TableRow } from "@/components/ui/table"
import { formatCLP, formatDate, formatDateTime } from "@/lib/utils"

export interface ServiceHistoryRow {
  requestItemId: string
  requestId: string
  requestCode: string
  serviceName: string
  itemStatus: string
  requestedAt: string
  requesterName: string | null
  orderId: string | null
  orderCode: string | null
  subtotal: number | null
  costRecordedAt: string | null
}

const COLUMNS: ColumnDef[] = [
  { key: "serviceName", label: "Servicio", sortable: true },
  { key: "requestCode", label: "Solicitud" },
  { key: "itemStatus", label: "Estado" },
  { key: "orderCode", label: "Orden" },
  { key: "subtotal", label: "Costo", numeric: true },
]

/** Costo desconocido ≠ $0: mientras no se registre, se dice. */
function CostCell({ record }: { record: ServiceHistoryRow }) {
  if (record.orderId === null) return <span className="text-xs text-[var(--color-text-subtle)]">—</span>
  if (record.subtotal === null) return <span className="text-xs text-[var(--color-warning-ink)]">Costo pendiente</span>
  return (
    <>
      <span className="font-mono text-sm tabular-nums text-[var(--color-text)]">{formatCLP(record.subtotal)}</span>
      {record.costRecordedAt && (
        <p className="text-2xs text-[var(--color-text-subtle)]">registrado {formatDateTime(record.costRecordedAt)}</p>
      )}
    </>
  )
}

function OrderLink({ record }: { record: ServiceHistoryRow }) {
  return record.orderId && record.orderCode ? (
    <Link href={`/compras/${record.orderId}`} className="font-mono text-xs text-[var(--color-primary)] hover:underline">{record.orderCode}</Link>
  ) : (
    <span className="text-xs text-[var(--color-text-subtle)]">Sin OC</span>
  )
}

/**
 * Historial de intervenciones del equipo. Es un componente de cliente porque
 * `DataTable` recibe funciones de render y la ficha es una página de servidor.
 */
export function EquipmentServiceHistory({ history }: { history: ServiceHistoryRow[] }) {
  return <DataTable
    caption="Historial de servicios del equipo"
    columns={COLUMNS}
    rows={history}
    searchKeys={["serviceName", "requestCode", "orderCode", "requesterName"]}
    hideDensityToggle
    pageSize={20}
    emptyTitle="Sin intervenciones registradas"
    emptyDescription="Aquí aparecerán las mantenciones y calibraciones que se soliciten para este equipo."
    renderMobileCard={(record) => (
      <ResponsiveDataListCard
        key={record.requestItemId}
        title={record.serviceName}
        description={`${formatDate(record.requestedAt)}${record.requesterName ? ` · ${record.requesterName}` : ""}`}
        status={<StateBadge state={record.itemStatus} entity="item" size="sm" />}
      >
        <ResponsiveDataListField label="Solicitud">
          <Link href={`/solicitudes/${record.requestId}`} className="font-mono text-[var(--color-primary)] hover:underline">{record.requestCode}</Link>
        </ResponsiveDataListField>
        <ResponsiveDataListField label="Orden"><OrderLink record={record} /></ResponsiveDataListField>
        <ResponsiveDataListField label="Costo" className="col-span-2"><CostCell record={record} /></ResponsiveDataListField>
      </ResponsiveDataListCard>
    )}
    renderRow={(record) => (
      <TableRow key={record.requestItemId}>
        <TableCell>
          <p className="text-sm font-medium text-[var(--color-text)]">{record.serviceName}</p>
          <p className="text-xs text-[var(--color-text-subtle)]">
            {formatDate(record.requestedAt)}
            {record.requesterName ? ` · ${record.requesterName}` : ""}
          </p>
        </TableCell>
        <TableCell>
          <Link href={`/solicitudes/${record.requestId}`} className="font-mono text-xs text-[var(--color-primary)] hover:underline">{record.requestCode}</Link>
        </TableCell>
        <TableCell><StateBadge state={record.itemStatus} entity="item" size="sm" /></TableCell>
        <TableCell><OrderLink record={record} /></TableCell>
        <TableCell className="text-right"><CostCell record={record} /></TableCell>
      </TableRow>
    )}
  />
}
