"use client"

import * as React from "react"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { useScrollEdges } from "@/lib/hooks/use-scroll-edges"
import { useUrlNavigation } from "@/lib/hooks/use-url-navigation"
import { cn } from "@/lib/utils"

export interface StageTab {
  /** Valor del parámetro de la pestaña (`estado` por defecto); vacío = todas. Admite lista separada por comas. */
  value: string
  label: string
  count?: number
  tone?: "default" | "signal"
  /** Tono de señal sólo en el contador (trabajo pendiente), sin teñir la pestaña activa. */
  countTone?: "signal"
}

/**
 * Tabs por etapa del pipeline, sincronizadas con un parámetro de la URL (`estado` por defecto; `param`).
 *
 * Regla A5: el estado es *una* dimensión, así que se representa una sola vez.
 * Donde hay estas tabs no va además un select de estado en `ServerListFilters`.
 *
 * Son `<Link>` y no botones a propósito: navegan desde el primer pintado, sin
 * esperar hidratación (misma razón que el chip de "Sin factura"). Ya hidratadas,
 * el clic parte de lo último que se pidió y no de lo que se ve: pasar de pestaña
 * mientras carga la faena o la búsqueda recién elegida las borraba.
 */
export function StageTabs({
  tabs,
  ariaLabel,
  param = "estado",
  pageParam = "page",
  historyMode = "push",
}: {
  tabs: StageTab[]
  ariaLabel: string
  /** Parámetro de la URL que lleva la pestaña activa. */
  param?: string
  /** Parámetro de paginación de la lista: se quita al cambiar de pestaña. */
  pageParam?: string
  /**
   * Cómo entra cada pestaña al historial. `push` (por defecto) deja «Atrás» volver a la pestaña
   * anterior, que es lo que esperan Solicitudes, Compras y el resto. `replace` es para las
   * pestañas que sólo cambian la consulta (Registros): «Atrás» sale de la lista (UI-REG-10).
   */
  historyMode?: "push" | "replace"
}) {
  const pathname = usePathname()
  const { searchParams, navigate } = useUrlNavigation({ history: historyMode })
  const current = searchParams.get(param) ?? ""
  // En el móvil las pestañas se desplazan: el borde difuminado dice que hay más (paso 7).
  const { attach, edges, style: scrollStyle } = useScrollEdges<HTMLElement>()

  function hrefFor(value: string, from: URLSearchParams) {
    const params = new URLSearchParams(from)
    if (value) params.set(param, value)
    else params.delete(param)
    params.delete(pageParam)
    const qs = params.toString()
    return qs ? `${pathname}?${qs}` : pathname
  }

  return (
    <nav
      ref={attach}
      style={scrollStyle}
      data-scroll-start={edges.start || undefined}
      data-scroll-end={edges.end || undefined}
      aria-label={ariaLabel}
      className="-mx-1 flex items-end gap-0 overflow-x-auto border-b border-[var(--color-border)] px-1"
    >
      {tabs.map((tab) => {
        const active = current === tab.value
        return (
          <Link
            key={tab.value || "all"}
            href={hrefFor(tab.value, searchParams)}
            scroll={false}
            replace={historyMode === "replace"}
            onNavigate={(event) => {
              event.preventDefault()
              navigate((params) => hrefFor(tab.value, params))
            }}
            aria-current={active ? "page" : undefined}
            className={cn(
              "-mb-px inline-flex min-h-11 shrink-0 items-center whitespace-nowrap border-b-2 px-3.5 text-sm font-medium sm:min-h-9",
              "transition-[color,border-color] duration-[var(--duration-fast)] ease-[var(--ease-out)]",
              "focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--color-primary)]",
              active
                ? tab.tone === "signal"
                  ? "border-[var(--color-signal)] text-[var(--color-signal-ink)]"
                  : "border-[var(--color-text)] text-[var(--color-text)]"
                : "border-transparent text-[var(--color-text-muted)] hover:border-[var(--color-border-strong)] hover:text-[var(--color-text)]",
            )}
          >
            {/* Rótulo y contador alineados por la línea base: el contador va en mono
                más chico y, centrado por caja, quedaba bajo el texto (auditoría 2026-11-13, M5). */}
            <span className="inline-flex items-baseline">
            {tab.label}
            {tab.count !== undefined && (
              <span className={cn(
                "ml-1.5 font-mono text-xs tabular-nums",
                tab.countTone === "signal" && tab.count > 0
                  ? "font-semibold text-[var(--color-signal-ink)]"
                  : active ? "opacity-80" : "text-[var(--color-text-faint)]",
              )}>
                {/* El espacio es del nombre accesible («Por revisar 3»); la separación visual es el margen. */}
                {" "}{tab.count}
              </span>
            )}
            </span>
          </Link>
        )
      })}
    </nav>
  )
}
