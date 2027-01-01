"use client"

import { useWorksiteFilterPresence } from "@/components/layout/header-context"
import { Field } from "@/components/ui/field"
import { FilterSearchInput } from "@/components/ui/filter-search-input"
import { ListingToolbar, type ActiveFilterChip } from "@/components/ui/listing-toolbar"
import { OptionSelect, type OptionSelectOption } from "@/components/ui/option-select"
import { useUrlFilters } from "@/lib/hooks/use-url-filters"
import { formatDate } from "@/lib/utils"
import {
  RECORD_ALERT_LABEL, RECORD_ALERTS, RECORD_FILTER_PARAMS, RECORD_SITUATION_LABEL, RECORD_SITUATIONS, advancedFilterCount, parseRecordFilters,
} from "@/lib/services/mantencion/records-filters"
import type { RecordFilterOptions } from "@/lib/services/mantencion/records-query"

/** En la barra los selects toman su ancho natural (la barra les fija `w-auto`); en «Más filtros» llenan el ancho del panel. */
const BAR_SELECT_CLASS = "h-11 text-xs sm:h-8"
const PANEL_SELECT_CLASS = "h-11 w-full text-xs sm:h-8"

const KIND_OPTIONS: OptionSelectOption[] = [
  { value: "P", label: "Preventiva" },
  { value: "C", label: "Correctiva" },
]
const STATUS_OPTIONS: OptionSelectOption[] = [
  { value: "vigente", label: "Vigentes" },
  { value: "anulado", label: "Anulados" },
]
const ALERT_OPTIONS: OptionSelectOption[] = RECORD_ALERTS.map((value) => ({ value, label: RECORD_ALERT_LABEL[value] }))
const SITUATION_OPTIONS: OptionSelectOption[] = RECORD_SITUATIONS.map((value) => ({ value, label: RECORD_SITUATION_LABEL[value] }))

/**
 * Filtros de «Registros» (A2): la búsqueda por folio, código o patente, faena, tipo y
 * «Hecho por» a la vista, y el resto en «Más filtros (N)», con una pastilla removible por
 * cada filtro activo. El período de calendario (desde y hasta) es un `PeriodControl` en la
 * cabecera de la página (regla de período, UI-HIS-4). Todo vive en la URL (`router.replace`,
 * sin mover el scroll) y la lista se filtra en el servidor: por eso la búsqueda es propia y
 * esta ruta está en `ROUTES_WITH_OWN_SEARCH`.
 *
 * La revisión NO es un filtro: son las vistas de la barra (`views`, regla A5: una
 * dimensión = una representación), así que ni es un filtro del panel ni cuenta
 * en «Más filtros (N)», y «Limpiar filtros» no cambia de pestaña.
 *
 * «Hecho por» (quién ejecutó el trabajo) y «Registrado por» (quién lo firmó en
 * el sistema) son filtros distintos a propósito: regla 10. Los rótulos del panel
 * siguen a los de la tabla: «Estado del registro» (vigente o anulado) y «Estado
 * del trabajo» (en taller, con ítems no realizados) son las dos mitades de la
 * columna «Estado».
 */
export function RecordsFilters({ options, allWorksitesLabel = "Todas las faenas", views }: {
  options: RecordFilterOptions
  allWorksitesLabel?: string
  /** Las pestañas de revisión (`StageTabs`): las arma la página con sus contadores y van en la misma fila. */
  views?: React.ReactNode
}) {
  const { searchParams, setFilter, setFilters, getFilter } = useUrlFilters()
  const filters = parseRecordFilters(Object.fromEntries(searchParams.entries()))
  const showWorksite = options.worksites.length > 1
  useWorksiteFilterPresence(showWorksite)

  const worksiteOptions: OptionSelectOption[] = options.worksites.map((item) => ({ value: item.id, label: item.name }))
  const labelOf = (list: OptionSelectOption[], value: string | undefined) => String(list.find((item) => item.value === value)?.label ?? value ?? "")

  const chips: ActiveFilterChip[] = []
  const add = (key: string, label: string, value: string | undefined, displayValue: string, inBar = false) => {
    if (value) chips.push({ key, label, value, displayValue, inBar })
  }
  const inList = (list: OptionSelectOption[], value: string | undefined) => list.some((item) => item.value === value)
  // `inBar`: la búsqueda, la faena (si el selector se dibuja), el tipo y «Hecho por» se leen en su control de la barra
  // y no se repiten bajo ella. El período vive en la cabecera y el resto en «Más filtros»: esos chips se quedan.
  // El parámetro sigue siendo `equipo` (los enlaces que ya existen lo traen), pero busca también por folio.
  add("equipo", "Búsqueda", filters.equipment, filters.equipment ?? "", true)
  add("faena", "Faena", filters.worksiteId, labelOf(worksiteOptions, filters.worksiteId), showWorksite && inList(worksiteOptions, filters.worksiteId))
  add("tipo", "Tipo", filters.kind, labelOf(KIND_OPTIONS, filters.kind), inList(KIND_OPTIONS, filters.kind))
  add("hecho", "Hecho por", filters.executor, labelOf(options.executors, filters.executor), inList(options.executors, filters.executor))
  // El período lo dibuja `PeriodControl` en la cabecera; sus pastillas quedan aquí para que un extremo suelto
  // (sólo «Desde», o sólo «Hasta») se vea y se quite (A2).
  add("desde", "Desde", filters.from, filters.from ? formatDate(filters.from) : "")
  add("hasta", "Hasta", filters.to, filters.to ? formatDate(filters.to) : "")
  add("registro", "Registrado por", filters.registeredBy, labelOf(options.registrars, filters.registeredBy))
  add("estado", "Estado del registro", filters.status, labelOf(STATUS_OPTIONS, filters.status))
  add("alerta", "Alerta", filters.alert, labelOf(ALERT_OPTIONS, filters.alert))
  add("situacion", "Estado del trabajo", filters.situation, labelOf(SITUATION_OPTIONS, filters.situation))

  return (
    <ListingToolbar
      views={views}
      search={<FilterSearchInput param="equipo" placeholder="Folio, código o patente" ariaLabel="Folio, código o patente" className="h-11 w-full pl-8 text-xs sm:h-8 sm:w-52" />}
      overflowTitle="Más filtros de registros"
      overflowDescription="Acota por quién registró, el estado del registro y del trabajo, o una alerta."
      activeChips={chips}
      activeCount={advancedFilterCount(filters)}
      onRemoveChip={(key) => setFilter(key, null)}
      onClearAll={() => setFilters(Object.fromEntries(RECORD_FILTER_PARAMS.map((key) => [key, null])))}
      overflowFilters={(
        <>
          <Field label="Registrado por" htmlFor="rec-f-registro">
            <OptionSelect id="rec-f-registro" className={PANEL_SELECT_CLASS} emptyLabel="Todas las personas" options={options.registrars} value={getFilter("registro")} onValueChange={(v) => setFilter("registro", v)} />
          </Field>
          <Field label="Estado del registro" htmlFor="rec-f-estado">
            <OptionSelect id="rec-f-estado" className={PANEL_SELECT_CLASS} emptyLabel="Vigentes y anulados" options={STATUS_OPTIONS} value={getFilter("estado")} onValueChange={(v) => setFilter("estado", v)} />
          </Field>
          <Field label="Alerta" htmlFor="rec-f-alerta">
            <OptionSelect id="rec-f-alerta" className={PANEL_SELECT_CLASS} emptyLabel="Con o sin alertas" options={ALERT_OPTIONS} value={getFilter("alerta")} onValueChange={(v) => setFilter("alerta", v)} />
          </Field>
          <Field label="Estado del trabajo" htmlFor="rec-f-situacion">
            <OptionSelect id="rec-f-situacion" className={PANEL_SELECT_CLASS} emptyLabel="Cualquiera" options={SITUATION_OPTIONS} value={getFilter("situacion")} onValueChange={(v) => setFilter("situacion", v)} />
          </Field>
        </>
      )}
    >
      {showWorksite && (
        // «Todas las faenas» sólo para quien ve la empresa entera; con alcance limitado, «Todas tus faenas» (UI-REG-8).
        <OptionSelect aria-label="Filtrar por faena" className={BAR_SELECT_CLASS} emptyLabel={allWorksitesLabel} options={worksiteOptions} value={getFilter("faena")} onValueChange={(v) => setFilter("faena", v)} />
      )}
      <OptionSelect aria-label="Filtrar por tipo de mantención" className={BAR_SELECT_CLASS} emptyLabel="Todos los tipos" options={KIND_OPTIONS} value={getFilter("tipo")} onValueChange={(v) => setFilter("tipo", v)} />
      {/* Como sus vecinas («Todas las faenas», «Todos los tipos»), la opción vacía dice de qué es: «Todos» a secas no lo decía. */}
      <OptionSelect aria-label="Filtrar por quién hizo el trabajo" className={BAR_SELECT_CLASS} emptyLabel="Todos los mecánicos y talleres" options={options.executors} value={getFilter("hecho")} onValueChange={(v) => setFilter("hecho", v)} />
    </ListingToolbar>
  )
}
