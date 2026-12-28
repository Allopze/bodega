"use client"

import { Checkbox } from "@/components/ui/checkbox"
import { Field } from "@/components/ui/field"
import { FilterToolbar } from "@/components/ui/filter-toolbar"
import { Input } from "@/components/ui/input"
import { OptionSelect } from "@/components/ui/option-select"
import { useSearchText } from "@/lib/hooks/use-search-text"
import { activeFilterCount, type GridFilters } from "@/lib/prevention/miper/grid-view"
import { MATRIX_FILTER_KEYS, matrixFilterChips, matrixFilterPatch, parseMatrixFilters, type MatrixFilterKey } from "@/lib/prevention/miper/matrix-filters"
import { CLASSIFICATION_LABEL, RISK_CLASSIFICATIONS } from "@/lib/prevention/miper/methodology"
import { useWorkspaceFilterNavigation } from "./use-workspace-filter-navigation"

/** Los filtros de la matriz en la URL (la mecánica vive en `useWorkspaceFilterNavigation`). */
export const useMatrixFilterNavigation = () => useWorkspaceFilterNavigation(MATRIX_FILTER_KEYS)

/**
 * Barra de la matriz (spec §5.1, regla A2): búsqueda propia a la vista; el resto, en el cajón «Filtros (N)» de `FilterToolbar`, con chips.
 */
export function MatrixFiltersBar({ filters: parsed, riskFactors, hasBaseline, filtered = false }: {
  filters: GridFilters; riskFactors: ReadonlyArray<{ id: string; name: string }>; hasBaseline: boolean
  /** Hay filtros activos (incluida una búsqueda sola): habilita «Limpiar filtros». */
  filtered?: boolean
}) {
  // Un `?factor=` que no es de esta matriz se trata como «Todos»: ni chip ni selección.
  const known = (value: GridFilters): GridFilters => value.factorId === "all" || riskFactors.some((factor) => factor.id === value.factorId) ? value : { ...value, factorId: "all" }
  const filters = known(parsed)
  const { setFilters, setFilter, clearFilters } = useMatrixFilterNavigation()
  const search = useSearchText(filters.search, (text) => setFilter("buscar", text || null))
  /** Parte de la dirección vigente y no de lo que se ve: con una matriz larga, el segundo toque puede llegar antes de que se pinte el primero. */
  const apply = (change: (current: GridFilters) => Partial<GridFilters>) => {
    const current = known(parseMatrixFilters(new URLSearchParams(window.location.search)))
    setFilters(matrixFilterPatch({ ...current, ...change(current) }))
  }
  const chips = matrixFilterChips(filters, riskFactors)
  return (
    <FilterToolbar
      activeChips={chips}
      // Sin chip de búsqueda, una búsqueda sola no dejaría «Limpiar filtros» a mano (A2, fila 7).
      hasActiveFilters={filtered}
      activeCount={activeFilterCount(filters) - (filters.search ? 1 : 0)}
      onRemoveChip={(key) => setFilter(key as MatrixFilterKey, null)}
      onClearAll={clearFilters}
      overflowFilters={(
        <div className="space-y-4">
          <fieldset className="space-y-1.5">
            <legend className="text-sm font-medium">Clasificación</legend>
            {[...RISK_CLASSIFICATIONS].reverse().map((cls) => (
              <Checkbox key={cls} label={CLASSIFICATION_LABEL[cls]} checked={filters.classifications.includes(cls)}
                onChange={(event) => apply(({ classifications }) => ({ classifications: event.target.checked ? [...classifications, cls] : classifications.filter((item) => item !== cls) }))} />
            ))}
          </fieldset>
          <Field label="Datos del riesgo">
            <OptionSelect aria-label="Datos del riesgo" emptyLabel="Todos" value={filters.onlyIncomplete ? "pendientes" : filters.onlyComplete ? "completos" : ""}
              options={[{ value: "pendientes", label: "Con datos pendientes" }, { value: "completos", label: "Completos" }]}
              onValueChange={(value) => apply(() => ({ onlyIncomplete: value === "pendientes", onlyComplete: value === "completos" }))} />
          </Field>
          <Field label="¿Está controlado?">
            <OptionSelect aria-label="¿Está controlado?" emptyLabel="Todos" value={filters.controlled === "all" ? "" : filters.controlled}
              options={[{ value: "yes", label: "Sí" }, { value: "partial", label: "Parcialmente" }, { value: "no", label: "No" }]}
              onValueChange={(value) => apply(() => ({ controlled: (value || "all") as GridFilters["controlled"] }))} />
          </Field>
          <Field label="Factor de riesgo">
            <OptionSelect aria-label="Factor de riesgo" emptyLabel="Todos" value={filters.factorId === "all" ? "" : filters.factorId}
              options={riskFactors.map((factor) => ({ value: factor.id, label: factor.name }))}
              onValueChange={(value) => apply(() => ({ factorId: value || "all" }))} />
          </Field>
          <fieldset className="space-y-1.5">
            <legend className="text-sm font-medium">Marcas</legend>
            <Checkbox label="Observados" checked={filters.onlyObserved} onChange={(event) => apply(() => ({ onlyObserved: event.target.checked }))} />
            {hasBaseline && <Checkbox label="Modificados" checked={filters.onlyModified} onChange={(event) => apply(() => ({ onlyModified: event.target.checked }))} />}
          </fieldset>
        </div>
      )}
    >
      <Field label="Buscar en la matriz" htmlFor="miper-matrix-search" className="w-full sm:w-80">
        <Input id="miper-matrix-search" type="search" {...search} placeholder="Actividad, tarea, peligro, medida…" />
      </Field>
    </FilterToolbar>
  )
}
