"use client"

import * as React from "react"
import { Trash, UploadSimple } from "@phosphor-icons/react"
import { OverflowTrigger } from "@/components/ui/controls-bar"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { DeleteProgramDialog, type DeletableProgram } from "./delete-program-dialog"
import { PdtpImportExcelDialog, type PdtpImportExcelDialogProps } from "../pdtp-import-excel-dialog"

/**
 * «Más acciones» de la ficha de un programa. Los ítems que navegan o descargan
 * llegan como `children` desde la página. «Importar Excel» y «Eliminar borrador»
 * viven aquí porque su diálogo tiene que sobrevivir al cierre del menú: va fuera de él.
 */
export function ProgramMoreMenu({ importExcel, deleteDraft, children }: {
  /** Sólo con el programa activo; en un borrador el botón está a la vista. */
  importExcel?: Pick<PdtpImportExcelDialogProps, "programId" | "visibleWorksites">
  /** Sólo en un borrador y para quien administra el programa. */
  deleteDraft?: DeletableProgram
  children: React.ReactNode
}) {
  const [importOpen, setImportOpen] = React.useState(false)
  const [deleteOpen, setDeleteOpen] = React.useState(false)
  const triggerRef = React.useRef<HTMLButtonElement>(null)
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger ref={triggerRef} asChild><OverflowTrigger /></DropdownMenuTrigger>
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
          {deleteDraft && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                className="gap-2 text-[var(--color-danger-ink)] focus:text-[var(--color-danger-ink)] data-highlighted:text-[var(--color-danger-ink)]"
                onSelect={() => setDeleteOpen(true)}
              >
                <Trash size={14} aria-hidden />
                Eliminar borrador
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      {importExcel && <PdtpImportExcelDialog {...importExcel} catalogActivities={[]} open={importOpen} onOpenChange={setImportOpen} />}
      {deleteDraft && <DeleteProgramDialog program={deleteDraft} open={deleteOpen} onOpenChange={setDeleteOpen} returnFocusRef={triggerRef} />}
    </>
  )
}
