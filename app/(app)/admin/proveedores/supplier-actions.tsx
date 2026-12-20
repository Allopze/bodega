"use client"

import { useState } from "react"
import { Plus, UploadSimple } from "@phosphor-icons/react"
import { Button } from "@/components/ui/button"
import { OverflowTrigger } from "@/components/ui/controls-bar"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { EXPORT_ICON } from "@/components/ui/export-button"
import { SupplierForm } from "./supplier-form"
import { CatalogImportPanel } from "@/components/admin/catalog-import-panel"
import { downloadSupplierImportTemplateAction, importSuppliersFromXlsx } from "./actions"

/**
 * Encabezado de la página: «Nuevo proveedor» a la vista y, con tres acciones, las dos de Excel en «Más acciones»
 * (patrón del encabezado lleno de la revisión de Administración 2026-12-19).
 */
export function SupplierActions() {
  const [formOpen, setFormOpen] = useState(false)
  const [importOpen, setImportOpen] = useState(false)

  return (
    <>
      <Button size="sm" onClick={() => setFormOpen(true)}>
        <Plus size={14} />Nuevo proveedor
      </Button>
      <DropdownMenu>
        <DropdownMenuTrigger asChild><OverflowTrigger /></DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem asChild className="gap-2">
            <a href="/api/admin/catalogos/export?tipo=proveedores" download><EXPORT_ICON size={15} />Exportar Excel</a>
          </DropdownMenuItem>
          <DropdownMenuItem className="gap-2" onSelect={() => setImportOpen(true)}>
            <UploadSimple size={15} />Importar desde Excel
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <SupplierForm
        key="nuevo"
        open={formOpen}
        onClose={() => setFormOpen(false)}
        editSupplier={null}
      />
      <CatalogImportPanel
        open={importOpen}
        onClose={() => setImportOpen(false)}
        title="Importar proveedores desde Excel"
        description="Crea proveedores nuevos o actualiza los que ya existen desde un archivo Excel."
        action={importSuppliersFromXlsx}
        templateAction={downloadSupplierImportTemplateAction}
        currentListHref="/api/admin/catalogos/export?tipo=proveedores"
        helperText="La fila que trae el ID de un proveedor lo actualiza; la que no lo trae crea uno nuevo. Los ID salen del listado actual."
      />
    </>
  )
}
