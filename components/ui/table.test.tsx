// @vitest-environment jsdom
import * as React from "react"
import { act, cleanup, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"
import { Table, TableBody, TableRoot } from "./table"

afterEach(cleanup)

/**
 * UIUX-144: la región de una tabla llevaba `tabIndex={0}` fijo, así que toda
 * tabla era una parada de Tab —con su anillo alrededor de las 1.600 px de alto—
 * y un landmark «Tabla con desplazamiento horizontal» aunque no hubiera nada
 * que desplazar, repetido en cada tabla de la pantalla. Ahora la parada aparece
 * sólo cuando `scrollWidth` supera `clientWidth`, que es cuando WCAG 2.1.1 la
 * exige.
 */
function simularDesborde(elemento: HTMLElement, scrollWidth: number, clientWidth: number) {
  Object.defineProperty(elemento, "scrollWidth", { configurable: true, value: scrollWidth })
  Object.defineProperty(elemento, "clientWidth", { configurable: true, value: clientWidth })
  act(() => { window.dispatchEvent(new Event("resize")) })
}

const contenedor = () => document.querySelector<HTMLElement>("[data-table-scroll]")!

describe("TableRoot — región desplazable", () => {
  it("sin desborde no es parada de Tab ni anuncia el nombre por defecto", () => {
    render(<TableRoot><Table><TableBody /></Table></TableRoot>)
    const region = contenedor()

    expect(region).not.toHaveAttribute("tabindex")
    expect(region).not.toHaveAttribute("data-scrollable")
    expect(region).not.toHaveAttribute("aria-label")
  })

  it("con desborde es parada de Tab y toma el nombre por defecto", () => {
    render(<TableRoot><Table><TableBody /></Table></TableRoot>)
    const region = contenedor()

    simularDesborde(region, 1400, 900)

    expect(region).toHaveAttribute("tabindex", "0")
    expect(region).toHaveAttribute("data-scrollable")
    expect(region).toHaveAttribute("aria-label", "Tabla con desplazamiento horizontal")
  })

  it("si la tabla se angosta hasta no desbordar, la parada desaparece", () => {
    render(<TableRoot><Table><TableBody /></Table></TableRoot>)
    const region = contenedor()

    simularDesborde(region, 1400, 900)
    expect(region).toHaveAttribute("tabindex", "0")

    simularDesborde(region, 900, 900)
    expect(region).not.toHaveAttribute("tabindex")
  })

  it("el `aria-label` explícito del consumidor manda con o sin desborde", () => {
    render(<TableRoot aria-label="Trabajos de mantención"><Table><TableBody /></Table></TableRoot>)

    expect(screen.getByRole("region", { name: "Trabajos de mantención" })).toBeTruthy()
    simularDesborde(contenedor(), 1400, 900)
    expect(screen.getByRole("region", { name: "Trabajos de mantención" })).toHaveAttribute("tabindex", "0")
  })

  it("`ref` sigue apuntando a la región y no al envoltorio de la pista", () => {
    const ref = React.createRef<HTMLDivElement>()
    render(<TableRoot ref={ref} scrollHint aria-label="Primera"><Table><TableBody /></Table></TableRoot>)

    expect(ref.current).toBe(screen.getByRole("region", { name: "Primera" }))
    expect(ref.current).toHaveClass("overflow-x-auto")
  })
})
