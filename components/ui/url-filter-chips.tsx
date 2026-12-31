"use client"

import { ListingToolbar, type ActiveFilterChip } from "@/components/ui/listing-toolbar"
import { useUrlFilters } from "@/lib/hooks/use-url-filters"

/**
 * Las condiciones que una lista recibe sólo por la dirección (un gráfico, un enlace del tablero): cada una con su chip
 * para verla y quitarla. Quitar una conserva el resto de la dirección.
 */
export function UrlFilterChips({ chips }: { chips: ActiveFilterChip[] }) {
  const { setFilter } = useUrlFilters()
  if (chips.length === 0) return null
  return <ListingToolbar activeChips={chips} onRemoveChip={(key) => setFilter(key, null)} />
}
