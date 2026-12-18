// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { SUCCESS_HOLD_MS } from "@/lib/motion"
import { currentAnnouncement } from "@/lib/a11y/announce"

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }))
vi.mock("@/lib/toast", () => ({ toast }))

import { CopyButton } from "./copy-button"

function mockClipboard(writeText: (text: string) => Promise<void>) {
  Object.defineProperty(window.navigator, "clipboard", { configurable: true, value: { writeText } })
}

/**
 * Lo que oye el lector de pantalla mientras el botón está en «Copiado»: la región global de
 * `lib/a11y/announce.ts` (se escribe en el siguiente cuadro). Con la capa de éxito oculta, nada.
 */
function liveText(button: HTMLElement): string {
  const successLayer = button.querySelector<HTMLElement>('span[aria-hidden="true"]')
  if (!successLayer || successLayer.classList.contains("invisible")) return ""
  act(() => { vi.advanceTimersByTime(20) })
  return currentAnnouncement()
}

/** Deja correr la promesa de `writeText` y el `setState` que sigue, dentro de `act`. */
async function click(button: HTMLElement) {
  await act(async () => { fireEvent.click(button) })
}

beforeEach(() => {
  vi.useFakeTimers()
  toast.error.mockReset()
})

afterEach(() => {
  cleanup()
  document.getElementById("chome-live-announcer")?.remove()
  vi.useRealTimers()
})

describe("CopyButton", () => {
  it("escribe el valor en el portapapeles y confirma «Copiado» (se anuncia por aria-live)", async () => {
    const writeText = vi.fn(async () => {})
    mockClipboard(writeText)
    render(<CopyButton value="https://chome.cl/abc" label="Copiar enlace" />)

    const button = screen.getByRole("button", { name: /Copiar enlace/ })
    expect(liveText(button)).toBe("")
    await click(button)

    expect(writeText).toHaveBeenCalledWith("https://chome.cl/abc")
    expect(liveText(button)).toBe("Copiado")
    expect(screen.getAllByText("Copiado").length).toBeGreaterThan(0)
    expect(toast.error).not.toHaveBeenCalled()
  })

  it("el «Copiado» dura SUCCESS_HOLD_MS y vuelve a «Copiar»", async () => {
    mockClipboard(vi.fn(async () => {}))
    render(<CopyButton value="x" />)
    const button = screen.getByRole("button", { name: /Copiar/ })
    await click(button)
    expect(liveText(button)).toBe("Copiado") // cada lectura avanza 20 ms (el cuadro del anuncio)

    act(() => { vi.advanceTimersByTime(SUCCESS_HOLD_MS - 100) })
    expect(liveText(button)).toBe("Copiado")
    act(() => { vi.advanceTimersByTime(100) })
    expect(liveText(button)).toBe("")
  })

  it("`copiedLabel` y `onCopied` se respetan", async () => {
    mockClipboard(vi.fn(async () => {}))
    const onCopied = vi.fn()
    render(<CopyButton value="RPT-1" label="Copiar folio" copiedLabel="Folio copiado" onCopied={onCopied} />)
    const button = screen.getByRole("button", { name: /Copiar folio/ })
    await click(button)
    expect(liveText(button)).toBe("Folio copiado")
    expect(onCopied).toHaveBeenCalledTimes(1)
  })

  it("si el navegador rechaza la copia, avisa con un toast de error y no confirma", async () => {
    mockClipboard(vi.fn(async () => { throw new Error("denegado") }))
    render(<CopyButton value="x" />)
    const button = screen.getByRole("button", { name: /Copiar/ })
    await click(button)

    expect(toast.error).toHaveBeenCalledTimes(1)
    expect(toast.error.mock.calls[0]![0]).toMatch(/No se pudo copiar/)
    expect(liveText(button)).toBe("")
  })

  it("con `onError` no sale el toast: quien lo pasa muestra su propio aviso", async () => {
    mockClipboard(vi.fn(async () => { throw new Error("denegado") }))
    const onError = vi.fn()
    render(<CopyButton value="x" onError={onError} />)
    await click(screen.getByRole("button", { name: /Copiar/ }))
    expect(onError).toHaveBeenCalledTimes(1)
    expect(toast.error).not.toHaveBeenCalled()
  })

  it("sin `navigator.clipboard` (contexto no seguro) también cae en el aviso de error", async () => {
    Object.defineProperty(window.navigator, "clipboard", { configurable: true, value: undefined })
    render(<CopyButton value="x" errorMessage="No se pudo copiar el enlace" />)
    await click(screen.getByRole("button", { name: /Copiar/ }))
    expect(toast.error).toHaveBeenCalledWith("No se pudo copiar el enlace")
  })

  it("modo solo ícono: el nombre accesible es `label`, sin texto visible", async () => {
    const writeText = vi.fn(async () => {})
    mockClipboard(writeText)
    render(<CopyButton value="ABC-123" iconOnly label="Copiar código" variant="ghost" />)
    const button = screen.getByRole("button", { name: "Copiar código" })
    expect(button.textContent).toBe("")
    await click(button)
    expect(writeText).toHaveBeenCalledWith("ABC-123")
    expect(liveText(button)).toBe("Copiado")
  })

  it("sin nada que copiar queda deshabilitado", () => {
    mockClipboard(vi.fn(async () => {}))
    render(<CopyButton value="" />)
    expect(screen.getByRole("button", { name: /Copiar/ }).hasAttribute("disabled")).toBe(true)
  })

  it("si cambia el valor, el «Copiado» anterior se apaga", async () => {
    mockClipboard(vi.fn(async () => {}))
    const { rerender } = render(<CopyButton value="uno" />)
    const button = screen.getByRole("button", { name: /Copiar/ })
    await click(button)
    expect(liveText(button)).toBe("Copiado")
    rerender(<CopyButton value="dos" />)
    expect(liveText(screen.getByRole("button", { name: /Copiar/ }))).toBe("")
  })
})
