// @vitest-environment jsdom
/**
 * Guarda de UIUX-208: en el teléfono, ‹ fecha › tiene que caber en una fila
 * dentro de las acciones del `PageHeader` (que envuelve con `[&>div]:flex-wrap`).
 * El `DatePicker` trae `w-full`; sin un ancho propio reclamaba la fila entera y
 * empujaba las dos flechas a sus propias líneas.
 */
import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { DayControl } from "./day-control"

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  usePathname: () => "/flota/turnos",
  useSearchParams: () => new URLSearchParams(),
}))

afterEach(cleanup)

describe("DayControl", () => {
  it("el selector de día no reclama el ancho completo de la fila", () => {
    render(<DayControl day="2026-12-03" max="2026-12-04" defaultDay="2026-12-03" />)
    const trigger = screen.getByRole("button", { name: /Elegir el día/ })
    expect(trigger.className).toContain("w-40")
    expect(trigger.className).toContain("flex-none")
    expect(trigger.className).not.toContain("w-full")
  })

  it("el grupo sigue teniendo las dos flechas y el selector", () => {
    render(<DayControl day="2026-12-03" max="2026-12-04" defaultDay="2026-12-03" />)
    const group = screen.getByRole("group", { name: "Día" })
    expect(group.children).toHaveLength(3)
  })
})
