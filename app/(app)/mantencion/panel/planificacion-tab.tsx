import { ChartFrame } from "@/components/charts/chart-frame"
import { DashboardSection } from "@/components/dashboard/dashboard-section"
import { ChartSlot } from "@/components/ui/dashboard-panel"
import { vehicleIdentityParts } from "@/components/fleet/vehicle-identity"
import { ClearFiltersAction } from "@/components/mantencion/panel/looker/filter-bar"
import { CrossFilterBars } from "@/components/mantencion/panel/looker/cross-filter-bars"
import { PlanningSummary } from "@/components/mantencion/panel/looker/planning-summary"
import { PlanningTable } from "@/components/mantencion/panel/looker/planning-tables"
import { RemainingBars, remainingBarRows } from "@/components/mantencion/panel/looker/remaining-bars"
import { getMantNextThreshold } from "@/lib/settings/maintenance"
import { plural } from "@/lib/mantencion/format"
import { layoutChartGrid } from "@/lib/indicators/chart-layout"
import type { MantViewer } from "@/lib/services/mantencion/access"
import { filterChips, PLANNING_STATE_LABEL } from "@/lib/services/mantencion/looker/filter-chips"
import { clearFiltersHref, equipmentAction } from "@/lib/services/mantencion/looker/filter-hrefs"
import { timingDetail, timingText, timingTone } from "@/lib/services/mantencion/looker/planning-rules"
import type { LookerContext, PlanningRow } from "@/lib/services/mantencion/looker/types"
import { loadPlanningTabData } from "@/lib/services/mantencion/looker/work-data"
import { todayInChile } from "@/lib/utils"

const PANEL = "/mantencion/panel"
/** Cuántos equipos dibujan los dos gráficos: los más críticos. El resto está en la tabla (UI-PAN-44). */
const TOP_EQUIPMENT = 15
/** Ancla de la tabla completa, a la que lleva «Ver todos». */
const DETAIL_ANCHOR = "#planificacion-detalle"

/** Lo que mide el gráfico: equipos con el punto en que tocaba y la lectura real de su última mantención. No depende de ningún período. */
const NO_TIMING = "No hay mantenciones con lectura programada y real."
const NO_REMAINING = "Ningún equipo tiene pauta y lectura para calcular lo que le falta."

/**
 * Las filas de «¿a tiempo?»: las MISMAS que dibuja «Faltantes» y en el mismo orden (lo más vencido arriba), para que
 * un equipo esté a la misma altura en los dos gráficos y se lean de corrido. Uno sin lectura programada y real
 * (`delta == null`) igual ocupa su fila, con «Sin dato» y sin barra. El rótulo es el código (UI-TRV-2).
 */
function timingItems(rows: readonly PlanningRow[], unit: "km" | "h") {
  const drawn = remainingBarRows(rows)
  const items = drawn.map((row) => ({
    key: row.vehicleId,
    label: vehicleIdentityParts({ code: row.code, plate: row.plate }).primary,
    value: row.delta ?? 0,
    tone: timingTone(row),
    detail: timingDetail(row, unit) ?? undefined,
    noData: row.delta == null,
  }))
  const text = new Map(drawn.map((row) => [row.vehicleId, timingText(row, unit)]))
  return { items, text }
}

/**
 * Planificación de UNA unidad (km u horas, la de la pestaña): la tira de estados, qué le falta a cada equipo y el
 * detalle por equipo. Es el estado de hoy de cada equipo: sus consultas no filtran por período y la barra no lo
 * ofrece (PAN4-6); la faena, el equipo, la frecuencia, el estado y las fechas sí acotan.
 *
 * El gráfico de faltantes, el de «¿a tiempo?» y la tabla ignoran el equipo que ellos mismos emiten
 * (`ignore: ["equipment"]` en `loadPlanningTabData`): al hacer clic siguen completos y sólo se resalta el elegido.
 */
export async function PlanificacionTab({
  context,
  viewer,
}: {
  context: LookerContext
  viewer: MantViewer
  /** El orquestador la pasa por simetría con las otras pestañas; Planificación lee todo de `context`. */
  rawParams?: Record<string, string | string[] | undefined>
}) {
  const { filters, cross, options } = context
  const unit = filters.unit
  const [data, nextThreshold] = await Promise.all([loadPlanningTabData(viewer, context), getMantNextThreshold()])
  const selectedId = cross.equipment?.id ?? null
  const today = todayInChile()
  const unitLabel = unit === "km" ? "por kilómetros" : "por horas"
  const timing = timingItems(data.rows, unit)
  const { spans: [leftSpan, rightSpan], columns: chartColumns } = layoutChartGrid(["one", "one"])
  // «Borrar filtros» sólo si hay algo que borrar: en una vista sin filtros el CTA no haría nada.
  const clearHref = filterChips(filters, options, cross).length > 0 ? clearFiltersHref(PANEL, "planificacion", unit) : undefined
  const clearAction = clearHref ? <ClearFiltersAction href={clearHref} /> : undefined
  // Los que se dibujan sin fecha estimada se cuentan aquí una vez, en vez de repetirlo fila por fila.
  const undatedDrawn = remainingBarRows(data.rows).slice(0, TOP_EQUIPMENT).filter((row) => !row.estimatedDate).length
  // Una línea: la leyenda de la barra. El umbral de «Próxima» es el ajuste `mant.next_threshold_pct`, no un 15 % fijo:
  // la marca de la barra y esta frase tienen que decir el mismo número (se configura en /admin/parametros/mantencion).
  const remainingDescription = `La barra es lo recorrido del intervalo: cuanto más larga, menos falta. La línea marca cuando toca, la marca el ${Math.round((1 - nextThreshold) * 100)} % y lo vencido sigue a la derecha.${undatedDrawn > 0 ? ` ${plural(undatedDrawn, "equipo sin fecha estimada", "equipos sin fecha estimada")}.` : ""}`
  const emptyTitle = filters.planningState && data.counts.total > 0
    ? `Ningún equipo está en estado «${PLANNING_STATE_LABEL[filters.planningState]}»`
    : `Sin equipos ${unitLabel} con estos filtros`
  const emptyDescription = filters.planningState && data.counts.total > 0
    ? "Quita el estado de la tira de cifras para ver todos los equipos."
    : "Prueba con otra faena, otra frecuencia u otras fechas."
  const undatedFooter = data.undated > 0 ? (
    <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 border-t border-[var(--color-border)] px-4 py-3 text-xs">
      <span className="font-semibold text-[var(--color-text)]">Sin fecha estimada ({data.undated})</span>
      <span className="text-[var(--color-text-muted)]">
        {plural(data.undated, "equipo sin fecha estimada no entra", "equipos sin fecha estimada no entran")} en el rango de fechas: no hay estimación que comparar.
      </span>
    </div>
  ) : null

  return (
    <div className="flex flex-col gap-5">
      <PlanningSummary counts={data.counts} unit={unit} nextThreshold={nextThreshold} />

      <DashboardSection
        id="planificacion-faltan"
        chartColumns={chartColumns}
        title="¿Cuánto le falta a cada equipo?"
        titleHidden
        links={[]}
        charts={(
          <>
            <ChartSlot span={leftSpan!}>
              <ChartFrame title="Avance hacia la próxima mantención" description={remainingDescription}>
                <RemainingBars
                  rows={data.rows}
                  unit={unit}
                  selectedId={selectedId}
                  emptyMessage={NO_REMAINING}
                  emptyAction={clearAction}
                  limit={TOP_EQUIPMENT}
                  viewAllHref={DETAIL_ANCHOR}
                  nextThreshold={nextThreshold}
                />
              </ChartFrame>
            </ChartSlot>
            <ChartSlot span={rightSpan!}>
              <ChartFrame
                title="¿Se hizo a tiempo la última mantención?"
                description={`Diferencia en ${unit === "km" ? "km" : "horas"} entre cuando tocaba y cuando se hizo. Verde: a tiempo o antes; naranja: algo tarde; rojo: muy tarde.`}
              >
                <CrossFilterBars
                  ariaLabel={`Diferencia entre cuando tocaba y cuando se hizo la última mantención, por equipo (${unit === "km" ? "kilómetros" : "horas"})`}
                  items={timing.items}
                  mode="delta"
                  format={(item) => timing.text.get(item.key) ?? ""}
                  selectedKey={selectedId}
                  actionFor={(item) => equipmentAction(item.key, item.key === selectedId)}
                  emptyMessage={NO_TIMING}
                  emptyAction={clearAction}
                  limit={TOP_EQUIPMENT}
                  limitNote="mismo orden que Faltantes"
                  viewAllHref={DETAIL_ANCHOR}
                />
              </ChartFrame>
            </ChartSlot>
          </>
        )}
      />

      <DashboardSection
        id="planificacion-detalle"
        title="Detalle por equipo"
        // Una línea con lo que la tabla no dice: de dónde sale la fecha. El código y el embudo se explican con su nombre y su `title`.
        note="La fecha estimada sale del uso diario de los últimos 30 días."
        links={[]}
        charts={(
          <PlanningTable
            title={`Detalle por equipo · ${unit === "km" ? "kilómetros" : "horas"}`}
            unit={unit}
            rows={data.rows}
            selectedId={selectedId}
            today={today}
            emptyTitle={emptyTitle}
            emptyDescription={emptyDescription}
            clearHref={clearHref}
            footer={undatedFooter}
          />
        )}
      />
    </div>
  )
}
