"use client"

import { useWorksiteFilterPresence } from "@/components/layout/header-context"
import { FilterSearchInput } from "@/components/ui/filter-search-input"
import { ListingToolbar, type ActiveFilterChip } from "@/components/ui/listing-toolbar"
import { OptionSelect, type OptionSelectOption } from "@/components/ui/option-select"
import { PeriodControl } from "@/components/ui/period-control"
import { ALL_WORKSITES_LABEL } from "@/lib/auth/worksite-label"
import { useUrlFilters } from "@/lib/hooks/use-url-filters"
import type { WorkOrderFilterOptions } from "@/lib/services/mantencion/work-orders/query"
import { formatDate } from "@/lib/utils"
import { OT_FILTER_PARAMS } from "./ot-filters"

const BAR_SELECT_CLASS = "h-11 text-xs sm:h-8"

export interface OtFilterEquipment {
  id: string
  label: string
}

/**
 * Filtros de la lista de OT (A2): cinco primarios —búsqueda, faena, mecánico,
 * pedida (el período de la fecha de la orden, UI-OT-33)— con una pastilla removible por cada filtro activo (también
 * «Equipo» y «Repuestos: pendientes», que no tienen control propio). El estado NO
 * es un filtro: son las vistas de la barra (`views`, A5). Todo vive en la URL
 * (`router.replace`, sin mover el scroll) y la búsqueda es del servidor, por eso
 * la ruta está en `ROUTES_WITH_OWN_SEARCH` y este input va rotulado.
 *
 * Un solo campo de búsqueda (auditoría 2026-11-13, M5): el combobox «Equipo» se
 * fue porque la búsqueda ya encuentra por código y patente del equipo, y dos
 * campos con lupa no dejaban claro cuál usar. `?equipo=<id>` sigue siendo válido
 * (la ficha del equipo enlaza así a sus órdenes) y se ve como pastilla removible.
 */
export function OtListFilters({ options, equipment, allWorksitesLabel = ALL_WORKSITES_LABEL, openTab = false, showMechanic = true, views }: {
  options: WorkOrderFilterOptions
  equipment: OtFilterEquipment[]
  /** Rótulo de «todas» del selector de faena según el alcance (`allWorksitesLabel`); sin él, el global. */
  allWorksitesLabel?: string
  /**
   * La lista muestra «todas las abiertas» (`?estado=abiertas`, que ya no es una pestaña): un chip removible lo dice
   * y quitarlo vuelve a la lista por estado (UI-OT-17).
   */
  openTab?: boolean
  /** Quien sólo ejecuta ve únicamente sus OT: «Todos los mecánicos» no puede mostrarle a nadie más (A5, UIUX-234). */
  showMechanic?: boolean
  /** Las pestañas por estado (`StageTabs`): las arma la página con sus contadores y van en la misma fila. */
  views?: React.ReactNode
}) {
  const { searchParams, setFilter, setFilters, getFilter } = useUrlFilters({ pageKey: "pagina" })
  const showWorksite = options.worksites.length > 1
  useWorksiteFilterPresence(showWorksite)

  const worksiteOptions: OptionSelectOption[] = options.worksites.map((item) => ({ value: item.id, label: item.name }))
  const mechanicOptions: OptionSelectOption[] = options.mechanics.map((item) => ({ value: item.id, label: item.name }))

  const worksiteId = getFilter("faena")
  const vehicleId = getFilter("equipo")
  const mechanicId = getFilter("mecanico")
  const from = getFilter("desde")
  const to = getFilter("hasta")
  const closedFrom = getFilter("cerradaDesde")
  const closedTo = getFilter("cerradaHasta")
  const q = searchParams.get("q") ?? ""
  const partsPending = getFilter("repuestos") === "pendientes"

  const chips: ActiveFilterChip[] = []
  const add = (key: string, label: string, value: string, displayValue: string | undefined, inBar = false) => {
    if (value) chips.push({ key, label, value, displayValue: displayValue ?? value, inBar })
  }
  // `inBar`: faena (si el selector se dibuja), mecánico, período de la orden y búsqueda se leen en su control de la
  // barra y no se repiten bajo ella. «todas las abiertas», el equipo, el cierre y los repuestos pendientes llegan por
  // enlace y no tienen control: su chip se queda.
  if (openTab) chips.push({ key: "estado", label: "Estado", value: "abiertas", displayValue: "todas las abiertas" })
  const hasWorksiteOption = options.worksites.some((item) => item.id === worksiteId)
  add("faena", "Faena", worksiteId, options.worksites.find((item) => item.id === worksiteId)?.name, showWorksite && hasWorksiteOption)
  add("equipo", "Equipo", vehicleId, equipment.find((item) => item.id === vehicleId)?.label)
  add("mecanico", "Mecánico", mechanicId, options.mechanics.find((item) => item.id === mechanicId)?.name, options.mechanics.some((item) => item.id === mechanicId))
  // `desde`/`hasta` filtran por la fecha de la orden, no por el ingreso ni el cierre: el rótulo lo dice (OTN-16).
  // UI-OT-33: el período es un `PeriodControl` de rango y se resume en una sola pastilla, «Pedida entre … y …».
  if (from || to) {
    const range = from && to ? `entre ${formatDate(from)} y ${formatDate(to)}` : from ? `desde ${formatDate(from)}` : `hasta ${formatDate(to)}`
    chips.push({ key: "pedida", label: "Pedida", value: `${from}|${to}`, displayValue: range, inBar: true })
  }
  // El día de cierre llega por el enlace del Panel y no tiene control (A2): un solo chip para el rango, que quita los dos.
  if (closedFrom || closedTo) {
    const range = closedFrom && closedTo ? `entre ${formatDate(closedFrom)} y ${formatDate(closedTo)}` : closedFrom ? `desde ${formatDate(closedFrom)}` : `hasta ${formatDate(closedTo)}`
    chips.push({ key: "cerrada", label: "Cerradas", value: `${closedFrom}|${closedTo}`, displayValue: range })
  }
  add("q", "Búsqueda", q, q, true)
  // Sin control propio (A2): llega por el enlace del tile de OT o de la ficha y se quita desde el chip.
  add("repuestos", "Repuestos", partsPending ? "pendientes" : "", "pendientes")

  return (
    <ListingToolbar
      views={views}
      search={(
        <FilterSearchInput
          param="q"
          // Buscar quita la pestaña elegida: la búsqueda recorre todos los estados (SIM-OT-10).
          pageKeys={["pagina", "estado"]}
          placeholder="Folio, equipo (código o patente) o solicitante"
          ariaLabel="Buscar órdenes de trabajo por folio, equipo o solicitante"
          className="h-11 w-full pl-8 text-xs sm:h-8 sm:w-72"
        />
      )}
      activeChips={chips}
      onRemoveChip={(key) => {
        if (key === "cerrada") return setFilters({ cerradaDesde: null, cerradaHasta: null })
        if (key === "pedida") return setFilters({ desde: null, hasta: null })
        // Quitar «todas las abiertas» vuelve a la lista por estado: el parámetro sin valor hace que la página elija la pestaña.
        if (key === "estado") return setFilter("estado", null)
        return setFilter(key, null)
      }}
      // «Limpiar filtros» quita también «todas las abiertas» (`estado`), pero sólo ese: en las demás pestañas la limpieza
      // no cambia de pestaña (regla A5).
      onClearAll={() => setFilters({ ...Object.fromEntries(OT_FILTER_PARAMS.map((key) => [key, null])), ...(openTab ? { estado: null } : {}) })}
    >
      {showWorksite && (
        <OptionSelect aria-label="Filtrar por faena" className={BAR_SELECT_CLASS} emptyLabel={allWorksitesLabel} options={worksiteOptions} value={worksiteId} onValueChange={(v) => setFilter("faena", v)} />
      )}
      {showMechanic && (
        <OptionSelect aria-label="Filtrar por mecánico" className={BAR_SELECT_CLASS} emptyLabel="Todos los mecánicos" options={mechanicOptions} value={mechanicId} onValueChange={(v) => setFilter("mecanico", v)} />
      )}
      {/* UI-OT-33: la fecha de la orden se elige con el control de período (regla A6), no con dos calendarios sueltos. */}
      <PeriodControl mode="range" from={from} to={to} groupLabel="Fecha de pedido" />
    </ListingToolbar>
  )
}
