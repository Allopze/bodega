"use client"

import * as React from "react"
import { PencilSimple, Plus, ToggleLeft, ToggleRight } from "@phosphor-icons/react"
import { DataTable } from "@/components/ui/data-table"
import { useCatalogSheet } from "@/components/admin/use-catalog-sheet"
import { MetaBadge } from "@/components/states/state-badge"
import { Button } from "@/components/ui/button"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { PageHeader } from "@/components/ui/page-header"
import { ResponsiveDataListCard, ResponsiveDataListField } from "@/components/ui/responsive-data-list"
import { RowActions } from "@/components/ui/row-actions"
import { TableCell, TableRow } from "@/components/ui/table"
import { cleanRut } from "@/lib/rut"
import { toggleFuelSupplierActive } from "../actions"
import { CONTRACT, COLUMNS } from "./catalog-contract"
import { FuelSupplierForm, type FuelSupplierRow, type GeneralSupplierOption } from "./supplier-form"

const stateBadge = (supplier: FuelSupplierRow) => <MetaBadge meta={{ label: supplier.isActive ? "Activo" : "Inactivo", variant: supplier.isActive ? "success" : "default" }} dot />

export function FuelSupplierList({ suppliers, generalSuppliers }: { suppliers: FuelSupplierRow[]; generalSuppliers: GeneralSupplierOption[] }) {
  const {
    sheetOpen, editRow, openCreate, openEdit, closeSheet, toggleAction, togglePending,
  } = useCatalogSheet<FuelSupplierRow>(toggleFuelSupplierActive)
  const [confirmId, setConfirmId] = React.useState<string | null>(null)
  // Sin buscador propio a propósito: la tabla sólo se dibuja en
  // `/admin/flota-catalogos/proveedores-combustible` (la ruta de `/combustibles`
  // redirige ahí), donde la barra superior SÍ busca y `DataTable` se conecta a
  // ella sola. Un input propio dejaba dos buscadores (2026-11-07).

  /** Activar es directo; desactivar pide motivo (TRV-4). */
  function activate(supplier: FuelSupplierRow) {
    const formData = new FormData()
    formData.set("id", supplier.id)
    formData.set("activate", "true")
    React.startTransition(() => { toggleAction(formData) })
  }

  const rowActions = (supplier: FuelSupplierRow) => (
    <RowActions
      label={`proveedor de combustible ${supplier.name}`}
      actions={[
        { label: "Editar", icon: <PencilSimple size={15} />, onSelect: () => openEdit(supplier) },
        supplier.isActive
          ? { label: "Desactivar", icon: <ToggleLeft size={15} />, disabled: togglePending, onSelect: () => setConfirmId(supplier.id) }
          : { label: "Activar", icon: <ToggleRight size={15} />, disabled: togglePending, onSelect: () => activate(supplier) },
      ]}
    />
  )

  // El alta va en el encabezado de la página, no en el cuerpo (regla 5 de `app/AGENTS.md`).
  const createButton = <Button size="sm" onClick={openCreate}><Plus size={14} />Nuevo proveedor</Button>

  return (
    <>
      <PageHeader
        title="Proveedores de combustible"
        description="Quiénes nos venden combustible. Su razón social, RUT y contacto son los mismos que en Proveedores."
        breadcrumb={[
          { label: "Inicio", href: "/dashboard" },
          { label: "Administración", href: "/admin" },
          { label: "Catálogos de flota", href: "/admin/flota-catalogos" },
          { label: "Proveedores de combustible" },
        ]}
        actions={createButton}
      />
      <DataTable
        caption="Proveedores de combustible"
        columns={COLUMNS}
        rows={suppliers}
        searchKeys={CONTRACT.searchKeys as (keyof FuelSupplierRow)[]}
        pageSize={25}
        emptyTitle="Sin proveedores de combustible"
        emptyDescription="Registra el primer proveedor para comenzar."
        emptyAction={createButton}
        renderMobileCard={(supplier) => (
          <ResponsiveDataListCard
            headingLevel={2}
            title={supplier.name}
            description={<span className="font-mono">{supplier.rut ? cleanRut(supplier.rut) : "Sin RUT"}</span>}
            status={stateBadge(supplier)}
            actions={rowActions(supplier)}
          >
            <ResponsiveDataListField label="Contacto">{supplier.contactName ?? "Sin contacto"}</ResponsiveDataListField>
            {supplier.contactPhone && <ResponsiveDataListField label="Teléfono"><span className="font-mono">{supplier.contactPhone}</span></ResponsiveDataListField>}
          </ResponsiveDataListCard>
        )}
        renderRow={(supplier) => (
          <TableRow key={supplier.id}>
            <TableCell className="font-medium">{supplier.name}</TableCell>
            <TableCell className="font-mono text-xs">{supplier.rut ? cleanRut(supplier.rut) : "—"}</TableCell>
            <TableCell>{supplier.contactName ?? "—"}</TableCell>
            <TableCell>{supplier.contactPhone ?? "—"}</TableCell>
            <TableCell>{supplier.contactEmail ?? "—"}</TableCell>
            <TableCell>{stateBadge(supplier)}</TableCell>
            <TableCell><div className="flex justify-end">{rowActions(supplier)}</div></TableCell>
          </TableRow>
        )}
      />

      <ConfirmDialog
        open={confirmId !== null}
        onOpenChange={(open) => { if (!open) setConfirmId(null) }}
        title="¿Desactivar proveedor?"
        description="El proveedor quedará inactivo para nuevas cargas, pero conservará sus relaciones financieras e historia."
        confirmLabel="Desactivar"
        variant="warning"
        loading={togglePending}
        reasonLabel="Motivo de la desactivación"
        reasonPlaceholder="Por qué se desactiva este proveedor"
        onConfirm={(reason) => {
          if (!confirmId) return
          const formData = new FormData()
          formData.set("id", confirmId)
          formData.set("activate", "false")
          formData.set("reason", reason)
          React.startTransition(() => {
            toggleAction(formData)
          })
          setConfirmId(null)
        }}
      />

      <FuelSupplierForm
        key={editRow?.id ?? "nuevo"}
        open={sheetOpen}
        onClose={closeSheet}
        editSupplier={editRow}
        generalSuppliers={generalSuppliers}
      />
    </>
  )
}
