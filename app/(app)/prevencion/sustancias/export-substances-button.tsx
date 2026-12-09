"use client"

import { ExportButton } from "@/components/ui/export-button"
import { exportSubstancesAction } from "./actions"

/** «Exportar» el catálogo de sustancias a Excel. */
export function ExportSubstancesButton() {
  return <ExportButton action={exportSubstancesAction} label="Exportar" ariaLabel="el catálogo de sustancias peligrosas a Excel" />
}
