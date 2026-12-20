"use client"

import * as React from "react"
import { DataTable } from "@/components/ui/data-table"
import { PencilSimple, ToggleLeft, ToggleRight } from "@phosphor-icons/react"
import { useCatalogSheet } from "@/components/admin/use-catalog-sheet"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { MetaBadge } from "@/components/states/state-badge"
import { ResponsiveDataListCard, ResponsiveDataListField } from "@/components/ui/responsive-data-list"
import { RowActions } from "@/components/ui/row-actions"
import { TableRow, TableCell } from "@/components/ui/table"
import { countOf } from "@/lib/utils"
import { FLEET_OWNER_KIND_LABELS } from "@/lib/fleet/fleet-owner-kinds"
import { setFleetOwnerActiveAction } from "./actions"
import { COLUMNS, CONTRACT } from "./catalog-contract"
import { OwnerForm, type OwnerRow } from "./owner-form"

function KindBadge({ kind }: { kind: OwnerRow["kind"] }) {
  return <MetaBadge meta={{ label: FLEET_OWNER_KIND_LABELS[kind] ?? kind, variant: "default" }} />
}

function vehiclesText(count: number) {
  return count > 0 ? countOf(count, "equipo") : "Sin equipos"
}

export function OwnerList({ rows: owners }: { rows: OwnerRow[] }) {
  const { sheetOpen, editRow, openEdit, closeSheet, toggleAction } = useCatalogSheet<OwnerRow>(setFleetOwnerActiveAction)

  const [confirmRow, setConfirmRow] = React.useState<OwnerRow | null>(null)
  const toggleFormRef = React.useRef<HTMLFormElement>(null)

  const rows = owners as (OwnerRow & Record<string, unknown>)[]

  function submitToggle(id: string, activate: boolean) {
    const form = toggleFormRef.current
    if (!form) return
    ;(form.elements.namedItem("id") as HTMLInputElement).value = id
    ;(form.elements.namedItem("activate") as HTMLInputElement).value = String(activate)
    form.requestSubmit()
  }

  // Desactivar una empresa sólo la saca del selector de altas nuevas: los equipos que ya
  // la tienen la conservan. Por eso se avisa sólo cuando hay alguno; sin equipos el toggle
  // es directo. Reactivar nunca pregunta.
  function requestDeactivate(row: OwnerRow) {
    if (row.vehicleCount > 0) { setConfirmRow(row); return }
    submitToggle(row.id, false)
  }

  // TB4: editar y activar/desactivar van en el menú de la fila, con texto (en el teléfono eran íconos sueltos).
  const rowActions = (o: OwnerRow) => (
    <RowActions
      label={`empresa ${o.name}`}
      actions={[
        { label: "Editar", icon: <PencilSimple size={15} />, onSelect: () => openEdit(o) },
        o.isActive
          ? { label: "Desactivar", icon: <ToggleLeft size={15} />, onSelect: () => requestDeactivate(o) }
          : { label: "Activar", icon: <ToggleRight size={15} />, onSelect: () => submitToggle(o.id, true) },
      ]}
    />
  )

  return (
    <>
      <form ref={toggleFormRef} action={toggleAction} className="hidden">
        <input type="hidden" name="id" />
        <input type="hidden" name="activate" />
      </form>

      <DataTable
        caption="Propietarios de flota"
        columns={COLUMNS}
        rows={rows}
        searchKeys={CONTRACT.searchKeys}
        pageSize={25}
        emptyTitle="Sin empresas propietarias"
        emptyDescription="Crea la primera con «Nueva empresa», o agrégala al asignar el propietario de un equipo en su ficha."
        renderMobileCard={(row) => {
          const o = row as unknown as OwnerRow
          return (
            <ResponsiveDataListCard
              headingLevel={2}
              title={o.name}
              description={FLEET_OWNER_KIND_LABELS[o.kind] ?? o.kind}
              status={<MetaBadge meta={{ label: o.isActive ? "Activo" : "Inactivo", variant: o.isActive ? "success" : "default" }} dot />}
              actions={rowActions(o)}
            >
              <ResponsiveDataListField label="Equipos">{vehiclesText(o.vehicleCount)}</ResponsiveDataListField>
            </ResponsiveDataListCard>
          )
        }}
        renderRow={(row) => {
          const o = row as OwnerRow
          return (
            <TableRow key={o.id}>
              <TableCell className="font-medium">{o.name}</TableCell>
              <TableCell><KindBadge kind={o.kind} /></TableCell>
              <TableCell>
                {o.vehicleCount > 0
                  ? <span className="font-mono tabular-nums">{o.vehicleCount}</span>
                  : <span className="text-xs text-[var(--color-text-subtle)]">Ninguno</span>}
              </TableCell>
              <TableCell>
                <MetaBadge meta={{ label: o.isActive ? "Activo" : "Inactivo", variant: o.isActive ? "success" : "default" }} />
              </TableCell>
              <TableCell><div className="flex justify-end">{rowActions(o)}</div></TableCell>
            </TableRow>
          )
        }}
      />

      <ConfirmDialog
        open={confirmRow !== null}
        onOpenChange={(value) => { if (!value) setConfirmRow(null) }}
        title="Desactivar empresa propietaria"
        description={confirmRow
          ? `«${confirmRow.name}» ya no aparecerá en la lista para elegir propietario. ${confirmRow.vehicleCount === 1 ? "El equipo que la tiene seguirá con ella." : `Los ${confirmRow.vehicleCount} equipos que la tienen seguirán con ella.`}`
          : ""}
        confirmLabel="Desactivar"
        variant="warning"
        onConfirm={() => {
          if (confirmRow) submitToggle(confirmRow.id, false)
          setConfirmRow(null)
        }}
      />

      <OwnerForm
        key={editRow?.id ?? "nueva"}
        open={sheetOpen}
        onClose={closeSheet}
        editRow={editRow}
      />
    </>
  )
}
