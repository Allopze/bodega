"use client"

import { useWorksiteFilterPresence } from "@/components/layout/header-context"
import { useState } from "react"
import { Checkbox } from "@/components/ui/checkbox"
import { FilterSearchInput } from "@/components/ui/filter-search-input"
import { ListingToolbar, type ActiveFilterChip } from "@/components/ui/listing-toolbar"
import { Field } from "@/components/ui/field"
import { ListingViews } from "@/components/ui/listing-views"
import { OptionSelect, type OptionSelectOption } from "@/components/ui/option-select"
import { ALL_WORKSITES_LABEL } from "@/lib/auth/worksite-label"
import { useUrlFilters } from "@/lib/hooks/use-url-filters"
import { EQUIPMENT_STATE_LABEL } from "@/lib/mantencion/format"
import { MANT_EQUIPMENT_STATES } from "@/lib/mantencion/types"
import { NO_SCHEDULE, dueWithinLabel, parseEquipmentListFilters } from "@/lib/services/mantencion/equipment-list"

const SELECT_CLASS = "h-11 w-full text-xs sm:h-8 sm:w-44"
const PANEL_SELECT_CLASS = "h-11 w-full text-xs sm:h-8"

const STATE_OPTIONS: OptionSelectOption[] = MANT_EQUIPMENT_STATES.map((value) => ({ value, label: EQUIPMENT_STATE_LABEL[value] }))

// Opciones cortas: el rótulo del filtro y de su chip ya dicen «Estimación GPS» (antes salía «Estimación GPS: Vencida (estimación GPS)»).
const GPS_STATE_OPTIONS: OptionSelectOption[] = [
  { value: "vencida", label: "Vencida" },
  { value: "proxima", label: "Próxima" },
]

export interface EquipmentFilterOptions {
  worksites: OptionSelectOption[]
  types: OptionSelectOption[]
  schedules: OptionSelectOption[]
}

/** Todo lo que la barra escribe en la URL: «Limpiar filtros» los quita todos. */
const FILTER_KEYS = ["q", "faena", "tipo", "pauta", "estado", "estimacionGps", "bajas", "taller", "vence", "telemetria", "atencion"] as const

/**
 * Casilla ligada a un parámetro de la URL. Responde al toque antes de que termine la navegación y, si la URL
 * cambia por otro camino (quitar el chip, «Limpiar filtros»), se vuelve a alinear con ella.
 */
function useUrlToggle(urlValue: boolean) {
  const [value, setValue] = useState(urlValue)
  const [seenUrlValue, setSeenUrlValue] = useState(urlValue)
  if (seenUrlValue !== urlValue) {
    setSeenUrlValue(urlValue)
    setValue(urlValue)
  }
  return [value, setValue] as const
}

/**
 * Filtros de «Equipos» (A2): las vistas «Todos / Requiere tu atención», la búsqueda de texto (`?q=`, que filtra en el
 * servidor), faena y estado a la vista; tipo, pauta, estimación GPS y las casillas «En taller» y «Mostrar dados de baja»
 * en «Más filtros». Todo vive en la
 * URL (`router.replace`, sin mover el scroll), así que el panel puede enlazar con
 * `?estado=vencida` o `?taller=1` y el filtro sobrevive a recargar la página.
 */
export function EquipmentFilters({ options, canViewGps = true, attentionCount = 0, allWorksitesLabel = ALL_WORKSITES_LABEL }: { options: EquipmentFilterOptions; canViewGps?: boolean; /** Equipos vencidos o próximos del alcance: el contador del control «Requiere tu atención». */ attentionCount?: number; /** Rótulo de «todas» del selector de faena según el alcance (`allWorksitesLabel`); sin él, el global. */ allWorksitesLabel?: string }) {
  const { searchParams, setFilter, setFilters, getFilter } = useUrlFilters()
  useWorksiteFilterPresence()
  const filters = parseEquipmentListFilters(Object.fromEntries(searchParams.entries()))
  const [includeRetired, setIncludeRetired] = useUrlToggle(filters.includeRetired)
  const [inWorkshop, setInWorkshop] = useUrlToggle(filters.inWorkshop === true)
  const labelOf = (list: OptionSelectOption[], value: string | undefined) => String(list.find((item) => item.value === value)?.label ?? value ?? "")

  const chips: ActiveFilterChip[] = []
  const add = (key: string, label: string, value: string | undefined, displayValue: string, inBar = false) => {
    if (value) chips.push({ key, label, value, displayValue, inBar })
  }
  const inList = (list: OptionSelectOption[], value: string | undefined) => list.some((item) => item.value === value)
  const scheduleOptions: OptionSelectOption[] = [...options.schedules, { value: NO_SCHEDULE, label: "Sin pauta" }]
  // `inBar`: faena y estado se leen en su select de la barra y no se repiten bajo ella. Tipo, pauta, estimación GPS,
  // «En taller» y «dados de baja» viven en «Más filtros» (o llegan desde el Panel): esos chips se quedan.
  add("q", "Búsqueda", filters.q, filters.q ?? "", true)
  add("faena", "Faena", filters.worksiteId, labelOf(options.worksites, filters.worksiteId), inList(options.worksites, filters.worksiteId))
  add("tipo", "Tipo", filters.typeId, labelOf(options.types, filters.typeId))
  add("pauta", "Pauta", filters.scheduleId, filters.scheduleId === NO_SCHEDULE ? "Sin pauta" : labelOf(options.schedules, filters.scheduleId))
  // «Estado de mantención» en el chip, la columna y el Excel: para Flota el estado de un equipo es otra cosa (UI-EQ-12).
  add("estado", "Estado de mantención", filters.state, labelOf(STATE_OPTIONS, filters.state), inList(STATE_OPTIONS, filters.state))
  if (canViewGps) add("estimacionGps", "Estimación GPS", filters.gpsEstimate, labelOf(GPS_STATE_OPTIONS, filters.gpsEstimate))
  // «En taller» se elige con su casilla o llega desde la cifra del Panel; el chip lo quita (A2).
  if (filters.inWorkshop) chips.push({ key: "taller", label: "Situación", value: "1", displayValue: "En taller" })
  // «Vencen en 7 días» del Panel llega con `?vence=7`: no tiene control propio, sólo su chip, que lo quita.
  if (filters.dueWithinDays !== undefined) chips.push({ key: "vence", label: "Preventiva", value: String(filters.dueWithinDays), displayValue: dueWithinLabel(filters.dueWithinDays) })
  // «Equipos Cat» del Panel llega con `?telemetria=alerta`: tampoco tiene control, sólo su chip.
  if (filters.telematicsAlert) chips.push({ key: "telemetria", label: "Telemetría Cat", value: "alerta", displayValue: "con alerta" })
  // «Requiere tu atención» se lee en su vista: el chip no se repite.
  if (filters.attention) chips.push({ key: "atencion", label: "Atención", value: "1", displayValue: "requiere tu atención", inBar: true })
  if (filters.includeRetired && filters.state !== "baja") chips.push({ key: "bajas", label: "Incluye", value: "1", displayValue: "dados de baja" })

  // Con las vistas en la fila, a la vista quedan la búsqueda, faena y estado; el resto va en «Más filtros de equipos»,
  // con el número de los que están puestos.
  const overflowActive = [filters.typeId, filters.scheduleId, canViewGps && filters.gpsEstimate, filters.inWorkshop, filters.includeRetired].filter(Boolean).length

  return (
    <ListingToolbar
      // TB5: lo accionable va primero, con el mismo criterio que la OT de la fila (`offersWorkOrderAction`).
      views={(
        <ListingViews
          ariaLabel="Filtrar por atención requerida"
          historyMode="replace"
          views={[
            { key: "todos", label: "Todos", active: !filters.attention, params: { atencion: null } },
            { key: "atencion", label: "Requiere tu atención", count: attentionCount, active: filters.attention === true, params: { atencion: "1" } },
          ]}
        />
      )}
      search={(
        <FilterSearchInput
          param="q"
          pageKeys={[]}
          placeholder="Código, patente, marca o faena"
          ariaLabel="Buscar equipos por código, patente, marca o faena"
          className="h-11 w-full pl-8 text-xs sm:h-8 sm:w-60"
        />
      )}
      activeChips={chips}
      onRemoveChip={(key) => setFilter(key, null)}
      onClearAll={() => setFilters(Object.fromEntries(FILTER_KEYS.map((key) => [key, null])))}
      activeCount={overflowActive}
      overflowTitle="Más filtros de equipos"
      overflowFilters={(
        <div className="flex flex-col gap-4">
          <Field label="Tipo de equipo" htmlFor="eq-f-tipo">
            <OptionSelect id="eq-f-tipo" className={PANEL_SELECT_CLASS} emptyLabel="Todos los tipos" options={options.types} value={getFilter("tipo")} onValueChange={(v) => setFilter("tipo", v)} />
          </Field>
          <Field label="Pauta" htmlFor="eq-f-pauta">
            <OptionSelect id="eq-f-pauta" className={PANEL_SELECT_CLASS} emptyLabel="Todas las pautas" options={scheduleOptions} value={getFilter("pauta")} onValueChange={(v) => setFilter("pauta", v)} />
          </Field>
          {canViewGps && (
            <Field label="Estimación GPS" htmlFor="eq-f-gps">
              <OptionSelect id="eq-f-gps" className={PANEL_SELECT_CLASS} emptyLabel="Toda estimación GPS" options={GPS_STATE_OPTIONS} value={getFilter("estimacionGps")} onValueChange={(v) => setFilter("estimacionGps", v)} />
            </Field>
          )}
          {/* Las dos casillas van juntas y bajan de fila como un solo grupo. */}
          <div className="flex min-h-11 flex-wrap items-center gap-x-4 gap-y-2">
            <Checkbox
              id="eq-f-taller"
              label="En taller"
              checked={inWorkshop}
              onChange={(event) => {
                setInWorkshop(event.target.checked)
                setFilter("taller", event.target.checked ? "1" : null)
              }}
            />
            <Checkbox
              id="eq-f-bajas"
              label="Mostrar dados de baja"
              checked={includeRetired}
              // Con «Estado: Dado de baja» las bajas ya están a la vista: la casilla no se puede apagar.
              disabled={filters.state === "baja"}
              onChange={(event) => {
                setIncludeRetired(event.target.checked)
                setFilter("bajas", event.target.checked ? "1" : null)
              }}
            />
          </div>
        </div>
      )}
    >
      <OptionSelect aria-label="Filtrar por faena" className={SELECT_CLASS} emptyLabel={allWorksitesLabel} options={options.worksites} value={getFilter("faena")} onValueChange={(v) => setFilter("faena", v)} />
      <OptionSelect aria-label="Estado de mantención" className={SELECT_CLASS} emptyLabel="Todos los estados" options={STATE_OPTIONS} value={getFilter("estado")} onValueChange={(v) => setFilter("estado", v)} />
    </ListingToolbar>
  )
}
