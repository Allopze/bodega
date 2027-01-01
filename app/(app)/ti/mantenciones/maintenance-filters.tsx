"use client"

import { useWorksiteFilterPresence } from "@/components/layout/header-context"
import { ListingToolbar, type ActiveFilterChip } from "@/components/ui/listing-toolbar"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { DatePicker } from "@/components/ui/date-picker"
import { useUrlFilters } from "@/lib/hooks/use-url-filters"
import { IT_MAINTENANCE_TYPES } from "@/lib/validation/ti"
import { IT_MAINTENANCE_TYPE_META } from "@/lib/services/ti/constants"
import { formatDate, todayInChile } from "@/lib/utils"

const ALL = "_all"

/**
 * Filtros de servidor de Mantenciones: tipo, faena y período (`desde`/`hasta`).
 * La búsqueda de texto no está acá: la hace el buscador de la barra superior
 * sobre la tabla (DataTable). Cada filtro activo es un chip removible (A2).
 */
export function MaintenanceFilters({
  current, worksites,
}: {
  current: { tipo: string; faena: string; desde: string; hasta: string }
  worksites: { id: string; name: string }[]
}) {
  useWorksiteFilterPresence()
  const { setFilter, clearFilters } = useUrlFilters()

  // Los cuatro filtros tienen su control a la vista (tipo, faena y las dos fechas): ningún chip se repite bajo la barra
  // (`inBar`), pero todos siguen contando para «Limpiar filtros».
  const chips: ActiveFilterChip[] = []
  if (current.tipo) chips.push({ key: "tipo", label: "Tipo", value: current.tipo, displayValue: IT_MAINTENANCE_TYPE_META[current.tipo] ?? current.tipo, inBar: true })
  if (current.faena) chips.push({ key: "faena", label: "Faena", value: current.faena, displayValue: worksites.find((w) => w.id === current.faena)?.name ?? "Faena", inBar: true })
  if (current.desde) chips.push({ key: "desde", label: "Desde", value: current.desde, displayValue: formatDate(current.desde), inBar: true })
  if (current.hasta) chips.push({ key: "hasta", label: "Hasta", value: current.hasta, displayValue: formatDate(current.hasta), inBar: true })

  const trigger = "h-11 w-full text-xs sm:h-8 sm:w-auto sm:min-w-[9rem]"
  return (
    <ListingToolbar
      activeChips={chips}
      onRemoveChip={(key) => setFilter(key, null)}
      onClearAll={() => clearFilters()}
    >
      <Select value={current.tipo || ALL} onValueChange={(v) => setFilter("tipo", v)}>
        <SelectTrigger className={trigger} aria-label="Filtrar por tipo de mantención">
          <SelectValue placeholder="Todos los tipos" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={ALL}>Todos los tipos</SelectItem>
          {IT_MAINTENANCE_TYPES.map((t) => <SelectItem key={t} value={t}>{IT_MAINTENANCE_TYPE_META[t] ?? t}</SelectItem>)}
        </SelectContent>
      </Select>
      <Select value={current.faena || ALL} onValueChange={(v) => setFilter("faena", v)}>
        <SelectTrigger className={trigger} aria-label="Filtrar por faena">
          <SelectValue placeholder="Todas las faenas" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={ALL}>Todas las faenas</SelectItem>
          {worksites.map((w) => <SelectItem key={w.id} value={w.id}>{w.name}</SelectItem>)}
        </SelectContent>
      </Select>
      <DatePicker
        value={current.desde}
        onChange={(v) => setFilter("desde", v)}
        max={current.hasta || todayInChile()}
        placeholder="Desde"
        ariaLabel="Mantenciones desde"
        className="sm:w-40"
      />
      <DatePicker
        value={current.hasta}
        onChange={(v) => setFilter("hasta", v)}
        min={current.desde || undefined}
        max={todayInChile()}
        placeholder="Hasta"
        ariaLabel="Mantenciones hasta"
        className="sm:w-40"
      />
    </ListingToolbar>
  )
}
