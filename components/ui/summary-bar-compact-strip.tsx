import * as React from "react"
import Link from "next/link"
import { cn, formatQty } from "@/lib/utils"
import type { SummaryLinkProps, SummaryStat } from "./summary-bar"
import { SUMMARY_TONE_TEXT, activeSummaryTone, summaryStatNumber } from "./summary-bar-tone"

/**
 * Hasta cuántos caracteres de `secondary` caben al lado de la cifra en la tira de tablero. Uno más largo
 * alargaría la línea más allá del ancho útil: baja a un segundo renglón de la misma celda, siempre visible
 * (un `title` no lo alcanza ni el teclado ni el toque, UIUX-161).
 */
export const BOARD_SECONDARY_INLINE_MAX = 28

type Numerals = "mono" | "sans"

interface StripProps {
  stats: SummaryStat[]
  className?: string
  /** Cómo navega una cifra con `href` (sólo `board`). Por defecto, `next/link`. Recibe también la cifra. */
  renderLink?: (props: SummaryLinkProps, stat: SummaryStat) => React.ReactNode
  /** `sans` en el tablero (excepción de la regla 7); el resto de la app, mono. */
  numerals?: Numerals
  /**
   * Tira de tablero: a la izquierda, una sola línea en escritorio (envuelve por celda en angosto), con el
   * `secondary`, la variación y objetivos táctiles de 44 px. Sin ella, la variante inline del TopBar.
   */
  board?: boolean
}

/** Lo que la tira pinta de una cifra: el valor formateado y sus clases (tono, ceros atenuados, frase). */
function valueParts(stat: SummaryStat, numerals: Numerals, board: boolean) {
  const numeric = summaryStatNumber(stat.value)
  // `valueKind="text"` («Sin datos»): sans y peso medio, como `SummaryBarStatCell`;
  // en mono semibold una palabra se leía como cifra.
  const isText = stat.valueKind === "text"
  // La celda grande nunca tiñe una frase; la variante del TopBar siempre lo hizo y se queda como está.
  const tone = activeSummaryTone(stat, { isText: board && isText })
  return {
    isText,
    tone,
    display: typeof stat.value === "number" ? formatQty(stat.value) : stat.value,
    valueClass: cn(
      isText ? "font-medium" : cn(numerals === "sans" ? "font-sans" : "font-mono", "font-semibold tabular-nums"),
      tone ? SUMMARY_TONE_TEXT[tone] : isText ? "text-[var(--color-text-muted)]" : numeric === 0 ? "text-[var(--color-text-faint)]" : "text-[var(--color-text)]",
    ),
  }
}

/** Variante inline para encabezados compactos y, con `board`, la tira de cifras de un tablero. */
export function SummaryBarCompactStrip({ stats, className, renderLink, numerals = "mono", board = false }: StripProps) {
  if (board) return <BoardStrip stats={stats} className={className} renderLink={renderLink} numerals={numerals} />
  return (
    // Envuelve por celda —cada una sigue `whitespace-nowrap`— para caber en el
    // TopBar a 1024 px: toda la tira en una línea lo desbordaba (Bodega, +59 px).
    <div className={cn("flex min-w-0 flex-wrap items-center justify-end gap-x-3 gap-y-0.5 text-xs", className)}>
      {stats.map((stat, i) => {
        const { display, valueClass } = valueParts(stat, numerals, false)
        const content = (
          <>
            <span className="text-[var(--color-text-muted)]">{stat.label}</span>
            <span className={valueClass}>{display}</span>
            {stat.hint && <span className="text-text-subtle">{stat.hint}</span>}
          </>
        )
        return (
          <div key={stat.key} className="flex items-center gap-2 whitespace-nowrap">
            {i > 0 && <span className="text-[var(--color-border-strong)]" aria-hidden>·</span>}
            {stat.href ? (
              <Link href={stat.href} className="flex items-center gap-2 transition-colors hover:text-[var(--color-primary)]" title={stat.label}>
                {content}
              </Link>
            ) : content}
          </div>
        )
      })}
    </div>
  )
}

/**
 * Las cifras de un tablero en una línea: rótulo, cifra, variación y, si es corto, el texto secundario; separadas
 * por «·». Hace lo de la celda grande de `SummaryBarStatCell` (tono, `secondary`, `hint`, enlace con `renderLink`)
 * en 32 px de alto. Un enlace da 44 px en móvil y 32 desde `sm`. El ícono de la cifra no se pinta.
 */
function BoardStrip({ stats, className, renderLink, numerals }: Omit<StripProps, "board" | "numerals"> & { numerals: Numerals }) {
  const family = numerals === "sans" ? "font-sans" : "font-mono"
  const cellClass = "flex min-w-0 items-center rounded-md px-2 py-1 sm:min-h-8"
  const linkClass = cn(
    cellClass,
    "min-h-11 transition-colors hover:bg-[var(--color-surface-2)] focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--color-primary)]",
  )
  return (
    // El separador va dentro del relleno izquierdo de cada celda y el contenedor lo recorta con un margen negativo:
    // así la primera celda de cada línea, al envolver, no arranca con un «·» colgado.
    <div className={cn("overflow-hidden", className)}>
      <div className="-ml-5 flex flex-wrap items-center py-1 text-sm">
        {stats.map((stat, i) => {
          const { isText, tone, display, valueClass } = valueParts(stat, numerals, true)
          const longSecondary = !!stat.secondary && stat.secondary.length > BOARD_SECONDARY_INLINE_MAX
          // Con `secondaryHref` el texto secundario es su propio enlace y no va dentro del de la cifra (no se anidan).
          const split = !!stat.secondary && !!stat.secondaryHref
          const body = (
            <span title={longSecondary && !split ? stat.secondary : undefined} className="flex min-w-0 flex-wrap items-baseline gap-x-1.5">
              <span className="text-[var(--color-text-muted)]">{stat.label}</span>
              <span className={cn(valueClass, !isText && "text-base")}>{display}</span>
              {stat.hint && <span className={cn("text-xs font-medium tabular-nums", family, tone ? SUMMARY_TONE_TEXT[tone] : "text-[var(--color-text-subtle)]")}>{stat.hint}</span>}
              {/* Largo: no cabe al lado de la cifra, así que va debajo y siempre visible —un `title` no
                  existe para el teclado ni para el toque (UIUX-161)—. */}
              {stat.secondary && !split && <span className="w-full text-xs text-[var(--color-text-subtle)]">{stat.secondary}</span>}
            </span>
          )
          // Enlace propio del secundario: 44 px en móvil (32 desde `sm`), como el de la cifra.
          const secondaryNode = split ? (
            <Link
              href={stat.secondaryHref!}
              data-pressable
              className="inline-flex min-h-11 items-center text-xs font-semibold text-[var(--color-primary-ink)] underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)] sm:min-h-8"
            >
              {stat.secondary}
            </Link>
          ) : null
          const main = !stat.href ? (
            <div className={cellClass}>{body}</div>
          ) : renderLink ? (
            <>{renderLink({ href: stat.href, className: linkClass, children: body, "data-pressable": "" }, stat)}</>
          ) : (
            <Link href={stat.href} data-pressable className={linkClass}>{body}</Link>
          )
          return (
            <div key={stat.key} className="relative min-w-0 max-w-full pl-5">
              {i > 0 && <span className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-[var(--color-border-strong)]" aria-hidden>·</span>}
              {split ? (
                <div className="flex min-w-0 max-w-full flex-wrap items-center gap-x-2">
                  {main}
                  {secondaryNode}
                </div>
              ) : main}
            </div>
          )
        })}
      </div>
    </div>
  )
}
