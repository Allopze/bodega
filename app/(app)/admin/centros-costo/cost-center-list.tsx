"use client"

import * as React from "react"
import { PencilSimple, ToggleLeft, ToggleRight } from "@phosphor-icons/react"
import { DataTable } from "@/components/ui/data-table"
import { MetaBadge } from "@/components/states/state-badge"
import { ResponsiveDataListCard, ResponsiveDataListField } from "@/components/ui/responsive-data-list"
import { RowActions, type RowAction } from "@/components/ui/row-actions"
import { TableRow, TableCell } from "@/components/ui/table"
import { INITIAL_STATE } from "@/lib/form-state"
import { useOperation } from "@/lib/hooks/use-operation"
import { setCostCenterActiveAction } from "./actions"
import { COLUMNS as CC_COLUMNS, CONTRACT } from "./catalog-contract"
import { CostCenterForm, type CostCenterRow, type WorksiteOption } from "./cost-center-form"

interface CostCenterListProps {
  costCenters: CostCenterRow[]
  worksites: WorksiteOption[]
  canCreate: boolean
}

export function CostCenterList({ costCenters, worksites, canCreate }: CostCenterListProps) {
  const [sheetOpen, setSheetOpen] = React.useState(false)
  const [editCc, setEditCc] = React.useState<CostCenterRow | null>(null)
  // Activar o desactivar se elige en el menú de la fila: es un handler imperativo y el resultado se avisa con un toast.
  const toggleOperation = useOperation({ feedback: "toast" })

  function openEdit(row: CostCenterRow) {
    setEditCc(row)
    setSheetOpen(true)
  }

  function toggleActive(row: CostCenterRow) {
    const formData = new FormData()
    formData.set("id", row.id)
    formData.set("activate", String(!row.isActive))
    toggleOperation.run(() => setCostCenterActiveAction(INITIAL_STATE, formData))
  }

  /** TB4: editar y activar/desactivar en un solo «⋯» por fila, con texto: ni íconos sueltos ni un interruptor que parece «encendido». */
  const rowActions = (row: CostCenterRow): RowAction[] => [
    { label: "Editar", icon: <PencilSimple size={15} />, onSelect: () => openEdit(row) },
    {
      label: row.isActive ? "Desactivar" : "Activar",
      icon: row.isActive ? <ToggleLeft size={15} /> : <ToggleRight size={15} />,
      disabled: toggleOperation.pending,
      onSelect: () => toggleActive(row),
    },
  ]

  const rows = costCenters as (CostCenterRow & Record<string, unknown>)[]
  const statusMeta = (row: CostCenterRow) => ({ label: row.isActive ? "Activo" : "Inactivo", variant: row.isActive ? "success" as const : "default" as const })

  return (
    <>
      <DataTable
        caption="Centros de costo"
        columns={CC_COLUMNS}
        rows={rows}
        searchKeys={CONTRACT.searchKeys}
        pageSize={20}
        emptyTitle="Sin centros de costo"
        emptyDescription={canCreate ? "Crea el primer centro de costo para la organización." : "No hay centros de costo registrados."}
        renderMobileCard={(row) => {
          const cc = row as unknown as CostCenterRow
          return (
            <ResponsiveDataListCard
              key={cc.id}
              title={cc.name}
              description={<span className="font-mono">{cc.code}</span>}
              status={<MetaBadge meta={statusMeta(cc)} dot />}
              actions={canCreate ? <RowActions label={`centro de costo ${cc.name}`} actions={rowActions(cc)} /> : undefined}
            >
              <ResponsiveDataListField label="Faena">{cc.worksiteName || "Sin faena asociada"}</ResponsiveDataListField>
            </ResponsiveDataListCard>
          )
        }}
        renderRow={(row) => {
          const cc = row as CostCenterRow
          return (
            <TableRow key={cc.id}>
              <TableCell className="font-mono text-xs">{cc.code}</TableCell>
              <TableCell>{cc.name}</TableCell>
              <TableCell className="text-[var(--color-text-muted)]">{cc.worksiteName || "—"}</TableCell>
              <TableCell>
                <MetaBadge meta={statusMeta(cc)} />
              </TableCell>
              <TableCell>
                <div className="flex items-center justify-end gap-1">
                  {canCreate && <RowActions label={`centro de costo ${cc.name}`} actions={rowActions(cc)} />}
                </div>
              </TableCell>
            </TableRow>
          )
        }}
      />
      {canCreate && (
        <CostCenterForm
          key={editCc?.id ?? "nuevo"}
          open={sheetOpen}
          onClose={() => setSheetOpen(false)}
          editCostCenter={editCc}
          worksites={worksites}
        />
      )}
    </>
  )
}

export type { CostCenterRow, WorksiteOption }
