// @vitest-environment jsdom
import { cleanup, render, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const nav = vi.hoisted(() => ({ search: "pestana=planificacion" }))
vi.mock("next/navigation", () => ({
  usePathname: () => "/mantencion/panel",
  useSearchParams: () => new URLSearchParams(nav.search),
}))

import { PlanningSummary } from "./planning-summary"

const COUNTS = { total: 12, vencida: 3, proxima: 4, al_dia: 4, sin_dato: 1 }

beforeEach(() => { nav.search = "pestana=planificacion" })
afterEach(cleanup)

const strip = () => within(document.querySelector("[data-planning-summary]") as HTMLElement)

describe("PlanningSummary", () => {
  it("con un estado, avisa cuántos de la otra unidad están en él y lleva a ellos conservando faena y estado", () => {
    nav.search = "pestana=planificacion&unidad=h&estado=al_dia&faena=w1&equipo=v9&page=2"
    render(<PlanningSummary counts={COUNTS} unit="h" otherUnit={{ unit: "km", count: 15 }} />)
    expect(strip().getByText(/En kilómetros hay 15 equipos más en «Al día»\./)).toBeTruthy()
    const link = strip().getByRole("link", { name: "Ver los de kilómetros" })
    const href = new URL(link.getAttribute("href")!, "https://x")
    expect(href.searchParams.get("unidad")).toBe("km")
    expect(href.searchParams.get("estado")).toBe("al_dia")
    expect(href.searchParams.get("faena")).toBe("w1")
    expect(href.searchParams.has("equipo")).toBe(false)
    expect(href.searchParams.has("page")).toBe(false)
  })

  it("sin estado en la URL no hay aviso de la otra unidad", () => {
    render(<PlanningSummary counts={COUNTS} unit="h" otherUnit={{ unit: "km", count: 15 }} />)
    expect(strip().queryByRole("link", { name: /^Ver los de/ })).toBeNull()
  })

  it("es una tira compacta de una línea, en sans, con las cinco cifras y su texto secundario", () => {
    render(<PlanningSummary counts={COUNTS} unit="km" />)
    expect(strip().getAllByRole("link")).toHaveLength(5)
    expect(strip().getByText("12")).toHaveClass("font-sans", "font-semibold", "tabular-nums")
    expect(strip().getByText("por kilómetros")).toBeTruthy()
    expect(strip().getByText("superaron la próxima")).toBeTruthy()
    expect(strip().getByText("dentro del 15 % final")).toBeTruthy()
    // Más largo que lo que cabe al lado de la cifra: va al `title`.
    expect(strip().getByText("sin pauta, lectura o preventiva").parentElement).toHaveAttribute("title", "sin pauta, lectura o preventiva")
    // Ya no son celdas grandes con borde: ni `border-l` ni tiles.
    expect(document.querySelector("[data-planning-summary] .border-l")).toBeNull()
  })

  it("sin estado en la URL marca «Equipos controlados» como vigente y ninguna otra, sin la palabra «filtrando»", () => {
    render(<PlanningSummary counts={COUNTS} unit="h" />)
    expect(strip().getByRole("link", { name: /^Equipos controlados/ })).toHaveAttribute("aria-current", "true")
    expect(strip().getByText("por horas")).toBeTruthy()
    expect(strip().getAllByRole("link").filter((link) => link.getAttribute("aria-current") === "true")).toHaveLength(1)
    expect(strip().queryByText("filtrando")).toBeNull()
  })

  it("con un estado en la URL marca esa cifra (aria-current, fondo y «filtrando») y su enlace lo quita", () => {
    nav.search = "pestana=planificacion&estado=proxima"
    render(<PlanningSummary counts={COUNTS} unit="km" />)
    const proximas = strip().getByRole("link", { name: /^Próximas/ })
    expect(proximas).toHaveAttribute("aria-current", "true")
    expect(proximas).toHaveClass("bg-[var(--color-primary-tint)]")
    expect(proximas).toHaveTextContent("filtrando")
    expect(proximas.getAttribute("href")).toBe("/mantencion/panel?pestana=planificacion")
    expect(strip().getByRole("link", { name: /^Vencidas/ })).not.toHaveAttribute("aria-current")
    expect(strip().getByRole("link", { name: /^Equipos controlados/ })).not.toHaveAttribute("aria-current")
    expect(strip().getAllByText("filtrando")).toHaveLength(1)
  })

  it("un estado desconocido no marca ninguna cifra", () => {
    nav.search = "pestana=planificacion&estado=otro"
    render(<PlanningSummary counts={COUNTS} unit="km" />)
    expect(strip().getAllByRole("link").filter((link) => link.hasAttribute("aria-current"))).toHaveLength(0)
  })
})
