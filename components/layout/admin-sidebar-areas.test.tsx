// @vitest-environment jsdom
import { describe, it, expect, afterEach, vi } from "vitest"
import { render, screen, cleanup } from "@testing-library/react"

vi.mock("next/navigation", () => ({
  usePathname: () => "/admin/productos",
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
}))

import { AccordionAreas } from "./desktop-nav-areas"
import { ADMIN_AREAS, compactAdminAreas } from "./admin-nav"
import { findActiveArea } from "./nav-items"

/**
 * El catálogo de tipos documentales vivía en un área "Prevención" de un solo
 * ítem, que `AreaSection` pintaba plana (sin disclosure). Al mudarlo a
 * "Catálogos y activos" pasó a depender del acordeón, así que el enlace sólo se ve si
 * esa sección viene abierta. Esto es lo que el e2e del sidebar comprobaba.
 */
function renderAdminSidebar(pathname: string) {
  return render(
    <AccordionAreas
      areas={compactAdminAreas(ADMIN_AREAS, pathname)}
      pathname={pathname}
      routeArea={findActiveArea(ADMIN_AREAS, pathname)}
    />,
  )
}

describe("sidebar de administración", () => {
  afterEach(cleanup)

  it("ya no expone un área 'Prevención'", () => {
    renderAdminSidebar("/admin/productos")
    expect(screen.queryByRole("button", { name: "Prevención" })).toBeNull()
  })

  it("muestra 'Tipos de documento SST' dentro de Catálogos, que se auto-abre en una ruta suya", () => {
    renderAdminSidebar("/admin/productos")

    const catalogos = screen.getByRole("button", { name: "Catálogos y activos" })
    expect(catalogos).toHaveAttribute("aria-expanded", "true")

    const link = screen.getByRole("link", { name: "Tipos de documento SST" })
    expect(link).toBeVisible()
    expect(link).toHaveAttribute("href", "/admin/taxonomia-sst")
  })

  it("marca el ítem como activo al estar en su propia ruta", () => {
    renderAdminSidebar("/admin/taxonomia-sst")
    expect(screen.getByRole("link", { name: "Tipos de documento SST" }))
      .toHaveAttribute("aria-current", "page")
  })

  it("mantiene a 'Tipos de documento SST' junto a sus hermanas 'Tipos de …'", () => {
    const catalogos = ADMIN_AREAS.find((a) => a.id === "catalogos")
    const labels = catalogos?.items.map((i) => i.label) ?? []
    expect(labels).toContain("Tipos de activo TI")
    expect(labels).toContain("Tipos de documento SST")
  })

  /*
   * UX-09: un solo estado activo (verde suave `nav-active-*`) para todo ítem, y
   * ningún gris `slate-*` fuera de la rampa de tokens. Antes el sidebar mezclaba
   * una píldora pizarra en las áreas con el verde de Inicio/Soporte.
   */
  it("pinta el ítem activo con el verde de navegación, no con una píldora gris", () => {
    renderAdminSidebar("/admin/taxonomia-sst")
    const active = screen.getByRole("link", { name: "Tipos de documento SST" })
    expect(active.className).toContain("bg-nav-active-bg")
    expect(active.className).toContain("text-nav-active-ink")
    expect(active.className).toContain("font-semibold")

    const inactive = screen.getByRole("link", { name: "Tipos de activo TI" })
    expect(inactive.className).not.toContain("bg-nav-active-bg")
    expect(inactive.className).toContain("hover:bg-nav-hover-bg")
  })

  it("no usa colores slate-* en ninguna fila ni rótulo del sidebar", () => {
    const { container } = renderAdminSidebar("/admin/taxonomia-sst")
    const html = container.innerHTML
    expect(html).not.toMatch(/slate-\d/)
  })

  it("deja que el rótulo de un grupo ocupe dos líneas en vez de recortarlo", () => {
    renderAdminSidebar("/admin/productos")
    const trigger = screen.getByRole("button", { name: "Catálogos y activos" })
    const label = trigger.querySelector("span")
    expect(label?.className).toContain("line-clamp-2")
    expect(label?.className).not.toContain("truncate")
    expect(trigger.className).toContain("min-h-10")
  })
  // Revisión de administración 2026-12-19: «Catálogos de fl…», «Escenarios de emerge…» y «Configuración del
  // siste…» se cortaban con «…». Las filas usan hasta dos líneas, como el rótulo del grupo.
  it("deja que la etiqueta de cada fila ocupe hasta dos líneas en vez de cortarla con «…»", () => {
    const { container } = renderAdminSidebar("/admin/productos")
    const link = screen.getByRole("link", { name: "Tipos de documento SST" })
    const label = link.querySelector("span[title]")
    expect(label).toHaveTextContent("Tipos de documento SST")
    expect(label?.className).toContain("line-clamp-2")
    expect(label?.className).toContain("flex-1")
    expect(label?.className).not.toContain("truncate")
    // El ícono no se encoge ni se desalinea cuando la etiqueta ocupa dos líneas.
    expect(link.className).toContain("items-center")
    expect(link.querySelector("svg")?.getAttribute("class")).toContain("shrink-0")
    // Ninguna fila del menú vuelve a cortar su texto.
    expect(container.querySelectorAll("a span.truncate")).toHaveLength(0)
  })
})
