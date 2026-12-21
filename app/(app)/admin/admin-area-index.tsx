"use client"

import * as React from "react"
import Link from "next/link"
import { ArrowRight } from "@phosphor-icons/react"
import { compactAdminAreas } from "@/components/layout/admin-nav"
import { NAV_ICONS } from "@/components/layout/nav-icons"
import { useSafeShellHeader } from "@/components/layout/header-context"
import type { AreaNode } from "@/components/layout/nav-items"
import { Button } from "@/components/ui/button"
import { EmptyState } from "@/components/ui/empty-state"
import { foldForSearch } from "@/lib/utils"

/**
 * Índice de destinos de `/admin`.
 *
 * Existe porque la pantalla de entrada al panel sabía exactamente qué podía
 * hacer la sesión —`getAdminAreas` ya devuelve el árbol filtrado por permiso—
 * y no mostraba nada: pedía "usa el panel lateral", que en móvil está
 * colapsado. Ahí la pantalla era un callejón sin salida.
 *
 * La búsqueda **no** es un input propio: la shell ya renderiza "Filtrar en
 * esta página…" en esta ruta y un segundo campo daría dos búsquedas con
 * comportamientos distintos (regla de layout 1). Este componente sólo lee
 * `searchQuery` del TopBar.
 */

const SEARCH_TERMS: Record<string, string> = {
  "/admin/parametros/bodega": "operación entregas retroactividad días repuestos umbral cotizaciones conciliación tolerancia factura",
  "/admin/parametros/mantencion": "intervalo porcentaje pauta próxima",
  "/admin/parametros/ti": "tickets plazos mesa de ayuda",
  "/admin/parametros/alertas": "plazos vencimientos documentos riesgos privacidad",
  "/admin/parametros/prevencion": "plazos escalamiento CAPA",
  "/admin/parametros/analitica": "umbrales anomalías concentración proveedores EPP",
  "/admin/parametros-operativos": "parámetros operativos exportaciones adjuntos PDF retención PDTP",
}

/** La búsqueda siempre parte del árbol autorizado y conserva los enlaces directos a cada pestaña. */
export function filterAdminAreas(areas: AreaNode[], query: string): AreaNode[] {
  const term = foldForSearch(query.trim())
  if (!term) return areas

  function rank(value = "") {
    const text = foldForSearch(value)
    if (text === term) return 3
    if (text.split(/[^a-z0-9]+/).includes(term)) return 2
    if (term === "ti" || ["dte", "sst", "pdtp"].includes(term)) return 0
    return text.includes(term) ? 1 : 0
  }

  return areas.flatMap((area) => {
    const areaRank = rank(area.label)
    const matches = area.items.flatMap((item) => {
      const score = Math.max(areaRank, rank(item.label), rank(item.group), rank(SEARCH_TERMS[item.href]))
      if (score) return [{ item, score }]
      const children = item.children?.filter((child) => rank(child.label))
      return children?.length ? [{ item: { ...item, children }, score: Math.max(...children.map((child) => rank(child.label))) }] : []
    }).sort((a, b) => b.score - a.score)
    if (!matches.length) return []
    return [{ area: { ...area, items: matches.map(({ item }) => item) }, score: matches[0]!.score }]
  }).sort((a, b) => b.score - a.score).map(({ area }) => area)
}

function DestinationLink({ href, label, nested }: {
  href: string
  label: string
  nested?: boolean
}) {
  return (
    <Link
      href={href}
      data-pressable
      className="group flex min-h-11 items-center sm:min-h-0 gap-3 rounded-[var(--radius-lg)] px-2 py-2 transition-colors duration-[var(--duration-fast)] hover:bg-[var(--color-primary-tint)]"
    >
      <span className={nested
        ? "min-w-0 flex-1 break-words text-sm text-[var(--color-text-muted)]"
        : "min-w-0 flex-1 break-words text-sm font-medium text-[var(--color-text)]"}>
        {label}
        {label === "Parámetros de negocio" && (
          <span className="block text-xs font-normal text-(--color-text-muted)">Bodega, mantención, avisos, prevención, TI y analítica</span>
        )}
      </span>
      <ArrowRight size={14} className="shrink-0 text-[var(--color-text-faint)] transition-colors duration-[var(--duration-fast)] group-hover:text-[var(--color-primary)]" />
    </Link>
  )
}

const QUICK_LINKS = ["/admin/usuarios", "/admin/trabajadores", "/admin/productos", "/admin/faenas"]

export function AdminAreaIndex({ areas }: { areas: AreaNode[] }) {
  const { searchQuery, setSearchQuery } = useSafeShellHeader()
  const visible = React.useMemo(() => searchQuery.trim() ? filterAdminAreas(areas, searchQuery) : compactAdminAreas(areas), [areas, searchQuery])

  if (visible.length === 0) {
    return (
      <EmptyState
        title="Sin resultados en Administración"
        description={`Ninguna categoría ni pantalla de administración coincide con "${searchQuery.trim()}". Revisa la palabra o limpia el filtro para ver todo lo que puedes administrar.`}
        action={
          <Button variant="secondary" onClick={() => setSearchQuery("")}>
            Limpiar búsqueda
          </Button>
        }
      />
    )
  }

  const searching = Boolean(searchQuery.trim())
  const destinations = areas.flatMap((area) => area.items)
  const shortcuts = !searching && destinations.length > 8
    ? QUICK_LINKS.flatMap((href) => destinations.filter((item) => item.href === href))
    : []

  return (
    <nav aria-label="Índice de administración">
      {shortcuts.length > 0 && (
        <div className="mb-4 grid grid-cols-2 items-center gap-2 sm:flex sm:flex-wrap">
          <span className="col-span-full mr-1 text-sm font-medium">Accesos rápidos</span>
          {shortcuts.map((item) => (
            <Button key={item.href} className="max-sm:min-h-11 max-sm:last:even:col-span-full" asChild variant="secondary" size="sm">
              <Link href={item.href}>{item.label}</Link>
            </Button>
          ))}
        </div>
      )}
      <div className="columns-1 gap-4 sm:columns-2 xl:columns-3">
        {visible.map((area) => {
          const AreaIcon = NAV_ICONS[area.iconName]
          const headingId = `admin-area-${area.id}`
          return (
            <section
              key={area.id}
              aria-labelledby={headingId}
              className="mb-4 break-inside-avoid rounded-[var(--radius-xl)] border border-[var(--color-border)] bg-[var(--color-surface)] p-4 shadow-[var(--shadow-card)]"
            >
              <div className="mb-2 flex items-center gap-2 border-b border-(--color-border) px-2 pb-3">
                {AreaIcon && <AreaIcon size={16} className="shrink-0 text-(--color-primary-ink)" />}
                <h2 id={headingId} className="text-sm font-semibold">
                  {area.label}
                </h2>
              </div>
              <ul>
                {area.items.map((item, index) => (
                  <li key={item.href}>
                    {!searching && item.group && item.group !== area.items[index - 1]?.group && (
                      <h3 className="px-2 pt-3 pb-1 text-xs font-semibold text-(--color-text-muted)">{item.group}</h3>
                    )}
                    <DestinationLink href={item.href} label={searching && item.href === "/admin/parametros/bodega" ? "Operación · Bodega, repuestos y conciliación" : item.label} />
                    {item.children?.length ? (
                      <details key={searching ? "results" : "browse"} open={searching || item.href === item.children[0]?.href}>
                        <summary className="min-h-11 cursor-pointer rounded-md px-2 py-3 sm:min-h-0 sm:py-2 text-xs font-medium text-(--color-primary-ink)">
                          Ver subcatálogos ({item.children.length})
                        </summary>
                        <ul className="ml-4 border-l border-[var(--color-border)] pl-2">
                          {item.children.map((child) => (
                            <li key={child.href}>
                              <DestinationLink href={child.href} label={child.label} nested />
                            </li>
                          ))}
                        </ul>
                      </details>
                    ) : null}
                  </li>
                ))}
              </ul>
            </section>
          )
        })}
      </div>
    </nav>
  )
}
