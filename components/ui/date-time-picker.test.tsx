// @vitest-environment jsdom
import * as React from "react"
import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { Field } from "./field"
import { DateTimePicker } from "./date-time-picker"

afterEach(cleanup)

describe("DateTimePicker: nombres accesibles", () => {
  it("el grupo toma el nombre de Field; la fecha y la hora, los de dateLabel y timeLabel", () => {
    render(
      <Field label="Fecha y hora de ingreso" htmlFor="ot-entry-at-date" required>
        <DateTimePicker id="ot-entry-at" dateLabel="Fecha de ingreso" timeLabel="Hora de ingreso" value="2026-10-15T14:30" onChange={vi.fn()} />
      </Field>,
    )

    expect(screen.getByRole("group", { name: "Fecha y hora de ingreso" })).toBeTruthy()
    expect(screen.getByRole("button", { name: /^Fecha de ingreso: / })).toBeTruthy()
    expect((screen.getByLabelText("Hora de ingreso") as HTMLInputElement).value).toBe("14:30")
  })

  it("la etiqueta de Field queda asociada al control de fecha", () => {
    const { container } = render(
      <Field label="Fecha y hora de ingreso" htmlFor="ot-entry-at-date" required>
        <DateTimePicker id="ot-entry-at" dateLabel="Fecha de ingreso" timeLabel="Hora de ingreso" onChange={vi.fn()} />
      </Field>,
    )

    const label = container.querySelector("label") as HTMLLabelElement
    expect(label.control).toBe(document.getElementById("ot-entry-at-date"))
  })

  it("sin dateLabel ni timeLabel conserva «Fecha» y «Hora»", () => {
    render(<DateTimePicker id="x" onChange={vi.fn()} />)

    expect(screen.getByRole("button", { name: "Fecha" })).toBeTruthy()
    expect(screen.getByLabelText("Hora")).toBeTruthy()
  })

  it("el error de Field llega a la fecha y a la hora por aria-describedby", () => {
    render(
      <Field label="Fecha y hora de ingreso" htmlFor="ot-entry-at-date" error="Indica la fecha de ingreso.">
        <DateTimePicker id="ot-entry-at" dateLabel="Fecha de ingreso" timeLabel="Hora de ingreso" onChange={vi.fn()} />
      </Field>,
    )

    expect(screen.getByRole("button", { name: "Fecha de ingreso" }).getAttribute("aria-describedby")).toBe("ot-entry-at-date-error")
    expect(screen.getByLabelText("Hora de ingreso").getAttribute("aria-describedby")).toBe("ot-entry-at-date-error")
  })
})
