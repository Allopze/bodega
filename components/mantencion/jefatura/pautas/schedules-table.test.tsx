// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import type { ScheduleListRow } from "@/lib/services/mantencion/schedules"
import { matchesScheduleSearch, SchedulesTable } from "./schedules-table"

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/mantencion/pautas",
  useSearchParams: () => new URLSearchParams(),
}))

afterEach(cleanup)

function row(overrides: Partial<ScheduleListRow> = {}): ScheduleListRow {
  return { id: "s1", name: "Camiones y tractos", unit: "km", intervals: [10_000, 20_000], itemCount: 12, equipmentCount: 5, hasBrandRules: false, dirty: false, ...overrides } as ScheduleListRow
}

describe("lista de pautas", () => {
  it("«Reglas por marca» es texto: «Con reglas» o un guion, nunca una insignia «No» por fila", () => {
    render(<SchedulesTable rows={[row(), row({ id: "s2", name: "Excavadoras", hasBrandRules: true })]} />)
    const table = screen.getByRole("table")
    const plain = within(within(table).getByRole("row", { name: /Camiones y tractos/ }))
    expect(plain.queryByText("No")).toBeNull()
    expect(plain.getByText("Sin reglas por marca")).toBeTruthy()
    expect(within(within(table).getByRole("row", { name: /Excavadoras/ })).getByText("Con reglas")).toBeTruthy()
  })

  it("una pauta sin ítems se marca como incompleta", () => {
    render(<SchedulesTable rows={[row({ itemCount: 0 }), row({ id: "s2", name: "Excavadoras" })]} />)
    const table = screen.getByRole("table")
    expect(within(within(table).getByRole("row", { name: /Camiones y tractos/ })).getByText("Sin ítems")).toBeTruthy()
    expect(within(within(table).getByRole("row", { name: /Excavadoras/ })).queryByText("Sin ítems")).toBeNull()
  })

  it("cada intervalo lleva su unidad y la tabla no repite una columna «Unidad» (UI-PAU-7)", () => {
    render(<SchedulesTable rows={[row(), row({ id: "s2", name: "Excavadoras", unit: "h", intervals: [250, 500] })]} />)
    const table = screen.getByRole("table")
    expect(within(table).queryByRole("columnheader", { name: "Unidad" })).toBeNull()
    expect(within(table).getByRole("columnheader", { name: "Ítems" })).toBeTruthy()
    expect(within(table).getByRole("row", { name: /Camiones y tractos/ }).textContent).toContain("10.000 km · 20.000 km")
    expect(within(table).getByRole("row", { name: /Excavadoras/ }).textContent).toContain("250 h · 500 h")
  })
})

describe("búsqueda de pautas (?q=)", () => {
  it("todas las palabras del término deben estar en el nombre, sin tildes ni mayúsculas", () => {
    expect(matchesScheduleSearch(row(), "")).toBe(true)
    expect(matchesScheduleSearch(row(), "CAMIONES")).toBe(true)
    expect(matchesScheduleSearch(row(), "camiónes tractos")).toBe(true)
    expect(matchesScheduleSearch(row(), "excavadoras")).toBe(false)
  })
})
