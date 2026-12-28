// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

let search = "revision=pendiente&page=3&faena=x"
vi.mock("next/navigation", () => ({
  usePathname: () => "/mantencion/registros",
  useSearchParams: () => new URLSearchParams(search),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}))

// El `Link` real no expone `replace` en el DOM: el mock lo deja en `data-replace` para leer el modo de historial.
vi.mock("next/link", async () => {
  const React = await import("react")
  return {
    default: ({ href, replace, scroll: _scroll, onNavigate: _onNavigate, children, ...rest }: { href: string; replace?: boolean; scroll?: boolean; onNavigate?: unknown; children?: React.ReactNode } & React.AnchorHTMLAttributes<HTMLAnchorElement>) =>
      React.createElement("a", { href, "data-replace": String(replace === true), ...rest }, children),
  }
})

const { StageTabs } = await import("./stage-tabs")

const TABS = [
  { value: "pendiente", label: "Por revisar", count: 8, countTone: "signal" as const },
  { value: "revisado", label: "Revisados", count: 0 },
  { value: "", label: "Todos" },
]

describe("StageTabs con parámetro propio", () => {
  afterEach(cleanup)

  it("marca la activa por `param`, conserva los demás filtros y quita el parámetro de página", () => {
    render(<StageTabs tabs={TABS} ariaLabel="Revisión" param="revision" />)
    expect(screen.getByRole("link", { name: /^Por revisar\s*8$/ }).getAttribute("aria-current")).toBe("page")
    expect(screen.getByRole("link", { name: /^Revisados\s*0$/ }).getAttribute("href")).toBe("/mantencion/registros?revision=revisado&faena=x")
    expect(screen.getByRole("link", { name: "Todos" }).getAttribute("href")).toBe("/mantencion/registros?faena=x")
  })

  it("`pageParam` cambia cuál parámetro se reinicia", () => {
    search = "revision=pendiente&pagina=3&page=9"
    render(<StageTabs tabs={TABS} ariaLabel="Revisión" param="revision" pageParam="pagina" />)
    expect(screen.getByRole("link", { name: /^Revisados\s*0$/ }).getAttribute("href")).toBe("/mantencion/registros?revision=revisado&page=9")
  })

  it("el tono de señal es sólo del contador y sólo con algo pendiente", () => {
    search = "revision=revisado"
    render(<StageTabs tabs={TABS} ariaLabel="Revisión" param="revision" />)
    expect(screen.getByText("8").className).toContain("--color-signal-ink")
    expect(screen.getByText("0").className).not.toContain("--color-signal-ink")
  })

  it("por defecto cada pestaña entra al historial con push: «Atrás» vuelve a la anterior", () => {
    search = "revision=pendiente"
    render(<StageTabs tabs={TABS} ariaLabel="Revisión" param="revision" />)
    for (const link of screen.getAllByRole("link")) expect(link.getAttribute("data-replace")).toBe("false")
  })

  it("historyMode «replace» reemplaza la entrada actual: «Atrás» sale de la lista (UI-REG-10)", () => {
    search = "revision=pendiente&page=3&faena=x"
    render(<StageTabs tabs={TABS} ariaLabel="Revisión" param="revision" historyMode="replace" />)
    const links = screen.getAllByRole("link")
    expect(links).toHaveLength(TABS.length)
    for (const link of links) expect(link.getAttribute("data-replace")).toBe("true")
    // El cambio de modo no toca lo demás: la activa sigue marcada y el enlace conserva sus filtros.
    expect(screen.getByRole("link", { name: /^Por revisar\s*8$/ }).getAttribute("aria-current")).toBe("page")
    expect(screen.getByRole("link", { name: /^Revisados\s*0$/ }).getAttribute("href")).toBe("/mantencion/registros?revision=revisado&faena=x")
  })
})
