// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"
import { NotePeopleLine } from "./note-people-line"

afterEach(cleanup)

const line = () => screen.getByText(/^Pide:/)

describe("NotePeopleLine", () => {
  it("dice sólo quién pide: la última acción vive en «Estado» y en el «Historial» (SIM-NP-2)", () => {
    render(<NotePeopleLine requestedByName="Javier Roa" />)
    expect(line().textContent).toBe("Pide: Javier Roa")
    expect(screen.queryByText(/Última acción/)).toBeNull()
  })

  it("importada, sin usuario: dice el solicitante que trajo el archivo", () => {
    render(<NotePeopleLine requestedByName="Luis Campos (CHOME-123)" />)
    expect(line().textContent).toBe("Pide: Luis Campos (CHOME-123)")
  })

  it("sin nombre, un guion", () => {
    render(<NotePeopleLine requestedByName="  " />)
    expect(line().textContent).toBe("Pide: —")
  })
})
