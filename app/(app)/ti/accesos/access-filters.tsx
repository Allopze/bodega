"use client"

import { useWorksiteFilterPresence } from "@/components/layout/header-context"
import { ListingToolbar, type ActiveFilterChip } from "@/components/ui/listing-toolbar"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { useSearchText } from "@/lib/hooks/use-search-text"
import { useUrlFilters } from "@/lib/hooks/use-url-filters"

const ALL = "_all"

interface Option { id: string; name: string }

/**
 * Filtros de la matriz de accesos.
 *
 * Antes eran un `<form method="get">` con botón "Aplicar": recargaba la página
 * completa y no se parecía a ningún otro filtro del módulo. Acá se aplican al
 * instante con `useUrlFilters`, igual que `activos/asset-filters`.
 *
 * `/ti/accesos` está en `ROUTES_WITH_OWN_SEARCH`, así que el TopBar oculta su
 * buscador y esta caja de búsqueda es la única de la pantalla.
 */
export function AccessFilters({
  current,
  worksites,
  systems,
}: {
  current: Record<string, string | string[] | undefined>
  worksites: Option[]
  systems: Option[]
}) {
  useWorksiteFilterPresence()
  const { setFilter, clearFilters } = useUrlFilters()

  const search = typeof current.q === "string" ? current.q : ""
  const worksite = typeof current.faena === "string" ? current.faena : ""
  const system = typeof current.sistema === "string" ? current.sistema : ""

  const searchBox = useSearchText(search, (text) => setFilter("q", text))

  // Faena y sistema tienen su select a la vista: sus chips no se repiten bajo la barra (`inBar`), pero siguen contando
  // para «Limpiar filtros».
  const chips: ActiveFilterChip[] = []
  if (worksite) {
    chips.push({
      key: "faena",
      label: "Faena",
      value: worksite,
      displayValue: worksites.find((w) => w.id === worksite)?.name ?? worksite,
      inBar: true,
    })
  }
  if (system) {
    chips.push({
      key: "sistema",
      label: "Sistema",
      value: system,
      displayValue: systems.find((s) => s.id === system)?.name ?? system,
      inBar: true,
    })
  }

  return (
    <ListingToolbar
      search={
        <Input
          aria-label="Buscar trabajador"
          {...searchBox}
          placeholder="Buscar trabajador…"
          className="h-11 w-full text-xs sm:h-8 sm:w-56"
        />
      }
      activeChips={chips}
      onRemoveChip={(key) => setFilter(key, null)}
      // La vista, la revisión de inactivos y «Mostrar todos» son modos de la matriz, no filtros de esta barra.
      onClearAll={() => clearFilters(["vista", "revision", "todos"])}
      hasActiveFilters={Boolean(search)}
    >
      <Select value={worksite || ALL} onValueChange={(v) => setFilter("faena", v)}>
        <SelectTrigger className="h-11 w-full text-xs sm:h-8 sm:w-auto sm:min-w-[9rem]" aria-label="Filtrar accesos por faena">
          <SelectValue placeholder="Todas las faenas" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={ALL}>Todas las faenas</SelectItem>
          {worksites.map((w) => <SelectItem key={w.id} value={w.id}>{w.name}</SelectItem>)}
        </SelectContent>
      </Select>
      <Select value={system || ALL} onValueChange={(v) => setFilter("sistema", v)}>
        <SelectTrigger className="h-11 w-full text-xs sm:h-8 sm:w-auto sm:min-w-[9rem]" aria-label="Filtrar accesos por sistema">
          <SelectValue placeholder="Todos los sistemas" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={ALL}>Todos los sistemas</SelectItem>
          {systems.map((s) => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}
        </SelectContent>
      </Select>
    </ListingToolbar>
  )
}
