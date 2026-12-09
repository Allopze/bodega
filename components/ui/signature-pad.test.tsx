// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { SignaturePad } from "./signature-pad"

type ResizeCallback = () => void
let resizeCallbacks: ResizeCallback[] = []
let pendingBlobs: Array<(blob: Blob | null) => void> = []
let canvasWidth = 300

beforeEach(() => {
  resizeCallbacks = []
  pendingBlobs = []
  canvasWidth = 300
  vi.stubGlobal("ResizeObserver", class {
    constructor(cb: ResizeCallback) { resizeCallbacks.push(cb) }
    observe() {}
    disconnect() {}
  })
  const ctx = { setTransform: vi.fn(), beginPath: vi.fn(), moveTo: vi.fn(), lineTo: vi.fn(), stroke: vi.fn() }
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(ctx as never)
  // `toBlob` queda pendiente hasta que el test lo resuelva, para reproducir la carrera.
  vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation((cb) => { pendingBlobs.push(cb) })
  Object.defineProperty(HTMLCanvasElement.prototype, "offsetWidth", { configurable: true, get: () => canvasWidth })
  Object.defineProperty(HTMLCanvasElement.prototype, "getBoundingClientRect", { configurable: true, value: () => ({ left: 0, top: 0 }) })
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

function stroke(canvas: HTMLElement) {
  fireEvent.pointerDown(canvas, { clientX: 5, clientY: 5, pointerId: 1 })
  fireEvent.pointerMove(canvas, { clientX: 20, clientY: 20, pointerId: 1 })
  fireEvent.pointerUp(canvas, { clientX: 20, clientY: 20, pointerId: 1 })
}

describe("SignaturePad", () => {
  it("un trazo seguido de «Limpiar» no entrega la imagen anterior cuando el blob llega tarde", () => {
    const onChange = vi.fn()
    render(<SignaturePad label="Firma de prueba" onChange={onChange} />)
    stroke(screen.getByRole("img"))
    expect(pendingBlobs).toHaveLength(1)
    fireEvent.click(screen.getByRole("button", { name: "Limpiar" }))
    expect(onChange).toHaveBeenLastCalledWith(null)
    onChange.mockClear()
    // El blob del trazo ya limpiado llega tarde: no debe entregarse.
    pendingBlobs[0]!(new Blob(["x"], { type: "image/png" }))
    expect(onChange).not.toHaveBeenCalled()
  })

  it("entrega el blob cuando no hubo limpieza", () => {
    const onChange = vi.fn()
    render(<SignaturePad label="Firma de prueba" onChange={onChange} />)
    stroke(screen.getByRole("img"))
    const blob = new Blob(["x"], { type: "image/png" })
    pendingBlobs[0]!(blob)
    expect(onChange).toHaveBeenCalledWith(blob)
  })

  it("al cambiar el ancho (rotación) se vacía el lienzo y se avisa con null", () => {
    const onChange = vi.fn()
    render(<SignaturePad label="Firma de prueba" onChange={onChange} />)
    stroke(screen.getByRole("img"))
    pendingBlobs[0]!(new Blob(["x"], { type: "image/png" }))
    onChange.mockClear()
    canvasWidth = 640
    act(() => { for (const cb of resizeCallbacks) cb() })
    expect(onChange).toHaveBeenCalledWith(null)
    expect(screen.getByRole("img")).toHaveAttribute("aria-label", "Firma de prueba: sin firmar")
  })
})
