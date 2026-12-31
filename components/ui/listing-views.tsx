"use client"

import * as React from "react"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { useScrollEdges } from "@/lib/hooks/use-scroll-edges"
import { useUrlNavigation } from "@/lib/hooks/use-url-navigation"
import { cn } from "@/lib/utils"

interface ListingViewBase {
  key: string
  label: string
  /** Total de la vista. Sin dato se omite: `0` es una respuesta y «no lo sé» es otra. */
  count?: number
  active: boolean
  tone?: "default" | "signal"
  /** Tono de señal sólo en el contador (trabajo pendiente), sin teñir la pestaña activa. */
  countTone?: "signal"
  /** Aclaración al pasar el mouse: por qué una vista está en cero. */
  title?: string
}

/**
 * Vista que vive en la URL: declara los parámetros que pone y, con `null`, los que quita. Son datos y no una función,
 * así que también la arma un Server Component; y como una vista puede tocar más de una clave, dos vistas incompatibles
 * (`ver` y `vacaciones` en Personas) nunca quedan puestas a la vez.
 */
export interface UrlListingView extends ListingViewBase {
  params: Record<string, string | null>
}

export type ListingViewsProps = { ariaLabel: string } & (
  | {
      views: UrlListingView[]
      /** Claves de paginación de esta lista: se quitan al cambiar de vista. */
      pageKeys?: readonly string[]
      /** `push`: «Atrás» vuelve a la vista anterior. `replace`: sale de la lista. */
      historyMode?: "push" | "replace"
      onSelect?: never
    }
  | {
      /** Vista que vive en el estado del consumidor. */
      views: ListingViewBase[]
      onSelect: (key: string) => void
      pageKeys?: never
      historyMode?: never
    }
)

const PAGE_KEYS = ["page"] as const

function viewClassName(view: ListingViewBase) {
  return cn(
    "-mb-px inline-flex min-h-11 shrink-0 items-center whitespace-nowrap border-b-2 px-3.5 text-sm font-medium sm:min-h-9",
    "transition-[color,border-color] duration-[var(--duration-fast)] ease-[var(--ease-out)]",
    "focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--color-primary)]",
    view.active
      ? view.tone === "signal"
        ? "border-[var(--color-signal)] text-[var(--color-signal-ink)]"
        : "border-[var(--color-text)] text-[var(--color-text)]"
      : "border-transparent text-[var(--color-text-muted)] hover:border-[var(--color-border-strong)] hover:text-[var(--color-text)]",
  )
}

/* Rótulo y contador alineados por la línea base: el contador va en mono más chico y, centrado por caja, quedaba bajo
   el texto (auditoría 2026-11-13, M5). */
function ViewLabel({ view }: { view: ListingViewBase }) {
  return (
    <span className="inline-flex items-baseline" title={view.title}>
      {view.label}
      {view.count !== undefined && (
        <span className={cn(
          "ml-1.5 font-mono text-xs tabular-nums",
          view.countTone === "signal" && view.count > 0
            ? "font-semibold text-[var(--color-signal-ink)]"
            : view.active ? "opacity-80" : "text-[var(--color-text-faint)]",
        )}>
          {/* El espacio es del nombre accesible («Por revisar 3»); la separación visual es el margen. */}
          {" "}{view.count.toLocaleString("es-CL")}
        </span>
      )}
    </span>
  )
}

/** La fila desplazable. `nav` cuando son enlaces; `group` cuando sólo alternan lo que se ve. */
function ViewStrip({ as: Tag, ariaLabel, children }: { as: "nav" | "div"; ariaLabel: string; children: React.ReactNode }) {
  // En el móvil las vistas se desplazan: el borde difuminado dice que hay más (paso 7).
  const { attach, edges, style } = useScrollEdges<HTMLElement>()
  return (
    <Tag
      ref={attach}
      style={style}
      data-listing-views=""
      data-scroll-start={edges.start || undefined}
      data-scroll-end={edges.end || undefined}
      role={Tag === "div" ? "group" : undefined}
      aria-label={ariaLabel}
      className="-mx-1 flex items-end gap-0 overflow-x-auto border-b border-[var(--color-border)] px-1"
    >
      {children}
    </Tag>
  )
}

function UrlViews({ views, ariaLabel, pageKeys = PAGE_KEYS, historyMode = "push" }: {
  views: UrlListingView[]
  ariaLabel: string
  pageKeys?: readonly string[]
  historyMode?: "push" | "replace"
}) {
  const pathname = usePathname()
  const { searchParams, navigate } = useUrlNavigation({ history: historyMode })

  function hrefFor(view: UrlListingView, from: URLSearchParams) {
    const params = new URLSearchParams(from)
    for (const [key, value] of Object.entries(view.params)) {
      if (value) params.set(key, value)
      else params.delete(key)
    }
    for (const key of pageKeys) params.delete(key)
    const query = params.toString()
    return query ? `${pathname}?${query}` : pathname
  }

  return (
    <ViewStrip as="nav" ariaLabel={ariaLabel}>
      {views.map((view) => (
        <Link
          key={view.key}
          href={hrefFor(view, searchParams)}
          scroll={false}
          replace={historyMode === "replace"}
          onNavigate={(event) => {
            event.preventDefault()
            navigate((params) => hrefFor(view, params))
          }}
          aria-current={view.active ? "page" : undefined}
          className={viewClassName(view)}
        >
          <ViewLabel view={view} />
        </Link>
      ))}
    </ViewStrip>
  )
}

/**
 * Las vistas de un listado: recortes excluyentes de los mismos datos, con su total. Van en `views` de `ListingToolbar`.
 *
 * En la URL son `<Link>` y no botones a propósito: navegan desde el primer pintado, sin esperar hidratación, y se abren
 * en otra pestaña. Ya hidratadas, el clic parte de lo último que se pidió y no de lo que se ve: pasar de vista mientras
 * carga la faena o la búsqueda recién elegida las borraba.
 *
 * Si la vista es un solo parámetro, `StageTabs` la resuelve sola. No es para pestañas que llevan a otra página, para
 * cambiar de presentación (lista/calendario) ni para una unidad o una granularidad: eso es `SegmentedControl` o `Tabs`.
 */
export function ListingViews(props: ListingViewsProps) {
  if (props.onSelect === undefined) return <UrlViews {...props} />
  const { views, ariaLabel, onSelect } = props
  return (
    <ViewStrip as="div" ariaLabel={ariaLabel}>
      {views.map((view) => (
        <button key={view.key} type="button" onClick={() => onSelect(view.key)} aria-pressed={view.active} className={viewClassName(view)}>
          <ViewLabel view={view} />
        </button>
      ))}
    </ViewStrip>
  )
}
