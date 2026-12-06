// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"
import { Button } from "@/components/ui/button"

afterEach(cleanup)

describe("Button · tallas táctiles", () => {
  it("`icon-mobile` conserva 44 px también en escritorio, sin pisarlo con `sm:`", () => {
    render(<Button size="icon-mobile" aria-label="Acciones" />)

    const button = screen.getByRole("button", { name: "Acciones" })
    expect(button.className).toContain("h-11")
    expect(button.className).toContain("w-11")
    // El defecto era exactamente esto: en `sm:` volvía a 34 px.
    expect(button.className).not.toContain("sm:h-[34px]")
    expect(button.className).not.toContain("sm:w-[34px]")
  })

  it("`icon-mobile-sm` conserva 44 px también en escritorio", () => {
    render(<Button size="icon-mobile-sm" aria-label="Cerrar" />)

    const button = screen.getByRole("button", { name: "Cerrar" })
    expect(button.className).toContain("h-11")
    expect(button.className).toContain("w-11")
    expect(button.className).not.toContain("sm:h-[30px]")
    expect(button.className).not.toContain("sm:w-[30px]")
  })

  it("`icon` sí se achica en escritorio: no es la talla táctil", () => {
    render(<Button size="icon" aria-label="Cerrar" />)

    expect(screen.getByRole("button", { name: "Cerrar" }).className).toContain("sm:h-[34px]")
  })
})
