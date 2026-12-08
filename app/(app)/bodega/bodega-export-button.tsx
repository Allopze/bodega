"use client"

import { ExportDialog } from "@/components/export-dialog"
import type { BodegaView } from "./bodega-view-tabs"

interface WorksiteOption {
  id: string
  name: string
}

/**
 * «Exportar Excel» de Bodega, en `PageHeader.actions` y no en la cabecera de la
 * tabla (UIUX-199 / regla 5 de layout): la acción se desplazaba con la tabla y
 * cambiaba de sitio según la pestaña. Una sola entrada que exporta la vista
 * activa —Stock o Movimientos—, con el alcance de faena a la vista.
 *
 * Reemplaza a `StockExportButton` y `KardexExportButton`, que vivían dentro de
 * cada tabla con el rótulo «Excel» a secas.
 */
export function BodegaExportButton({
  view,
  worksites,
  canExport,
  baseParams,
}: {
  view: BodegaView
  worksites: WorksiteOption[]
  canExport: boolean
  /**
   * Filtros de la URL que el archivo debe respetar, con los nombres que leen
   * los endpoints: `faena` y `q` (los dos), `producto`, `tipo`, `from` y `to`
   * (movimientos).
   */
  baseParams?: Record<string, string | undefined>
}) {
  if (!canExport) return null
  if (view === "kardex") {
    return (
      <ExportDialog
        endpoint="/api/bodega/kardex/export"
        title="Exportar movimientos"
        description="Descarga el historial de movimientos de inventario como archivo Excel. Puedes filtrar por faena y por rango de fechas."
        label="Excel"
        worksites={worksites}
        canExport={canExport}
        baseParams={baseParams}
      />
    )
  }
  return (
    <ExportDialog
      endpoint="/api/bodega/stock/export"
      title="Exportar stock"
      description="Descarga el inventario actual como archivo Excel. Puedes filtrar por faena."
      label="Excel"
      worksites={worksites}
      canExport={canExport}
      baseParams={baseParams}
      showDateRange={false}
    />
  )
}
