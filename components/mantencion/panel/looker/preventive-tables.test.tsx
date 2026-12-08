// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import type { ComplianceByPlate } from "@/lib/services/mantencion/looker/types"

const nav = vi.hoisted(() => ({ replace: vi.fn(), push: vi.fn() }))
vi.mock("next/navigation", () => ({
  usePathname: () => "/mantencion/panel",
  useRouter: () => ({ replace: nav.replace, push: nav.push, back: vi.fn() }),
  useSearchParams: () => new URLSearchParams("pestana=preventivo"),
}))

import { ComplianceByEquipmentTable } from "./preventive-tables"

const row: ComplianceByPlate = {
  vehicleId: "v-1", code: "KA-01", plate: "ABCD-12", worksiteId: "w-1", worksiteName: "Faena A", percent: 80, checks: 2,
  levels: ["250 H"], notDone: 1, lastDate: "2026-11-30", lastMechanic: "Mecánico", withoutPhotos: 0,
}

afterEach(() => { cleanup(); nav.replace.mockReset(); nav.push.mockReset() })

/** La tarjeta móvil: la caja de la tarjeta que contiene el código, fuera de la tabla de escritorio. */
function mobileCard(container: HTMLElement): HTMLElement {
  const code = Array.from(container.querySelectorAll<HTMLElement>("a[href], span")).find((el) => el.textContent === "KA-01" && !el.closest("table"))
  const card = code?.closest<HTMLElement>("div.p-3")
  if (!card) throw new Error("sin tarjeta móvil")
  return card
}

describe("Cumplimiento por equipo: tarjeta móvil (M13)", () => {
  it("no es un role=link falso ni anida controles: el enlace real y el embudo son hermanos", () => {
    const { container } = render(<ComplianceByEquipmentTable rows={[row]} selectedId={null} openId={null} />)
    const card = mobileCard(container)
    expect(container.querySelector('[role="link"]:not(a)')).toBeNull()
    expect(card.getAttribute("tabindex")).toBeNull()
    // Ningún control interactivo dentro de otro.
    expect(container.querySelector("a a, a button, button a, button button")).toBeNull()
    const link = card.querySelector("a[href]")!
    expect(link.getAttribute("aria-label")).toBe("Ver las pautas de KA-01")
    // El enlace cubre la tarjeta (stretched link) y el embudo queda encima.
    expect(link.parentElement?.closest("[class*='after:inset-0']")).not.toBeNull()
    const funnel = card.querySelector("button[aria-label='Filtrar el panel por KA-01']")!
    expect(funnel.className).toContain("z-10")
  })

  it("Enter en el embudo no abre la ficha", () => {
    const { container } = render(<ComplianceByEquipmentTable rows={[row]} selectedId={null} openId={null} />)
    const funnel = mobileCard(container).querySelector<HTMLButtonElement>("button[aria-label='Filtrar el panel por KA-01']")!
    fireEvent.keyDown(funnel, { key: "Enter" })
    fireEvent.keyDown(funnel, { key: " " })
    expect(nav.push).not.toHaveBeenCalled()
  })

  it("el clic en el enlace abre la ficha sin subir el scroll; el embudo sólo filtra", () => {
    const { container } = render(<ComplianceByEquipmentTable rows={[row]} selectedId={null} openId={null} />)
    const card = mobileCard(container)
    fireEvent.click(card.querySelector("a[href]")!)
    expect(nav.push).toHaveBeenCalledTimes(1)
    expect(nav.push).toHaveBeenCalledWith(expect.stringContaining("ficha=v-1"), { scroll: false })
    nav.push.mockReset()
    fireEvent.click(card.querySelector("button[aria-label='Filtrar el panel por KA-01']")!)
    expect(nav.push).not.toHaveBeenCalled()
    expect(nav.replace).toHaveBeenCalledTimes(1)
    expect(nav.replace).toHaveBeenCalledWith(expect.stringContaining("x_equipo=v-1"), expect.anything())
  })

  it("sin vehículo no hay enlace ni foco en la tarjeta", () => {
    render(<ComplianceByEquipmentTable rows={[{ ...row, vehicleId: null }]} selectedId={null} openId={null} />)
    expect(screen.queryAllByRole("link")).toHaveLength(0)
  })
})
