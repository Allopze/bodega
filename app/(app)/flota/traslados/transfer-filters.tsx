"use client"

import { useWorksiteFilterPresence } from "@/components/layout/header-context"
import { ListingToolbar } from "@/components/ui/listing-toolbar"
import { OptionSelect } from "@/components/ui/option-select"
import { useUrlFilters } from "@/lib/hooks/use-url-filters"

/**
 * Filtro de faena de la lista de traslados: aplica al cambiar (`router.replace` sin mover el scroll). Una
 * faena cuenta como origen o destino. El período va en la cabecera (`PeriodControl`) y el texto lo filtra
 * la barra superior.
 */
export function TransferFilters({ worksiteId, worksites }: { worksiteId: string; worksites: Array<{ id: string; name: string }> }) {
  useWorksiteFilterPresence()
  const { setFilter, isPending } = useUrlFilters()
  return (
    <div aria-busy={isPending || undefined}>
      <ListingToolbar>
        <OptionSelect
          aria-label="Filtrar por faena" className="h-11 w-full text-xs sm:h-8 sm:w-56" emptyLabel="Todas las faenas"
          options={worksites.map((site) => ({ value: site.id, label: site.name }))}
          value={worksiteId} onValueChange={(value) => setFilter("faena", value)}
        />
      </ListingToolbar>
    </div>
  )
}
