import type { ReactNode } from "react"
import { plural } from "@/lib/mantencion/format"
import { cn, formatPercent, formatQty } from "@/lib/utils"
import type { CrossFilterAction } from "@/lib/services/mantencion/looker/filter-hrefs"
import { FilterToggle } from "./filter-toggle"

export interface CrossFilterBarItem {
  key: string
  label: string
  /** Segunda línea de la etiqueta (la faena sobre el mecánico): se lee entera en vez de cortarse. */
  sublabel?: string
  value: number
  detail?: string
  tone?: "ok" | "warn" | "danger" | "muted"
  color?: string
  /** Tamaño de la muestra de un porcentaje (pautas): se dice junto al % (UI-PAN-15). */
  n?: number
}

const TONE_TEXT: Record<NonNullable<CrossFilterBarItem["tone"]>, string> = {
  ok: "text-[var(--color-success-ink)]",
  warn: "text-[var(--color-warning-ink)]",
  danger: "text-[var(--color-danger-ink)]",
  muted: "text-[var(--color-text-muted)]",
}

/** Color de la barra de un delta por tono: verde a tiempo o antes, ámbar algo tarde, rojo muy tarde (UI-PAN-17). */
const DELTA_BAR_COLOR: Record<NonNullable<CrossFilterBarItem["tone"]>, string> = {
  ok: "var(--mant-green)",
  warn: "var(--mant-orange)",
  danger: "var(--color-danger)",
  muted: "var(--mant-green)",
}

function valueText(value: number, mode: "rank" | "percent" | "delta", unit: string, digits: number, n?: number, minN?: number): string {
  if (mode === "percent") {
    // «62 % · 40 pautas»: el porcentaje sin su muestra se juzga con un n de 1. Bajo el mínimo no hay % que mostrar.
    if (n != null && minN != null && n < minN) return `Pocas pautas · ${plural(n, "pauta", "pautas")}`
    return n != null ? `${formatPercent(value, digits)} · ${plural(n, "pauta", "pautas")}` : formatPercent(value, digits)
  }
  const number = formatQty(value, undefined, { maximumFractionDigits: digits })
  const sign = mode === "delta" && value > 0 ? "+" : ""
  return `${sign}${number}${unit}`
}

/**
 * Barras horizontales de un ranking, un % de cumplimiento o un delta. Cada fila es un
 * `FilterToggle` (button real con `aria-pressed`), así el teclado filtra igual que el mouse.
 * El componente que emite el filtro lo ignora en su consulta: todas las filas siguen visibles y
 * sólo se atenúan las demás.
 */
export function CrossFilterBars({
  ariaLabel,
  items,
  unit = "",
  digits = 0,
  mode = "rank",
  max,
  limit,
  minN,
  format,
  selectedKey,
  actionFor,
  emptyMessage = "Sin datos en el período.",
  emptyAction,
  viewAllHref,
  className,
}: {
  ariaLabel: string
  items: CrossFilterBarItem[]
  unit?: string
  digits?: number
  mode?: "rank" | "percent" | "delta"
  /** Denominador de las barras. En `percent` es 100; en `delta`, el mayor valor absoluto. */
  max?: number
  limit?: number
  /** Muestra mínima de un porcentaje: bajo ella el % se cambia por «Pocas pautas» y la fila va al final. */
  minN?: number
  /** Texto de la cifra de cada fila, en vez del número con su unidad («14.394 km tarde», «A tiempo»). */
  format?: (item: CrossFilterBarItem) => string
  selectedKey?: string | null
  actionFor: (item: CrossFilterBarItem) => CrossFilterAction
  emptyMessage?: string
  /** Acción del estado vacío (UI-PAN-31): p. ej. «Borrar filtros». */
  emptyAction?: ReactNode
  /** Enlace «Ver todos» cuando `limit` deja fuera filas (UI-PAN-44): lleva a la tabla completa. */
  viewAllHref?: string
  className?: string
}) {
  if (items.length === 0) {
    return (
      <div className="flex flex-col items-start gap-2 px-1 py-3">
        <p className="text-sm text-[var(--color-text-muted)]">{emptyMessage}</p>
        {emptyAction}
      </div>
    )
  }
  // Las muestras bajo el mínimo van al final, sin reordenar el resto (UI-PAN-15).
  const ordered = minN == null ? items : [...items.filter((item) => item.n == null || item.n >= minN), ...items.filter((item) => item.n != null && item.n < minN)]
  const shown = limit ? ordered.slice(0, limit) : ordered
  const textOf = (item: CrossFilterBarItem) => format?.(item) ?? valueText(item.value, mode, unit, digits, item.n, minN)
  const maxAbs = mode === "delta"
    ? Math.max(1, ...shown.map((item) => Math.abs(item.value)))
    : Math.max(1, max ?? (mode === "percent" ? 100 : Math.max(...shown.map((item) => Math.abs(item.value)))))

  return (
    <div role="group" aria-label={ariaLabel} className={cn("flex flex-col gap-0.5", className)}>
      {shown.map((item) => {
        const active = selectedKey === item.key
        const ratio = Math.min(1, Math.abs(item.value) / maxAbs)
        const negative = mode === "delta" && item.value < 0
        // Un atraso dentro del margen («A tiempo») es verde aunque el valor sea negativo: el tono ya lo dice.
        const fullLabel = item.sublabel ? `${item.label} · ${item.sublabel}` : item.label
        const color = mode === "delta"
          ? DELTA_BAR_COLOR[item.tone ?? "ok"]
          : mode === "percent" ? "var(--mant-green)" : item.color ?? "var(--mant-green)"
        // Con muestra bajo el mínimo la barra no compite: se atenúa y el % no se dibuja (UI-PAN-15).
        const thin = minN != null && item.n != null && item.n < minN
        return (
          <FilterToggle
            key={item.key}
            action={actionFor(item)}
            aria-label={`${fullLabel}: ${textOf(item)}`}
            className={cn(
              "w-full gap-2 px-1 py-1",
              // Con segunda línea la etiqueta ocupa toda la fila en móvil y la barra baja debajo.
              item.sublabel && "flex-wrap gap-y-1 sm:flex-nowrap",
              selectedKey && !active && "opacity-40",
              mode === "delta" && "items-center",
            )}
            title={item.detail ? `${fullLabel} · ${item.detail}` : fullLabel}
          >
            {item.sublabel ? (
              <span className="w-full min-w-0 shrink-0 text-xs text-[var(--color-text)] sm:w-48">
                <span className="block truncate">{item.label}</span>
                <span className="block truncate text-2xs text-[var(--color-text-muted)]">{item.sublabel}</span>
              </span>
            ) : (
              <span className="w-28 shrink-0 truncate text-xs text-[var(--color-text)] sm:w-36">{item.label}</span>
            )}
            <span className="relative h-2 min-w-0 flex-1 rounded-full bg-[var(--color-surface-3)]" aria-hidden>
              {mode === "delta" ? (
                <>
                  <span className="absolute inset-y-0 left-1/2 w-px bg-[var(--color-border-strong)]" />
                  <span
                    className="absolute inset-y-0 rounded-full"
                    style={{
                      left: negative ? `${50 - ratio * 50}%` : "50%",
                      width: `${ratio * 50}%`,
                      background: color,
                      // El borde naranja cumple 3:1 sobre la pista; el relleno solo no (UI-PAN-17).
                      border: item.tone === "warn" ? "1px solid var(--mant-orange-edge)" : undefined,
                    }}
                  />
                </>
              ) : (
                <span className="absolute inset-y-0 left-0 rounded-full" style={{ width: `${ratio * 100}%`, background: color, opacity: thin ? 0.4 : undefined }} />
              )}
            </span>
            <span className={cn(
              // Sans y del tamaño del rótulo, como la cifra de `BarRankingChart` y de `BulletBar`: en mono de 11 px
              // se leía como de otro sistema junto al gráfico de al lado (Planificación, 2026-11-30).
              "shrink-0 text-right text-xs font-medium tabular-nums",
              format ? "w-28" : "w-20",
              item.tone ? TONE_TEXT[item.tone] : "text-[var(--color-text)]",
            )}>
              {textOf(item)}
            </span>
          </FilterToggle>
        )
      })}
      {limit && items.length > limit && (
        <p className="flex flex-wrap items-baseline gap-x-2 px-1 pt-1 text-2xs text-[var(--color-text-subtle)]">
          <span>{limit} de {items.length}; ordena por magnitud.</span>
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
