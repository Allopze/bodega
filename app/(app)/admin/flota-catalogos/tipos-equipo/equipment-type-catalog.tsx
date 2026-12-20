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
import { FUEL_EQUIPMENT_CATEGORY_LABELS, FUEL_METER_TYPE_LABELS, FUEL_PERFORMANCE_UNIT_LABELS } from "@/lib/combustibles/validation"
import { countOf } from "@/lib/utils"
import { setFuelEquipmentTypeStatusAction } from "./actions"
import { EquipmentTypeForm, type EquipmentTypeRow } from "./equipment-type-form"

/** La fila con las etiquetas ya traducidas: la tabla las ordena y las busca como se leen, no como se guardan. */
type TableRowData = EquipmentTypeRow & { categoryLabel: string; meterLabel: string; performanceLabel: string }

const COLUMNS: ColumnDef<TableRowData>[] = [
  { key: "name", label: "Tipo", sortable: true },
  { key: "categoryLabel", label: "Familia", sortable: true },
  { key: "meterLabel", label: "Medidor", sortable: true },
  { key: "performanceLabel", label: "Rendimiento", sortable: true },
  { key: "vehicleCount", label: "Equipos", sortable: true },
  { key: "isActive", label: "Estado", sortable: true },
  { key: "", label: "", sortable: false, width: "w-14" },
]
const SEARCH_KEYS: (keyof TableRowData)[] = ["name", "categoryLabel", "meterLabel", "performanceLabel", "description"]

export function EquipmentTypeCatalog({ rows }: { rows: EquipmentTypeRow[] }) {
  const [editRow, setEditRow] = React.useState<EquipmentTypeRow | null>(null)
  const [open, setOpen] = React.useState(false)
  const [pendingId, setPendingId] = React.useState<string | null>(null)
  const tableRows = React.useMemo<TableRowData[]>(() => rows.map((row) => ({
    ...row,
    categoryLabel: FUEL_EQUIPMENT_CATEGORY_LABELS[row.category as keyof typeof FUEL_EQUIPMENT_CATEGORY_LABELS] ?? "Otros",
    meterLabel: FUEL_METER_TYPE_LABELS[row.defaultMeterType as keyof typeof FUEL_METER_TYPE_LABELS] ?? "Sin medidor",
    performanceLabel: FUEL_PERFORMANCE_UNIT_LABELS[row.defaultPerformanceUnit as keyof typeof FUEL_PERFORMANCE_UNIT_LABELS] ?? "No aplica",
  })), [rows])

  function edit(row: EquipmentTypeRow | null) { setEditRow(row); setOpen(true) }
  function close() { setOpen(false); setEditRow(null) }

  async function toggle(row: EquipmentTypeRow) {
    setPendingId(row.id)
    const result = await setFuelEquipmentTypeStatusAction(row.id, !row.isActive)
    if (result.ok) toast.success(result.message ?? "Estado actualizado")
    else toast.error(result.message ?? "No se pudo cambiar el estado")
    setPendingId(null)
  }

  const rowActions = (row: EquipmentTypeRow) => (
    <RowActions
      label={`tipo de equipo ${row.name}`}
      actions={[
        { label: "Editar", icon: <PencilSimple size={15} />, onSelect: () => edit(row) },
        row.isActive
          ? { label: "Desactivar", icon: <ToggleLeft size={15} />, disabled: pendingId === row.id, onSelect: () => toggle(row) }
          : { label: "Activar", icon: <ToggleRight size={15} />, disabled: pendingId === row.id, onSelect: () => toggle(row) },
      ]}
    />
  )
  const stateBadge = (row: EquipmentTypeRow) => <MetaBadge meta={{ label: row.isActive ? "Activo" : "Inactivo", variant: row.isActive ? "success" : "default" }} />
  const createButton = <Button size="sm" onClick={() => edit(null)}><Plus size={15} />Nuevo tipo de equipo</Button>

  return <>
    <PageHeader
      title="Tipos de equipo"
      description="Taxonomía configurable para vehículos, maquinaria, unidades de medición y grupos analíticos."
      breadcrumb={[{ label: "Inicio", href: "/dashboard" }, { label: "Administración", href: "/admin" }, { label: "Catálogos de flota", href: "/admin/flota-catalogos" }, { label: "Tipos de equipo" }]}
      actions={createButton}
    />
    <DataTable
      caption="Catálogo de tipos de equipo"
      columns={COLUMNS}
      rows={tableRows}
      searchKeys={SEARCH_KEYS}
      pageSize={25}
      emptyTitle="No hay tipos de equipo configurados"
      emptyDescription="Crea el primero para poder clasificar los vehículos y la maquinaria."
      emptyAction={createButton}
      renderRow={(row) => (
        <TableRow key={row.id}>
          <TableCell className="font-medium">{row.name}</TableCell>
          <TableCell>{row.categoryLabel}</TableCell>
          <TableCell>{row.meterLabel}</TableCell>
          <TableCell>{row.performanceLabel}</TableCell>
          <TableCell className="font-mono">{row.vehicleCount.toLocaleString("es-CL")}</TableCell>
          <TableCell>{stateBadge(row)}</TableCell>
          <TableCell><div className="flex justify-end">{rowActions(row)}</div></TableCell>
        </TableRow>
      )}
      renderMobileCard={(row) => (
        <ResponsiveDataListCard
          headingLevel={2}
          title={row.name}
          description={row.categoryLabel}
          status={stateBadge(row)}
          actions={rowActions(row)}
        >
          <ResponsiveDataListField label="Medidor">{row.meterLabel}</ResponsiveDataListField>
          <ResponsiveDataListField label="Equipos">{countOf(row.vehicleCount, "equipo")}</ResponsiveDataListField>
        </ResponsiveDataListCard>
      )}
    />
    <EquipmentTypeForm key={editRow?.id ?? "new"} open={open} onClose={close} editRow={editRow} />
  </>
}
