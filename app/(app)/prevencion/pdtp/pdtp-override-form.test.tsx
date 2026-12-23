// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { PdtpOverrideForm } from "./pdtp-override-form"

vi.mock("./actions", () => ({ setPdtpActivityOverrideFormAction: vi.fn() }))

afterEach(cleanup)

describe("PdtpOverrideForm", () => {
  it("el botón con ayuda flotante abre el diálogo, sin jerga", () => {
    render(<PdtpOverrideForm programId="p1" activityId="a1" activityN={7} activityName="Charla" worksiteId="ws-1" year={2026} defaultMonth={3} defaultWeek={2} currentOverride={2} globalQuantity={1} hoja="pdtp_general" />)
    fireEvent.click(screen.getByRole("button", { name: "Fijar meta por faena de la actividad N°7" }))

    const dialog = screen.getByRole("dialog")
    expect(dialog).toHaveTextContent("Meta general del programa: 1")
    expect(dialog).toHaveTextContent("Con 0 la faena vuelve a la meta general.")
    expect(screen.getByRole("button", { name: "Quitar la meta propia" })).toBeInTheDocument()
    expect(dialog.textContent).not.toMatch(/override|catálogo/i)
  })
})
