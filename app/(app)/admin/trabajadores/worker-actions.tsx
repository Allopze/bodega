"use client"

import * as React from "react"
import { Plus, UploadSimple } from "@phosphor-icons/react"
import { Button } from "@/components/ui/button"
import { OverflowTrigger } from "@/components/ui/controls-bar"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { EXPORT_ICON } from "@/components/ui/export-button"
import { CatalogImportPanel } from "@/components/admin/catalog-import-panel"
import { WorkerForm } from "./worker-form"
import { downloadWorkerImportTemplateAction, importWorkersFromXlsx } from "./actions"
import type { SizeFamilyOption } from "@/app/(app)/admin/productos/product-form.types"
import type { WorkerPositionOption } from "@/app/(app)/admin/cargos/types"

interface WorksiteOption { id: string; name: string }

export function WorkerActions({ worksites, sizeFamilies, positions }: { worksites: WorksiteOption[]; sizeFamilies: SizeFamilyOption[]; positions: WorkerPositionOption[] }) {
  const [formOpen, setFormOpen] = React.useState(false)
  const [importOpen, setImportOpen] = React.useState(false)

  return (
    <>
      {/* Encabezado lleno (Fase 0): con tres acciones, el primario queda a la vista y Exportar e Importar van al menú «Más acciones». */}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <OverflowTrigger />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem asChild>
            <a href="/api/admin/catalogos/export?tipo=trabajadores" download>
              <EXPORT_ICON size={16} className="mr-2" />Exportar Excel
            </a>
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => setImportOpen(true)}>
            <UploadSimple size={16} className="mr-2" />Importar Excel
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <Button size="sm" onClick={() => setFormOpen(true)}>
        <Plus size={14} />Nuevo trabajador
      </Button>

      <WorkerForm
        key="nuevo"
        open={formOpen}
        onClose={() => setFormOpen(false)}
        editWorker={null}
        worksites={worksites}
        sizeFamilies={sizeFamilies}
        positions={positions}
      />

      <CatalogImportPanel
        open={importOpen}
        onClose={() => setImportOpen(false)}
        title="Importar trabajadores desde Excel"
        description="Sube un Excel con los trabajadores. Si una fila trae el ID de un trabajador que ya existe, lo actualiza; si no, crea uno nuevo."
        action={importWorkersFromXlsx}
        templateAction={downloadWorkerImportTemplateAction}
        currentListHref="/api/admin/catalogos/export?tipo=trabajadores"
        helperText="Los ID salen del listado actual. Para crear un trabajador, la fila tiene que indicar su faena."
      />
    </>
  )
}
