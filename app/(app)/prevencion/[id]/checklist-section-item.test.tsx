// @vitest-environment jsdom

/**
 * Los dos campos de texto libre de la evaluación SST —"Observación" y "Acción
 * correctiva requerida"— rendían su <label> sin relación programática con su textarea,
 * así que un lector de pantalla anunciaba ambos como campos sin nombre. Lo que se fija
 * acá es la asociación label/control, no el texto de la etiqueta.
 */

import { fireEvent, render, screen, within } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"
import { ItemField } from "./checklist-section-item"
import type { ChecklistItem } from "@/lib/sst/types"

const item: ChecklistItem = { id: "item-7", label: "Uso de arnés", kind: "cumple_nocumple_obs" }

function renderField(estado: "no_cumple" | "cumple") {
  return render(
    <ItemField
      item={item}
      resp={{ estado, observacion: "", accionCorrectiva: "" }}
      readOnly={false}
      onChange={() => {}}
    />,
  )
}

describe("ItemField · nombres accesibles de los campos de texto", () => {
  it("asocia 'Acción correctiva requerida' con su textarea", () => {
    renderField("no_cumple")

    const textarea = screen.getByLabelText("Acción correctiva requerida")
    expect(textarea.tagName).toBe("TEXTAREA")
    expect(textarea).toHaveAttribute("id", "item-7-accion-correctiva")
  })

  it("asocia 'Observación' con su textarea dentro del diálogo de nota", async () => {
    renderField("cumple")
    fireEvent.click(screen.getByRole("button", { name: /Agregar nota/i }))

    const textarea = await screen.findByLabelText("Observación")
    expect(textarea.tagName).toBe("TEXTAREA")
    expect(textarea).toHaveAttribute("id", "item-7-observacion")
  })
})

/**
 * UIUX-117: la evaluación se llena en terreno, de pie. Las respuestas eran
 * botones propios de 32 px con borde hairline; ahora son el mismo
 * `ChoiceCardGroup` de la captura de Inspecciones: radios de 44 px en móvil y
 * borde de control.
 */
describe("ItemField · respuestas de la escala (UIUX-117)", () => {
  it("las opciones son un grupo de radios con blanco táctil de 44 px", () => {
    renderField("cumple")

    const group = screen.getByRole("radiogroup", { name: "Uso de arnés" })
    const radios = within(group).getAllByRole("radio")
    expect(radios.map((radio) => radio.textContent)).toEqual(["Cumple", "No cumple"])
    expect(radios[0]!.className).toContain("min-h-11")
    expect(radios[0]!.getAttribute("aria-checked")).toBe("true")
    // La opción sin elegir lleva el borde de control, no la hairline decorativa.
    expect(radios[1]!.className).toContain("border-[var(--color-border-control)]")
  })

  it("elegir otra opción avisa el cambio y «Quitar respuesta» la deja sin responder", () => {
    const onChange = vi.fn()
    render(
      <ItemField item={item} resp={{ estado: "cumple", observacion: "", accionCorrectiva: "" }} readOnly={false} onChange={onChange} />,
    )
    fireEvent.click(screen.getByRole("radio", { name: "No cumple" }))
    expect(onChange).toHaveBeenCalledWith({ estado: "no_cumple" })
    fireEvent.click(screen.getByRole("button", { name: "Quitar respuesta" }))
    expect(onChange).toHaveBeenCalledWith({ estado: null })
  })
})
