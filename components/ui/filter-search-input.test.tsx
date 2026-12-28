// @vitest-environment jsdom

import { act, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { followLink, gesture, goBack, pageArrives, requests, SlowRouter } from "@/lib/testing/slow-router"

vi.mock("next/navigation", async () => (await import("@/lib/testing/slow-router")).slowNavigation)

import { FilterSearchInput } from "@/components/ui/filter-search-input"
import { useSavedViews } from "@/lib/hooks/use-saved-views"
import { useSearchText } from "@/lib/hooks/use-search-text"
import { useUrlFilters } from "@/lib/hooks/use-url-filters"

function Toolbar() {
  const { setFilter, clearFilters } = useUrlFilters()
  const { apply } = useSavedViews("lista")
  return (
    <>
      <FilterSearchInput />
      <button type="button" onClick={() => setFilter("bajas", "1")}>Con bajas</button>
      <button type="button" onClick={() => clearFilters()}>Limpiar filtros</button>
      <button type="button" onClick={() => apply({ id: "v1", name: "Por fecha", search: "?orden=fecha", createdAt: "" })}>Por fecha</button>
    </>
  )
}

const box = () => screen.getByRole<HTMLInputElement>("searchbox")
const type = (value: string) => gesture(() => fireEvent.change(box(), { target: { value } }))
const leave = () => gesture(() => fireEvent.blur(box()))
const press = (name: string) => gesture(() => fireEvent.click(screen.getByRole("button", { name })))
const wait = (ms: number) => act(async () => { vi.advanceTimersByTime(ms) })
const asked = () => requests.map((request) => request.href)

beforeEach(() => { vi.useFakeTimers() })
afterEach(() => { vi.useRealTimers() })

describe("el buscador de una lista", () => {
  it("busca un momento después de la última tecla, una sola vez, y vuelve a la primera página", async () => {
    render(<SlowRouter initial="estado=abierta&page=4"><Toolbar /></SlowRouter>)
    await type("cas")
    await wait(200)
    await type("casco")
    await wait(349)
    expect(asked()).toEqual([])
    await wait(1)
    expect(asked()).toEqual(["/lista?estado=abierta&q=casco"])
    await pageArrives()
    await wait(1000)
    expect(asked()).toHaveLength(1)
    expect(box()).toHaveValue("casco")
  })

  it("al salir de la caja busca sin esperar, y la espera no lo repite", async () => {
    render(<SlowRouter><Toolbar /></SlowRouter>)
    await type("casco")
    await leave()
    expect(asked()).toEqual(["/lista?q=casco"])
    await wait(1000)
    await leave()
    expect(asked()).toHaveLength(1)
  })

  it("no borra un filtro elegido mientras corre la espera o mientras carga", async () => {
    render(<SlowRouter><Toolbar /></SlowRouter>)
    await type("casco")
    await press("Con bajas")
    await wait(350)
    expect(asked()).toEqual(["/lista?bajas=1", "/lista?bajas=1&q=casco"])
    await pageArrives()
    expect(box()).toHaveValue("casco")
  })

  it("lo que se sigue escribiendo mientras llega la búsqueda no se borra", async () => {
    render(<SlowRouter><Toolbar /></SlowRouter>)
    await type("casco")
    await wait(350)
    await type("casco blanco")
    await pageArrives()
    expect(box()).toHaveValue("casco blanco")
    await wait(350)
    expect(asked()).toEqual(["/lista?q=casco", "/lista?q=casco+blanco"])
  })

  it("ni el espacio con que termina una palabra, que no se busca", async () => {
    render(<SlowRouter><Toolbar /></SlowRouter>)
    await type("casco ")
    await wait(350)
    await pageArrives()
    expect(box()).toHaveValue("casco ")
    await wait(1000)
    expect(asked()).toEqual(["/lista?q=casco"])
  })

  it("«Limpiar filtros» vacía la caja", async () => {
    render(<SlowRouter initial="q=casco&bajas=1"><Toolbar /></SlowRouter>)
    await press("Limpiar filtros")
    await pageArrives()
    expect(box()).toHaveValue("")
    await wait(1000)
    expect(asked()).toEqual(["/lista"])
  })

  it("también con la búsqueda todavía cargando, y no la vuelve a pedir", async () => {
    render(<SlowRouter initial="bajas=1"><Toolbar /></SlowRouter>)
    await type("casco")
    await wait(350)
    await press("Limpiar filtros")
    await pageArrives()
    expect(box()).toHaveValue("")
    await wait(1000)
    expect(asked()).toEqual(["/lista?bajas=1&q=casco", "/lista"])
  })

  it("lo escrito mientras carga «Limpiar filtros» se conserva y se busca", async () => {
    render(<SlowRouter initial="q=casco&bajas=1"><Toolbar /></SlowRouter>)
    await press("Limpiar filtros")
    await type("guante")
    await pageArrives()
    expect(box()).toHaveValue("guante")
    await wait(350)
    expect(asked()).toEqual(["/lista", "/lista?q=guante"])
  })

  it("si un enlace descarta la búsqueda que venía, lo escrito queda en la caja y se vuelve a pedir sobre la página nueva", async () => {
    render(<SlowRouter><Toolbar /></SlowRouter>)
    await type("casco")
    await leave()
    await followLink("/lista?orden=fecha")
    await pageArrives()
    expect(box()).toHaveValue("casco")
    await wait(350)
    expect(asked()).toEqual(["/lista?q=casco", "/lista?orden=fecha", "/lista?orden=fecha&q=casco"])
    await pageArrives()
    await wait(1000)
    expect(asked()).toHaveLength(3)
  })

  it("tampoco se pierde si después de buscar se eligió otro filtro, que el enlace descarta igual", async () => {
    render(<SlowRouter><Toolbar /></SlowRouter>)
    await type("casco")
    await leave()
    await press("Con bajas")
    await followLink("/lista?orden=fecha")
    await pageArrives()
    expect(box()).toHaveValue("casco")
    await wait(350)
    expect(asked().at(-1)).toBe("/lista?orden=fecha&q=casco")
  })

  it.each([
    ["«Limpiar filtros» cuando es un enlace", () => followLink("/lista")],
    ["«Atrás»", () => goBack("/lista?etapa=anterior")],
    ["una vista guardada", () => press("Por fecha")],
  ])("%s, con la búsqueda en curso, vacía la caja y no la vuelve a pedir", async (_name, leaveSearch) => {
    render(<SlowRouter initial="estado=abierta"><Toolbar /></SlowRouter>)
    await type("casco")
    await leave()
    await leaveSearch()
    await pageArrives()
    expect(box()).toHaveValue("")
    await wait(1000)
    expect(asked()).toHaveLength(2)
  })

  it("si es el servidor quien la quita, no insiste", async () => {
    render(<SlowRouter><Toolbar /></SlowRouter>)
    await type("casco")
    await leave()
    await pageArrives({ redirect: "/lista" })
    expect(box()).toHaveValue("")
    await wait(1000)
    expect(asked()).toEqual(["/lista?q=casco"])
  })

  it("Enter busca sin esperar, también cuando sólo se aplica al salir de la caja", async () => {
    render(<SlowRouter><FilterSearchInput debounceMs={null} /></SlowRouter>)
    await type("1234")
    await wait(5000)
    expect(asked()).toEqual([])
    await gesture(() => fireEvent.keyDown(box(), { key: "Enter" }))
    expect(asked()).toEqual(["/lista?q=1234"])
    await leave()
    expect(asked()).toHaveLength(1)
  })

  it("una patente se compara exacta: con `null` se aplica al salir de la caja, y queda como la normalizó la pantalla", async () => {
    function Plate() {
      const { getFilter, setFilter } = useUrlFilters()
      return <input type="search" {...useSearchText(getFilter("patente"), (text) => setFilter("patente", text.toUpperCase()), null)} />
    }
    render(<SlowRouter><Plate /></SlowRouter>)
    await type("abcd12")
    await wait(5000)
    expect(asked()).toEqual([])
    await leave()
    expect(asked()).toEqual(["/lista?patente=ABCD12"])
    await pageArrives()
    expect(box()).toHaveValue("ABCD12")
    await wait(1000)
    expect(asked()).toHaveLength(1)
  })
})
