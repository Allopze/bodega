"use client"

/**
 * Botón visible + Dialog que expone la importación de un programa PDTP desde
 * Excel directamente desde la página de detalle del programa.
 *
 * Antes este flujo solo existía escondido tras 3 clics: Editar → pestaña
 * "Revisión" → desplegar "Vistas avanzadas y migración desde Excel". El
 * usuario real no lo encontraba. Ahora vive en el `PageHeader.actions` de la
 * página principal del programa, para quien tiene `prevention:pdtp:program:manage`:
 * con su botón en un borrador y dentro de «Más acciones» en un programa activo,
 * donde se usa rara vez (`ProgramMoreMenu` lo abre con `open`).
 *
 * La lógica stage→preview→apply/cancel es la misma del editor: delega en
 * `<ImportExcelSection>` para no duplicar las ~230 líneas que hablan con
 * `/api/prevencion/pdtp/import`.
 */

import * as React from "react"
import { UploadSimple } from "@phosphor-icons/react/dist/ssr"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { ImportExcelSection } from "./[programId]/editar/import-excel-section"
import type { PdtpActivityPickerOption } from "@/components/prevention/pdtp-activity-picker"

export type PdtpImportExcelDialogProps = {
  programId: string
  visibleWorksites: Array<{ id: string; name: string; code: string }>
  catalogActivities: PdtpActivityPickerOption[]
  /** Tamaño del botón disparador; por defecto "sm" para encajar en el header. */
  size?: "sm" | "default" | "lg" | "icon"
  /** `secondary` cuando la página ya tiene otra acción principal. */
  variant?: "primary" | "secondary"
  /** Abierto desde fuera (un ítem de menú): no se pinta el botón propio. */
  open?: boolean
  onOpenChange?: (open: boolean) => void
}

export function PdtpImportExcelDialog({
  programId,
  visibleWorksites,
  catalogActivities,
  size = "sm",
  variant = "primary",
  open: controlledOpen,
  onOpenChange,
}: PdtpImportExcelDialogProps) {
  const [ownOpen, setOwnOpen] = React.useState(false)
  const controlled = controlledOpen !== undefined

  return (
    <Dialog open={controlled ? controlledOpen : ownOpen} onOpenChange={controlled ? onOpenChange : setOwnOpen}>
      {!controlled && (
        <DialogTrigger asChild>
          <Button size={size} variant={variant} className="gap-1.5">
            <UploadSimple size={16} weight="bold" />
            Importar Excel
          </Button>
        </DialogTrigger>
      )}
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Importar programa desde Excel</DialogTitle>
          <DialogDescription>
            Carga un archivo <code className="rounded bg-[var(--color-surface-2)] px-1 py-0.5 text-2xs">.xlsx</code> con la estructura del programa de trabajo preventivo SG-SST
            (hojas <em>PDTP GENERAL</em>, <em>CPHS</em>, <em>PRF y Adm. de contrato</em>, etc.). El programa no se modifica hasta que confirmes el preview. Si el programa ya está activo, la carga crea una revisión en borrador que debe aprobarse antes de regir.
          </DialogDescription>
        </DialogHeader>
        <ImportExcelSection programId={programId} visibleWorksites={visibleWorksites} catalogActivities={catalogActivities} />
      </DialogContent>
    </Dialog>
  )
}
