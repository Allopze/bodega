"use client"

import * as React from "react"
import { Plus, PencilSimple, Power } from "@phosphor-icons/react"
import { Breadcrumbs, PageHeader } from "@/components/ui/page-header"
import { PageContainer } from "@/components/ui/page-container"
import { DataTable } from "@/components/ui/data-table"
import { Button } from "@/components/ui/button"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { MetaBadge } from "@/components/states/state-badge"
import { ResponsiveDataListCard, ResponsiveDataListField } from "@/components/ui/responsive-data-list"
import { RowActions, type RowAction } from "@/components/ui/row-actions"
import { TableCell, TableRow } from "@/components/ui/table"
import { countOf } from "@/lib/utils"
import { toast } from "@/lib/toast"
import { setEmergencyScenarioTypeActiveAction } from "./actions"
import { EmergencyScenarioTypeForm, OBLIGATION_LABELS, type EmergencyScenarioTypeRow } from "./scenario-type-form"

const COLUMNS = [
  { key: "label", label: "Tipo de escenario", sortable: true },
  { key: "obligationLabel", label: "Clasificación", sortable: true },
  { key: "useCount", label: "Uso", sortable: true, width: "w-60" },
  { key: "isActive", label: "Estado", sortable: true, width: "w-28" },
  { key: "actions", label: "", sortable: false, width: "w-14" },
]

type ScenarioTypeTableRow = EmergencyScenarioTypeRow & {
  obligationLabel: string
  statusLabel: string
  useCount: number
}

/** «3 escenarios · 1 simulacro»: el uso del tipo, con cada cifra concordada. */
function usageLabel(row: Pick<EmergencyScenarioTypeRow, "scenarioCount" | "drillCount">): string {
  return `${countOf(row.scenarioCount, "escenario")} · ${countOf(row.drillCount, "simulacro")}`
}

export function EmergencyScenarioTypeCatalog({ rows }: { rows: EmergencyScenarioTypeRow[] }) {
  const [formOpen, setFormOpen] = React.useState(false)
  const [editRow, setEditRow] = React.useState<EmergencyScenarioTypeRow | null>(null)
  const [confirmRow, setConfirmRow] = React.useState<EmergencyScenarioTypeRow | null>(null)
  const [pendingCode, setPendingCode] = React.useState<string | null>(null)

  function create() {
    setEditRow(null)
    setFormOpen(true)
  }

  function edit(row: EmergencyScenarioTypeRow) {
    setEditRow(row)
    setFormOpen(true)
  }

  async function setActive(row: EmergencyScenarioTypeRow, isActive: boolean) {
    setPendingCode(row.code)
    const result = await setEmergencyScenarioTypeActiveAction(row.code, isActive)
    if (result.ok) toast.success(result.message ?? "Estado actualizado")
    else toast.error(result.message ?? "No se pudo cambiar el estado")
    setPendingCode(null)
  }

  /** Editar y activar/desactivar van en el menú de la fila (TB4): un botón con borde por fila ocupaba 23 veces la tabla. */
  function rowActions(item: EmergencyScenarioTypeRow): RowAction[] {
    return [
      { label: "Editar", icon: <PencilSimple size={15} />, onSelect: () => edit(item) },
      {
        label: item.isActive ? "Desactivar" : "Activar",
        icon: <Power size={15} />,
        disabled: pendingCode === item.code,
        onSelect: () => item.isActive ? setConfirmRow(item) : void setActive(item, true),
      },
    ]
  }

  const tableRows = rows.map((row) => ({
    ...row,
    obligationLabel: OBLIGATION_LABELS[row.obligation] ?? row.obligation,
    statusLabel: row.isActive ? "Activo" : "Inactivo",
    useCount: row.scenarioCount + row.drillCount,
  })) as (ScenarioTypeTableRow & Record<string, unknown>)[]

  return (
    <PageContainer>
      <PageHeader
        title="Escenarios de emergencia"
        description="Tipos disponibles para los planes de emergencia y sus simulacros."
        breadcrumb={<Breadcrumbs items={[
          { label: "Inicio", href: "/dashboard" },
          { label: "Administración", href: "/admin" },
          { label: "Escenarios de emergencia" },
        ]} />}
        actions={<Button size="sm" onClick={create}><Plus size={15} />Nuevo tipo de escenario</Button>}
      />

      <DataTable
        caption="Catálogo de escenarios de emergencia"
        columns={COLUMNS}
        rows={tableRows}
        // Esta tabla no tiene `id`: la clave del tipo es su `code` (lo que devuelve el alta y lleva `?resaltar=`).
        getRowKey={(row) => row.code}
        searchKeys={["label", "obligationLabel", "statusLabel"]}
        pageSize={25}
        emptyTitle="Sin tipos de escenario"
        emptyDescription="Crea un tipo propio para incorporarlo en los próximos planes."
        emptyAction={<Button size="sm" onClick={create}><Plus size={14} />Nuevo tipo de escenario</Button>}
        renderMobileCard={(row) => {
          const item = row as unknown as ScenarioTypeTableRow
          return (
            <ResponsiveDataListCard
              key={item.code}
              title={item.label}
              description={item.obligationLabel}
              status={<MetaBadge meta={{ label: item.isActive ? "Activo" : "Inactivo", variant: item.isActive ? "success" : "default" }} dot />}
              actions={<RowActions label={`tipo de escenario ${item.label}`} actions={rowActions(item)} />}
            >
              <ResponsiveDataListField label="Uso" className="col-span-2">
                {usageLabel(item)}
              </ResponsiveDataListField>
            </ResponsiveDataListCard>
          )
        }}
        renderRow={(row) => {
          const item = row as ScenarioTypeTableRow
          return (
            <TableRow key={item.code}>
              <TableCell>
                <span className="font-medium">{item.label}</span>
              </TableCell>
              <TableCell className="text-sm text-[var(--color-text-muted)]">{item.obligationLabel}</TableCell>
              <TableCell className="whitespace-nowrap text-sm tabular-nums">
                {usageLabel(item)}
              </TableCell>
              <TableCell>
                <MetaBadge meta={{ label: item.isActive ? "Activo" : "Inactivo", variant: item.isActive ? "success" : "default" }} />
              </TableCell>
              <TableCell>
                <RowActions label={`tipo de escenario ${item.label}`} actions={rowActions(item)} />
              </TableCell>
            </TableRow>
          )
        }}
      />

      <EmergencyScenarioTypeForm
        key={editRow?.code ?? "new"}
        open={formOpen}
        onClose={() => { setFormOpen(false); setEditRow(null) }}
        editRow={editRow}
      />
      <ConfirmDialog
        open={confirmRow !== null}
        onOpenChange={(open) => { if (!open) setConfirmRow(null) }}
        title="Desactivar tipo de escenario"
        description={confirmRow
          ? `«${confirmRow.label}» dejará de aparecer al declarar escenarios nuevos. Lo que ya lo usa (${usageLabel(confirmRow)}) conserva su historial.`
          : ""}
        confirmLabel="Desactivar"
        variant="warning"
        loading={confirmRow ? pendingCode === confirmRow.code : false}
        onConfirm={() => {
          if (confirmRow) void setActive(confirmRow, false)
          setConfirmRow(null)
        }}
      />
    </PageContainer>
  )
}
