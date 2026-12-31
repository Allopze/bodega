"use client"

import { useWorksiteFilterPresence } from "@/components/layout/header-context"
import { ListingToolbar } from "@/components/ui/listing-toolbar"
import { SegmentedControl } from "@/components/ui/segmented-control"
import { WorksiteSelect } from "@/components/ui/worksite-select"
import { useUrlNavigation } from "@/lib/hooks/use-url-navigation"
import { DEFAULT_REPORT_PERIOD, REPORT_PERIODS, type ReportPeriod } from "./reportes-period"

/** URL de `/reportes` con el período y la faena elegidos; lo que vale el valor por omisión no viaja en la URL. */
export function reportsScopeHref(period: ReportPeriod, worksiteId: string | undefined): string {
  const params = new URLSearchParams()
  if (period !== DEFAULT_REPORT_PERIOD) params.set("periodo", period)
  if (worksiteId) params.set("faena", worksiteId)
  const query = params.toString()
  return query ? `/reportes?${query}` : "/reportes"
}

/**
 * Los dos filtros de Reportes: período y faena. Mismo patrón que el alcance del tablero: el período son
 * enlaces (navegan antes de hidratar) y la faena es un `Select`; ninguno apila historial ni mueve el
 * scroll (AGENTS.md, «Navigation and scroll preservation pattern»).
 */
export function ReportsScopeControls({
  period,
  worksiteId,
  worksites,
}: {
  period: ReportPeriod
  worksiteId: string | undefined
  worksites: ReadonlyArray<{ id: string; name: string }>
}) {
  useWorksiteFilterPresence(worksites.length > 1)
  const { isPending, navigateScope } = useUrlNavigation()
  // Con su propio gancho: mientras carga otro período, la faena se puede seguir eligiendo.
  const { navigateScope: navigatePeriod } = useUrlNavigation()
  const shown = { periodo: period !== DEFAULT_REPORT_PERIOD ? period : null, faena: worksiteId }

  return (
    <ListingToolbar className="mb-0">
      {worksites.length > 1 && (
        <WorksiteSelect
          worksites={worksites as Array<{ id: string; name: string }>}
          value={worksiteId ?? ""}
          includeAll
          allValue="_all"
          allLabel="Todas las faenas"
          disabled={isPending}
          aria-label="Faena del reporte"
          triggerClassName="h-11 sm:h-9 w-[13rem] text-sm"
          onChange={(value) => navigateScope("/reportes", shown, { faena: value })}
        />
      )}
      <SegmentedControl
        variant="segmented"
        ariaLabel="Período del reporte"
        onSelect={(value) => navigatePeriod("/reportes", shown, { periodo: value !== DEFAULT_REPORT_PERIOD ? value : null })}
        items={REPORT_PERIODS.map((entry) => ({
          key: entry.value,
          label: entry.label,
          href: reportsScopeHref(entry.value, worksiteId),
          active: period === entry.value,
        }))}
      />
    </ListingToolbar>
  )
}
