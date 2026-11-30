// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const nav = vi.hoisted(() => ({ replace: vi.fn(), search: { current: "pestana=planificacion" } }))
vi.mock("next/navigation", () => ({
  usePathname: () => "/mantencion/panel",
  useRouter: () => ({ replace: nav.replace, push: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(nav.search.current),
}))

import { PlanningDateFilter } from "./planning-date-filter"

const TODAY = "2026-11-27"
/** Nombre accesible del grupo de atajos: el rótulo ya no se pinta encima de la barra. */
const SHORTCUTS = "Próximos días, incluye las vencidas"

function renderFilter(filters: Partial<Parameters<typeof PlanningDateFilter>[0]["filters"]> = {}) {
  return render(<PlanningDateFilter today={TODAY} filters={{ dateField: "proxima", dateFrom: null, dateTo: null, ...filters }} />)
}

beforeEach(() => {
  nav.replace.mockReset()
  nav.search.current = "pestana=planificacion"
})
afterEach(cleanup)

describe("PlanningDateFilter", () => {
  it("elige qué fecha filtra y marca la vigente", () => {
    renderFilter()
    expect(screen.getByRole("button", { name: "Próxima mantención (estimada)" }).getAttribute("aria-pressed")).toBe("true")
    const last = screen.getByRole("button", { name: "Última mantención" })
    expect(last.getAttribute("aria-pressed")).toBe("false")
    fireEvent.click(last)
    expect(nav.replace).toHaveBeenCalledWith("/mantencion/panel?pestana=planificacion&fecha=ultima", { scroll: false })
  })

  it("los atajos de 7, 30 y 90 días incluyen las vencidas: sólo fijan el término, y el segundo clic lo quita", () => {
    renderFilter()
    const group = screen.getByRole("group", { name: SHORTCUTS })
    expect(within(group).getAllByRole("button").map((button) => button.textContent)).toEqual(["7 días", "30 días", "90 días"])
    fireEvent.click(screen.getByRole("button", { name: "30 días" }))
    expect(nav.replace).toHaveBeenCalledWith("/mantencion/panel?pestana=planificacion&fecha_hasta=2026-12-27", { scroll: false })

    cleanup()
    nav.replace.mockReset()
    nav.search.current = "pestana=planificacion&fecha_hasta=2026-12-27"
    renderFilter({ dateTo: "2026-12-27" })
    const active = screen.getByRole("button", { name: "30 días" })
    expect(active.getAttribute("aria-pressed")).toBe("true")
    expect(screen.getByRole("button", { name: "7 días" }).getAttribute("aria-pressed")).toBe("false")
    fireEvent.click(active)
    expect(nav.replace).toHaveBeenCalledWith("/mantencion/panel?pestana=planificacion", { scroll: false })
  })

  it("los atajos van sin rótulo encima y con el mismo estilo que la unidad (segmentado); la aclaración queda en el tooltip del grupo", () => {
    const { container } = render(<PlanningDateFilter today={TODAY} part="shortcuts" filters={{ dateField: "proxima", dateFrom: null, dateTo: null }} />)
    expect(screen.queryByText(/Atajos/)).toBeNull()
    expect(container.querySelector(".text-eyebrow")).toBeNull()
    const group = screen.getByRole("group", { name: SHORTCUTS })
    // Segmentado: un solo borde compartido, no tres botones con borde propio.
    const frame = group.firstElementChild as HTMLElement
    expect(frame.className).toContain("inline-flex")
    expect(frame.className).toContain("border")
    expect(within(group).getAllByRole("button").every((button) => !button.className.split(/\s+/).includes("border"))).toBe(true)
    expect(group.closest("[title]")?.getAttribute("title")).toMatch(/incluyen las vencidas/)
  })

  it("con la fecha de la última mantención no hay atajos hacia adelante", () => {
    nav.search.current = "pestana=planificacion&fecha=ultima"
    renderFilter({ dateField: "ultima" })
    expect(screen.queryByRole("group", { name: SHORTCUTS })).toBeNull()
    expect(screen.getByRole("button", { name: "Última mantención" }).getAttribute("aria-pressed")).toBe("true")
  })

  it("el rango usa el control de período del sistema, con `fecha_desde` y `fecha_hasta`", () => {
    nav.search.current = "pestana=planificacion&fecha_desde=2026-12-01&fecha_hasta=2026-12-31"
    renderFilter({ dateFrom: "2026-12-01", dateTo: "2026-12-31" })
    expect(screen.getByRole("group", { name: "Rango de fechas" })).toBeTruthy()
    expect(screen.getByText("Diciembre 2026")).toBeTruthy()
    expect(document.querySelector("input[type=date]")).toBeNull()
  })
})

// UI-PAN-10: los atajos quedan a la vista y la fecha de referencia con el rango va en «Más filtros de planificación».
describe("PlanningDateFilter · reparto entre la barra y la hoja (part)", () => {
  it("part=\"shortcuts\" trae sólo los atajos, sin la fecha de referencia ni el rango", () => {
    cleanup()
    render(<PlanningDateFilter today={TODAY} part="shortcuts" filters={{ dateField: "proxima", dateFrom: null, dateTo: null }} />)
    expect(screen.getByRole("group", { name: SHORTCUTS })).toBeTruthy()
    expect(screen.queryByRole("group", { name: "Filtrar por fecha de" })).toBeNull()
    expect(screen.queryByRole("group", { name: "Rango de fechas" })).toBeNull()
  })

  it("part=\"range\" trae la fecha de referencia y el rango, sin atajos", () => {
    cleanup()
    render(<PlanningDateFilter today={TODAY} part="range" filters={{ dateField: "proxima", dateFrom: null, dateTo: null }} />)
    expect(screen.getByRole("group", { name: "Filtrar por fecha de" })).toBeTruthy()
    expect(screen.getByRole("group", { name: "Rango de fechas" })).toBeTruthy()
    expect(screen.queryByRole("group", { name: SHORTCUTS })).toBeNull()
  })

  it("con la fecha de la última mantención los atajos no aparecen, y part=\"shortcuts\" no pinta nada", () => {
    cleanup()
    const { container } = render(<PlanningDateFilter today={TODAY} part="shortcuts" filters={{ dateField: "ultima", dateFrom: null, dateTo: null }} />)
    expect(container.firstChild).toBeNull()
  })
})
