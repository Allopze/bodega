// @vitest-environment jsdom
/**
 * «Medidor reemplazado» sobrevive a un rechazo al registrar una factura
 * (revisión UI/UX 2026-12-08): `keep` conservaba el motivo pero no la casilla.
 */
import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"

const createFuelLoad = vi.hoisted(() => vi.fn())
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), back: vi.fn() }) }))
vi.mock("@/lib/toast", () => ({ toast: { success: vi.fn(), error: vi.fn() } }))
vi.mock("../../actions", () => ({ createFuelLoadAction: (...args: unknown[]) => createFuelLoad(...args) }))

const { NewFuelLoadForm } = await import("./new-fuel-load-form")

describe("registrar una factura", () => {
  it("la casilla «medidor reemplazado» y su motivo siguen ahí tras un rechazo", async () => {
    createFuelLoad.mockResolvedValue({ ok: false, message: "Revisa los datos", fieldErrors: { odometerReading: ["La lectura es menor que la anterior"] } })
    render(<NewFuelLoadForm
      data={{ vehicles: [{ value: "v1", label: "AB-12" }], suppliers: [{ id: "s1", name: "Copec" }], worksites: [{ id: "w1", name: "Faena" }] }}
      rates={{ iecFixedRate: null, iecVariableRate: null }}
    />)
    fireEvent.click(screen.getByLabelText("El medidor fue reemplazado o reiniciado"))
    fireEvent.change(screen.getByLabelText("Motivo del reemplazo"), { target: { value: "Se cambió el tablero del equipo" } })

    fireEvent.submit(screen.getByRole("button", { name: "Registrar factura" }).closest("form")!)

    await waitFor(() => expect(screen.getByText("La lectura es menor que la anterior")).toBeInTheDocument())
    expect(screen.getByLabelText("El medidor fue reemplazado o reiniciado")).toBeChecked()
    expect(screen.getByLabelText("Motivo del reemplazo")).toHaveValue("Se cambió el tablero del equipo")
  })
})
