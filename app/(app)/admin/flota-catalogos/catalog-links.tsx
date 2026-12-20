import Link from "next/link"
import { ArrowRight } from "@phosphor-icons/react/ssr"
import type { Permission } from "@/modules/permissions"

const LINKS = [
  {
    title:       "Estanques de combustible",
    description: "Configura los estanques de cada faena y el producto que guardan.",
    href:        "/admin/flota-catalogos/estanques-combustible",
    permission:  "admin:fleet_catalog" satisfies Permission,
  },
  {
    title:       "Productos de combustible",
    description: "Administra Diésel, BlueMax, unidades y los nombres con que llegan en las planillas.",
    href:        "/admin/flota-catalogos/productos-combustible",
    permission:  "admin:fleet_catalog" satisfies Permission,
  },
  {
    title:       "Tipos de equipo",
    description: "Clasifica camiones, vehículos livianos, maquinaria y sus unidades de rendimiento.",
    href:        "/admin/flota-catalogos/tipos-equipo",
    permission:  "admin:fleet_catalog" satisfies Permission,
  },
  {
    title:       "Propietarios",
    description: "Empresas dueñas de los equipos (propias, relacionadas, bancos, leasing): corrige nombres y tipos, activa o desactiva.",
    href:        "/admin/flota-catalogos/propietarios",
    permission:  "admin:fleet_catalog" satisfies Permission,
  },
  {
    title:       "Vehículos",
    description: "Crea, edita y da de baja los equipos de cada faena.",
    href:        "/admin/flota-catalogos/vehiculos",
    permission:  "admin:fleet_vehicles" satisfies Permission,
  },
  {
    title:       "Proveedores de combustible",
    description: "Mantén el listado de quienes te venden combustible y sus datos de contacto.",
    href:        "/admin/flota-catalogos/proveedores-combustible",
    permission:  "combustibles:manage_suppliers" satisfies Permission,
  },
] as const

export function CatalogLinks({ permissions }: { permissions: string[] }) {
  const visibleLinks = LINKS.filter((link) => permissions.includes(link.permission))

  return (
    <section aria-labelledby="fleet-catalogs-title">
    <h2 id="fleet-catalogs-title" className="mb-3 text-h2 text-[var(--color-text)]">Catálogos</h2>
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 xl:grid-cols-3">
      {visibleLinks.map((link) => {
        return (
          <Link
            key={link.href}
            href={link.href}
            className="group flex items-start gap-3 rounded-[var(--radius-xl)] border border-[var(--color-border)] bg-[var(--color-surface)] p-4 shadow-[var(--shadow-card)] transition-[background-color,transform] duration-[var(--duration-fast)] hover:bg-[var(--color-primary-tint)]"
          >
            <span className="min-w-0 flex-1">
              <span className="block font-semibold text-[var(--color-text)] group-hover:text-[var(--color-primary)]">
                {link.title}
              </span>
              <span className="mt-0.5 block text-xs leading-relaxed text-[var(--color-text-muted)]">
                {link.description}
              </span>
            </span>
            <ArrowRight size={14} className="mt-2 shrink-0 text-[var(--color-text-faint)] group-hover:text-[var(--color-primary)] group-hover:translate-x-0.5" aria-hidden />
          </Link>
        )
      })}
    </div>
    </section>
  )
}
