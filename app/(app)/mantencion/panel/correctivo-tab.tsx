import { CorrectivePanel } from "@/components/mantencion/panel/looker/corrective-panel"
import { buildPaginationHref } from "@/lib/pagination"
import type { MantViewer } from "@/lib/services/mantencion/access"
import { loadCorrectivePage } from "@/lib/services/mantencion/looker/corrective"
import { loadCorrectiveTabView } from "@/lib/services/mantencion/looker/corrective-tab-data"
import { filterChips } from "@/lib/services/mantencion/looker/filter-chips"
import { controlledEquipmentIds } from "@/lib/services/mantencion/looker/filters"
import { buildCrossFilterHref, clearFiltersHref, widerPeriodAction } from "@/lib/services/mantencion/looker/filter-hrefs"
import type { LookerContext } from "@/lib/services/mantencion/looker/types"
import { todayInChile } from "@/lib/utils"

const PANEL = "/mantencion/panel"

function currentParams(raw: Record<string, string | string[] | undefined>): URLSearchParams {
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(raw)) {
    if (value === undefined) continue
    for (const item of Array.isArray(value) ? value : [value]) params.append(key, item)
  }
  return params
}

/**
 * Pestaña Correctivo de una unidad (`unidad`): los trabajos de mantención correctiva, de a una columna. Los cargadores
 * (`loadCorrectiveTabData`) deciden qué dimensión ignora cada bloque; aquí sólo se juntan con la tabla paginada y se
 * calcula el «de N controlados» de la tira con los mismos filtros de faena y equipo que acotan los trabajos.
 */
export async function CorrectivoTab({
  context,
  viewer,
  rawParams,
}: {
  context: LookerContext
  viewer: MantViewer
  rawParams: Record<string, string | string[] | undefined>
}) {
  const { filters, cross, options } = context
  const data = await loadCorrectiveTabView(viewer, context, () => loadCorrectivePage(viewer, filters, cross))
  const current = currentParams(rawParams)
  // «Borrar filtros» sólo si hay algo que borrar (UI-PAN-31).
  const clearHref = filterChips(filters, options, cross).length > 0 ? clearFiltersHref(PANEL, "correctivo", filters.unit) : undefined
  // Los vacíos por período ofrecen un rango más amplio con la misma faena y el mismo equipo (crítica 2026-12-01, R2).
  const widerPeriod = widerPeriodAction(PANEL, current, { from: filters.requestedFrom, to: filters.requestedTo }, todayInChile())

  // Los equipos controlados que los filtros dejan dentro: la base del «de N activos controlados» (misma regla que el numerador).
  const controlled = controlledEquipmentIds(context).length

  return (
    <CorrectivePanel
      stats={data.stats}
      controlled={controlled}
      series={data.series}
      drivers={data.drivers}
      monthly={data.monthly}
      page={data.rows}
      unit={filters.unit}
      period={{ from: filters.from, to: filters.to }}
      hrefForPage={(target) => buildPaginationHref(PANEL, rawParams, target)}
      selected={{
        workId: cross.work?.id ?? null,
        driverKey: cross.conductor?.key ?? null,
        equipmentId: cross.equipment?.id ?? null,
        monthKey: cross.month?.key ?? null,
      }}
      actionHref={(action) => buildCrossFilterHref(PANEL, current, action)}
      clearHref={clearHref}
      widerPeriod={widerPeriod}
      retryHref={`${PANEL}?${current.toString()}`}
    />
  )
}
