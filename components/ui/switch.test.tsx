// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"
import { Switch } from "./switch"

afterEach(cleanup)

/** Cuántos elementos desde el control hasta su etiqueta llevan una clase de opacidad. */
function dimmedLayers(control: HTMLElement) {
  const label = control.closest("label")!
  return [label, ...Array.from(label.querySelectorAll("*"))]
    .filter((element) => /(^|\s)opacity-\d+/.test(element.getAttribute("class") ?? ""))
}

describe("Switch deshabilitado", () => {
  /*
   * Revisión UI/UX 2026-12-08 (Baja): la etiqueta y la pista llevaban
   * `opacity-50` cada una; anidadas se multiplican y el interruptor quedaba al
   * 25 %, casi invisible sobre la superficie.
   */
  it("se atenúa una sola vez, no 50 % sobre 50 %", () => {
    render(<Switch checked disabled label="Notificar por correo" />)

    const control = screen.getByRole("switch", { name: "Notificar por correo" })
    expect(control).toBeDisabled()
    const layers = dimmedLayers(control)
    expect(layers).toHaveLength(1)
    expect(layers[0]!.tagName).toBe("LABEL")
  })

  it("habilitado no se atenúa", () => {
    render(<Switch checked={false} label="Notificar por correo" />)

    expect(dimmedLayers(screen.getByRole("switch", { name: "Notificar por correo" }))).toHaveLength(0)
  })
})
