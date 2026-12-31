"use client"

import Link from "next/link"
import { useRouter } from "next/navigation"
import { DataTable } from "@/components/ui/data-table"
import { MetaBadge } from "@/components/states/state-badge"
import { TableRow, TableCell, TableCellNum } from "@/components/ui/table"
import { formatCLP, cn } from "@/lib/utils"
import { IT_ASSET_STATUS_META } from "@/lib/services/ti/constants"
import { WarrantyBadge } from "./warranty-badge"
import { ArrowRight, Wrench } from "@phosphor-icons/react"
import type { AssetRow } from "./page"
import { cardSurface } from "@/components/ui/card"

const assetName = (row: AssetRow) => [row.brand, row.model].filter(Boolean).join(" ")

// Sin `sortable`: la lista pagina en el servidor y ordenar acá solo ordenaría
// la página cargada. El orden se elige en la barra de filtros (`?orden=`) y lo
// aplica `listAssets` sobre el conjunto completo.
const COLUMNS = [
  { key: "code", label: "Código", width: "w-32" },
  { key: "asset", label: "Activo" },
  { key: "status", label: "Estado", width: "w-36" },
  { key: "worker", label: "Asignado a" },
  { key: "worksite", label: "Faena" },
  { key: "type", label: "Tipo" },
  { key: "warranty", label: "Garantía", width: "w-40" },
  // Costo y Tickets parten ocultos (siguen en "Columnas" y en la ficha): con las
  // diez columnas visibles la tabla medía ~1280px en un pozo de 1126px a 1440 y
  // "Mantenciones" quedaba cortada. Son los dos datos menos operativos del día.
  { key: "cost", label: "Costo", numeric: true, width: "w-28", defaultVisible: false },
  // "Mant." era una abreviatura sin nombre completo (A6): el encabezado es de texto plano.
  { key: "maintenance", label: "Mantenciones", numeric: true, width: "w-32" },
  { key: "tickets", label: "Tickets", numeric: true, width: "w-20", defaultVisible: false },
]

function StatusBadge({ status }: { status: string }) {
  const meta = IT_ASSET_STATUS_META[status]
  if (!meta) return <MetaBadge meta={{ label: status, variant: "default" }} />
  return <MetaBadge meta={{ label: meta.label, variant: meta.variant }} dot />
}

export function AssetTable({ rows, toolbar, emptyAction }: {
  rows: AssetRow[]
  /** La barra de filtros: la tabla le entrega la densidad y sigue montada sin filas, así no se pierde lo que se escribe. */
  toolbar: React.ReactNode
  emptyAction: React.ReactNode
}) {
  const router = useRouter()

  return (
    <DataTable
      toolbar={toolbar}
      emptyTitle="No hay activos con estos filtros"
      emptyDescription="Ningún activo cumple todos los filtros aplicados. Quita alguno para ver más resultados."
      emptyAction={emptyAction}
      caption="Inventario de activos TI"
      columns={COLUMNS}
      rows={rows as unknown as Record<string, unknown>[]}
      searchKeys={[]}
      disableInternalSearch
      disableSort
      renderRow={(raw) => {
        const row = raw as unknown as AssetRow
        const href = `/ti/activos/${row.id}`
        return (
          <TableRow
            key={row.id}
            className="group cursor-pointer"
            // La fila entera navega con el mouse; el teclado y los lectores de
            // pantalla usan el enlace del código (un <tr> con role="link"
            // rompería la semántica de tabla).
            onClick={(event) => {
              if ((event.target as HTMLElement).closest("a,button")) return
              router.push(href)
            }}
          >
            <TableCell className="w-32 whitespace-nowrap">
              <Link href={href} className="font-mono text-xs font-semibold whitespace-nowrap text-[var(--color-primary-ink)] hover:underline">
                {row.code}
              </Link>
            </TableCell>
            <TableCell className="min-w-[14rem]">
              <div className="font-medium text-[var(--color-text)]">{assetName(row) || "—"}</div>
              {row.serialNumber && <div className="text-xs text-[var(--color-text-subtle)]">Serie: {row.serialNumber}</div>}
            </TableCell>
            <TableCell className="w-36"><StatusBadge status={row.status} /></TableCell>
            <TableCell>{row.workerName ?? "—"}</TableCell>
            <TableCell>{row.worksiteName ?? "—"}</TableCell>
            <TableCell>{row.typeName}</TableCell>
            <TableCell className="w-40"><WarrantyBadge endDate={row.warrantyEndDate} /></TableCell>
            <TableCellNum className="w-28">{row.cost != null ? formatCLP(row.cost) : "—"}</TableCellNum>
            <TableCellNum className="w-32">
              <span className="inline-flex items-center justify-end gap-1">
                <Wrench size={11} className="text-[var(--color-text-subtle)]" aria-hidden />
                {row.maintenanceCount}
              </span>
              {row.maintenanceCost > 0 && <div className="text-xs text-[var(--color-text-subtle)]">{formatCLP(row.maintenanceCost)}</div>}
            </TableCellNum>
            <TableCellNum className="w-20">{row.ticketCount}</TableCellNum>
          </TableRow>
        )
      }}
      renderMobileCard={(raw) => {
        const row = raw as unknown as AssetRow
        return (
          <Link key={row.id} href={`/ti/activos/${row.id}`} className={cn(cardSurface(), "flex min-h-11 items-center justify-between gap-3 p-3")}>
            <div className="min-w-0">
              <div className="font-mono text-xs font-semibold text-[var(--color-primary-ink)]">{row.code}</div>
              <div className="text-sm text-[var(--color-text)]">{assetName(row) || row.typeName}</div>
              <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
                <StatusBadge status={row.status} />
                {row.workerName && <span className="text-xs text-[var(--color-text-muted)]">{row.workerName}</span>}
              </div>
              {row.worksiteName && <div className="mt-1 text-xs text-[var(--color-text-subtle)]">{row.worksiteName}</div>}
            </div>
            <ArrowRight size={14} className="shrink-0 text-[var(--color-text-subtle)]" aria-hidden />
          </Link>
        )
      }}
      pageSize={25}
      enableColumnToggle
      viewKey="ti-activos"
      stickyFirstColumn
    />
  )
}
