"use client"

import * as React from "react"
import { PencilSimple, Plus, ToggleLeft, ToggleRight } from "@phosphor-icons/react"
import { MetaBadge } from "@/components/states/state-badge"
import { Button } from "@/components/ui/button"
import { DataTable } from "@/components/ui/data-table"
import type { ColumnDef } from "@/components/ui/data-table.types"
import { PageHeader } from "@/components/ui/page-header"
import { ResponsiveDataListCard, ResponsiveDataListField } from "@/components/ui/responsive-data-list"
import { RowActions } from "@/components/ui/row-actions"
import { TableCell, TableRow } from "@/components/ui/table"
import { toast } from "@/lib/toast"
import { FUEL_PRODUCT_CATEGORY_LABELS, FUEL_PRODUCT_UNIT_LABELS } from "@/lib/combustibles/validation"
import { countOf } from "@/lib/utils"
import { setFuelProductStatusAction } from "./actions"
import { FuelProductForm, type FuelProductRow } from "./product-form"

/** La fila con las etiquetas ya traducidas: la tabla las ordena y las busca como se leen, no como se guardan. */
type TableRowData = FuelProductRow & { categoryLabel: string; unitLabel: string }

const COLUMNS: ColumnDef<TableRowData>[] = [
  { key: "name", label: "Producto", sortable: true },
  { key: "categoryLabel", label: "Categoría", sortable: true },
  { key: "unitLabel", label: "Unidad", sortable: true },
  { key: "vehicleCount", label: "Equipos", sortable: true },
  { key: "isActive", label: "Estado", sortable: true },
  { key: "", label: "", sortable: false, width: "w-14" },
]
const SEARCH_KEYS: (keyof TableRowData)[] = ["name", "code", "categoryLabel", "unitLabel"]

export function FuelProductCatalog({ rows }: { rows: FuelProductRow[] }) {
  const [row, setRow] = React.useState<FuelProductRow | null>(null)
  const [open, setOpen] = React.useState(false)
  const [pendingId, setPendingId] = React.useState<string | null>(null)
  const tableRows = React.useMemo<TableRowData[]>(() => rows.map((item) => ({
    ...item,
    categoryLabel: FUEL_PRODUCT_CATEGORY_LABELS[item.category as keyof typeof FUEL_PRODUCT_CATEGORY_LABELS] ?? "Otro",
    unitLabel: FUEL_PRODUCT_UNIT_LABELS[item.unit as keyof typeof FUEL_PRODUCT_UNIT_LABELS] ?? item.unit,
  })), [rows])

  function edit(item: FuelProductRow | null) { setRow(item); setOpen(true) }
  function close() { setOpen(false); setRow(null) }
  async function toggle(item: FuelProductRow) {
    setPendingId(item.id)
    const result = await setFuelProductStatusAction(item.id, !item.isActive)
    if (result.ok) toast.success(result.message); else toast.error(result.message)
    setPendingId(null)
  }

  const rowActions = (item: FuelProductRow) => (
    <RowActions
      label={`producto ${item.name}`}
      actions={[
        { label: "Editar", icon: <PencilSimple size={15} />, onSelect: () => edit(item) },
        item.isActive
          ? { label: "Desactivar", icon: <ToggleLeft size={15} />, disabled: pendingId === item.id, onSelect: () => toggle(item) }
          : { label: "Activar", icon: <ToggleRight size={15} />, disabled: pendingId === item.id, onSelect: () => toggle(item) },
      ]}
    />
  )
  const stateBadge = (item: FuelProductRow) => <MetaBadge meta={item.isActive ? { label: "Activo", variant: "success" } : { label: "Inactivo", variant: "default" }} />
  const createButton = <Button size="sm" onClick={() => edit(null)}><Plus size={15} />Nuevo producto</Button>

  return <>
    <PageHeader title="Productos de combustible" description="Catálogo canónico para TAE, facturación y compatibilidad de equipos." breadcrumb={[{ label: "Inicio", href: "/dashboard" }, { label: "Administración", href: "/admin" }, { label: "Catálogos de flota", href: "/admin/flota-catalogos" }, { label: "Productos de combustible" }]} actions={createButton} />
    <DataTable
      caption="Catálogo de productos de combustible"
      columns={COLUMNS}
      rows={tableRows}
      searchKeys={SEARCH_KEYS}
      pageSize={25}
      emptyTitle="No hay productos configurados"
      emptyDescription="Crea el primero para habilitarlo en equipos, cargas y facturas."
      emptyAction={createButton}
      renderRow={(item) => (
        <TableRow key={item.id}>
          <TableCell className="font-medium">{item.name}</TableCell>
          <TableCell>{item.categoryLabel}</TableCell>
          <TableCell>{item.unitLabel}</TableCell>
          <TableCell className="font-mono">{item.vehicleCount}</TableCell>
          <TableCell>{stateBadge(item)}</TableCell>
          <TableCell><div className="flex justify-end">{rowActions(item)}</div></TableCell>
        </TableRow>
      )}
      renderMobileCard={(item) => (
        <ResponsiveDataListCard
          headingLevel={2}
          title={item.name}
          description={`${item.categoryLabel} · ${item.unitLabel}`}
          status={stateBadge(item)}
          actions={rowActions(item)}
        >
          <ResponsiveDataListField label="Equipos">{countOf(item.vehicleCount, "equipo")}</ResponsiveDataListField>
        </ResponsiveDataListCard>
      )}
    />
    <FuelProductForm key={row?.id ?? "new"} open={open} onClose={close} row={row} />
  </>
}
