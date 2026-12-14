// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"
import { MechanicPicker, OTHER_EXECUTORS_TITLE, splitMechanicRole, type MechanicOption } from "./mechanic-picker"

/**
 * Quién puede ejecutar una OT (`mant:ot:execute`) sigue siendo la misma lista. Lo que cambia es el orden: primero los que
 * tienen el rol de mecánico y, bajo un separador, quienes sólo lo pueden por otro rol (crítica 2026-12-01, P10).
 */
const mechanics: MechanicOption[] = [
  { id: "u-jefe", name: "Jefatura Taller", worksiteNames: ["Biodiversa"], worksiteIds: ["ws-1"], openWorkOrders: 0, isMechanicRole: false },
  { id: "u-mec-1", name: "Javier Roa", worksiteNames: ["Biodiversa"], worksiteIds: ["ws-1"], openWorkOrders: 2, isMechanicRole: true },
  { id: "u-comprador", name: "Comprador Central", worksiteNames: ["Santa Fe"], worksiteIds: ["ws-2"], openWorkOrders: 0, isMechanicRole: false },
  { id: "u-mec-2", name: "Marta Lillo", worksiteNames: ["Santa Fe"], worksiteIds: ["ws-2"], openWorkOrders: 1, isMechanicRole: true },
]

afterEach(cleanup)

describe("splitMechanicRole", () => {
  it("separa a los mecánicos de quienes sólo pueden ejecutar, conservando el orden de la lista", () => {
    const split = splitMechanicRole(mechanics)
    expect(split.mechanics.map((m) => m.id)).toEqual(["u-mec-1", "u-mec-2"])
    expect(split.others.map((m) => m.id)).toEqual(["u-jefe", "u-comprador"])
  })

  it("sin el dato, cuenta como mecánico: la lista de siempre no se separa", () => {
    const plain = [{ id: "u-1", name: "Ana", worksiteNames: [] }]
    expect(splitMechanicRole(plain).others).toEqual([])
  })
})

describe("MechanicPicker: si la orden le llega a la app (AV-7, F9)", () => {
  const withApp: MechanicOption[] = [
    { id: "u-a", name: "Javier Roa", worksiteNames: ["Biodiversa"], worksiteIds: ["ws-1"], openWorkOrders: 0, isMechanicRole: true, appState: { connected: true, lastUsedAt: new Date(Date.now() - 3 * 86_400_000).toISOString() } },
    { id: "u-b", name: "Marta Lillo", worksiteNames: ["Santa Fe"], worksiteIds: ["ws-2"], openWorkOrders: 0, isMechanicRole: true, appState: { connected: false, lastUsedAt: null } },
    { id: "u-c", name: "Pedro Soto", worksiteNames: ["Santa Fe"], worksiteIds: ["ws-2"], openWorkOrders: 0, isMechanicRole: true, appState: { connected: true, lastUsedAt: null } },
    { id: "u-d", name: "Sin dato", worksiteNames: [], isMechanicRole: true },
  ]

  it("dice por persona «Sin app conectada», la última conexión o que todavía no sincroniza, con texto", () => {
    render(<MechanicPicker mechanics={withApp} worksites={[]} value="" onChange={() => {}} />)
    const labelOf = (name: string) => screen.getByText(name).closest("label")!.textContent ?? ""
    expect(labelOf("Javier Roa")).toContain("App conectada · última conexión hace 3 días")
    expect(labelOf("Marta Lillo")).toContain("Sin app conectada")
    expect(labelOf("Pedro Soto")).toContain("App conectada · todavía no sincroniza")
    // Sin el dato (quien arma la lista a mano) no se inventa nada.
    expect(labelOf("Sin dato")).not.toMatch(/app/i)
  })

  it("sin app conectada va en señal; con ella, tenue", () => {
    render(<MechanicPicker mechanics={withApp} worksites={[]} value="" onChange={() => {}} />)
    expect(screen.getByText("Sin app conectada").className).toContain("--color-signal-ink")
    expect(screen.getByText(/última conexión hace 3 días/).className).toContain("--color-text-muted")
  })
})

describe("MechanicPicker: mecánicos primero, otras personas bajo un separador", () => {
  it("muestra el grupo «Otras personas que pueden ejecutar órdenes» con jefatura y compras, después de los mecánicos", () => {
    render(<MechanicPicker mechanics={mechanics} worksites={[{ id: "ws-1", name: "Biodiversa" }]} value="" onChange={() => {}} />)
    const others = screen.getByRole("group", { name: OTHER_EXECUTORS_TITLE })
    expect(within(others).getByText("Jefatura Taller")).toBeTruthy()
    expect(within(others).getByText("Comprador Central")).toBeTruthy()
    expect(within(others).queryByText("Javier Roa")).toBeNull()

    // El orden en el DOM: los mecánicos (Javier, la de su faena, antes) y luego el grupo de otras personas.
    const names = screen.getAllByRole("radio").map((radio) => radio.closest("label")?.textContent ?? "")
    const index = (name: string) => names.findIndex((text) => text.includes(name))
    expect(index("Javier Roa")).toBeLessThan(index("Marta Lillo"))
    expect(index("Marta Lillo")).toBeLessThan(index("Jefatura Taller"))
    expect(index("Jefatura Taller")).toBeLessThan(index("Comprador Central"))
  })

  it("sin otras personas no dibuja el grupo", () => {
    render(<MechanicPicker mechanics={[mechanics[1]!]} worksites={[]} value="" onChange={() => {}} />)
    expect(screen.queryByText(OTHER_EXECUTORS_TITLE)).toBeNull()
    expect(screen.getAllByRole("radio")).toHaveLength(1)
  })
})
