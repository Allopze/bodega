// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { ChoiceChips } from "./choice-chips"

const DESCRIPTION = "Transporte de carga simple, de más de 3.500 kilos de peso bruto vehicular, con acoplado"

afterEach(cleanup)

describe("ChoiceChips", () => {
  it("muestra la descripción completa, sin recortarla a dos líneas", () => {
    render(
      <ChoiceChips
        aria-label="Clases"
        options={[{ value: "A4", label: "A4", description: DESCRIPTION }]}
        value={[]}
        onChange={vi.fn()}
      />,
    )
    const description = screen.getByText(DESCRIPTION)
    expect(description.className).not.toMatch(/line-clamp/)
    expect(description.className).toContain("break-words")
  })

  it("alterna la opción y conserva el orden de las opciones", () => {
    const onChange = vi.fn()
    render(
      <ChoiceChips
        aria-label="Clases"
        options={[{ value: "A2", label: "A2" }, { value: "A4", label: "A4" }]}
        value={["A4"]}
        onChange={onChange}
      />,
    )
    fireEvent.click(screen.getByRole("button", { name: "A2" }))
    expect(onChange).toHaveBeenCalledWith(["A2", "A4"])
  })
})
