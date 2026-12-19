"use client"

import * as React from "react"
import { Plus, UploadSimple } from "@phosphor-icons/react"
import { Button } from "@/components/ui/button"
import { CatalogImportPanel } from "@/components/admin/catalog-import-panel"
import { importFuelVehiclesFromXlsx } from "../actions"
import { VehicleForm } from "./vehicle-form"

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
      <Button size="sm" variant="secondary" onClick={() => setImportOpen(true)}>
        <UploadSimple size={14} />Importar
      </Button>
      <Button size="sm" onClick={() => setFormOpen(true)}>
        <Plus size={14} />Nuevo vehículo
      </Button>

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
        description="Crea o actualiza vehículos por patente usando el consolidado de combustibles de Chome."
        action={importFuelVehiclesFromXlsx}
        helperText="Columnas requeridas: CODIGO, PATENTE, FAENA, TIPO, MARCA, MODELO y AÑO. Las faenas deben existir y estar dentro de tu alcance. En los equipos de Mantención se conserva la marca de su lista y se aplican sus reglas: una fila que las rompa se omite."
      />
    </>
  )
}
