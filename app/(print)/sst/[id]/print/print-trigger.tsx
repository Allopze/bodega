"use client"

import { PrintTrigger as SharedPrintTrigger } from "@/components/documents/print-trigger"

/**
 * Barra de acciones del acta SST impresa. Ver `components/documents/print-trigger.tsx`.
 *
 * Sigue existiendo como envoltorio porque las hojas de Prevención (inspección,
 * RE-20) la importan por esta ruta y le cambian el rótulo; por defecto vuelve
 * «al Acta».
 */
export function PrintTrigger({
  backHref,
  backLabel = "Volver al Acta",
  pdfHref,
  suggestedFilename,
}: {
  backHref: string
  /**
   * El enlace de vuelta nombra el destino: «Volver al Acta» es cierto para la
   * acta SST, pero la impresión de una inspección vuelve a la inspección.
   */
  backLabel?: string
  pdfHref: string
  suggestedFilename: string
}) {
  return (
    <SharedPrintTrigger
      backHref={backHref}
      backLabel={backLabel}
      pdfHref={pdfHref}
      suggestedFilename={suggestedFilename}
    />
  )
}
