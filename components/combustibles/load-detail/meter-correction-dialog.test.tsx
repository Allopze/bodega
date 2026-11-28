// @vitest-environment jsdom
import React from "react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"

const updateTaeMeterReadingAction = vi.fn()

vi.mock("@/app/(app)/combustibles/tae/actions", () => ({
  updateTaeMeterReadingAction: (...args: unknown[]) => updateTaeMeterReadingAction(...args),
}))
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }) }))
vi.mock("@/lib/toast", () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() } }))

import { MeterCorrectionDialog } from "./meter-correction-dialog"

function open(currentMeterType: string) {
  render(
    <MeterCorrectionDialog
      submissionId="sub-1"
      currentMeterType={currentMeterType}
      currentMeterReading={1200}
      suggestedMeterReading={null}
      currentStatus="submitted"
    />,
  )
  fireEvent.click(screen.getByRole("button", { name: "Corregir lectura" }))
}

describe("MeterCorrectionDialog", () => {
  beforeEach(() => updateTaeMeterReadingAction.mockResolvedValue({ ok: true, message: "ok" }))
  afterEach(() => {
    cleanup()
    vi.clearAllMocks()
  })

  it("muestra el tipo de lectura del equipo sin dejar elegirlo", () => {
    open("hour_meter")

    const field = screen.getByLabelText("Tipo de lectura") as HTMLInputElement
    expect(field.value).toBe("Horómetro")
    expect(field).toBeDisabled()
    expect(screen.queryByRole("combobox")).not.toBeInTheDocument()
  })

  it("envía el tipo del equipo en la corrección", async () => {
    open("hour_meter")

    fireEvent.change(screen.getByLabelText("Lectura"), { target: { value: "1250" } })
    fireEvent.change(screen.getByLabelText("Motivo"), { target: { value: "el OCR leyó mal" } })
    fireEvent.click(screen.getByRole("button", { name: "Guardar corrección" }))

    await waitFor(() => expect(updateTaeMeterReadingAction).toHaveBeenCalled())
    expect(updateTaeMeterReadingAction).toHaveBeenCalledWith(expect.objectContaining({ id: "sub-1", meterReading: 1250, meterType: "hour_meter" }))
  })
})
