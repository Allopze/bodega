"use client"

import { useRouter, useSearchParams } from "next/navigation"
import { FilterToolbar, type ActiveFilterChip } from "@/components/ui/filter-toolbar"
import { FilterSearchInput } from "@/components/ui/filter-search-input"
import { OptionSelect } from "@/components/ui/option-select"
import type { FeedbackListQuery } from "@/lib/services/feedback-list-query"
import {
  FEEDBACK_ESTADO_LABELS,
  FEEDBACK_PRIORIDADES,
  FEEDBACK_TIPOS,
  FEEDBACK_TIPO_LABELS,
} from "@/lib/validation/feedback"
import { FEEDBACK_PRIORIDAD_LABELS } from "./feedback-labels"

const STATUS_OPTIONS = (["abierto", "en_progreso", "resuelto", "descartado"] as const).map((value) => ({
  value,
  label: FEEDBACK_ESTADO_LABELS[value],
}))
const TYPE_OPTIONS = FEEDBACK_TIPOS.map((value) => ({ value, label: FEEDBACK_TIPO_LABELS[value] }))
const PRIORITY_OPTIONS = FEEDBACK_PRIORIDADES.map((value) => ({ value, label: FEEDBACK_PRIORIDAD_LABELS[value] }))
const SLA_OPTIONS = [
  { value: "overdue", label: "Fuera de SLA" },
  { value: "due_soon", label: "Vence en 24 h" },
]

export function FeedbackFilters({ current }: { current: FeedbackListQuery }) {
  const router = useRouter()
  const searchParams = useSearchParams()
  function setFilter(key: string, value: string) {
    const params = new URLSearchParams(Array.from(searchParams.entries()))
    if (value) params.set(key, value)
    else params.delete(key)
    params.delete("page")
    const query = params.toString()
    router.replace(query ? `/soporte?${query}` : "/soporte", { scroll: false })
  }
  // Los cinco filtros tienen su control a la vista (búsqueda y cuatro selects): ningún chip se repite bajo la barra
  // (`inBar`), pero todos siguen contando para «Limpiar filtros».
  const chips: ActiveFilterChip[] = []
  if (current.q) chips.push({ key: "q", label: "Búsqueda", value: current.q, displayValue: current.q, inBar: true })
  for (const [key, value, label, options] of [
    ["estado", current.estado, "Estado", STATUS_OPTIONS],
    ["tipo", current.tipo, "Tipo", TYPE_OPTIONS],
    ["prioridad", current.priority, "Prioridad", PRIORITY_OPTIONS],
    ["sla", current.sla, "SLA", SLA_OPTIONS],
  ] as const) {
    const option = options.find((item) => item.value === value)
    if (option) chips.push({ key, label, value: option.value, displayValue: option.label, inBar: true })
  }
  return (
    <FilterToolbar
      activeChips={chips}
      hasActiveFilters={chips.length > 0}
      onRemoveChip={(key) => {
        setFilter(key, "")
      }}
      onClearAll={() => router.replace("/soporte", { scroll: false })}
    >
      <FilterSearchInput
        param="q"
        placeholder="Buscar título o descripción..."
        ariaLabel="Buscar reportes de soporte"
      />
      <OptionSelect
        aria-label="Filtrar por estado"
        className="h-11 w-full text-xs sm:h-8 sm:w-40"
        emptyLabel="Todos los estados"
        options={STATUS_OPTIONS}
        value={current.estado ?? ""}
        onValueChange={(value) => setFilter("estado", value)}
      />
      <OptionSelect
        aria-label="Filtrar por tipo"
        className="h-11 w-full text-xs sm:h-8 sm:w-40"
        emptyLabel="Todos los tipos"
        options={TYPE_OPTIONS}
        value={current.tipo ?? ""}
        onValueChange={(value) => setFilter("tipo", value)}
      />
      <OptionSelect
        aria-label="Filtrar por prioridad"
        className="h-11 w-full text-xs sm:h-8 sm:w-40"
        emptyLabel="Todas las prioridades"
        options={PRIORITY_OPTIONS}
        value={current.priority ?? ""}
        onValueChange={(value) => setFilter("prioridad", value)}
      />
      <OptionSelect
        aria-label="Filtrar por SLA"
        className="h-11 w-full text-xs sm:h-8 sm:w-40"
        emptyLabel="Todos los SLA"
        options={SLA_OPTIONS}
        value={current.sla ?? ""}
        onValueChange={(value) => setFilter("sla", value)}
      />
    </FilterToolbar>
  )
}
