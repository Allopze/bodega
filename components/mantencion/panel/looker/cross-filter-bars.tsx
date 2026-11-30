import type { ReactNode } from "react"
import { plural } from "@/lib/mantencion/format"
import { cn, formatPercent, formatQty } from "@/lib/utils"
import type { CrossFilterAction } from "@/lib/services/mantencion/looker/filter-hrefs"
import { BAR_FILL, BAR_GROUP_CLASS, BarRow, type BarTone } from "./bar-row"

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
  /**
   * Sin dato que dibujar («Sin dato» en un delta): la fila conserva su sitio y su cifra, atenuada, pero sin barra.
   * Así dos gráficos de los mismos equipos tienen las mismas filas aunque a uno le falte la lectura.
   */
  noData?: boolean
}

const TONE_TEXT: Record<NonNullable<CrossFilterBarItem["tone"]>, string> = {
  ok: "text-[var(--color-success-ink)]",
  warn: "text-[var(--color-warning-ink)]",
  danger: "text-[var(--color-danger-ink)]",
  muted: "text-[var(--color-text-muted)]",
}

/** Tono de la barra de un delta: verde a tiempo o antes, naranja algo tarde, rojo muy tarde (UI-PAN-17). El relleno es el de `BAR_FILL`. */
const DELTA_TONE: Record<NonNullable<CrossFilterBarItem["tone"]>, BarTone> = { ok: "ok", warn: "warn", danger: "danger", muted: "ok" }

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
 * Barras horizontales de un ranking, un % de cumplimiento o un delta. Cada fila es un `BarRow` (rótulo · pista ·
 * cifra pegada) y éste, un `FilterToggle` (button real con `aria-pressed`): el teclado filtra igual que el mouse.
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
  limitNote = "ordena por magnitud",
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
  /** Cómo se ordenan las filas, para la nota «N de M; …» cuando `limit` deja filas fuera. */
  limitNote?: string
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
      <div className="flex flex-col items-start gap-2 py-3">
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
    <div role="group" aria-label={ariaLabel} className={cn(BAR_GROUP_CLASS, className)}>
      {shown.map((item) => {
        const active = selectedKey === item.key
        const ratio = Math.min(1, Math.abs(item.value) / maxAbs)
        const negative = mode === "delta" && item.value < 0
        const fullLabel = item.sublabel ? `${item.label} · ${item.sublabel}` : item.label
        // Con muestra bajo el mínimo la barra no compite: se atenúa y el % no se dibuja (UI-PAN-15).
        const thin = minN != null && item.n != null && item.n < minN
        const color = mode === "percent" ? "var(--mant-green)" : item.color ?? "var(--mant-green)"
        return (
          <BarRow
            key={item.key}
            action={actionFor(item)}
            ariaLabel={`${fullLabel}: ${textOf(item)}`}
            title={item.detail ? `${fullLabel} · ${item.detail}` : fullLabel}
            label={item.label}
            sublabel={item.sublabel}
            valueText={textOf(item)}
            valueClassName={item.noData ? "text-[var(--color-text-muted)]" : item.tone ? TONE_TEXT[item.tone] : undefined}
            dimmed={selectedKey != null && !active}
          >
            {item.noData ? undefined : mode === "delta" ? (
              <>
                <span className="absolute inset-y-0 left-1/2 w-px bg-[var(--color-border-strong)]" />
                <span
                  className="absolute inset-y-0 rounded-full"
                  style={{
                    left: negative ? `${50 - ratio * 50}%` : "50%",
                    width: `${ratio * 50}%`,
                    // Un atraso dentro del margen («A tiempo») es verde aunque el valor sea negativo: el tono ya lo dice.
                    ...BAR_FILL[DELTA_TONE[item.tone ?? "ok"]],
                  }}
                />
              </>
            ) : (
              <span className="absolute inset-y-0 left-0 rounded-full" style={{ width: `${ratio * 100}%`, background: color, opacity: thin ? 0.4 : undefined }} />
            )}
          </BarRow>
        )
      })}
      {limit && items.length > limit && (
        <p className="flex flex-wrap items-baseline gap-x-2 px-1 pt-1 text-2xs text-[var(--color-text-subtle)]">
          <span>{limit} de {items.length}; {limitNote}.</span>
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
