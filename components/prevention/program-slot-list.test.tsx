// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { ProgramSlotList, type ProgramSlotRow } from "./program-slot-list"

afterEach(cleanup)

const row: ProgramSlotRow = {
  id: "slot-1",
  version: 1,
  slotKey: "2026-03-2",
  scheduledMonth: 3,
  scheduledWeek: 2,
  status: "pending",
  observation: null,
  notApplicableReason: null,
  fulfilledLabel: null,
}

describe("ProgramSlotList · «No aplica»", () => {
  it("un motivo corto se rechaza como error (alert en -ink), no como un aviso gris", () => {
    // M16 (revisión 2026-12-08): `setMessage(texto)` sin tono dejaba el rechazo
    // de validación en gris y como `role="status"`, que era justo UIUX-26.
    const onRecord = vi.fn()
    render(<ProgramSlotList rows={[row]} year={2026} canRecord emptyHint="" onRecord={onRecord} />)
    fireEvent.click(screen.getByRole("button", { name: /no aplica/i }))
    fireEvent.change(screen.getByLabelText(/motivo/i), { target: { value: "corto" } })
    fireEvent.click(screen.getByRole("button", { name: /^confirmar$/i }))

    const alert = screen.getByRole("alert")
    expect(alert.textContent).toMatch(/explica por qué no aplica/i)
    expect(alert.className).toContain("text-[var(--color-danger-ink)]")
    expect(screen.queryByRole("status")).toBeNull()
    expect(onRecord).not.toHaveBeenCalled()
  })
})
