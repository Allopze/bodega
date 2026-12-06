"use client"

import { PrintTrigger as SharedPrintTrigger } from "@/components/documents/print-trigger"

/** Barra de acciones de la OC impresa. Ver `components/documents/print-trigger.tsx`. */
export function PrintTrigger({
  backHref,
  pdfHref,
  suggestedFilename,
}: {
  backHref: string
  pdfHref: string
  suggestedFilename: string
}) {
  return (
    <SharedPrintTrigger
      backHref={backHref}
      backLabel="Volver a la OC"
      pdfHref={pdfHref}
      suggestedFilename={suggestedFilename}
    />
  )
}
