// @vitest-environment jsdom
import { render, screen } from "@testing-library/react"
import type { AnchorHTMLAttributes, ReactNode } from "react"
import { afterEach, describe, expect, it, vi } from "vitest"

const nav = vi.hoisted(() => ({ pathname: "/dashboard" as string | null }))

vi.mock("next/navigation", () => ({ usePathname: () => nav.pathname }))
// `next/link` no expone `replace`/`scroll` en el DOM: el doble los deja visibles.
vi.mock("next/link", () => ({
  default: ({ href, replace, scroll, children, ...rest }: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string; replace?: boolean; scroll?: boolean; children?: ReactNode }) => (
    <a href={href} data-replace={String(Boolean(replace))} data-scroll={String(scroll !== false)} {...rest}>{children}</a>
  ),
}))

import { SegmentedControl } from "./segmented-control"
import { staysOnPage } from "@/lib/navigation/stays-on-page"

describe("SegmentedControl · navegación entre vistas", () => {
  const items = [
    { key: "mes", label: "Mes", active: true, href: "/dashboard?periodo=mes" },
    { key: "trimestre", label: "Trimestre", active: false, href: "/dashboard?periodo=trimestre" },
  ]

  it("un ítem que sólo cambia la query de esta página es estado de la vista: replace y sin mover el scroll", () => {
    nav.pathname = "/dashboard"
    render(<SegmentedControl ariaLabel="Período del tablero" items={items} />)
    for (const name of ["Mes", "Trimestre"]) {
      expect(screen.getByRole("link", { name })).toHaveAttribute("data-replace", "true")
      expect(screen.getByRole("link", { name })).toHaveAttribute("data-scroll", "false")
    }
  })

  it("un ítem que va a otra página es navegación: push y el scroll por defecto", () => {
    nav.pathname = "/combustibles/consumo/rendimiento/camiones"
    render(<SegmentedControl ariaLabel="Familia" items={[
      { key: "camiones", label: "Camiones", active: true, href: "/combustibles/consumo/rendimiento/camiones" },
      { key: "buses", label: "Buses", active: false, href: "/combustibles/consumo/rendimiento/buses" },
    ]} />)
    expect(screen.getByRole("link", { name: "Buses" })).toHaveAttribute("data-replace", "false")
    expect(screen.getByRole("link", { name: "Buses" })).toHaveAttribute("data-scroll", "true")
    // El de la propia página sí es un cambio de vista.
    expect(screen.getByRole("link", { name: "Camiones" })).toHaveAttribute("data-replace", "true")
  })

  it("sin pathname conocido no se supone nada", () => {
    nav.pathname = null
    render(<SegmentedControl ariaLabel="Período del tablero" items={items} />)
    expect(screen.getByRole("link", { name: "Mes" })).toHaveAttribute("data-replace", "false")
    expect(screen.getByRole("link", { name: "Mes" })).toHaveAttribute("data-scroll", "true")
  })

  it("staysOnPage compara ruta y origen, no la query", () => {
    expect(staysOnPage("/dashboard?periodo=anio", "/dashboard")).toBe(true)
    expect(staysOnPage("?periodo=anio", "/dashboard")).toBe(true)
    expect(staysOnPage("/dashboard#alertas", "/dashboard")).toBe(true)
    expect(staysOnPage("/flota?x=1", "/dashboard")).toBe(false)
    expect(staysOnPage("/dashboard/otra", "/dashboard")).toBe(false)
    expect(staysOnPage("https://ejemplo.cl/dashboard", "/dashboard")).toBe(false)
    expect(staysOnPage("/dashboard", null)).toBe(false)
  })
})

afterEach(() => vi.restoreAllMocks())

describe("SegmentedControl", () => {
  it("agrupa botones de filtro sin falsear un landmark nav", () => {
    render(<SegmentedControl ariaLabel="Faenas" items={[{ key: "all", label: "Todas", active: true, onClick: vi.fn() }]} />)
    expect(screen.getByRole("group", { name: "Faenas" }).tagName).toBe("DIV")
    expect(screen.queryByRole("navigation")).toBeNull()
    expect(screen.getByRole("button", { name: "Todas" })).toHaveAttribute("aria-pressed", "true")
  })
  it("con enlaces también es un grupo, sin crear un landmark de navegación, y marca la página actual", () => {
    render(<SegmentedControl ariaLabel="Vistas" items={[{ key: "all", label: "Todas", active: true, href: "/all" }]} />)
    expect(screen.getByRole("group", { name: "Vistas" }).tagName).toBe("DIV")
    expect(screen.queryByRole("navigation")).toBeNull()
    expect(screen.getByRole("link", { name: "Todas" })).toHaveAttribute("aria-current", "page")
  })

  it("la variante segmented lleva un indicador decorativo y las opciones pintan encima", () => {
    render(<SegmentedControl ariaLabel="Período" variant="segmented" items={[
      { key: "a", label: "Mes", active: true, onClick: vi.fn() },
      { key: "b", label: "Año", active: false, onClick: vi.fn() },
    ]} />)
    const container = screen.getByRole("group", { name: "Período" }).firstElementChild as HTMLElement
    const indicator = container.firstElementChild as HTMLElement
    expect(indicator).toHaveAttribute("data-active-indicator")
    expect(indicator).toHaveAttribute("aria-hidden", "true")
    expect(container.className).toContain("relative")
    // Las opciones siguen siendo sólo las dos, y posicionadas para quedar sobre el indicador.
    expect(screen.getAllByRole("button")).toHaveLength(2)
    for (const button of screen.getAllByRole("button")) expect(button.className).toContain("relative")
    // El fondo de la activa lo suelta la hoja de estilos al medir (`data-indicator-ready`); sin medir lo conserva.
    expect(container.className).toContain("[&[data-indicator-ready]_[aria-pressed=true]]:bg-transparent")
    expect(container.className).toContain("[&[data-indicator-ready]_[aria-current=page]]:bg-transparent")
    expect(screen.getByRole("button", { name: "Mes" }).className).toContain("bg-[var(--color-primary-tint)]")
  })

  it("las pills no llevan indicador: saltan de línea y cada una tiene su propia superficie", () => {
    render(<SegmentedControl ariaLabel="Filtros" items={[
      { key: "a", label: "Todas", active: true, onClick: vi.fn() },
      { key: "b", label: "Abiertas", active: false, onClick: vi.fn() },
    ]} />)
    const container = screen.getByRole("group", { name: "Filtros" }).firstElementChild as HTMLElement
    expect(container.querySelector("[data-active-indicator]")).toBeNull()
    expect(container).not.toHaveAttribute("data-indicator-ready")
  })

  it("segmented mide la opción activa (aria-pressed o aria-current) y la sigue", async () => {
    const view = (active: "a" | "b") => (
      <SegmentedControl ariaLabel="Período" variant="segmented" items={[
        { key: "a", label: "Mes", active: active === "a", onClick: vi.fn() },
        { key: "b", label: "Año", active: active === "b", onClick: vi.fn() },
      ]} />
    )
    const rects: Record<string, [number, number, number, number]> = {
      Mes: [1, 1, 60, 32],
      Año: [61, 1, 70, 32],
    }
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
      const [left, top, width, height] = rects[this.textContent ?? ""] ?? [0, 0, 131, 34]
      return { left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON: () => ({}) } as DOMRect
    })
    const { rerender } = render(view("a"))
    const container = screen.getByRole("group", { name: "Período" }).firstElementChild as HTMLElement
    expect(container).toHaveAttribute("data-indicator-ready")
    expect(container.style.getPropertyValue("--ind-w")).toBe("60px")

    rerender(view("b"))

    await vi.waitFor(() => expect(container.style.getPropertyValue("--ind-w")).toBe("70px"))
    expect(container.style.getPropertyValue("--ind-x")).toBe("61px")
  })
})
