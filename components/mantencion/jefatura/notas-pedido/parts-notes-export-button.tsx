"use client"

import { ExportLink } from "@/components/ui/export-button"

/**
 * «Exportar Excel» de la bandeja con los MISMOS filtros de la URL (`params`: pestaña y filtros ya validados). Es un enlace GET a
 * `/api/mantencion/notas-pedido/export` (`ExportLink`, sin diálogo: los filtros ya están a la vista en la página). El servidor
 * exige `mant:np:export` y vuelve a aplicar el alcance de faena: este enlace sólo se dibuja para quien tiene el permiso, pero no
 * es lo que lo autoriza. Lo que trae el archivo (una fila por línea, el historial en otra hoja) va en su nombre accesible.
 */
export function PartsNotesExportButton({ params, tabLabel }: { params: Record<string, string | undefined>; tabLabel: string }) {
  const query = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value) query.set(key, value)
  }
  return (
    <ExportLink
      href={`/api/mantencion/notas-pedido/export?${query.toString()}`}
      ariaLabel={`Exportar Excel de «${tabLabel}» con los filtros aplicados: una fila por línea, con su compra; el historial va en otra hoja`}
    />
  )
}
