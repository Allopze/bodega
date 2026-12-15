// @vitest-environment jsdom
/**
 * M23: «Pedir entrega a bodega» para quien aprueba o compra. Es una acción secundaria: avisa a bodega, lo confirma y no toca la
 * aprobación ni la compra (D38).
 */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  ask: vi.fn(),
  toast: { success: vi.fn(), error: vi.fn() },
}))
vi.mock("@/app/(app)/solicitudes/actions", () => ({ askWarehouseDeliveryAction: (...args: unknown[]) => mocks.ask(...args) }))
vi.mock("@/lib/toast", () => ({ toast: mocks.toast }))

import { AskWarehouseDeliveryButton } from "./ask-warehouse-delivery-button"

afterEach(() => { cleanup(); vi.clearAllMocks() })

const renderButton = () => render(<AskWarehouseDeliveryButton requestId="req-1" requestCode="SOL-0001" itemName="Casco" />)
const button = () => screen.getByRole("button", { name: "Pedir entrega a bodega: Casco de SOL-0001" })

describe("AskWarehouseDeliveryButton", () => {
  it("pide la entrega de esa solicitud, lo confirma y deja dicho que ya se pidió", async () => {
    mocks.ask.mockResolvedValue({ ok: true, message: "Se avisó a quien entrega en la bodega: entregará lo que ya hay para SOL-0001." })
    renderButton()

    fireEvent.click(button())

    await waitFor(() => expect(mocks.toast.success).toHaveBeenCalledWith("Se avisó a quien entrega en la bodega: entregará lo que ya hay para SOL-0001."))
    expect(mocks.ask).toHaveBeenCalledWith({ requestId: "req-1" })
    expect(await screen.findByText("Entrega pedida a bodega")).toBeTruthy()
    expect(screen.queryByRole("button", { name: /Pedir entrega a bodega/ })).toBeNull()
  })

  it("si no se pudo avisar dice por qué y deja el botón para reintentar", async () => {
    mocks.ask.mockResolvedValue({ ok: false, message: "No hay a quién avisar: nadie más con permiso para entregar en la bodega de esta faena." })
    renderButton()

    fireEvent.click(button())

    await waitFor(() => expect(mocks.toast.error).toHaveBeenCalledWith(expect.stringMatching(/No hay a quién avisar/)))
    expect(mocks.toast.success).not.toHaveBeenCalled()
    expect(screen.getByRole("button", { name: "Pedir entrega a bodega: Casco de SOL-0001" })).toBeTruthy()
  })

  it("sin conexión lo avisa como tal y no se rompe la pantalla", async () => {
    mocks.ask.mockRejectedValue(new TypeError("Failed to fetch"))
    renderButton()

    fireEvent.click(button())

    await waitFor(() => expect(mocks.toast.error).toHaveBeenCalled())
    expect(mocks.toast.success).not.toHaveBeenCalled()
  })

  it("es un botón que no envía ningún formulario (vive dentro del de «Nueva OC»)", () => {
    renderButton()
    expect(button().getAttribute("type")).toBe("button")
  })
})
