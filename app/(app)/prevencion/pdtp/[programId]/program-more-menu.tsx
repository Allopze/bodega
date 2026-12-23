"use client"

import * as React from "react"
import { UploadSimple } from "@phosphor-icons/react"
import { OverflowTrigger } from "@/components/ui/controls-bar"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { PdtpImportExcelDialog, type PdtpImportExcelDialogProps } from "../pdtp-import-excel-dialog"

/**
 * «Más acciones» de la ficha de un programa. Los ítems que navegan o descargan
 * llegan como `children` desde la página. «Importar Excel» vive aquí porque su
 * diálogo tiene que sobrevivir al cierre del menú: va fuera de él.
 */
export function ProgramMoreMenu({ importExcel, children }: {
  /** Sólo con el programa activo; en un borrador el botón está a la vista. */
  importExcel?: Pick<PdtpImportExcelDialogProps, "programId" | "visibleWorksites">
  children: React.ReactNode
}) {
  const [importOpen, setImportOpen] = React.useState(false)
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild><OverflowTrigger /></DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {children}
          {importExcel && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem className="gap-2" onSelect={() => setImportOpen(true)}>
                <UploadSimple size={14} aria-hidden />
                Importar Excel
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      {importExcel && <PdtpImportExcelDialog {...importExcel} catalogActivities={[]} open={importOpen} onOpenChange={setImportOpen} />}
    </>
  )
}
