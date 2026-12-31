// @vitest-environment jsdom
/**
 * UIUX-82 — filtros del Seguimiento.
 *
 * El botón «Más filtros» no decía cuántos filtros vivían dentro (con categoría,
 * solicitante y fechas puestos seguía llamándose igual), los controles de la
 * barra medían 36 px y la hoja era una copia del patrón de `ListingToolbar` en
 * vez de usarlo. Aquí se comprueba el contador y que loscontroles tomen el
 * tamaño táctil del primitivo.
 */
import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

const replace = vi.hoisted(() => vi.fn())
vi.mock("next/navigation", () => ({
  usePathname: () => "/seguimiento",
  useRouter: () => ({ replace, push: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}))
vi.mock("@/components/layout/header-context", () => ({ useWorksiteFilterPresence: () => undefined }))

const { ConsolidatedFilters } = await import("./consolidated-filters")

const CURRENT = {
  faena: "todas",
  estado: "",
  categoria: "",
  solicitante: "",
  proveedor: "",
  q: "",
  desde: "",
  hasta: "",
  pendientes: false,
  ocPendiente: false,
}

const CATALOGS = {
  worksites: [{ id: "w1", name: "Faena Norte" }],
  categories: [{ id: "c1", name: "EPP" }],
  requesters: [{ id: "r1", name: "Ana Pérez" }],
  suppliers: [{ id: "s1", name: "Proveedor Uno" }],
}

function renderFilters(current: Partial<typeof CURRENT>) {
  return render(<ConsolidatedFilters {...CATALOGS} current={{ ...CURRENT, ...current }} />)
}

beforeEach(() => vi.clearAllMocks())

describe("UIUX-82 — «Más filtros» y tamaños táctiles en Seguimiento", () => {
  it("sin filtros ocultos el botón se llama «Más filtros», sin contador", () => {
    renderFilters({})

    expect(screen.getByRole("button", { name: "Más filtros" })).toBeTruthy()
  })

  it("cuenta los filtros que viven dentro de la hoja", () => {
    renderFilters({
      categoria: "c1",
      solicitante: "r1",
      proveedor: "s1",
      desde: "2026-11-01",
      hasta: "2026-11-30",
    })

    // Categoría + solicitante + proveedor + desde + hasta = 5 activos ocultos.
    expect(screen.getByRole("button", { name: "Más filtros (5 activos)" })).toBeTruthy()
  })

  it("un filtro que ya se lee en la barra no se cuenta como oculto", () => {
    renderFilters({ estado: "cerradas", categoria: "c1" })

    expect(screen.getByRole("button", { name: "Más filtros (1 activo)" })).toBeTruthy()
  })

  it("los controles de la barra miden 44 px en móvil, como el resto de las listas", () => {
    const { container } = renderFilters({})

    // `h-11` (44 px) es el objetivo táctil del sistema; el primitivo ya lo trae
    // y antes esta barra lo pisaba con `h-9` (36 px).
    const selectores = Array.from(container.querySelectorAll('[role="combobox"]'))
      .map((node) => node.getAttribute("class") ?? "")
    expect(selectores.length).toBeGreaterThan(0)
    for (const className of selectores) {
      expect(className).toMatch(/\bh-11\b/)
      expect(className).not.toMatch(/(^|\s)h-9(\s|$)/)
    }
  })
})

/*
 * El panel arma un borrador y lo aplica con «Ver resultados». Dentro de la hoja
 * de `ListingToolbar` convivía con su «Listo», que cerraba descartando lo elegido.
 */
describe("«Más filtros» aplica lo elegido", () => {
  it("«Ver resultados» aplica el borrador y cierra la hoja; no hay un «Listo» que lo descarte", async () => {
    renderFilters({})

    fireEvent.click(screen.getByRole("button", { name: "Más filtros" }))
    const sheet = await screen.findByRole("dialog")
    expect(screen.queryByRole("button", { name: "Listo" })).toBeNull()

    fireEvent.click(screen.getByRole("checkbox", { name: /solo con pendientes/i }))
    expect(replace).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole("button", { name: "Ver resultados" }))

    await waitFor(() => expect(replace).toHaveBeenCalledWith("/seguimiento?pendientes=true", { scroll: false }))
    await waitFor(() => expect(sheet).not.toBeInTheDocument())
  })
})
