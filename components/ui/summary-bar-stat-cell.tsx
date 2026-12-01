import * as React from "react"
import Link from "next/link"
import { cn, formatQty } from "@/lib/utils"
import { Progress } from "./progress"
import type { SummaryLinkProps, SummaryStat } from "./summary-bar"
import { SUMMARY_TONE_TEXT, activeSummaryTone } from "./summary-bar-tone"

export function SummaryBarStatCell({ stat, renderLink, numerals = "mono" }: { stat: SummaryStat; renderLink?: (props: SummaryLinkProps, stat: SummaryStat) => React.ReactNode; numerals?: "mono" | "sans" }) {
  const isText = stat.valueKind === "text"
  const isZero = !isText && typeof stat.value === "number" && stat.value === 0
  const tone = activeSummaryTone(stat, { isText })
  const toneClass = tone ? SUMMARY_TONE_TEXT[tone] : null
  // Un número se formatea aquí (es-CL, «2.246»): así nadie pasa `String(n)` y la
  // tira muestra «2246» junto a «$1.171.436» (auditoría UX-06, 2026-11-07).
  const displayValue = typeof stat.value === "number" ? formatQty(stat.value) : stat.value

  // Con `secondaryHref` el texto secundario es su propio enlace: no puede ir dentro del enlace de la cifra (un enlace
  // dentro de otro no es válido). Así la cifra y el «y N vencen…» navegan a lugares distintos.
  const splitSecondary = !!(stat.secondary && stat.secondaryHref)
  const body = (withSecondary: boolean) => (
    <div className={cn("px-4", withSecondary ? "py-3" : "pt-3")}>
      <div className="flex items-center gap-1.5">
        {stat.icon && <span className={cn(
          "shrink-0 transition-colors duration-[var(--duration-fast)]",
          toneClass ?? "text-[var(--color-text-faint)]",
          stat.href && "group-hover:text-[var(--color-primary)]",
        )}>{stat.icon}</span>}
        <span className={cn("text-eyebrow line-clamp-2 break-words transition-colors duration-[var(--duration-fast)]", stat.href && "group-hover:text-[var(--color-primary)]")}>{stat.label}</span>
      </div>
      <div className="mt-2 flex flex-wrap items-end gap-x-2 gap-y-1">
        <span className={cn(
          // Una palabra («Ninguno», «Sin datos») con el mismo tratamiento que
          // `KpiCard valueKind="text"`: sans, 500, muted. Con estilo de cifra se
          // leía como una cifra rota.
          isText
            ? "text-base font-medium leading-snug text-[var(--color-text-muted)]"
            : cn(
                numerals === "sans" ? "font-sans" : "font-mono",
                // Sin cortar «1.684 L» en dos líneas: si la variación no cabe al lado, baja ella.
                "whitespace-nowrap text-[1.375rem] font-semibold leading-none tabular-nums tracking-tight",
                toneClass ?? (isZero ? "text-[var(--color-text-faint)]" : "text-[var(--color-text)]"),
              ),
        )}>{displayValue}</span>
        {stat.hint && <span className={cn(
          // La variación va en la misma familia que la cifra: en el tablero (sans) un «+12 %» en mono
          // junto a «86.352 km» en sans se leía como de otra pantalla.
          "mb-0.5 text-2xs font-semibold tabular-nums",
          numerals === "sans" ? "font-sans" : "font-mono",
          toneClass ?? "text-[var(--color-text-subtle)]",
        )}>{stat.hint}</span>}
        {typeof stat.progress === "number" && (
          <Progress value={stat.progress} label={stat.label} size="sm" className="mb-1.5 flex-1" />
        )}
      </div>
      {withSecondary && stat.secondary && <p className="mt-1 text-xs text-[var(--color-text-subtle)]">{stat.secondary}</p>}
    </div>
  )

  const cellClass = "group flex-1 min-w-[8.5rem] border-l border-t border-[var(--color-border)]"
  if (splitSecondary) {
    // Enlace táctil de 44 px en móvil (32 desde `sm`) para el texto secundario; la cifra conserva su área completa.
    const secondaryLink = (
      <div className="px-4 pb-3 pt-1 text-xs">
        <Link href={stat.secondaryHref!} data-pressable className="inline-flex min-h-11 items-center font-semibold text-[var(--color-primary-ink)] underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)] sm:min-h-0">
          {stat.secondary}
        </Link>
      </div>
    )
    if (!stat.href) return <div className={cellClass}>{body(false)}{secondaryLink}</div>
    const mainLinkClass = "block hover:bg-[var(--color-surface-2)] focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--color-primary)]"
    const main = renderLink
      ? renderLink({ href: stat.href, className: mainLinkClass, children: body(false), "data-pressable": "" }, stat)
      : <Link href={stat.href} data-pressable className={mainLinkClass}>{body(false)}</Link>
    return <div className={cellClass}>{main}{secondaryLink}</div>
  }
  if (!stat.href) return <div className={cellClass}>{body(true)}</div>
  const linkClass = cn(cellClass, "block hover:bg-[var(--color-surface-2)] focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--color-primary)]")
  if (renderLink) return <>{renderLink({ href: stat.href, className: linkClass, children: body(true), "data-pressable": "" }, stat)}</>
  return <Link href={stat.href} data-pressable className={linkClass}>{body(true)}</Link>
}
