// @vitest-environment jsdom
/**
 * M12 (revisión UI/UX 2026-12-08): la baja por desecho no es idempotente —cada
 * envío registra un egreso con folio propio y descuenta stock—. Si la red cae
 * con el envío en vuelo, el panel no puede invitar a reintentar a secas: la baja
 * pudo quedar registrada. Es el mismo aviso que ya dan Recepción y Entrega.
 */
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({ discardStockAction: vi.fn() }))

vi.mock("./actions", () => ({ discardStockAction: mocks.discardStockAction }))
vi.mock("@/lib/toast", () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

import { DiscardPanel } from "./discard-panel"

afterEach(() => {
  cleanup()
  mocks.discardStockAction.mockReset()
})

const PRODUCTS = [{
  productId: "p-guante", productName: "Guante de nitrilo", productSku: "EPP-010",
  unitOfMeasure: "par", quantity: 12, hasMovements: true,
}]

const MAY_HAVE_REGISTERED = /la baja pudo haberse registrado: revísala en el kardex antes de reenviarla/i

async function submitWith(result: () => Promise<unknown>) {
  mocks.discardStockAction.mockImplementation(result)
  const { container } = render(<DiscardPanel worksiteId="ws-1" products={PRODUCTS} initialProductId="p-guante" />)
  await act(async () => { fireEvent.submit(container.querySelector("form")!) })
  return screen.findByRole("alert")
}

describe("DiscardPanel — envío que pudo haber llegado", () => {
  it("una caída de red avisa que revise el kardex antes de reenviar", async () => {
    const alert = await submitWith(async () => { throw new TypeError("Failed to fetch") })
    expect(alert).toHaveTextContent(MAY_HAVE_REGISTERED)
    expect(mocks.discardStockAction).toHaveBeenCalledTimes(1)
  })

  it("un rechazo del servidor no es una caída de red: no avisa duplicado", async () => {
    const alert = await submitWith(async () => ({ ok: false, message: "Stock insuficiente para la baja" }))
    expect(alert).toHaveTextContent("Stock insuficiente para la baja")
    expect(alert).not.toHaveTextContent(MAY_HAVE_REGISTERED)
  })
})
