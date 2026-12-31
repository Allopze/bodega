"use client"

import { useWorksiteFilterPresence } from "@/components/layout/header-context"
import * as React from "react"
import { ListingToolbar } from "@/components/ui/listing-toolbar"
import { PeriodControl } from "@/components/ui/period-control"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { useUrlFilters } from "@/lib/hooks/use-url-filters"
import type { AnalyticsFilters } from "@/lib/services/analytics"

interface Option {
  id: string
  name: string
}

/**
 * Filtros de Analítica: el período (`PeriodControl`, mismo control que el resto de
 * la plataforma) y tres selectores. Todo aplica al cambiar —`router.replace` sin
 * mover el scroll— y no hay botón «Filtrar»: antes hacía falta elegir, y además
 * pulsar, para que un cambio surtiera efecto, y quien olvidaba el botón miraba
 * cifras que ya no correspondían a lo elegido.
 */
export function AnalyticsFiltersBar({
  filters,
  defaultRange,
  worksites,
  suppliers,
  vehicles,
}: {
  filters: Required<Pick<AnalyticsFilters, "fromDate" | "toDate">> & Omit<AnalyticsFilters, "fromDate" | "toDate">
  /** El rango que la pantalla usa sin parámetros: lo que «Volver a …» restablece. */
  defaultRange: { from: string; to: string }
  worksites: Option[]
  suppliers: Option[]
  vehicles: Array<Option & { plate?: string }>
}) {
  useWorksiteFilterPresence()
  const { setFilter, clearFilters, isPending } = useUrlFilters()
  const periodChanged = filters.fromDate !== defaultRange.from || filters.toDate !== defaultRange.to
  const hasActiveFilters = periodChanged || Boolean(filters.worksiteId || filters.supplierId || filters.vehicleId)

  return (
    <section aria-label="Filtros de analítica" aria-busy={isPending || undefined}>
      <ListingToolbar
        className="mb-0"
        hasActiveFilters={hasActiveFilters}
        onClearAll={() => clearFilters()}
      >
        <PeriodControl
          mode="range"
          from={filters.fromDate}
          to={filters.toDate}
          defaultRange={{ ...defaultRange, label: "los últimos 30 días" }}
          className="justify-self-start"
        />
        <FilterSelect
          ariaLabel="Filtrar por faena"
          allLabel="Todas las faenas"
          value={filters.worksiteId ?? ""}
          options={worksites.map((worksite) => ({ value: worksite.id, label: worksite.name }))}
          onChange={(value) => setFilter("faena", value)}
        />
        <FilterSelect
          ariaLabel="Filtrar por proveedor de orden de compra"
          allLabel="Todos los proveedores OC"
          value={filters.supplierId ?? ""}
          options={suppliers.map((supplier) => ({ value: supplier.id, label: supplier.name }))}
          onChange={(value) => setFilter("proveedor", value)}
        />
        <FilterSelect
          ariaLabel="Filtrar por vehículo"
          allLabel="Todos los vehículos"
          value={filters.vehicleId ?? ""}
          options={vehicles.map((vehicle) => ({ value: vehicle.id, label: vehicle.plate ?? vehicle.name }))}
          onChange={(value) => setFilter("vehiculo", value)}
        />
      </ListingToolbar>
    </section>
  )
}

/**
 * Un selector que aplica al elegir. Muestra de inmediato lo elegido —la URL tarda
 * lo que tarda el servidor en responder— y vuelve a seguir a la URL cuando esta
 * cambia (limpiar filtros, botón atrás).
 */
function FilterSelect({
  ariaLabel,
  allLabel,
  value,
  options,
  onChange,
}: {
  ariaLabel: string
  allLabel: string
  /** Valor vigente en la URL; `""` es «todos». */
  value: string
  options: Array<{ value: string; label: string }>
  onChange: (value: string) => void
}) {
  const [urlValue, setUrlValue] = React.useState(value)
  const [shown, setShown] = React.useState(value)
  if (urlValue !== value) {
    setUrlValue(value)
    setShown(value)
  }

  return (
    <Select
      value={shown || "_all"}
      onValueChange={(next) => {
        const chosen = next === "_all" ? "" : next
        setShown(chosen)
        onChange(chosen)
      }}
    >
      <SelectTrigger aria-label={ariaLabel} className="h-11 text-xs sm:h-8 sm:w-52">
        <SelectValue placeholder={allLabel} />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="_all">{allLabel}</SelectItem>
        {options.map((option) => (
          <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}
