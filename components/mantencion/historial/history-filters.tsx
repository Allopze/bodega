"use client"

import { useWorksiteFilterPresence } from "@/components/layout/header-context"
import { DatePicker } from "@/components/ui/date-picker"
import { Field } from "@/components/ui/field"
import { FilterSearchInput } from "@/components/ui/filter-search-input"
import { ListingToolbar, type ActiveFilterChip } from "@/components/ui/listing-toolbar"
import { OptionSelect, type OptionSelectOption } from "@/components/ui/option-select"
import { SegmentedControl } from "@/components/ui/segmented-control"
import { ACTION_TYPE_LABELS, SPECIALTIES, SPECIALTY_LABELS, type ActionTypeOrUnknown } from "@/lib/mantencion/action-type"
import { HISTORY_SOURCES, HISTORY_SOURCE_LABELS, monthStart, type HistoryOwnWorkshop, type HistoryPeriodKind } from "@/lib/mantencion/history-view"
import { WORKSHOP_KIND_LABELS, workshopSummary } from "@/lib/mantencion/workshops"
import { useUrlFilters } from "@/lib/hooks/use-url-filters"
import { formatDate } from "@/lib/utils"

const SELECT_CLASS = "h-11 text-xs sm:h-8"
const PANEL_SELECT_CLASS = "h-11 w-full text-xs sm:h-8"

const SOURCE_OPTIONS: OptionSelectOption[] = HISTORY_SOURCES.map((value) => ({ value, label: HISTORY_SOURCE_LABELS[value] }))
/** «Propio · Taller Cholguán»: el taller propio como lo dicen la opción, el chip y el Excel. */
const ownWorkshopLabel = (workshop: HistoryOwnWorkshop) => workshopSummary({ workshopKind: "interno", workshopId: workshop.id, workshopName: workshop.name })

/**
 * «Hecho por»: «Propio» y «Externo» (el tipo) y, por cada taller propio del catálogo, «Propio · <taller>». Todos viajan en el
 * parámetro `taller` (`interno`, `externo` o el id del taller). Un taller desactivado sigue en la lista —lo ya registrado en
 * él se puede filtrar— y se rotula «(inactivo)» (la misma convención de las faenas cerradas).
 */
function workshopOptions(ownWorkshops: readonly HistoryOwnWorkshop[]): OptionSelectOption[] {
  return [
    { value: "interno", label: WORKSHOP_KIND_LABELS.interno },
    { value: "externo", label: WORKSHOP_KIND_LABELS.externo },
    ...ownWorkshops.map((workshop) => ({ value: workshop.id, label: workshop.isActive ? ownWorkshopLabel(workshop) : `${ownWorkshopLabel(workshop)} (inactivo)` })),
  ]
}
const SPECIALTY_OPTIONS: OptionSelectOption[] = SPECIALTIES.map((value) => ({ value, label: SPECIALTY_LABELS[value] }))
/** Los tipos que se eligen (el orden de la lista y de los conteos). */
const TYPE_OPTIONS: ReadonlyArray<{ type: ActionTypeOrUnknown; label: string }> = [
  { type: "correctiva", label: "Correctivas" },
  { type: "preventiva", label: "Preventivas" },
  { type: "predictiva", label: "Predictivas" },
  { type: "sin_clasificar", label: ACTION_TYPE_LABELS.sin_clasificar },
]

/** Lo que el servidor ya resolvió de la URL y los filtros necesitan para dibujarse (nombres, no ids). */
export interface HistoryFiltersState {
  period: HistoryPeriodKind
  from: string
  to: string
  /** Hoy en Chile: tope de «Hasta» y punto de partida de «Rango» desde «Todo el historial» (UI-HIS-8). */
  today: string
  /** Rótulos de los chips que sólo tienen id en la URL. */
  worksiteName?: string
  vehicleLabel?: string
}

/** Conteos por tipo con los demás filtros puestos (los de «Todos» y de cada tipo). */
export interface HistoryTypeCounts {
  total: number
  byType: Record<ActionTypeOrUnknown, number>
}

/**
 * Filtros del Historial de mantenciones. El período, la faena y el equipo cambian qué se LEE de la base; el resto
 * (búsqueda, origen, tipo, taller, especialidad) filtra lo ya leído. Todos se aplican al cambiar —URL con `router.replace`,
 * sin mover el scroll y sin botón «Buscar» (A6)—. `?equipo=` llega desde la matriz, el ranking o la ficha del equipo y
 * no tiene control propio: se ve como pastilla removible. La vista («Ver como») no está aquí: es el control segmentado
 * de la página (una dimensión, una representación).
 */
export function HistoryFilters({ worksites, ownWorkshops = [], state, typeCounts, allWorksitesLabel }: {
  worksites: Array<{ id: string; name: string; isActive: boolean }>
  /** Talleres propios del catálogo, activos e inactivos, para «Hecho por» (`listOwnWorkshops({ includeInactive: true })`). */
  ownWorkshops?: readonly HistoryOwnWorkshop[]
  state: HistoryFiltersState
  typeCounts: HistoryTypeCounts
  /** «Todas las faenas» o «Todas tus faenas», según el alcance de quien mira (UI-REG-8). */
  allWorksitesLabel: string
}) {
  const { searchParams, setFilter, setFilters, getFilter } = useUrlFilters()
  useWorksiteFilterPresence()
  const q = searchParams.get("q") ?? ""
  const worksiteId = getFilter("faena")
  const vehicleId = getFilter("equipo")
  const source = getFilter("origen")
  const type = getFilter("tipo")
  const specialty = getFilter("especialidad")

  // `taller` es «interno», «externo» o el id de un taller propio. Uno que el catálogo no conoce no filtra nada (la página lo
  // trata como «sin filtro»): ni chip ni cuenta.
  const workshopChoices = workshopOptions(ownWorkshops)
  const workshopValue = getFilter("taller")
  const workshop = workshopChoices.some((option) => option.value === workshopValue) ? workshopValue : ""
  const ownWorkshop = ownWorkshops.find((item) => item.id === workshop)

  const typeOption = TYPE_OPTIONS.find((option) => option.type === type)
  const moreCount = [type, workshop, specialty].filter(Boolean).length
  // Una faena cerrada se rotula «(inactiva)», igual que en Registros (UI-HIS-13).
  const worksiteOptions: OptionSelectOption[] = worksites.map((site) => ({ value: site.id, label: site.isActive ? site.name : `${site.name} (inactiva)` }))

  // `inBar`: búsqueda, faena (si está entre las opciones), origen, período «Todo» y las fechas del rango se leen en su
  // control de la barra y no se repiten bajo ella. `equipo` llega por enlace y tipo/taller/especialidad viven en «Más
  // filtros»: esos chips se quedan.
  const chips: ActiveFilterChip[] = []
  if (q) chips.push({ key: "q", label: "Búsqueda", value: q, displayValue: q, inBar: true })
  if (worksiteId) chips.push({ key: "faena", label: "Faena", value: worksiteId, displayValue: state.worksiteName ?? "La elegida", inBar: worksiteOptions.some((option) => option.value === worksiteId) })
  if (vehicleId) chips.push({ key: "equipo", label: "Equipo", value: vehicleId, displayValue: state.vehicleLabel ?? "El elegido" })
  if (source) chips.push({ key: "origen", label: "Origen", value: source, displayValue: String(SOURCE_OPTIONS.find((option) => option.value === source)?.label ?? source), inBar: SOURCE_OPTIONS.some((option) => option.value === source) })
  if (typeOption) chips.push({ key: "tipo", label: "Tipo", value: typeOption.type, displayValue: typeOption.label })
  if (workshop) chips.push({
    key: "taller", label: "Hecho por", value: workshop,
    displayValue: ownWorkshop ? ownWorkshopLabel(ownWorkshop) : workshop === "externo" ? WORKSHOP_KIND_LABELS.externo : WORKSHOP_KIND_LABELS.interno,
  })
  if (specialty) chips.push({ key: "especialidad", label: "Especialidad", value: specialty, displayValue: String(SPECIALTY_OPTIONS.find((option) => option.value === specialty)?.label ?? specialty) })
  if (state.period === "todo") chips.push({ key: "periodo", label: "Período", value: "todo", displayValue: "Todo el historial", inBar: true })
  if (state.period === "personalizado") {
    chips.push({ key: "desde", label: "Desde", value: state.from, displayValue: formatDate(state.from), inBar: true })
    chips.push({ key: "hasta", label: "Hasta", value: state.to, displayValue: formatDate(state.to), inBar: true })
  }

  function changePeriod(next: HistoryPeriodKind) {
    // Pasar a «Rango» desde «Todo el historial» parte de los últimos 12 meses, no de 01-01-2000 (UI-HIS-8).
    if (next === "personalizado") setFilters({ periodo: null, desde: state.period === "todo" ? monthStart(state.today, -11) : state.from, hasta: state.to })
    else setFilters({ periodo: next === "todo" ? "todo" : null, desde: null, hasta: null })
  }

  const periodItems = [
    { key: "12m", label: "12 meses", active: state.period === "12m", onClick: () => changePeriod("12m") },
    { key: "todo", label: "Todo", active: state.period === "todo", onClick: () => changePeriod("todo") },
    { key: "personalizado", label: "Rango", active: state.period === "personalizado", onClick: () => changePeriod("personalizado") },
  ]
  const typeItems = [
    { key: "todos", label: `Todos (${typeCounts.total})`, active: !typeOption, onClick: () => setFilter("tipo", null) },
    ...TYPE_OPTIONS.map(({ type: value, label }) => ({
      key: value, label: `${label} (${typeCounts.byType[value]})`, active: typeOption?.type === value, onClick: () => setFilter("tipo", value),
    })),
  ]

  return (
    <ListingToolbar
      search={(
        <FilterSearchInput
          placeholder="Folio, equipo, trabajo o taller"
          ariaLabel="Buscar en el historial de mantenciones"
          className="h-11 w-full pl-8 text-xs sm:h-8 sm:w-72"
        />
      )}
      activeChips={chips}
      onRemoveChip={(key) => {
        // Quitar una fecha vuelve al período por defecto: un rango a medias no es un período.
        if (key === "desde" || key === "hasta") setFilters({ desde: null, hasta: null })
        else setFilter(key, null)
      }}
      onClearAll={() => setFilters({ q: null, faena: null, equipo: null, origen: null, tipo: null, taller: null, especialidad: null, periodo: null, desde: null, hasta: null })}
      activeCount={moreCount}
      overflowTitle="Más filtros del historial"
      overflowDescription="Acota por tipo de trabajo, quién lo hizo o la especialidad."
      overflowFilters={(
        <>
          <SegmentedControl ariaLabel="Filtrar por tipo de trabajo" eyebrow="Tipo de trabajo" variant="pills" items={typeItems} />
          <Field label="Hecho por" htmlFor="hist-f-taller">
            <OptionSelect id="hist-f-taller" className={PANEL_SELECT_CLASS} emptyLabel="Propio y externo" options={workshopChoices} value={workshop} onValueChange={(value) => setFilter("taller", value)} />
          </Field>
          <Field label="Especialidad" htmlFor="hist-f-especialidad">
            <OptionSelect id="hist-f-especialidad" className={PANEL_SELECT_CLASS} emptyLabel="Todas las especialidades" options={SPECIALTY_OPTIONS} value={specialty} onValueChange={(value) => setFilter("especialidad", value)} />
          </Field>
        </>
      )}
    >
      <OptionSelect aria-label="Filtrar por faena" className={SELECT_CLASS} emptyLabel={allWorksitesLabel} options={worksiteOptions} value={worksiteId} onValueChange={(value) => setFilter("faena", value)} />
      <OptionSelect aria-label="Filtrar por origen del trabajo" className={SELECT_CLASS} emptyLabel="Todos los orígenes" options={SOURCE_OPTIONS} value={source} onValueChange={(value) => setFilter("origen", value)} />
      <SegmentedControl ariaLabel="Período del historial" variant="segmented" items={periodItems} className="max-w-full" />
      {state.period === "personalizado" && (
        <>
          <DatePicker ariaLabel="Mantenciones desde" placeholder="Desde" value={state.from} max={state.to} onChange={(value) => setFilter("desde", value)} className="h-11 w-full text-xs sm:h-8 sm:w-36" />
          <DatePicker ariaLabel="Mantenciones hasta" placeholder="Hasta" value={state.to} min={state.from} max={state.today} onChange={(value) => setFilter("hasta", value)} className="h-11 w-full text-xs sm:h-8 sm:w-36" />
        </>
      )}
    </ListingToolbar>
  )
}
