import type { CSSProperties, ReactNode } from "react"
import { cn } from "@/lib/utils"
import type { CrossFilterAction } from "@/lib/services/mantencion/looker/filter-hrefs"
import { FilterToggle } from "./filter-toggle"

/**
 * Anatomía común de una fila de gráfico de barras del Panel de Mantención: rótulo de ancho fijo · pista · cifra
 * pegada a la pista. Los dos gráficos de Planificación (faltantes y «¿a tiempo?») hablan de los mismos equipos y
 * se leen de corrido, así que comparten fila, alturas y anchos; cambia sólo lo que se dibuja dentro de la pista.
 *
 * La pista tiene un ancho máximo (`max-w-md`): en una pantalla de 1920 px una barra de 880 px dejaba el rótulo en un
 * borde y la cifra en el otro. La cifra va en una columna fija justo después, no en el borde de la tarjeta.
 */

export type BarTone = "ok" | "warn" | "danger"

/**
 * Relleno de cada tono, el mismo en todas las barras del Panel (UI-PAN-17): verde a tiempo, naranja de alerta, rojo
 * vencido. El naranja lleva su borde `--mant-orange-edge` porque el relleno solo mide 2,35:1 sobre blanco; con el
 * borde cumple 3:1 sobre la pista. Los tokens `--mant-*` los define `.mant-looker`.
 */
export const BAR_FILL: Record<BarTone, CSSProperties> = {
  ok: { background: "var(--mant-green)" },
  warn: { background: "var(--mant-orange)", border: "1px solid var(--mant-orange-edge)" },
  danger: { background: "var(--color-danger)" },
}

/**
 * Clase del grupo de filas. Cada fila lleva `px-1` para que el fondo del hover y el foco no queden pegados al texto;
 * el `-mx-1` del grupo devuelve ese relleno al borde, así el rótulo parte en la misma x que el título del gráfico.
 */
export const BAR_GROUP_CLASS = "-mx-1 flex flex-col gap-0.5"

export function BarRow({
  action,
  ariaLabel,
  title,
  label,
  sublabel,
  valueText,
  valueClassName,
  dimmed = false,
  children,
}: {
  action: CrossFilterAction
  ariaLabel: string
  title?: string
  label: string
  /** Segunda línea del rótulo (la faena sobre el mecánico): se lee entera en vez de cortarse. */
  sublabel?: string
  /** La cifra; puede llevar una línea tenue debajo (p. ej. «Lectura por revisar») sin mover la pista de su sitio. */
  valueText: ReactNode
  /** Color de la cifra (el estado en texto `-ink`); por defecto, el texto normal. */
  valueClassName?: string
  /** Fila no elegida mientras otra lo está. */
  dimmed?: boolean
  /** Lo que se dibuja dentro de la pista (posición absoluta). Sin hijos la pista no se pinta: la fila conserva su sitio. */
  children?: ReactNode
}) {
  return (
    <FilterToggle
      action={action}
      aria-label={ariaLabel}
      title={title}
      className={cn(
        "min-h-11 w-full gap-2 px-1 py-1 sm:min-h-8",
        // Tablero compacto (`COMPACT_BOARD`): 24 px desde `xl`, el mínimo de WCAG 2.2 para un objetivo.
        "xl:board-compact:min-h-6 xl:board-compact:py-0.5",
        // Con segunda línea el rótulo ocupa toda la fila en móvil y la barra baja debajo.
        sublabel && "flex-wrap gap-y-1 sm:flex-nowrap",
        dimmed && "opacity-40",
      )}
    >
      {sublabel ? (
        <span className="w-full min-w-0 shrink-0 text-xs text-[var(--color-text)] sm:w-48">
          <span className="block truncate">{label}</span>
          <span className="block truncate text-2xs text-[var(--color-text-muted)]">{sublabel}</span>
        </span>
      ) : (
        <span className="w-20 shrink-0 truncate text-xs text-[var(--color-text)] sm:w-28">{label}</span>
      )}
      <span aria-hidden className={cn("relative h-2 min-w-0 max-w-md flex-1 rounded-full", children && "bg-[var(--color-surface-3)]")}>
        {children}
      </span>
      {/* Sans y del tamaño del rótulo, como la cifra de `BarRankingChart`: en mono de 11 px se leía como de otro sistema. */}
      <span className={cn("w-28 shrink-0 text-left text-xs font-medium leading-tight tabular-nums sm:w-40", valueClassName ?? "text-[var(--color-text)]")}>
        {valueText}
      </span>
    </FilterToggle>
  )
}
