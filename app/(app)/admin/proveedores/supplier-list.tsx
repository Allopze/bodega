"use client"

import * as React from "react"
import { PencilSimple, ToggleLeft, ToggleRight } from "@phosphor-icons/react"
import { DataTable } from "@/components/ui/data-table"
import { useCatalogSheet } from "@/components/admin/use-catalog-sheet"
import { SupplierForm } from "./supplier-form"
import { MetaBadge } from "@/components/states/state-badge"
import { ResponsiveDataListCard, ResponsiveDataListField } from "@/components/ui/responsive-data-list"
import { RowActions } from "@/components/ui/row-actions"
import { TableRow, TableCell } from "@/components/ui/table"
import { cleanRut } from "@/lib/rut"
import { toggleSupplierActive } from "./actions"
import { COLUMNS, CONTRACT } from "./catalog-contract"

type SupplierRow = {
  id: string; name: string; rut: string | null; contactName: string | null
  businessActivity: string | null
  email: string | null; phone: string | null; address: string | null
  commune: string | null; city: string | null
  paymentTerms: string | null; notes: string | null
  isActive: boolean; createdAt: string
}

const stateBadge = (s: SupplierRow) => <MetaBadge meta={{ label: s.isActive ? "Activo" : "Inactivo", variant: s.isActive ? "success" : "default" }} dot />

export function SupplierList({ suppliers }: { suppliers: SupplierRow[] }) {
  const {
    sheetOpen, editRow: editSupplier, openEdit, closeSheet, toggleAction, togglePending,
  } = useCatalogSheet<SupplierRow>(toggleSupplierActive)

  function toggle(supplier: SupplierRow) {
    const formData = new FormData()
    formData.set("id", supplier.id)
    formData.set("activate", String(!supplier.isActive))
    React.startTransition(() => { toggleAction(formData) })
  }

  // TB4: editar y activar/desactivar van en el menú de la fila, con texto (en el teléfono eran íconos sueltos).
  const rowActions = (s: SupplierRow) => (
    <RowActions
      label={`proveedor ${s.name}`}
      actions={[
        { label: "Editar", icon: <PencilSimple size={15} />, onSelect: () => openEdit(s) },
        s.isActive
          ? { label: "Desactivar", icon: <ToggleLeft size={15} />, disabled: togglePending, onSelect: () => toggle(s) }
          : { label: "Activar", icon: <ToggleRight size={15} />, disabled: togglePending, onSelect: () => toggle(s) },
      ]}
    />
  )

  return (
    <>
      <DataTable
        caption="Proveedores"
        columns={COLUMNS}
        rows={suppliers}
        searchKeys={CONTRACT.searchKeys as (keyof SupplierRow)[]}
        pageSize={25}

        emptyTitle="Sin proveedores"
        emptyDescription="Registra el primer proveedor para comenzar."
        renderMobileCard={(s) => (
          <ResponsiveDataListCard
            headingLevel={2}
            title={s.name}
            description={<span className="font-mono">{s.rut ? cleanRut(s.rut) : "Sin RUT"}</span>}
            status={stateBadge(s)}
            actions={rowActions(s)}
          >
            <ResponsiveDataListField label="Giro">{s.businessActivity ?? "—"}</ResponsiveDataListField>
            <ResponsiveDataListField label="Condiciones de pago">{s.paymentTerms ?? "—"}</ResponsiveDataListField>
          </ResponsiveDataListCard>
        )}
        renderRow={(s) => (
          <TableRow key={s.id}>
            <TableCell>
              <p className="text-sm font-medium text-[var(--color-text)]">{s.name}</p>
            </TableCell>
            <TableCell>
              <span className="font-mono text-xs text-[var(--color-text-muted)]">{s.rut ? cleanRut(s.rut) : "—"}</span>
            </TableCell>
            <TableCell className="text-sm text-[var(--color-text-muted)]">
              {s.businessActivity ?? "—"}
              {(s.commune || s.city) && <span className="block text-xs">{[s.commune, s.city].filter(Boolean).join(", ")}</span>}
            </TableCell>
            <TableCell className="text-xs text-[var(--color-text-muted)]">{s.paymentTerms ?? "—"}</TableCell>
            <TableCell>{stateBadge(s)}</TableCell>
            <TableCell><div className="flex justify-end">{rowActions(s)}</div></TableCell>
          </TableRow>
        )}
      />
      <SupplierForm open={sheetOpen} onClose={closeSheet} editSupplier={editSupplier} />
    </>
  )
}
