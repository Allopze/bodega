"use client"

import * as React from "react"
import { Plus, UploadSimple } from "@phosphor-icons/react"
import { Button } from "@/components/ui/button"
import { OverflowTrigger } from "@/components/ui/controls-bar"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { CatalogImportPanel } from "@/components/admin/catalog-import-panel"
import { importFuelVehiclesFromXlsx } from "../actions"
import { downloadFuelVehiclesTemplateAction } from "./template-action"
import { VehicleForm } from "./vehicle-form"

/**
 * Encabezado de la página: «Nuevo vehículo» a la vista y la importación en «Más acciones» (patrón del
 * encabezado lleno de la revisión de Administración 2026-12-19).
 */
export function VehicleActions({
  worksites,
  users,
  equipmentTypes,
  suppliers,
  products,
}: {
  worksites: Array<{ id: string; name: string }>
  users: Array<{ id: string; name: string }>
  equipmentTypes: Array<{ id: string; name: string; category: string; defaultMeterType: string; defaultPerformanceUnit: string; isActive: boolean }>
  suppliers: Array<{ id: string; name: string }>
  products: Array<{ id: string; name: string; unit: string; isActive: boolean }>
}) {
  const [formOpen, setFormOpen] = React.useState(false)
  const [importOpen, setImportOpen] = React.useState(false)

  return (
    <>
      <Button size="sm" onClick={() => setFormOpen(true)}>
        <Plus size={14} />Nuevo vehículo
      </Button>
      <DropdownMenu>
        <DropdownMenuTrigger asChild><OverflowTrigger /></DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem className="gap-2" onSelect={() => setImportOpen(true)}>
            <UploadSimple size={15} />Importar desde Excel
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <VehicleForm
        key="nuevo"
        open={formOpen}
        onClose={() => setFormOpen(false)}
        worksites={worksites}
        users={users}
        equipmentTypes={equipmentTypes}
        suppliers={suppliers}
        products={products}
        editVehicle={null}
        highlightSaved
      />
      <CatalogImportPanel
        open={importOpen}
        onClose={() => setImportOpen(false)}
        title="Importar vehículos desde Excel"
        description="Crea vehículos nuevos o actualiza los que ya existen, según su patente."
        action={importFuelVehiclesFromXlsx}
        templateAction={downloadFuelVehiclesTemplateAction}
        helperText="El archivo tiene que traer las siete columnas de la plantilla, con esos mismos nombres. La faena debe existir y estar dentro de tu alcance. En un equipo de Mantención se aplican sus reglas: la fila que las rompa se omite."
      />
    </>
  )
}
