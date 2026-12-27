"use client"

import * as React from "react"
import { useSafeShellHeader, useWorksiteFilterPresence } from "@/components/layout/header-context"
import { DateRangePicker } from "@/components/ui/date-range-picker"
import { FilterToolbar, type ActiveFilterChip } from "@/components/ui/filter-toolbar"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { WorksiteSelect } from "@/components/ui/worksite-select"
import { ABSENCE_STATUS_LABELS, ABSENCE_TYPE_LABELS } from "@/lib/hr/catalog"
import { ABSENCE_STATUSES, type AbsenceType } from "@/lib/hr/types"
import { useUrlFilters } from "@/lib/hooks/use-url-filters"

const ALL = "_all"
const FILTER_KEYS = ["estado", "tipo", "faena", "desde", "hasta", "persona", "q"]

/** Lo escrito en la barra superior busca en el servidor (nombre o RUT): la lista viene paginada. */
function useTopBarSearch(current: string, setFilter: (key: string, value: string) => void) {
  const { searchQuery, setSearchQuery } = useSafeShellHeader()
  const applied = React.useRef(current)

  React.useEffect(() => {
    setSearchQuery(applied.current)
  }, [setSearchQuery])

  // Un enlace de la pantalla que no lleva la búsqueda (las cifras de arriba) también vacía la barra.
  const previous = React.useRef(current)
  React.useEffect(() => {
    if (previous.current && !current && applied.current) {
      applied.current = ""
      setSearchQuery("")
    }
    previous.current = current
  }, [current, setSearchQuery])

  React.useEffect(() => {
    const next = searchQuery.trim()
    if (next === applied.current) return
    const timer = setTimeout(() => {
      applied.current = next
      setFilter("q", next)
    }, 350)
    return () => clearTimeout(timer)
  }, [searchQuery, setFilter])

  return () => {
    applied.current = ""
    setSearchQuery("")
  }
}

export interface AbsenceFiltersProps {
  worksites: Array<{ id: string; name: string }>
  /** Sólo en «Todas»: estado, tipo y fechas. */
  full: boolean
  types: AbsenceType[]
  /** Nombre de la persona cuando la lista viene acotada a una. */
  personName?: string
}

export function AbsenceFilters({ worksites, full, types, personName }: AbsenceFiltersProps) {
  const { searchParams, setFilter, setFilters } = useUrlFilters()
  const clearSearch = useTopBarSearch(searchParams.get("q") ?? "", setFilter)
  useWorksiteFilterPresence(worksites.length > 1)
  const value = (key: string) => searchParams.get(key) ?? ""

  const chips: ActiveFilterChip[] = personName
    ? [{ key: "persona", label: "Persona", value: value("persona"), displayValue: personName }]
    : []

  function select(key: string, label: string, allLabel: string, options: Array<[string, string]>) {
    return (
      <Select value={value(key) || ALL} onValueChange={(next) => setFilter(key, next)}>
        <SelectTrigger className="h-11 w-full text-xs sm:h-8 sm:w-auto sm:min-w-[10rem]" aria-label={label}>
          <SelectValue placeholder={allLabel} />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={ALL}>{allLabel}</SelectItem>
          {options.map(([option, text]) => <SelectItem key={option} value={option}>{text}</SelectItem>)}
        </SelectContent>
      </Select>
    )
  }

  return (
    <FilterToolbar
      activeChips={chips}
      onRemoveChip={(key) => setFilter(key, null)}
      hasActiveFilters={FILTER_KEYS.some((key) => value(key))}
      onClearAll={() => {
        clearSearch()
        setFilters(Object.fromEntries(FILTER_KEYS.map((key) => [key, null])))
      }}
    >
      {worksites.length > 1 && (
        <WorksiteSelect
          worksites={worksites}
          value={value("faena")}
          onChange={(next) => setFilter("faena", next)}
          triggerClassName="h-11 text-xs sm:h-8 sm:w-auto sm:min-w-[10rem]"
        />
      )}
      {full && (
        <>
          {select("estado", "Filtrar por estado", "Todos los estados", ABSENCE_STATUSES.map((status) => [status, ABSENCE_STATUS_LABELS[status]]))}
          {select("tipo", "Filtrar por tipo", "Todos los tipos", types.map((type) => [type, ABSENCE_TYPE_LABELS[type]]))}
          <DateRangePicker
            className="w-full sm:w-72"
            fromValue={value("desde")}
            toValue={value("hasta")}
            onFromChange={(next) => setFilter("desde", next)}
            onToChange={(next) => setFilter("hasta", next)}
          />
        </>
      )}
    </FilterToolbar>
  )
}
