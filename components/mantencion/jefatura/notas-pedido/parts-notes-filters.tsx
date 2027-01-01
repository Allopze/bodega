"use client"

import { useWorksiteFilterPresence } from "@/components/layout/header-context"
import { Field } from "@/components/ui/field"
import { FilterSearchInput } from "@/components/ui/filter-search-input"
import { ListingToolbar, type ActiveFilterChip } from "@/components/ui/listing-toolbar"
import { OptionSelect } from "@/components/ui/option-select"
import { PeriodControl } from "@/components/ui/period-control"
import { useUrlFilters } from "@/lib/hooks/use-url-filters"
import { PARTS_NOTE_DESTINATION_LABELS, PARTS_NOTE_DESTINATIONS } from "@/lib/mantencion/contracts"
import { noteAgeBucketLabel } from "@/lib/mantencion/parts-notes-age"
import { formatDate } from "@/lib/utils"
import {
  advancedFilterCount, filtersForTab, NOTE_FILTER_PARAMS, NOTE_STATUS_TEXT, parsePartsNoteFilters, STATUSES_BY_TAB, URGENCY_OPTIONS, type InboxTab,
} from "./parts-notes-format"

const BAR_SELECT_CLASS = "h-11 text-xs sm:h-8"
const PANEL_SELECT_CLASS = "h-11 w-full text-xs sm:h-8"

/**
 * Filtros de la bandeja (A2): cuatro primarios —búsqueda, faena, urgencia y el período de creación (un `PeriodControl` de rango,
 * como «Pedida» en OT)— y, en «Más filtros» con su contador, el estado exacto y el destino. Una pastilla removible por cada filtro
 * activo. La búsqueda ya cubre solicitante, equipo, cargo, N° de parte, SKU y producto (SIM-NP-1): esos tres cuadros se retiraron,
 * pero `?solicitante=`, `?equipo=` y `?articulo=` de enlaces viejos siguen filtrando y se ven como pastilla removible.
 * La antigüedad no tiene control propio (A5: una dimensión, una representación): la elige el gráfico de arriba de la tabla y,
 * activa, queda como una pastilla más, que también la quita desde pestañas donde el gráfico no se dibuja.
 * Todo vive en la URL (`router.replace`, sin mover el scroll) y lo resuelve el servidor: la ruta está en `ROUTES_WITH_OWN_SEARCH`
 * y la búsqueda va rotulada, porque la lista pagina en el servidor y el filtro de la barra superior sólo vería la página cargada.
 *
 * El estado exacto (uno de los nueve) afina DENTRO de la pestaña activa y sólo ofrece los estados de esa pestaña (A5: la
 * pestaña sigue siendo la representación principal del estado). En «Por conciliar» no hay notas que filtrar: sólo la faena.
 * Con una sola faena en el alcance no hay nada que elegir y el selector no se dibuja.
 */
export function PartsNotesFilters({ worksites, allWorksitesLabel, tab = "por_revisar", views, resultFilter }: {
  worksites: Array<{ id: string; name: string }>
  allWorksitesLabel: string
  tab?: InboxTab
  /** Las pestañas de la bandeja (`StageTabs`), armadas por la página con sus contadores. */
  views?: React.ReactNode
  /** En «Cerradas», el resultado (cerrada, rechazada o anulada): un segundo eje, que sigue siendo de enlaces. */
  resultFilter?: React.ReactNode
}) {
  const { searchParams, setFilter, setFilters, getFilter } = useUrlFilters({ pageKey: "pagina" })
  // Sólo lo que la pestaña puede usar: el estado de otra pestaña y la antigüedad fuera de las abiertas no se ofrecen (UI-NP-3).
  const filters = filtersForTab(parsePartsNoteFilters(Object.fromEntries(searchParams.entries())), tab)
  const showWorksite = worksites.length > 1
  useWorksiteFilterPresence(showWorksite)
  const onConciliation = tab === "por_conciliar"

  const worksiteId = getFilter("faena")
  // `urgente=1` es un atajo de `urgencia=urgente`: el selector y la pastilla leen el filtro ya interpretado.
  const urgency = URGENCY_OPTIONS.find((option) => option.value === (filters.urgent === undefined ? undefined : filters.urgent ? "urgente" : "normal"))
  const from = filters.from ?? ""
  const to = filters.to ?? ""
  // En «Cerradas» el estado exacto lo elige el filtro por resultado de la barra (`PartsNotesClosedFilter`): no se repite aquí.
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
    // El período de creación es un solo `PeriodControl` de rango y se resume en una sola pastilla (como «Pedida» en OT).
    if (from || to) {
      const range = from && to ? `entre ${formatDate(from)} y ${formatDate(to)}` : from ? `desde ${formatDate(from)}` : `hasta ${formatDate(to)}`
      chips.push({ key: "creada", label: "Creada", value: `${from}|${to}`, displayValue: range, inBar: true })
    }
    add("situacion", "Estado", filters.status, filters.status ? NOTE_STATUS_TEXT[filters.status] : undefined, statusInChips)
    add("destino", "Destino", filters.destination, filters.destination ? PARTS_NOTE_DESTINATION_LABELS[filters.destination] : undefined)
    // Sin control propio desde SIM-NP-1: sólo enlaces antiguos los traen, y la pastilla los quita.
    add("solicitante", "Solicitante", filters.requester)
    add("equipo", "Equipo", filters.equipment)
    add("articulo", "Repuesto", filters.article)
  }

  return (
    <ListingToolbar
      views={views}
      search={(
        <FilterSearchInput
          param="q"
          pageKeys={["pagina"]}
          placeholder={onConciliation ? "Registro, OT o repuesto" : "Nota, OT, equipo, solicitante, repuesto o N° de parte"}
          ariaLabel={onConciliation
            ? "Buscar repuestos por conciliar por registro, orden de trabajo o repuesto"
            : "Buscar notas de pedido por código, orden de trabajo, equipo, solicitante, repuesto o número de parte"}
          className="h-11 w-full pl-8 text-xs sm:h-8 sm:w-72"
        />
      )}
      activeChips={chips}
      activeCount={onConciliation ? 0 : advancedFilterCount(filters) - (statusInChips && filters.status ? 1 : 0)}
      onRemoveChip={(key) => {
        if (key === "urgencia") return setFilters({ urgencia: null, urgente: null })
        if (key === "creada") return setFilters({ desde: null, hasta: null })
        return setFilter(key, null)
      }}
      onClearAll={() => setFilters(Object.fromEntries(NOTE_FILTER_PARAMS.map((key) => [key, null])))}
      overflowTitle="Más filtros de las notas"
      overflowDescription="Afina por estado o destino."
      overflowFilters={onConciliation ? undefined : (
        <>
          {statusOptions.length > 0 && (
            <Field label="Estado" htmlFor="np-f-estado">
              <OptionSelect
                id="np-f-estado"
                className={PANEL_SELECT_CLASS}
                emptyLabel="Todos los estados de la pestaña"
                options={statusOptions}
                value={filters.status ?? ""}
                onValueChange={(value) => setFilter("situacion", value)}
              />
            </Field>
          )}
          <Field label="Destino" htmlFor="np-f-destino">
            <OptionSelect
              id="np-f-destino"
              className={PANEL_SELECT_CLASS}
              emptyLabel="Faena y taller"
              options={PARTS_NOTE_DESTINATIONS.map((value) => ({ value, label: PARTS_NOTE_DESTINATION_LABELS[value] }))}
              value={filters.destination ?? ""}
              onValueChange={(value) => setFilter("destino", value)}
            />
          </Field>
        </>
      )}
    >
      {resultFilter}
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
          <PeriodControl mode="range" from={from} to={to} groupLabel="Fecha de creación" />
        </>
      )}
    </ListingToolbar>
  )
}
