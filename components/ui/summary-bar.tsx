import * as React from "react"
import { cn } from "@/lib/utils"
import { SummaryBarCompactStrip } from "./summary-bar-compact-strip"
import { SummaryBarStatCell } from "./summary-bar-stat-cell"

export interface SummaryStat {
  key: string
  label: string
  value: string | number
  /**
   * "text" pinta el valor como frase en la sans del cuerpo (`text-base`), sin mono ni
   * tabular-nums ni atenuación de ceros. Una frase en el hueco del numeral mono de 22 px
   * partía en 2–3 líneas; un tile vacío dice qué hacer (regla A1). Por defecto "number".
   */
  valueKind?: "number" | "text"
  /** Ícono antes del rótulo. Sólo modo completo: `compact` y `board` no lo pintan. */
  icon?: React.ReactNode
  /** Si se setea, la celda es un link (p.ej. vista pre-filtrada). */
  href?: string
  /**
   * "signal" pone naranja y "danger" rojo, solo cuando el valor numérico es > 0
   * (alertas / críticas). Con `toneWhenZero` también cuando vale 0.
   */
  tone?: "signal" | "danger" | "warning"
  /**
   * Aplica `tone` aunque el valor sea 0. Para cifras donde lo malo es que sea
   * poco (disponibilidad, cumplimiento): el llamador ya decidió que esta cifra
   * cruzó un umbral, y un 0 % es el caso más grave, no uno que atenuar.
   */
  toneWhenZero?: boolean
  /** Etiqueta inline después del valor (p.ej. "2 crít."). */
  hint?: string
  /**
   * Texto secundario bajo el valor (p.ej. desglose). Modo completo y `board` (ahí, junto a la cifra si es corto o
   * en el `title` si no cabe; ver `BOARD_SECONDARY_INLINE_MAX`). No en `compact`.
   */
  secondary?: string
  /**
   * Enlace propio del texto secundario, distinto de `href` (p. ej. «y 3 vencen esta semana» abre otra lista). Opcional:
   * sin él, el texto secundario va dentro del enlace de la cifra como siempre. En la celda grande es un enlace táctil
   * de 44 px en móvil; en la tira de tablero, la misma idea dentro de su línea.
   */
  secondaryHref?: string
  /** Mini barra de progreso 0–100. Solo modo completo. */
  progress?: number
}

/**
 * Lo que recibe `renderLink`: el enlace de una cifra ya armado (clase, contenido y `data-pressable`).
 * `renderLink` recibe además la cifra, por si el enlace depende de cuál es (p. ej. marcar la vigente).
 */
export type SummaryLinkProps = { href: string; className: string; children: React.ReactNode; "data-pressable": "" }

interface SummaryBarProps {
  stats: SummaryStat[]
  className?: string
  /**
   * Variante inline (separada por puntos) para espacios ajustados como el
   * TopBar/headerActions. Sin bordes entre celdas, sin progress/secondary.
   */
  compact?: boolean
  /**
   * Tira de cifras de un tablero (el Inicio, los Indicadores de cada módulo, el Panel de Mantención): una línea a
   * la izquierda, separada por puntos, que conserva el `secondary` (corto al lado de la cifra, largo en el
   * `title`), la variación (`hint`), el tono y el enlace. En vez de las celdas de ~130 px de alto. Implica `compact`.
   */
  board?: boolean
  /**
   * Cómo navega una cifra con `href` (modo completo y `board`). Por defecto,
   * `next/link` (push). La portada MIPER lo usa para filtrar con `replace` y sin
   * mover el scroll (AGENTS, «Navigation and scroll preservation»), y el
   * espacio de trabajo, para navegar con el historial nativo (`WorkspaceLink`)
   * sin ida al servidor.
   */
  renderLink?: (props: SummaryLinkProps, stat: SummaryStat) => React.ReactNode
  /** `sans` en el tablero (excepción de la regla 7); el resto de la app, mono. */
  numerals?: "mono" | "sans"
}

/**
 * Tira editorial de resumen para listas con pocos registros. Sin tarjetas: una
 * banda acotada por reglas hairline con divisores (truco de margen negativo) que
 * adapta a cualquier ancho. Mismo lenguaje visual que la MetricBar del dashboard.
 * Los ceros se atenúan; las señales (>0) usan el naranja "signal" o el rojo "danger".
 *
 * Modo `compact`: fila inline separada por puntos para el TopBar/headerActions;
 * replica el patrón WarehouseHeaderMetrics. Modo `board`: la misma idea para un
 * tablero, a la izquierda y con todo lo que da la celda grande (ver `board`).
 *
 * Pensado para usarse entre el PageHeader y la tabla. No renderiza nada si no
 * hay stats; deja el caso vacío (0 filas) al EmptyState de la tabla.
 */
const SummaryBarInner = React.memo(function SummaryBarInner({ stats, className, compact = false, board = false, renderLink, numerals }: SummaryBarProps) {
  if (stats.length === 0) return null
  return compact || board ? (
    <SummaryBarCompactStrip stats={stats} className={className} board={board} numerals={numerals} renderLink={renderLink} />
  ) : (
    <div className={cn("overflow-hidden border-y border-[var(--color-border)]", className)}>
      <div className="-ml-px -mt-px flex flex-wrap">
        {stats.map((stat) => (
          <SummaryBarStatCell key={stat.key} stat={stat} renderLink={renderLink} numerals={numerals} />
        ))}
      </div>
    </div>
  )
})

export const SummaryBar = SummaryBarInner
