// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

vi.mock("next/navigation", () => ({
  usePathname: () => "/rrhh",
  useSearchParams: () => new URLSearchParams("ver=por-terminar&faena=f1&contrato=fixed_term&page=2&resaltar=x"),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}))

const { ListingViews } = await import("./listing-views")

const VIEWS = [
  { key: "todas", label: "Todas", count: 12, active: false, params: { ver: null, vacaciones: null } },
  { key: "por-terminar", label: "Contrato por terminar", count: 0, active: true, params: { ver: "por-terminar", vacaciones: null } },
  { key: "acumuladas", label: "Vacaciones acumuladas", active: false, params: { ver: null, vacaciones: "acumuladas" } },
]

describe("ListingViews", () => {
  afterEach(cleanup)

  it("una vista pone y quita sus claves, suelta la página y conserva el resto", () => {
    render(<ListingViews ariaLabel="Ver personas" views={VIEWS} />)
    const query = (name: RegExp) => Object.fromEntries(new URL(screen.getByRole("link", { name }).getAttribute("href")!, "http://x").searchParams)
    expect(query(/^Todas/)).toEqual({ faena: "f1", contrato: "fixed_term", resaltar: "x" })
    expect(query(/^Vacaciones/)).toEqual({ vacaciones: "acumuladas", faena: "f1", contrato: "fixed_term", resaltar: "x" })
  })

  it("cero se muestra; un total desconocido se omite", () => {
    render(<ListingViews ariaLabel="Ver personas" views={VIEWS} />)
    expect(screen.getByRole("link", { name: /^Contrato por terminar\s*0$/ }).getAttribute("aria-current")).toBe("page")
    expect(screen.getByRole("link", { name: "Vacaciones acumuladas" })).toBeTruthy()
  })

  it("controladas por el consumidor son botones con `aria-pressed` en un grupo", () => {
    const onSelect = vi.fn()
    render(<ListingViews ariaLabel="Atención" onSelect={onSelect} views={VIEWS.map(({ params: _params, ...view }) => view)} />)
    expect(screen.getByRole("group", { name: "Atención" })).toBeTruthy()
    expect(screen.getByRole("button", { name: /^Contrato/ }).getAttribute("aria-pressed")).toBe("true")
    fireEvent.click(screen.getByRole("button", { name: /^Todas/ }))
    expect(onSelect).toHaveBeenCalledWith("todas")
  })
})
