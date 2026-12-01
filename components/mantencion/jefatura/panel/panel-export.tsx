"use client"

import type { ReactNode } from "react"
import { exportPanelBoardAction, type PanelExportInput } from "@/app/(app)/mantencion/panel/actions"
import { ExportButton } from "@/components/ui/export-button"
import { PdfDownloadButton } from "@/components/ui/pdf-download-button"

/**
 * «Exportar Excel» del Panel de mantención (pestaña «Hoy»). El libro lo arma el servidor con el período, la faena y el
 * equipo elegidos y con el alcance de quien exporta: el navegador no manda filas (UI-PAN-43). Es una acción de página:
 * va en `PageHeader.actions`.
 */
export function PanelExcelButton({ from, to, faena, equipo }: {
  from: string
  to: string
  faena: string | null
  equipo: string | null
}) {
  const filters: PanelExportInput = { from, to, faena, equipo }
  return (
    <ExportButton
      action={exportPanelBoardAction}
      filters={filters}
      ariaLabel="Exportar Excel: Panel de mantención, resumen y una hoja por tabla, con la hoja Trabajos"
    />
  )
}

/**
 * Las exportaciones en el teléfono (< 640 px): al final de la página, con el mismo tamaño de objetivo. En la cabecera
 * iban antes de las pestañas y de las cifras, y el usuario tenía que pasar todo eso para llegar a los dos botones que
 * más usa al cerrar. En escritorio la cabecera las muestra (`hidden sm:flex` en quien las pasa).
 */
export function PanelExportRowPhone({ children }: { children: ReactNode }) {
  return (
    <div className="mt-8 flex flex-wrap items-center gap-2 border-t border-[var(--color-border)] pt-4 sm:hidden">
      <span className="w-full text-xs text-[var(--color-text-muted)]">Exportar</span>
      {children}
    </div>
  )
}

/**
 * «Exportar PDF»: el informe del Panel para la faena, el equipo y el período elegidos. Muestra «Generando PDF…» mientras
 * Chromium lo arma y, si falla, el mensaje del servidor (UI-IMP-1). El servidor vuelve a exigir `mant:export` y el alcance.
 */
export function PanelPdfLink({ from, to, faena, equipo }: { from: string; to: string; faena: string | null; equipo: string | null }) {
  const params = new URLSearchParams({ desde: from, hasta: to })
  if (faena) params.set("faena", faena)
  if (equipo) params.set("equipo", equipo)
  return (
    <PdfDownloadButton
      href={`/mantencion/informe/pdf?${params.toString()}`}
      label="Exportar PDF"
      pendingLabel="Generando PDF…"
      ariaLabel="Exportar PDF: informe del Panel de mantención de esta faena y período"
    />
  )
}
