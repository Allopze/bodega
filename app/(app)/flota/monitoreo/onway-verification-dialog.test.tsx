// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

/**
 * La vista asistida de OnWay (revisión 2026-11-30): dice en qué etapa va la
 * apertura, acepta pegar el OTP sobre la imagen y tiene un campo para el código
 * que lo escribe y lo confirma, en ese orden.
 */
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }))
vi.mock("@/lib/toast", () => ({ toast }))

import { OnwayVerificationDialog } from "./onway-verification-dialog"

const START_URL = "/api/flota/monitoreo/onway-verificacion"

type FakeResponse = { ok: boolean; status: number; json: () => Promise<unknown>; blob: () => Promise<Blob> }

function reply(body: unknown, status = 200): FakeResponse {
  return { ok: status < 400, status, json: async () => body, blob: async () => new Blob(["jpeg"]) }
}

let inputs: unknown[] = []
let releaseStart: () => void = () => undefined

function installFetch({ startHeld = false }: { startHeld?: boolean } = {}) {
  const startGate = new Promise<void>((resolve) => { releaseStart = resolve })
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? "GET"
    if (url === START_URL && method === "POST") {
      if (startHeld) await startGate
      return reply({ ok: true, status: "awaiting", id: "c1", expiresAt: Date.now() + 300_000, viewport: { width: 1280, height: 720 } })
    }
    if (url.startsWith(`${START_URL}?t=`)) return reply({ ok: true, phase: "waiting_read" })
    if (url.startsWith(`${START_URL}/c1?frame=1`)) return reply(null)
    if (url.startsWith(`${START_URL}/c1?t=`)) return reply({ ok: true, status: "awaiting", remainingMs: 290_000 })
    if (url === `${START_URL}/c1` && method === "POST") {
      inputs.push(JSON.parse(String(init?.body)))
      return reply({ ok: true })
    }
    return reply({ ok: false }, 404)
  }))
}

beforeEach(() => {
  inputs = []
  vi.stubGlobal("URL", Object.assign(URL, {
    createObjectURL: vi.fn(() => "blob:frame"),
    revokeObjectURL: vi.fn(),
  }))
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

function renderDialog() {
  return render(<OnwayVerificationDialog open onOpenChange={() => {}} onVerified={() => {}} />)
}

describe("OnwayVerificationDialog", () => {
  it("mientras el servidor prepara el portal dice en qué etapa va", async () => {
    installFetch({ startHeld: true })
    renderDialog()

    await waitFor(() => {
      expect(screen.getByRole("status").textContent).toContain("Esperando a que termine la actualización de OnWay en curso")
    }, { timeout: 3_000 })
    releaseStart()
    await screen.findByRole("img", { name: "Verificación de Entel OnWay" })
  })

  it("el campo del código lo escribe y después lo confirma con Enter", async () => {
    installFetch()
    renderDialog()
    await screen.findByRole("img", { name: "Verificación de Entel OnWay" })

    fireEvent.change(screen.getByLabelText("Código de verificación"), { target: { value: " 123456\n" } })
    fireEvent.click(screen.getByRole("button", { name: "Enviar código" }))

    await waitFor(() => expect(inputs).toEqual([
      { kind: "text", text: "123456" },
      { kind: "key", key: "Enter" },
    ]))
    const field = screen.getByLabelText("Código de verificación") as HTMLInputElement
    expect(field.value).toBe("")
    // El botón queda deshabilitado con el campo vacío: el foco vuelve al campo.
    expect(document.activeElement).toBe(field)
  })

  it("pegar sobre la imagen escribe el código copiado sin confirmarlo", async () => {
    installFetch()
    renderDialog()
    const image = await screen.findByRole("img", { name: "Verificación de Entel OnWay" })

    fireEvent.paste(image, { clipboardData: { getData: () => "  654321\r\n" } })

    await waitFor(() => expect(inputs).toEqual([{ kind: "text", text: "654321" }]))
  })

  it("pegar algo vacío avisa en vez de enviarlo", async () => {
    installFetch()
    renderDialog()
    const image = await screen.findByRole("img", { name: "Verificación de Entel OnWay" })

    fireEvent.paste(image, { clipboardData: { getData: () => " \n " } })

    expect(toast.error).toHaveBeenCalledWith("Lo copiado no es un código que se pueda pegar.")
    expect(inputs).toEqual([])
  })

  it("las teclas escritas sobre la imagen salen en orden, de a una", async () => {
    installFetch()
    renderDialog()
    const image = await screen.findByRole("img", { name: "Verificación de Entel OnWay" })

    for (const key of ["9", "8", "7"]) fireEvent.keyDown(image, { key })
    fireEvent.keyDown(image, { key: "Enter" })

    await waitFor(() => expect(inputs).toEqual([
      { kind: "text", text: "9" },
      { kind: "text", text: "8" },
      { kind: "text", text: "7" },
      { kind: "key", key: "Enter" },
    ]))
  })
})
