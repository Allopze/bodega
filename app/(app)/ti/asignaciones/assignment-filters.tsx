"use client"

/**
 * TIUX-14 / TIUX-39 — filtros de la lista de entregas, sincronizados con la URL
 * (`?estado=vigentes`, `?acuse=pendiente`, `?prestamo=vencido`, `?faena=<id>`).
 *
 * Son filtros y no navegación: las vistas y los dos conmutadores son botones con
 * `aria-pressed`, no enlaces con `aria-current="page"`.
 */

import { useWorksiteFilterPresence } from "@/components/layout/header-context"
import { SegmentedControl } from "@/components/ui/segmented-control"
import { ListingToolbar, type ActiveFilterChip } from "@/components/ui/listing-toolbar"
import { ListingViews } from "@/components/ui/listing-views"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { useUrlFilters } from "@/lib/hooks/use-url-filters"

const ALL = "_all"

export function AssignmentFilters({ worksites, counts }: {
  worksites: { id: string; name: string }[]
  counts: { pendingAcceptance: number; overdueLoans: number }
}) {
  useWorksiteFilterPresence()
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
    <ListingToolbar
      views={
        <ListingViews
          ariaLabel="Estado de la custodia"
          views={[
            { key: "todas", label: "Todas", active: !onlyActive },
            { key: "vigentes", label: "Vigentes", active: onlyActive },
          ]}
          onSelect={(key) => setFilters({ estado: key === "vigentes" ? "vigentes" : null })}
        />
      }
      activeChips={chips}
      onRemoveChip={() => setFilters({ faena: null })}
      hasActiveFilters={hasExtraFilters}
      onClearAll={() => setFilters({ acuse: null, prestamo: null, faena: null })}
    >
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
      <Select value={worksiteId || ALL} onValueChange={(value) => setFilters({ faena: value })}>
        <SelectTrigger className="h-11 w-full text-xs sm:h-8 sm:w-56" aria-label="Faena">
          <SelectValue placeholder="Todas las faenas" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={ALL}>Todas las faenas</SelectItem>
          {worksites.map((worksite) => <SelectItem key={worksite.id} value={worksite.id}>{worksite.name}</SelectItem>)}
        </SelectContent>
      </Select>
    </ListingToolbar>
  )
}
