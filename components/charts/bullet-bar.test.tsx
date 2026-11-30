// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"
import { BulletBar } from "./bullet-bar"

afterEach(cleanup)

describe("BulletBar · tono de alerta", () => {
  it("la alerta se rellena con el naranja del Panel (con su borde), no con el café de la tinta", () => {
    const { container } = render(<BulletBar label="Estanque" value={1} max={4} valueText="1 L" tone="warning" />)
    const fill = container.querySelector("[style]") as HTMLElement
    expect(fill.className).toContain("bg-[var(--mant-orange,var(--color-signal))]")
    expect(fill.className).toContain("border-[var(--mant-orange-edge,var(--color-signal-ink))]")
    expect(fill.className).not.toContain("bg-[var(--color-signal-ink)]")
  })

  it("el texto de la nota en alerta sigue en la tinta de advertencia (AA)", () => {
    render(<BulletBar label="Estanque" value={1} max={4} valueText="1 L" tone="warning" note="Bajo el punto de reposición" />)
    expect(screen.getByText("Bajo el punto de reposición").className).toContain("text-[var(--color-warning-ink)]")
  })
})

describe("BulletBar", () => {
  it("una barra de más del máximo se llena entera sin pasarse", () => {
    render(<BulletBar label="KA-1" value={21_801} max={10_000} valueText="21.801 L" tone="danger" />)
    expect(screen.getByRole("meter").getAttribute("aria-valuenow")).toBe("10000")
  })

  it("conserva la leyenda de marcas", () => {
    render(<BulletBar label="Estanque" value={1} max={2} valueText="1 L" markers={[{ value: 1, label: "Reposición" }]} />)
    expect(screen.getByText("Reposición")).toBeTruthy()
  })
})
