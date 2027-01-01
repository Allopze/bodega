"use client"

import { useWorksiteFilterPresence } from "@/components/layout/header-context"
import { DatePicker } from "@/components/ui/date-picker"
import { FilterSearchInput } from "@/components/ui/filter-search-input"
import { ListingToolbar, type ActiveFilterChip } from "@/components/ui/listing-toolbar"
import { OptionSelect, type OptionSelectOption } from "@/components/ui/option-select"
import { useUrlFilters } from "@/lib/hooks/use-url-filters"
import { formatDate } from "@/lib/utils"

/** Qué falta identificar en una respuesta de formulario (`?vinculo=`). */
export const HISTORICAL_PENDING_OPTIONS: OptionSelectOption[] = [
  { value: "equipment", label: "Equipo sin identificar" },
  { value: "conflict", label: "Equipo con datos dudosos" },
  { value: "worksite", label: "Faena sin identificar" },
]

/**
 * Filtros de «Respuestas de formularios»: la búsqueda, «Por completar» y el período del trabajo (`?desde=`/`?hasta=`).
 * `?faena=<id>` y `?equipo=<id>` llegan desde el Panel y la ficha del equipo y no tienen control propio. Se aplican al cambiar (URL con `router.replace`,
 * sin mover el scroll), sin botón «Buscar» (A6). `?equipo=<id>` llega desde la ficha del equipo y no tiene control
 * propio: se ve como pastilla removible, igual que en la lista de órdenes de trabajo.
 */
export function HistoricalFilters({ worksiteName }: { worksiteName?: string }) {
  const { searchParams, setFilter, setFilters, getFilter } = useUrlFilters()
  useWorksiteFilterPresence(Boolean(getFilter("faena")))
  const q = searchParams.get("q") ?? ""
  const pending = getFilter("vinculo")
  const vehicleId = getFilter("equipo")
  const from = getFilter("desde")
  const to = getFilter("hasta")
  const worksiteId = getFilter("faena")

  // `inBar`: búsqueda, «Por completar» y las dos fechas se leen en su control de la barra y no se repiten bajo ella.
  // La faena y el equipo llegan por enlace y no tienen control: su chip se queda.
  const chips: ActiveFilterChip[] = []
  if (q) chips.push({ key: "q", label: "Búsqueda", value: q, displayValue: q, inBar: true })
  if (pending) chips.push({ key: "vinculo", label: "Por completar", value: pending, displayValue: String(HISTORICAL_PENDING_OPTIONS.find((option) => option.value === pending)?.label ?? pending), inBar: HISTORICAL_PENDING_OPTIONS.some((option) => option.value === pending) })
  if (from) chips.push({ key: "desde", label: "Desde", value: from, displayValue: formatDate(from), inBar: true })
  if (to) chips.push({ key: "hasta", label: "Hasta", value: to, displayValue: formatDate(to), inBar: true })
  if (worksiteId) chips.push({ key: "faena", label: "Faena", value: worksiteId, displayValue: worksiteName ?? "La del Panel" })
  if (vehicleId) chips.push({ key: "equipo", label: "Equipo", value: vehicleId, displayValue: "El de la ficha" })

  return (
    <ListingToolbar
      search={(
        <FilterSearchInput
          placeholder="Equipo, orden, faena o trabajo"
          ariaLabel="Buscar en el historial"
          className="h-11 w-full pl-8 text-xs sm:h-8 sm:w-72"
        />
      )}
      activeChips={chips}
      onRemoveChip={(key) => setFilter(key, null)}
      onClearAll={() => setFilters({ q: null, vinculo: null, equipo: null, desde: null, hasta: null, faena: null })}
    >
      <OptionSelect
        aria-label="Filtrar por lo que falta completar"
        className="h-11 text-xs sm:h-8"
        emptyLabel="Todo el historial"
        options={HISTORICAL_PENDING_OPTIONS}
        value={pending}
        onValueChange={(value) => setFilter("vinculo", value)}
      />
      <DatePicker ariaLabel="Mantenciones desde" placeholder="Desde" value={from} max={to || undefined} onChange={(value) => setFilter("desde", value)} className="h-11 w-full text-xs sm:h-8 sm:w-36" />
      <DatePicker ariaLabel="Mantenciones hasta" placeholder="Hasta" value={to} min={from || undefined} onChange={(value) => setFilter("hasta", value)} className="h-11 w-full text-xs sm:h-8 sm:w-36" />
    </ListingToolbar>
  )
}
