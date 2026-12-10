// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }))
vi.mock("./actions", () => ({
  recordSdsDeliveryAction: vi.fn(),
  retireSludgeGeneratorAction: vi.fn(),
  retireSubstanceAction: vi.fn(),
  saveSludgeGeneratorAction: vi.fn(),
  saveSubstanceAction: vi.fn(),
  saveWasteRecordAction: vi.fn(),
}))

import { SidrepVerifyNote } from "./sidrep-verify-note"
import { WasteRecordDialog } from "./substances-dialogs"

afterEach(cleanup)

describe("RIE-17: la referencia SIDREP se rotula «Verificar»", () => {
  it("la vista de residuos lleva el rótulo y dice por qué", () => {
    render(<SidrepVerifyNote />)
    expect(screen.getByText("Verificar")).toBeInTheDocument()
    expect(screen.getByText(/La referencia a SIDREP no tiene una cita normativa verificada/)).toBeInTheDocument()
  })

  it("el campo «N° de declaración SIDREP» del registro de residuos también lo lleva", () => {
    render(<WasteRecordDialog worksites={[{ value: "ws-1", label: "Faena 1" }]} hazardClasses={[{ value: "toxicidad", label: "Toxicidad" }]} units={[{ value: "kg", label: "kg" }]} />)
    fireEvent.click(screen.getByRole("button", { name: "Registrar residuo" }))
    const dialog = screen.getByRole("dialog")
    const field = within(dialog).getByLabelText(/N° de declaración SIDREP/)
    expect(field).toHaveAccessibleDescription(/^Verificar: La referencia a SIDREP/)
  })
})
