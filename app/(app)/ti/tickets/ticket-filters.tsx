"use client"

import { useWorksiteFilterPresence } from "@/components/layout/header-context"
import { Field } from "@/components/ui/field"
import { ListingToolbar, type ActiveFilterChip } from "@/components/ui/listing-toolbar"
import { FilterSearchInput } from "@/components/ui/filter-search-input"
import { OptionSelect, type OptionSelectOption } from "@/components/ui/option-select"
import { useUrlFilters } from "@/lib/hooks/use-url-filters"
import { IT_TICKET_CATEGORY_META, IT_TICKET_PRIORITY_META } from "@/lib/services/ti/constants"
import { IT_TICKET_CATEGORIES, IT_TICKET_PRIORITIES } from "@/lib/validation/ti"
import { DEFAULT_TICKET_ORDER, TICKET_ORDERS, type TicketOrder } from "@/lib/services/ti/ticket-sla"

const ASSIGNEE_OPTIONS: OptionSelectOption[] = [
  { value: "yo", label: "Asignados a mí" },
  { value: "sin_asignar", label: "Sin asignar" },
]
const DUE_OPTIONS: OptionSelectOption[] = [
  { value: "vencido", label: "Vencidos" },
  { value: "por_vencer", label: "Vencen en 24 h" },
]
const ORDER_LABELS: Record<TicketOrder, string> = {
  urgencia: "Más urgentes primero",
  vence: "Vencen antes",
  prioridad: "Mayor prioridad",
  actualizado: "Actualizados recientemente",
  creado: "Creados recientemente",
}
const ORDER_OPTIONS: OptionSelectOption[] = TICKET_ORDERS.map((value) => ({ value, label: ORDER_LABELS[value] }))

const SELECT_CLASS = "h-11 w-full text-xs sm:h-8 sm:w-44"

/**
 * Filtros de la mesa de ayuda. La búsqueda es propia (esta ruta está en
 * `ROUTES_WITH_OWN_SEARCH`): la lista pagina en el servidor y el filtro de la
 * shell solo vería la página cargada.
 *
 * A la vista: búsqueda, atención y responsable. Vencimiento, prioridad, categoría,
 * faena y orden van en «Más filtros», con contador de los activos (A2). El estado no
 * es un criterio: lo expresan las vistas (A5), que llegan en `views`.
 */
export function TicketFilters({
  worksites,
  canManage,
  views,
  attention,
}: {
  worksites: { id: string; name: string }[]
  canManage: boolean
  views?: React.ReactNode
  /** «Todos · Requiere tu atención»: un eje distinto del estado, así que va con los criterios. */
  attention?: React.ReactNode
}) {
  useWorksiteFilterPresence(worksites.length > 1)
  const { getFilter: get, setFilter, clearFilters } = useUrlFilters({ pageKey: "pagina" })
  const q = get("q")
  const assignee = canManage ? get("asignado") : ""
  const due = get("vencimiento")
  const priority = get("prioridad")
  const category = get("categoria")
  const worksite = get("faena")
  const order = (TICKET_ORDERS as readonly string[]).includes(get("orden")) ? get("orden") as TicketOrder : DEFAULT_TICKET_ORDER

  const worksiteOptions: OptionSelectOption[] = worksites.map((w) => ({ value: w.id, label: w.name }))
  const priorityOptions: OptionSelectOption[] = IT_TICKET_PRIORITIES.map((p) => ({ value: p, label: IT_TICKET_PRIORITY_META[p]?.label ?? p }))
  const categoryOptions: OptionSelectOption[] = IT_TICKET_CATEGORIES.map((c) => ({ value: c, label: IT_TICKET_CATEGORY_META[c] ?? c }))

  // `inBar`: búsqueda y responsable se leen en su control de la barra y no se repiten bajo ella.
  // Vencimiento, prioridad, categoría, faena y orden sólo viven en «Más filtros»: su chip se queda.
  const chips: ActiveFilterChip[] = []
  const addChip = (key: string, label: string, value: string, options: OptionSelectOption[], inBar = false) => {
    const match = options.find((o) => o.value === value)
    if (match) chips.push({ key, label, value, displayValue: String(match.label), inBar })
  }
  if (q) chips.push({ key: "q", label: "Búsqueda", value: q, displayValue: q, inBar: true })
  addChip("asignado", "Responsable", assignee, ASSIGNEE_OPTIONS, true)
  addChip("vencimiento", "Vencimiento", due, DUE_OPTIONS)
  addChip("prioridad", "Prioridad", priority, priorityOptions)
  addChip("categoria", "Categoría", category, categoryOptions)
  addChip("faena", "Faena", worksite, worksiteOptions)
  if (order !== DEFAULT_TICKET_ORDER) addChip("orden", "Orden", order, ORDER_OPTIONS)

  // El orden no es una condición: con sólo él puesto no hay nada que limpiar y el botón no se ofrece.
  const clearable = Boolean(q || assignee || due || priority || category || worksite)
  const overflowActive = [due, priority, category, worksite, order !== DEFAULT_TICKET_ORDER].filter(Boolean).length

  return (
    <ListingToolbar
      views={views}
      search={
        <FilterSearchInput
          param="q"
          pageKeys={["pagina"]}
          placeholder="Buscar ticket, trabajador o equipo..."
          ariaLabel="Buscar tickets"
        />
      }
      activeChips={chips}
      activeCount={overflowActive}
      onRemoveChip={(key) => setFilter(key, null)}
      // Conserva el estado (vista), «Requiere tu atención» y el orden: no son filtros de esta barra.
      onClearAll={clearable ? () => clearFilters(["estado", "atencion", "orden"]) : undefined}
      overflowFilters={(
        <>
          <Field label="Vencimiento" htmlFor="tickets-vencimiento">
            <OptionSelect
              id="tickets-vencimiento"
              aria-label="Filtrar por vencimiento"
              emptyLabel="Todos los vencimientos"
              options={DUE_OPTIONS}
              value={due}
              onValueChange={(v) => setFilter("vencimiento", v)}
            />
          </Field>
          <Field label="Prioridad" htmlFor="tickets-prioridad">
            <OptionSelect
              id="tickets-prioridad"
              aria-label="Filtrar por prioridad"
              emptyLabel="Toda prioridad"
              options={priorityOptions}
              value={priority}
              onValueChange={(v) => setFilter("prioridad", v)}
            />
          </Field>
          <Field label="Categoría" htmlFor="tickets-categoria">
            <OptionSelect
              id="tickets-categoria"
              aria-label="Filtrar por categoría"
              emptyLabel="Todas las categorías"
              options={categoryOptions}
              value={category}
              onValueChange={(v) => setFilter("categoria", v)}
            />
          </Field>
          {worksites.length > 1 && (
            <Field label="Faena" htmlFor="tickets-faena">
              <OptionSelect
                id="tickets-faena"
                aria-label="Filtrar por faena"
                emptyLabel="Todas las faenas"
                options={worksiteOptions}
                value={worksite}
                onValueChange={(v) => setFilter("faena", v)}
              />
            </Field>
          )}
          <Field label="Orden" htmlFor="tickets-orden">
            <OptionSelect
              id="tickets-orden"
              aria-label="Ordenar por"
              options={ORDER_OPTIONS}
              value={order}
              onValueChange={(v) => setFilter("orden", v === DEFAULT_TICKET_ORDER ? null : v)}
            />
          </Field>
        </>
      )}
    >
      {attention}
      {canManage && (
        <OptionSelect
          aria-label="Filtrar por responsable"
          className={SELECT_CLASS}
          emptyLabel="Todos los responsables"
          options={ASSIGNEE_OPTIONS}
          value={assignee}
          onValueChange={(v) => setFilter("asignado", v)}
        />
      )}
    </ListingToolbar>
  )
}
