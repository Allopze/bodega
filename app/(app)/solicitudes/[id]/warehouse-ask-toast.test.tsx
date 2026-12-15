// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { cleanup, render } from "@testing-library/react"

const mocks = vi.hoisted(() => ({ success: vi.fn(), warning: vi.fn() }))
vi.mock("@/lib/toast", () => ({ toast: { success: mocks.success, warning: mocks.warning } }))

import { WarehouseAskToast } from "./warehouse-ask-toast"

describe("WarehouseAskToast (F110)", () => {
  beforeEach(() => { window.sessionStorage.clear(); vi.clearAllMocks() })
  afterEach(() => cleanup())

  it("confirma al llegar lo que se pidió a bodega", () => {
    render(<WarehouseAskToast flash="pedida" requestId="req-1" />)
    expect(mocks.success).toHaveBeenCalledTimes(1)
    expect(mocks.success).toHaveBeenCalledWith("Se pidió a bodega que entregue lo que ya hay")
    expect(mocks.warning).not.toHaveBeenCalled()
  })

  it("si el pedido no llegó a nadie, avisa con tono de advertencia y no dice «se pidió»", () => {
    render(<WarehouseAskToast flash="sin_receptores" requestId="req-1" />)
    expect(mocks.success).not.toHaveBeenCalled()
    expect(mocks.warning).toHaveBeenCalledTimes(1)
    expect(String(mocks.warning.mock.calls[0]![0])).toMatch(/no hay a quién avisar/)
  })

  it("sin marca en la URL no avisa nada", () => {
    render(<WarehouseAskToast flash={null} requestId="req-1" />)
    expect(mocks.success).not.toHaveBeenCalled()
    expect(mocks.warning).not.toHaveBeenCalled()
  })

  it("recargar la ficha con la marca todavía en la URL no lo repite", () => {
    const first = render(<WarehouseAskToast flash="pedida" requestId="req-1" />)
    first.unmount()
    render(<WarehouseAskToast flash="pedida" requestId="req-1" />)
    expect(mocks.success).toHaveBeenCalledTimes(1)
  })

  it("otra solicitud sí avisa", () => {
    render(<WarehouseAskToast flash="pedida" requestId="req-1" />)
    render(<WarehouseAskToast flash="pedida" requestId="req-2" />)
    expect(mocks.success).toHaveBeenCalledTimes(2)
  })
})
