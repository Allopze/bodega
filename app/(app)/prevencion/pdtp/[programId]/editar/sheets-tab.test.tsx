// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import type { pdtpSheets } from "@/db/schema"
import { SheetsTab } from "./tabs/sheets-tab"

const { mockCreate } = vi.hoisted(() => ({ mockCreate: vi.fn() }))
vi.mock("../../actions", () => ({ createPdtpSheetAction: mockCreate, deletePdtpSheetAction: vi.fn() }))

afterEach(() => cleanup())

const SHEETS = [
  { id: "p-turno_noche", programId: "p", code: "turno_noche", label: "Turno noche" },
  { id: "pdtp_general", programId: null, code: "pdtp_general", label: "General" },
] as unknown as Array<typeof pdtpSheets.$inferSelect>

describe("SheetsTab", () => {
  it("no muestra códigos internos", () => {
    render(<SheetsTab programId="p" sheets={SHEETS} userId="u" />)
    expect(screen.queryByText(/pdtp_general|turno_noche|custom|plantilla/i)).not.toBeInTheDocument()
  })

  it("pide sólo el nombre y genera un código libre que el servidor acepta", async () => {
    mockCreate.mockResolvedValue({ ok: true })
    render(<SheetsTab programId="p" sheets={SHEETS} userId="u" />)
    expect(screen.queryByLabelText(/Código|Área/)).not.toBeInTheDocument()
    fireEvent.change(screen.getByLabelText(/Nombre de la hoja/), { target: { value: "Turno Noche" } })
    fireEvent.click(screen.getByRole("button", { name: "Crear hoja" }))
    await waitFor(() => expect(mockCreate).toHaveBeenCalled())
    const formData = mockCreate.mock.calls[0]![1] as FormData
    expect(formData.get("code")).toBe("turno_noche_2")
    expect(formData.get("area")).toBe("prevencion")
  })
})
