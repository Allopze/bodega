import Link from "next/link"
import { cn } from "@/lib/utils"

type CatalogView = "productos" | "familias"

const TABS: ReadonlyArray<{ value: CatalogView; label: string; href: string }> = [
  { value: "productos", label: "Productos", href: "/admin/productos" },
  { value: "familias",  label: "Familias EPP", href: "/admin/productos/familias" },
]

/**
 * Las dos vistas del catálogo de productos. Hasta el 2026-11-12 eran dos ítems
 * del menú («Productos» y «Catálogo de EPP») y no se entendía en qué se
 * diferenciaban: los dos muestran los mismos artículos. Productos es cada SKU
 * (una talla, un color); Familias EPP agrupa las variantes de un mismo EPP y
 * guarda lo que es común a todas: zona del cuerpo, certificación, vida útil.
 *
 * Son rutas propias y no `?vista=`: cada una tiene sus consultas, sus acciones
 * y su propio encabezado. Mismo trazo que las vistas de Bodega.
 */
export function CatalogTabs({ current }: { current: CatalogView }) {
  return (
    // Mismo trazo que `TabsList` (Activos/Inactivos, Vigentes/Dadas de baja): una sola familia de pestañas en la página.
    <nav
      aria-label="Vistas del catálogo de productos"
      className="mb-4 inline-flex max-w-full items-center gap-1 overflow-x-auto rounded-[var(--radius)] bg-[var(--color-surface-2)] p-1"
    >
      {TABS.map((tab) => {
        const active = tab.value === current
        return (
          <Link
            key={tab.value}
            href={tab.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "inline-flex min-h-11 shrink-0 items-center whitespace-nowrap rounded-[var(--radius)] px-4 py-1.5 text-sm font-semibold sm:min-h-0",
              "transition-[color,background-color] duration-[var(--duration-fast)] ease-[var(--ease-out)]",
              "focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--color-primary)]",
              active
                ? "bg-[var(--color-surface)] text-[var(--color-text)] shadow-[var(--shadow-xs)]"
                : "text-[var(--color-text-muted)] hover:bg-[var(--color-surface)] hover:text-[var(--color-text)]",
            )}
          >
            {tab.label}
          </Link>
        )
      })}
    </nav>
  )
}
