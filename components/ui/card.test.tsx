// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"
import { Card, cardSurface } from "./card"

afterEach(cleanup)

describe("Card", () => {
  it("por omisión es un div con borde y radio 2xl, sin sombra", () => {
    render(<Card data-testid="card" />)
    const card = screen.getByTestId("card")
    expect(card.tagName).toBe("DIV")
    expect(card.className).toContain("rounded-[var(--radius-2xl)]")
    expect(card.className).not.toContain("shadow")
  })

  it("`floating` es la tarjeta flotante de la regla 7: radio 2xl y shadow-xs, sin relleno propio (UIUX-170)", () => {
    render(<Card variant="floating" className="p-4" data-testid="card" />)
    const card = screen.getByTestId("card")
    expect(card.className).toContain("shadow-xs")
    expect(card.className).toContain("rounded-[var(--radius-2xl)]")
    expect(card.className).toContain("p-4")
  })

  it("`as` conserva la región: una tarjeta-sección con nombre sigue siendo un landmark", () => {
    render(
      <Card as="section" aria-labelledby="t">
        <h2 id="t">Pendientes</h2>
      </Card>,
    )
    expect(screen.getByRole("region", { name: "Pendientes" }).tagName).toBe("SECTION")
  })

  it("`cardSurface` da las mismas clases a lo que no puede ser Card (details, form, Link)", () => {
    render(<details data-testid="d" className={cardSurface("floating")} />)
    const details = screen.getByTestId("d")
    expect(details.className).toContain("border-[var(--color-border)]")
    expect(details.className).toContain("bg-[var(--color-surface)]")
    expect(details.className).toContain("shadow-xs")
  })
})
