"use client"

/**
 * TIUX-14 / TIUX-39 — filtros de la lista de entregas, sincronizados con la URL
 * (`?estado=vigentes`, `?acuse=pendiente`, `?prestamo=vencido`, `?faena=<id>`).
 *
 * Son filtros y no navegación: los botones usan `aria-pressed` (vía
 * `SegmentedControl` en modo `onClick`) en vez de los `aria-current="page"` que
 * tenían los enlaces.
 */

import { SegmentedControl } from "@/components/ui/segmented-control"
import { FilterToolbar, type ActiveFilterChip } from "@/components/ui/filter-toolbar"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { useUrlFilters } from "@/lib/hooks/use-url-filters"

const ALL = "_all"

export function AssignmentFilters({ worksites, counts }: {
  worksites: { id: string; name: string }[]
  counts: { pendingAcceptance: number; overdueLoans: number }
}) {
  const { getFilter, setFilters } = useUrlFilters()

  const onlyActive = getFilter("estado") === "vigentes"
  const pendingAcceptance = getFilter("acuse") === "pendiente"
  const overdueLoans = getFilter("prestamo") === "vencido"
  const worksiteId = getFilter("faena")

  const hasExtraFilters = pendingAcceptance || overdueLoans || Boolean(worksiteId)
  const chips: ActiveFilterChip[] = worksiteId
    ? [{
        key: "faena",
        label: "Faena",
        value: worksiteId,
        displayValue: worksites.find((w) => w.id === worksiteId)?.name ?? "Faena",
        // El selector de la barra ya dice la faena; el chip sólo cuenta como filtro activo.
        inBar: true,
      }]
    : []

  return (
    <div className="mb-4 flex flex-col gap-3">
      <div className="flex flex-wrap items-end gap-x-6 gap-y-3">
        <SegmentedControl
          ariaLabel="Estado de la custodia"
          items={[
            { key: "todas", label: "Todas", active: !onlyActive, onClick: () => setFilters({ estado: null }) },
            { key: "vigentes", label: "Vigentes", active: onlyActive, onClick: () => setFilters({ estado: "vigentes" }) },
          ]}
        />
        <SegmentedControl
          ariaLabel="Entregas que piden una acción"
          items={[
            {
              key: "acuse",
              label: `Sin acuse aún (${counts.pendingAcceptance})`,
              active: pendingAcceptance,
              onClick: () => setFilters({ acuse: pendingAcceptance ? null : "pendiente" }),
            },
            {
              key: "vencidos",
              label: `Préstamos vencidos (${counts.overdueLoans})`,
              active: overdueLoans,
              onClick: () => setFilters({ prestamo: overdueLoans ? null : "vencido" }),
            },
          ]}
        />
      </div>
      {/* La faena es un filtro estructurado más: entra en la barra compartida
          para tener chip removible y el mismo «Limpiar filtros» que las otras
          seis listas, en vez de una barra artesanal solo para ella. */}
      <FilterToolbar
        className="mb-0"
        activeChips={chips}
        onRemoveChip={() => setFilters({ faena: null })}
        hasActiveFilters={hasExtraFilters}
        onClearAll={() => setFilters({ acuse: null, prestamo: null, faena: null })}
      >
        <div className="w-full sm:w-56">
          <Select value={worksiteId || ALL} onValueChange={(value) => setFilters({ faena: value })}>
            <SelectTrigger aria-label="Faena">
              <SelectValue placeholder="Todas las faenas" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>Todas las faenas</SelectItem>
              {worksites.map((worksite) => <SelectItem key={worksite.id} value={worksite.id}>{worksite.name}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
      </FilterToolbar>
    </div>
  )
}
