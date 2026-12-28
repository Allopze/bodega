// @vitest-environment jsdom
import * as React from "react"
import { act, fireEvent, render, screen } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { EMPTY_FILTERS } from "@/lib/prevention/miper/grid-view"
import { parseMatrixFilters } from "@/lib/prevention/miper/matrix-filters"

const address = vi.hoisted(() => ({ current: "tarea=k1&clasificacion=important&buscar=lodo" }))
vi.mock("next/navigation", () => ({ usePathname: () => "/prevencion/miper/m1", useSearchParams: () => new URLSearchParams(address.current) }))

import { MatrixFiltersBar } from "./matrix-filters-bar"

const props = { riskFactors: [{ id: "f1", name: "Caídas" }], hasBaseline: false }

describe("MatrixFiltersBar", () => {
  it("con sólo la búsqueda no hay chip, pero «Limpiar filtros» sigue a mano", () => {
    render(<MatrixFiltersBar {...props} filters={{ ...EMPTY_FILTERS, search: "lodo" }} filtered />)
    expect(screen.queryByRole("button", { name: "Eliminar filtro Búsqueda" })).toBeNull()
    expect(screen.getByRole("button", { name: "Limpiar filtros" })).toBeTruthy()
  })
  it("un factor de la URL que no es de la matriz no genera chip", () => {
    render(<MatrixFiltersBar {...props} filters={{ ...EMPTY_FILTERS, factorId: "basura" }} />)
    expect(screen.queryByText("Factor:")).toBeNull()
    expect(screen.queryByRole("button", { name: "Eliminar filtro Factor" })).toBeNull()
  })
  it("un factor conocido sí muestra su chip", () => {
    render(<MatrixFiltersBar {...props} filters={{ ...EMPTY_FILTERS, factorId: "f1" }} />)
    expect(screen.getByRole("button", { name: "Eliminar filtro Factor" })).toBeTruthy()
    expect(screen.getByText("Caídas")).toBeTruthy()
  })
})

describe("MatrixFiltersBar: navegación de filtros", () => {
  // La navegación lee la URL vigente (`window.location`), no la del render: se fija la misma que trae el mock de `useSearchParams`.
  beforeEach(() => { window.history.replaceState(null, "", "/prevencion/miper/m1?tarea=k1&clasificacion=important&buscar=lodo") })
  const f = { ...EMPTY_FILTERS, classifications: ["important" as const], search: "lodo" }
  const replace = () => vi.spyOn(window.history, "replaceState").mockImplementation(() => {})
  const last = (spy: ReturnType<typeof replace>) => new URL(String(spy.mock.calls.at(-1)?.[2]), "http://x")

  it("aplica el cambio sobre la URL vigente aunque el render traiga la anterior", () => {
    // Un `replaceState` (la búsqueda, otro filtro) cambió la URL y React todavía no volvió a pintar.
    window.history.replaceState(null, "", "/prevencion/miper/m1?tarea=k1&clasificacion=important&buscar=lodo&controlado=no")
    const spy = replace()
    render(<MatrixFiltersBar {...props} filters={f} />)
    fireEvent.click(screen.getByRole("button", { name: "Eliminar filtro Clasificación" }))
    const url = last(spy)
    expect(url.searchParams.get("controlado")).toBe("no")
    expect(url.searchParams.has("clasificacion")).toBe(false)
    expect(url.searchParams.get("tarea")).toBe("k1")
    spy.mockRestore()
  })
  it("quitar un chip borra sólo su clave", () => {
    const spy = replace()
    render(<MatrixFiltersBar {...props} filters={f} />)
    fireEvent.click(screen.getByRole("button", { name: "Eliminar filtro Clasificación" }))
    const url = last(spy)
    expect(url.searchParams.get("tarea")).toBe("k1")
    expect(url.searchParams.has("clasificacion")).toBe(false)
    expect(url.searchParams.get("buscar")).toBe("lodo")
    spy.mockRestore()
  })
  it("limpiar todo quita las 7 claves y conserva tarea", () => {
    const spy = replace()
    render(<MatrixFiltersBar {...props} filters={f} />)
    fireEvent.click(screen.getByRole("button", { name: "Limpiar filtros" }))
    const url = last(spy)
    expect(url.searchParams.get("tarea")).toBe("k1")
    for (const k of ["buscar", "clasificacion", "celda", "completitud", "controlado", "factor", "marca"]) expect(url.searchParams.has(k)).toBe(false)
    spy.mockRestore()
  })
  it("la celda P × C elegida en la matriz tiene su chip, se quita sola y deja la clasificación", () => {
    window.history.replaceState(null, "", "/prevencion/miper/m1?clasificacion=important&celda=P4xC2")
    const spy = replace()
    render(<MatrixFiltersBar {...props} filters={{ ...f, search: "", cell: { probability: 4, consequence: 2 } }} />)
    expect(screen.getByText("probabilidad Alta × consecuencia Media")).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: "Eliminar filtro Celda" }))
    const url = last(spy)
    expect(url.searchParams.has("celda")).toBe(false)
    expect(url.searchParams.get("clasificacion")).toBe("important")
    spy.mockRestore()
  })
  it("marcar una clasificación conserva tarea y suma a la lista", () => {
    const spy = replace()
    render(<MatrixFiltersBar {...props} filters={f} />)
    fireEvent.click(screen.getByRole("button", { name: /Más filtros/ }))
    fireEvent.click(screen.getByLabelText("Moderado"))
    const url = last(spy)
    expect(url.searchParams.get("tarea")).toBe("k1")
    expect(url.searchParams.get("clasificacion")).toBe("important,moderate")
    spy.mockRestore()
  })
  it("lo marcado antes de que se pinte el primer cambio se suma, no lo borra", () => {
    // El render sigue trayendo los filtros de antes: con una matriz larga, el segundo toque llega primero.
    render(<MatrixFiltersBar {...props} filters={f} />)
    fireEvent.click(screen.getByRole("button", { name: /Más filtros/ }))
    fireEvent.click(screen.getByLabelText("Moderado"))
    fireEvent.click(screen.getByLabelText("Tolerable"))
    fireEvent.click(screen.getByLabelText("Observados"))
    const url = new URLSearchParams(window.location.search)
    expect(url.get("clasificacion")).toBe("important,moderate,tolerable")
    expect(url.get("marca")).toBe("observados")
    expect(url.get("buscar")).toBe("lodo")
  })
  it("la búsqueda navega una sola vez tras la espera", () => {
    vi.useFakeTimers()
    const spy = replace()
    render(<MatrixFiltersBar {...props} filters={{ ...EMPTY_FILTERS }} />)
    const input = screen.getByLabelText("Buscar en la matriz")
    fireEvent.change(input, { target: { value: "l" } })
    fireEvent.change(input, { target: { value: "lo" } })
    expect(spy).not.toHaveBeenCalled()
    act(() => { vi.advanceTimersByTime(350) })
    expect(spy).toHaveBeenCalledTimes(1)
    expect(last(spy).searchParams.get("buscar")).toBe("lo")
    spy.mockRestore()
    vi.useRealTimers()
  })
  it("«Limpiar filtros» recién escrito vacía la búsqueda, y no vuelve sola", async () => {
    vi.useFakeTimers()
    window.history.replaceState(null, "", "/prevencion/miper/m1?clasificacion=important")
    /** Como Next: `replaceState` cambia los parámetros en una transición, y dos seguidos se pintan juntos. */
    function Matrix() {
      const [query, setQuery] = React.useState(window.location.search)
      address.current = query
      React.useEffect(() => {
        const apply = window.history.replaceState.bind(window.history)
        const spy = vi.spyOn(window.history, "replaceState").mockImplementation((...args) => {
          apply(...args)
          React.startTransition(() => setQuery(window.location.search))
        })
        return () => spy.mockRestore()
      }, [])
      return <MatrixFiltersBar {...props} filters={parseMatrixFilters(new URLSearchParams(query))} filtered />
    }
    render(<Matrix />)
    const input = screen.getByLabelText("Buscar en la matriz")
    await act(async () => { fireEvent.change(input, { target: { value: "lodo" } }) })
    // En un teléfono el toque trae las dos cosas de una vez: salir de la caja y pulsar el botón.
    await act(async () => {
      fireEvent.blur(input)
      fireEvent.click(screen.getByRole("button", { name: "Limpiar filtros" }))
    })
    expect(input).toHaveValue("")
    await act(async () => { vi.advanceTimersByTime(1000) })
    expect(window.location.search).toBe("")
    vi.useRealTimers()
  })
  it("ya no ofrece Contraer todo: vive en la cabecera de la matriz", () => {
    render(<MatrixFiltersBar {...props} filters={f} />)
    expect(screen.queryByRole("button", { name: /Contraer todo|Expandir todo/ })).toBeNull()
  })
})
