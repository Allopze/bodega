import type { ReactNode } from "react"
import { BulletBar } from "@/components/charts/bullet-bar"
import { vehicleIdentityParts } from "@/components/fleet/vehicle-identity"
import { NEXT_THRESHOLD } from "@/lib/mantencion/status"
import type { MantUnit } from "@/lib/mantencion/types"
import { equipmentAction } from "@/lib/services/mantencion/looker/filter-hrefs"
import { estimateLine, remainingText, remainingTone, type PlanningTone } from "@/lib/services/mantencion/looker/planning-rules"
import type { PlanningRow } from "@/lib/services/mantencion/looker/types"
import { cn } from "@/lib/utils"
import { FilterToggle } from "./filter-toggle"

const BULLET_TONE = { ok: "ok", warn: "warning", danger: "danger", muted: "neutral" } as const satisfies Record<PlanningTone, string>

/** Equipos que el gráfico puede dibujar: los que tienen próxima mantención y un intervalo contra el cual medirla. */
export function remainingBarRows(rows: readonly PlanningRow[]): PlanningRow[] {
  return rows.filter((row) => row.remaining != null && row.base != null && row.base > 0)
}

/**
 * «Faltantes para la próxima mantención»: una fila por equipo, de lo más vencido a lo más lejano (las filas ya llegan
 * ordenadas por lo que falta). La barra es la parte del intervalo ya recorrida (`(base − faltan) ÷ base`, llena si
 * está vencida) con una marca en el umbral de «próxima» (85 %); el texto dice siempre cuánto falta o cuánto lleva
 * vencida y, debajo, la fecha estimada cuando la hay. Cada fila es un `FilterToggle` (`x_equipo`): el teclado filtra igual que el
 * mouse, y el gráfico ignora ese filtro para seguir completo.
 */
export function RemainingBars({
  rows,
  unit,
  selectedId,
  emptyMessage,
  emptyAction,
  limit,
  viewAllHref,
}: {
  rows: readonly PlanningRow[]
  unit: MantUnit
  selectedId: string | null
  emptyMessage: string
  /** Acción del estado vacío (UI-PAN-31). */
  emptyAction?: ReactNode
  /** Los N más críticos (lo que falta más bajo primero); el resto va a la tabla (UI-PAN-44). */
  limit?: number
  /** Enlace «Ver todos» a la tabla completa, cuando `limit` deja filas fuera. */
  viewAllHref?: string
}) {
  const all = remainingBarRows(rows)
  if (all.length === 0) {
    return (
      <div className="flex flex-col items-start gap-2 px-1 py-3">
        <p className="text-sm text-[var(--color-text-muted)]">{emptyMessage}</p>
        {emptyAction}
      </div>
    )
  }
  const shown = limit ? all.slice(0, limit) : all
  return (
    <div className="flex flex-col gap-1">
    <div role="group" aria-label="Faltantes para la próxima mantención por equipo" className="flex max-h-[32rem] flex-col gap-0.5 overflow-y-auto pr-1">
        {shown.map((row) => {
          const base = row.base!
          const remaining = row.remaining!
          const tone = remainingTone(row)
          const text = remainingText(remaining, unit)!
          const estimate = estimateLine(row)
          const name = vehicleIdentityParts({ code: row.code, plate: row.plate }).primary
          const active = selectedId === row.vehicleId
          return (
            <FilterToggle
              key={row.vehicleId}
              action={equipmentAction(row.vehicleId, active)}
              aria-label={`${name}: ${text}. ${estimate.title ? "Sin fecha estimada" : `Fecha estimada ${estimate.text}`}`}
              title={`${row.label}${row.worksiteName ? ` · ${row.worksiteName}` : ""}`}
              className={cn("min-h-11 w-full flex-col items-stretch gap-0 px-1 py-1.5 sm:min-h-8", selectedId && !active && "opacity-40")}
            >
              <BulletBar
                compact
                label={name}
                value={base - remaining}
                max={base}
                valueText={text}
                tone={BULLET_TONE[tone]}
                markers={[{ value: base * (1 - NEXT_THRESHOLD), label: `${Math.round((1 - NEXT_THRESHOLD) * 100)} % del intervalo` }]}
                // Sin fecha estimada no hay nota: un «—» bajo cada barra repetía la nada fila por fila. La
                // descripción del gráfico dice cuántos no la tienen y el detalle por equipo, por qué.
                note={row.estimatedDate ? estimate.text : undefined}
              />
            </FilterToggle>
          )
        })}
    </div>
    {limit && all.length > limit && (
      <p className="flex flex-wrap items-baseline gap-x-2 px-1 text-2xs text-[var(--color-text-subtle)]">
        <span>{limit} de {all.length}; ordena por lo que falta.</span>
        {viewAllHref && (
          <a href={viewAllHref} className="font-semibold text-[var(--color-primary-ink)] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2">
            Ver todos
          </a>
        )}
      </p>
    )}
    </div>
  )
}
