"use client"

import { ExportButton } from "@/components/ui/export-button"
import type { EquipmentListRow } from "@/lib/services/mantencion/equipment-list"
import { exportEquipmentAction } from "@/app/(app)/mantencion/equipos/actions"

/**
 * «Exportar Excel» de la lista: exporta los equipos que se ven. La página ya recortó `rows` con los filtros y la
 * búsqueda de la URL (`?q=`). Manda los ids visibles; el servidor vuelve a cargarlos dentro del alcance de faenas de
 * quien exporta, así que un id ajeno no sale y la exportación nunca es más amplia que la pantalla.
 */
export function EquipmentExportButton({ rows, includeRetired, filterLabels }: { rows: EquipmentListRow[]; includeRetired: boolean; filterLabels: Record<string, string> }) {
  const vehicleIds = rows.map((row) => row.id)
  return <ExportButton action={exportEquipmentAction} filters={{ vehicleIds, includeRetired, filters: filterLabels }} />
}
