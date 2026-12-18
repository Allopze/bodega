import type { EquipmentHistoryEntry } from "@/lib/services/mantencion/equipment-history"
import { formatDateTime } from "@/lib/utils"
import { SectionCard } from "../shared/section-card"
import { FoldedRows } from "./equipment-parts-card"

/**
 * Tope con el que `listEquipmentHistory` llega a la ficha (su valor por omisión). Va aquí y no se importa del servicio:
 * el servicio es de base de datos y esta tarjeta se dibuja también desde la vista de cliente.
 */
const HISTORY_LIMIT = 100

/**
 * «Cambios en la ficha» (la bitácora de edición; «Historial» queda para las mantenciones, SIM-FIC-3): fecha y autor en una línea y, debajo, qué se hizo. Las cinco más recientes
 * van a la vista y el resto tras «Mostrar N más», como las listas de repuestos; si llegó al tope, lo dice (UI-FIC-9).
 */
export function EquipmentHistoryList({ entries }: { entries: EquipmentHistoryEntry[] }) {
  const atLimit = entries.length >= HISTORY_LIMIT
  return (
    <SectionCard title="Cambios en la ficha" description={atLimit ? `Mostrando las últimas ${HISTORY_LIMIT}.` : undefined}>
      {entries.length === 0 ? (
        <p className="text-sm text-[var(--color-text-muted)]">Todavía no hay cambios registrados.</p>
      ) : (
        <FoldedRows
          label="Cambios en la ficha del equipo"
          rows={entries}
          renderRow={(entry) => (
            <li key={entry.id} className="py-2.5">
              <p className="font-mono text-xs text-[var(--color-text-muted)]">
                {formatDateTime(entry.createdAt)} · {entry.userName ?? "Sistema"}
              </p>
              <p className="mt-0.5 text-sm text-[var(--color-text)]">{entry.summary}</p>
            </li>
          )}
        />
      )}
    </SectionCard>
  )
}
