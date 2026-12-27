// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { DatePicker } from "./date-picker"

describe("DatePicker", () => {
  it("anuncia las flechas de navegación del calendario en español", () => {
    render(<DatePicker id="fecha" defaultValue="2026-10-15" />)
    fireEvent.click(screen.getByRole("button"))
    expect(screen.getByRole("button", { name: /mes anterior/i })).toBeTruthy()
    expect(screen.getByRole("button", { name: /mes siguiente/i })).toBeTruthy()
    expect(screen.queryByRole("button", { name: /previous month|next month/i })).toBeNull()
  })
})

describe("DatePicker con teclado", () => {
  afterEach(cleanup)

  it("abre en el día elegido, ArrowRight mueve el foco y Esc lo devuelve al botón", async () => {
    render(<DatePicker id="fecha" defaultValue="2026-10-15" />)
    const trigger = screen.getByRole("button")
    trigger.focus()

    // En un botón, Enter dispara el click del navegador: aquí se simula con el click.
    fireEvent.click(trigger)
    // El día elegido se anuncia con «, seleccionado» al final.
    const selected = await screen.findByRole("button", { name: /^jueves, 15 de octubre de 2026/ })
    await waitFor(() => expect(document.activeElement).toBe(selected))

    fireEvent.keyDown(selected, { key: "ArrowRight" })
    const next = screen.getByRole("button", { name: "viernes, 16 de octubre de 2026" })
    expect(document.activeElement).toBe(next)

    fireEvent.keyDown(next, { key: "Escape" })
    await waitFor(() => expect(screen.queryByRole("grid")).toBeNull())
    expect(document.activeElement).toBe(trigger)
  })

  it("pulsar el día ya elegido cierra el calendario sin cambiar la fecha ni avisar un cambio", async () => {
    const onChange = vi.fn()
    render(<DatePicker id="fecha" value="2026-10-15" onChange={onChange} />)
    const trigger = screen.getByRole("button")
    fireEvent.click(trigger)
    // Antes, react-day-picker lo «deseleccionaba» (`undefined`), el selector lo ignoraba y el calendario quedaba abierto.
    fireEvent.click(await screen.findByRole("button", { name: /^jueves, 15 de octubre de 2026/ }))
    await waitFor(() => expect(screen.queryByRole("grid")).toBeNull())
    expect(onChange).not.toHaveBeenCalled()
    expect(trigger.textContent).toContain("15-10-2026")

    // Elegir otro día sigue funcionando igual: cambia y cierra.
    fireEvent.click(trigger)
    fireEvent.click(await screen.findByRole("button", { name: "viernes, 16 de octubre de 2026" }))
    await waitFor(() => expect(screen.queryByRole("grid")).toBeNull())
    expect(onChange).toHaveBeenCalledWith("2026-10-16")
  })

  it("el calendario no ofrece los días del mes vecino: sólo los del mes mostrado", () => {
    render(<DatePicker id="fecha" defaultValue="2026-10-15" />)
    fireEvent.click(screen.getByRole("button"))

    // Octubre 2026 cierra en domingo 1 de noviembre y abre en lunes 28 de septiembre.
    expect(screen.queryByRole("button", { name: "domingo, 1 de noviembre de 2026" })).toBeNull()
    expect(screen.queryByRole("button", { name: "lunes, 28 de septiembre de 2026" })).toBeNull()
    expect(document.querySelectorAll('[role="gridcell"] button')).toHaveLength(31)
  })
})

describe("DatePicker con lista de mes y año", () => {
  afterEach(cleanup)

  it("llega a un año lejano sin retroceder mes a mes", async () => {
    const onChange = vi.fn()
    render(<DatePicker id="nacimiento" value="" onChange={onChange} monthYearSelect />)
    fireEvent.click(screen.getByRole("button"))
    fireEvent.change(screen.getByRole("combobox", { name: /año/i }), { target: { value: "1984" } })
    fireEvent.change(screen.getByRole("combobox", { name: /mes/i }), { target: { value: "2" } })
    fireEvent.click(await screen.findByRole("button", { name: "miércoles, 7 de marzo de 1984" }))
    expect(onChange).toHaveBeenCalledWith("1984-03-07")
  })

  it("sin pedirlo no aparece", () => {
    render(<DatePicker id="fecha" defaultValue="2026-10-15" />)
    fireEvent.click(screen.getByRole("button"))
    expect(screen.queryByRole("combobox")).toBeNull()
  })
})
