// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"
import { WorksiteCommuneField, WorksiteRegionField } from "./worksite-location-fields"

/**
 * Región y comuna de la faena (revisión de Administración 2026-12-19): la región se elige de las 16 de Chile y la
 * comuna se sugiere pero admite texto libre. Lo que viaja en el formulario es el nombre, no un centinela.
 */

const COMMUNES = ["Cabrero", "Concepción", "Los Ángeles"]

function renderFields(props: { region?: string | null; commune?: string | null } = {}) {
  const view = render(
    <form>
      <WorksiteRegionField stored={props.region ?? null} />
      <WorksiteCommuneField stored={props.commune ?? null} communes={COMMUNES} />
    </form>,
  )
  const sent = () => {
    const data = new FormData(view.container.querySelector("form")!)
    return { region: data.get("region"), commune: data.get("commune") }
  }
  return { ...view, sent }
}

const regionTrigger = () => screen.getByRole("combobox", { name: "Región" })
const communeInput = () => screen.getByRole("combobox", { name: "Comuna" }) as HTMLInputElement

afterEach(cleanup)

describe("Región", () => {
  it("sin valor muestra «Sin región» y no envía nada", () => {
    const { sent } = renderFields()
    expect(regionTrigger()).toHaveTextContent("Sin región")
    expect(sent().region).toBe("")
  })

  it("ofrece las 16 regiones de norte a sur, más «Sin región»", () => {
    renderFields()
    fireEvent.click(regionTrigger())
    const names = screen.getAllByRole("option").map((option) => option.textContent)
    expect(names[0]).toBe("Sin región")
    expect(names.slice(1)).toHaveLength(16)
    expect(names[1]).toBe("Arica y Parinacota")
    expect(names).toContain("Ñuble")
    expect(names.at(-1)).toBe("Magallanes")
  })

  it("elegir una región envía su nombre; «Sin región» la limpia", () => {
    const { sent } = renderFields()
    fireEvent.click(regionTrigger())
    fireEvent.click(screen.getByRole("option", { name: "Biobío" }))
    expect(sent().region).toBe("Biobío")

    fireEvent.click(regionTrigger())
    fireEvent.click(screen.getByRole("option", { name: "Sin región" }))
    expect(sent().region).toBe("")
  })

  it("una región guardada de la lista queda seleccionada, sin opción extra", () => {
    const { sent } = renderFields({ region: "Ñuble" })
    expect(regionTrigger()).toHaveTextContent("Ñuble")
    expect(sent().region).toBe("Ñuble")
    fireEvent.click(regionTrigger())
    expect(screen.queryByRole("option", { name: /valor actual/ })).toBeNull()
  })

  it("una región guardada que no calza con la lista sigue viéndose, seleccionada, como «(valor actual)»", () => {
    const { sent } = renderFields({ region: "VIII Región" })
    expect(regionTrigger()).toHaveTextContent("VIII Región (valor actual)")
    // Guardar sin tocarla conserva el dato.
    expect(sent().region).toBe("VIII Región")
    fireEvent.click(regionTrigger())
    expect(screen.getAllByRole("option")).toHaveLength(18)
    expect(screen.getByRole("option", { name: "VIII Región (valor actual)" })).toBeInTheDocument()
  })
})

describe("Comuna", () => {
  it("sugiere las comunas al escribir, sin tildes ni mayúsculas, y elegir una la envía", () => {
    const { sent } = renderFields()
    fireEvent.focus(communeInput())
    fireEvent.change(communeInput(), { target: { value: "los angeles" } })
    expect(screen.getAllByRole("option").map((option) => option.textContent)).toContain("Los Ángeles")
    fireEvent.mouseDown(screen.getByRole("option", { name: "Los Ángeles" }))
    expect(sent().commune).toBe("Los Ángeles")
  })

  it("admite una comuna que no está en la lista y la envía recortada", () => {
    const { sent } = renderFields()
    fireEvent.focus(communeInput())
    fireEvent.change(communeInput(), { target: { value: "  Villa Mercedes  " } })
    expect(screen.getByRole("option", { name: "Usar «Villa Mercedes»" })).toBeInTheDocument()
    fireEvent.blur(communeInput())
    expect(sent().commune).toBe("Villa Mercedes")
  })

  it("una comuna guardada se muestra y se conserva, esté o no en la lista", () => {
    const { sent } = renderFields({ commune: "Cabrero" })
    expect(communeInput().value).toBe("Cabrero")
    expect(sent().commune).toBe("Cabrero")
  })

  it("borrar el texto la deja vacía", () => {
    const { sent } = renderFields({ commune: "Cabrero" })
    fireEvent.focus(communeInput())
    fireEvent.change(communeInput(), { target: { value: "" } })
    fireEvent.blur(communeInput())
    expect(sent().commune).toBe("")
  })
})
