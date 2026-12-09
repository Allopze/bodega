"use client"

import { ExportButton } from "@/components/ui/export-button"
import { exportWorkerFolderAction } from "../folder-actions"

/** «Exportar carpeta» (Excel, una hoja por bloque) de la ficha preventiva. */
export function ExportFolderButton({ workerId }: { workerId: string }) {
  return (
    <ExportButton
      action={exportWorkerFolderAction}
      filters={workerId}
      label="Exportar carpeta"
      ariaLabel="Exportar carpeta de la persona a Excel, una hoja por bloque"
    />
  )
}
