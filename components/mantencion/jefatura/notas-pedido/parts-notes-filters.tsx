"use client"

import { DatePicker } from "@/components/ui/date-picker"
import { FilterSearchInput } from "@/components/ui/filter-search-input"
import { FilterToolbar, type ActiveFilterChip } from "@/components/ui/filter-toolbar"
import { OptionSelect } from "@/components/ui/option-select"
import { useUrlFilters } from "@/lib/hooks/use-url-filters"
import { PARTS_NOTE_DESTINATION_LABELS, PARTS_NOTE_DESTINATIONS } from "@/lib/mantencion/contracts"
import { noteAgeBucketLabel } from "@/lib/mantencion/parts-notes-age"
import { formatDate } from "@/lib/utils"
import {
  advancedFilterCount, filtersForTab, NOTE_FILTER_PARAMS, NOTE_STATUS_TEXT, parsePartsNoteFilters, STATUSES_BY_TAB, URGENCY_OPTIONS, type InboxTab,
} from "./parts-notes-format"

const BAR_SELECT_CLASS = "h-11 text-xs sm:h-8"
const SHEET_INPUT_CLASS = "h-11 w-full pl-8 text-xs sm:h-9"

/**
 * Filtros de la bandeja (A2): cinco primarios —búsqueda, faena, urgencia, creada desde y creada hasta— y, en «Más filtros»
 * con su contador, el estado exacto, el solicitante, el equipo y el repuesto. Una pastilla removible por cada filtro activo.
 * La antigüedad no tiene control propio (A5: una dimensión, una representación): la elige el gráfico de arriba de la tabla y,
 * activa, queda como una pastilla más, que también la quita desde pestañas donde el gráfico no se dibuja.
 * Todo vive en la URL (`router.replace`, sin mover el scroll) y lo resuelve el servidor: la ruta está en `ROUTES_WITH_OWN_SEARCH`
 * y la búsqueda va rotulada, porque la lista pagina en el servidor y el filtro de la barra superior sólo vería la página cargada.
 *
 * El estado exacto (uno de los nueve) afina DENTRO de la pestaña activa y sólo ofrece los estados de esa pestaña (A5: la
 * pestaña sigue siendo la representación principal del estado). En «Por conciliar» no hay notas que filtrar: sólo la faena.
 * Con una sola faena en el alcance no hay nada que elegir y el selector no se dibuja.
 */
export function PartsNotesFilters({ worksites, allWorksitesLabel, tab = "por_revisar" }: {
  worksites: Array<{ id: string; name: string }>
  allWorksitesLabel: string
  tab?: InboxTab
}) {
  const { searchParams, setFilter, setFilters, getFilter } = useUrlFilters({ pageKey: "pagina" })
  // Sólo lo que la pestaña puede usar: el estado de otra pestaña y la antigüedad fuera de las abiertas no se ofrecen (UI-NP-3).
  const filters = filtersForTab(parsePartsNoteFilters(Object.fromEntries(searchParams.entries())), tab)
  const showWorksite = worksites.length > 1
  const onConciliation = tab === "por_conciliar"

  const worksiteId = getFilter("faena")
  // `urgente=1` es un atajo de `urgencia=urgente`: el selector y la pastilla leen el filtro ya interpretado.
  const urgency = URGENCY_OPTIONS.find((option) => option.value === (filters.urgent === undefined ? undefined : filters.urgent ? "urgente" : "normal"))
  const from = filters.from ?? ""
  const to = filters.to ?? ""
  // En «Cerradas» el estado exacto lo elige el filtro por resultado de arriba (`PartsNotesClosedFilter`): no se repite aquí.
  const statusInChips = tab === "cerradas"
  const statusOptions = onConciliation || statusInChips ? [] : STATUSES_BY_TAB[tab].map((status) => ({ value: status, label: NOTE_STATUS_TEXT[status] }))

  const chips: ActiveFilterChip[] = []
  const add = (key: string, label: string, value: string | undefined, displayValue?: string, inBar = false) => {
    if (value) chips.push({ key, label, value, displayValue: displayValue ?? value, inBar })
  }
  // `inBar`: faena (si el selector se dibuja), búsqueda, urgencia y las dos fechas se leen en su control de la barra y
  // no se repiten bajo ella. La antigüedad la elige el gráfico y el resto vive en «Más filtros»: esos chips se quedan.
  add("faena", "Faena", worksiteId, worksites.find((item) => item.id === worksiteId)?.name, showWorksite && worksites.some((item) => item.id === worksiteId))
  add("q", "Búsqueda", filters.q, undefined, true)
  if (!onConciliation) {
    add("urgencia", "Urgencia", urgency?.value, urgency?.label, true)
    add("antiguedad", "Antigüedad", filters.age, filters.age ? noteAgeBucketLabel(filters.age) ?? filters.age : undefined)
    add("desde", "Creada desde", from, from ? formatDate(from) : undefined, true)
    add("hasta", "Creada hasta", to, to ? formatDate(to) : undefined, true)
    add("situacion", "Estado", filters.status, filters.status ? NOTE_STATUS_TEXT[filters.status] : undefined, statusInChips)
    add("destino", "Destino", filters.destination, filters.destination ? PARTS_NOTE_DESTINATION_LABELS[filters.destination] : undefined)
    add("solicitante", "Solicitante", filters.requester)
    add("equipo", "Equipo", filters.equipment)
    add("articulo", "Repuesto", filters.article)
  }

  return (
    <FilterToolbar
      activeChips={chips}
      activeCount={onConciliation ? 0 : advancedFilterCount(filters) - (statusInChips && filters.status ? 1 : 0)}
      onRemoveChip={(key) => (key === "urgencia" ? setFilters({ urgencia: null, urgente: null }) : setFilter(key, null))}
      onClearAll={() => setFilters(Object.fromEntries(NOTE_FILTER_PARAMS.map((key) => [key, null])))}
      overflowTitle="Más filtros de las notas"
      overflowDescription="Afina por estado, destino, solicitante, equipo o repuesto."
      overflowFilters={onConciliation ? undefined : (
        <>
          {statusOptions.length > 0 && (
            <OptionSelect
              aria-label="Filtrar por estado"
              className={BAR_SELECT_CLASS}
              emptyLabel="Todos los estados de la pestaña"
              options={statusOptions}
              value={filters.status ?? ""}
              onValueChange={(value) => setFilter("situacion", value)}
            />
          )}
          <OptionSelect
            aria-label="Filtrar por destino"
            className={BAR_SELECT_CLASS}
            emptyLabel="Faena y taller"
            options={PARTS_NOTE_DESTINATIONS.map((value) => ({ value, label: PARTS_NOTE_DESTINATION_LABELS[value] }))}
            value={filters.destination ?? ""}
            onValueChange={(value) => setFilter("destino", value)}
          />
          <FilterSearchInput param="solicitante" pageKeys={["pagina"]} placeholder="Solicitante" ariaLabel="Filtrar por solicitante" className={SHEET_INPUT_CLASS} />
          <FilterSearchInput param="equipo" pageKeys={["pagina"]} placeholder="Equipo: código, patente o cargo" ariaLabel="Filtrar por equipo" className={SHEET_INPUT_CLASS} />
          <FilterSearchInput param="articulo" pageKeys={["pagina"]} placeholder="Repuesto: texto, N° de parte o producto" ariaLabel="Filtrar por repuesto" className={SHEET_INPUT_CLASS} />
        </>
      )}
    >
      <FilterSearchInput
        param="q"
        pageKeys={["pagina"]}
        placeholder={onConciliation ? "Registro, OT o repuesto" : "Nota, OT, equipo, solicitante o repuesto"}
        ariaLabel={onConciliation
          ? "Buscar repuestos por conciliar por registro, orden de trabajo o repuesto"
          : "Buscar notas de pedido por código, orden de trabajo, equipo, solicitante o repuesto"}
        className="h-11 w-full pl-8 text-xs sm:h-8 sm:w-72"
      />
      {showWorksite && (
        <OptionSelect
          aria-label="Filtrar por faena"
          className={BAR_SELECT_CLASS}
          emptyLabel={allWorksitesLabel}
          options={worksites.map((item) => ({ value: item.id, label: item.name }))}
          value={worksiteId}
          onValueChange={(value) => setFilter("faena", value)}
        />
      )}
      {!onConciliation && (
        <>
          <OptionSelect
            aria-label="Filtrar por urgencia"
            className={BAR_SELECT_CLASS}
            emptyLabel="Toda urgencia"
            options={URGENCY_OPTIONS.map((option) => ({ value: option.value, label: option.label }))}
            value={urgency?.value ?? ""}
            onValueChange={(value) => setFilters({ urgencia: value || null, urgente: null })}
          />
          <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:items-center">
            <div className="min-w-0 sm:w-36">
              <DatePicker ariaLabel="Creada desde" placeholder="Creada desde" value={from} max={to || undefined} onChange={(iso) => setFilter("desde", iso)} />
            </div>
            <div className="min-w-0 sm:w-36">
              <DatePicker ariaLabel="Creada hasta" placeholder="Creada hasta" value={to} min={from || undefined} onChange={(iso) => setFilter("hasta", iso)} />
            </div>
          </div>
        </>
      )}
    </FilterToolbar>
  )
}
