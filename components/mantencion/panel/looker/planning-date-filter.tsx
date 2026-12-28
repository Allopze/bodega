"use client"

import * as React from "react"
import { usePathname, useSearchParams } from "next/navigation"
import { PeriodControl, defaultRangePresets, monthRange, shiftDateRange, type DateRange, type PeriodControlPreset } from "@/components/ui/period-control"
import { SegmentedControl } from "@/components/ui/segmented-control"
import { activeDateShortcut, dateFieldHref, dateShortcutHref, DATE_SHORTCUT_DAYS } from "@/lib/services/mantencion/looker/filter-hrefs"
import type { LookerFilters } from "@/lib/services/mantencion/looker/types"
import { addMonths } from "@/lib/utils"
import { useLookerNavigation } from "./use-cross-filter"

/**
 * Accesos rápidos del rango para fechas que miran hacia adelante (la próxima mantención estimada). Los de la última
 * mantención, que mira hacia atrás, son los del sistema (`defaultRangePresets`).
 */
function upcomingPresets(today: string): PeriodControlPreset<DateRange>[] {
  const month = monthRange(Number(today.slice(0, 4)), Number(today.slice(5, 7)))
  return [
    { key: "mes", label: "Este mes", period: month },
    { key: "mes-siguiente", label: "Mes siguiente", period: shiftDateRange(month, 1) },
    { key: "3m", label: "Próximos 3 meses", period: { from: today, to: addMonths(today, 3) } },
    { key: "12m", label: "Próximos 12 meses", period: { from: today, to: addMonths(today, 12) } },
  ]
}

/** Nombre del grupo de atajos y su aclaración al pasar el cursor: el rótulo ya no ocupa una línea sobre la barra. */
const SHORTCUTS_LABEL = "Próximos días, incluye las vencidas"
const SHORTCUTS_HINT = "Próximos 7, 30 o 90 días. Sólo fijan el término del rango, así que incluyen las vencidas."

/**
 * Filtro por fecha de Planificación: qué fecha se mira (la próxima mantención estimada o la última), el rango y los
 * atajos de 7, 30 y 90 días («Próximos N días»). Cada gesto es un cambio de URL con `replace` y sin mover el scroll.
 * Los atajos sólo fijan el término —no el inicio— para que las vencidas (cuya fecha estimada ya pasó) sigan dentro; un
 * segundo clic sobre el vigente lo quita. El rango sin un extremo válido llega aquí como `null` y el control pide
 * elegir uno.
 *
 * `part` reparte los controles entre la barra y «Más filtros de planificación» (UI-PAN-10): `"shortcuts"` son los
 * atajos (visibles), `"range"` son la fecha de referencia y el rango (dentro de la hoja). `"all"` los pone juntos.
 */
export function PlanningDateFilter({ filters, today, part = "all" }: {
  filters: Pick<LookerFilters, "dateField" | "dateFrom" | "dateTo">
  today: string
  part?: "all" | "shortcuts" | "range"
}) {
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const { navigate } = useLookerNavigation()
  const current = React.useMemo(() => new URLSearchParams(Array.from(searchParams.entries())), [searchParams])
  const upcoming = filters.dateField === "proxima"
  const activeShortcut = upcoming ? activeDateShortcut(current, today) : null
  const hasRange = !!filters.dateFrom && !!filters.dateTo
  const showRange = part !== "shortcuts"
  const showShortcuts = part !== "range" && upcoming

  if (!showRange && !showShortcuts) return null

  return (
    <div className="flex flex-wrap items-end gap-x-4 gap-y-2" data-planning-date-filter="">
      {showRange && (
        <>
          <SegmentedControl
            variant="segmented"
            eyebrow="Filtrar por fecha de"
            ariaLabel="Filtrar por fecha de"
            items={[
              { key: "proxima", label: "Próxima mantención (estimada)", active: upcoming, onClick: () => !upcoming && navigate((params) => dateFieldHref(pathname, params, "proxima")) },
              { key: "ultima", label: "Última mantención", active: !upcoming, onClick: () => upcoming && navigate((params) => dateFieldHref(pathname, params, "ultima")) },
            ]}
          />
          <div className="space-y-1">
            <p className="text-eyebrow pl-0.5 text-[var(--color-text-faint)]">Entre estas fechas</p>
            <PeriodControl
              mode="range"
              from={hasRange ? filters.dateFrom! : ""}
              to={hasRange ? filters.dateTo! : ""}
              fromParam="fecha_desde"
              toParam="fecha_hasta"
              groupLabel="Rango de fechas"
              today={today}
              presets={upcoming ? upcomingPresets(today) : defaultRangePresets(today)}
            />
          </div>
        </>
      )}
      {showShortcuts && (
        <div title={SHORTCUTS_HINT}>
          <SegmentedControl
            variant="segmented"
            ariaLabel={SHORTCUTS_LABEL}
            items={DATE_SHORTCUT_DAYS.map((days) => ({
              key: String(days),
              label: `${days} días`,
              active: activeShortcut === days,
              onClick: () => navigate((params) => dateShortcutHref(pathname, params, today, days, activeShortcut === days)),
            }))}
          />
        </div>
      )}
    </div>
  )
}
