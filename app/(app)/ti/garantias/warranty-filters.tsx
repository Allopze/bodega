"use client"

import { useWorksiteFilterPresence } from "@/components/layout/header-context"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { ListingToolbar } from "@/components/ui/listing-toolbar"
import { ListingViews } from "@/components/ui/listing-views"
import { useUrlFilters } from "@/lib/hooks/use-url-filters"
import { WARRANTY_BANDS, type WarrantyView } from "./warranty-windows"

const ALL = "_all"

/**
 * Bandas de garantía (vistas con contador) + faena. La dimensión "ventana"
 * tiene una sola representación interactiva (A5): las vistas; no hay además
 * un Select. Son enlaces que conservan el orden de la tabla (`_sort`, `_dir`).
 */
export function WarrantyFilters({
  view, faena, counts, worksites,
}: {
  view: WarrantyView
  faena: string
  counts: Record<string, number>
  worksites: { id: string; name: string }[]
}) {
  useWorksiteFilterPresence()
  const { setFilter } = useUrlFilters()

  const bands = [{ value: "" as WarrantyView, label: "Todas" }, ...WARRANTY_BANDS]
  return (
    <ListingToolbar
      // Una vista heredada (`expiring_60`…) no tiene pestaña: ninguna queda activa.
      views={
        <ListingViews
          ariaLabel="Filtrar por vigencia de garantía"
          pageKeys={[]}
          views={bands.map((band) => ({
            key: band.value || "todas",
            label: band.label,
            count: counts[band.value] ?? 0,
            active: view === band.value,
            params: { ventana: band.value || null },
          }))}
        />
      }
      // `inBar`: el selector de la barra ya dice la faena; el chip sólo cuenta como filtro activo.
      activeChips={faena ? [{
        key: "faena",
        label: "Faena",
        value: faena,
        displayValue: worksites.find((w) => w.id === faena)?.name ?? "Faena",
        inBar: true,
      }] : []}
      onRemoveChip={() => setFilter("faena", null)}
      onClearAll={() => setFilter("faena", null)}
    >
      <Select value={faena || ALL} onValueChange={(v) => setFilter("faena", v)}>
        <SelectTrigger className="h-11 w-full text-xs sm:h-8 sm:w-auto sm:min-w-[9rem]" aria-label="Filtrar por faena">
          <SelectValue placeholder="Todas las faenas" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={ALL}>Todas las faenas</SelectItem>
          {worksites.map((w) => <SelectItem key={w.id} value={w.id}>{w.name}</SelectItem>)}
        </SelectContent>
      </Select>
    </ListingToolbar>
  )
}
