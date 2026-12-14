// @vitest-environment jsdom
/**
 * F25: tras un PPA detenido, el trabajador (sin cuenta ni aviso) sabe que debe guardar la página y volver, y tiene
 * cómo: «Actualizar» revisa de nuevo sin salir y «Copiar enlace» deja el enlace en el portapapeles. Sin señal, el botón
 * se apaga y lo dice; no aparenta revisar.
 */
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const router = vi.hoisted(() => ({ refresh: vi.fn() }))
vi.mock("next/navigation", () => ({ useRouter: () => router }))

import { ResultWaitNotice } from "./wait-notice"

function setOnline(value: boolean) {
  Object.defineProperty(window.navigator, "onLine", { configurable: true, get: () => value })
  act(() => { window.dispatchEvent(new Event(value ? "online" : "offline")) })
}

beforeEach(() => {
  router.refresh.mockReset()
  setOnline(true)
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe("ResultWaitNotice (F25)", () => {
  it("dice que guarde la página y cuándo aparece la autorización, con los dos botones", () => {
    render(<ResultWaitNotice />)
    expect(screen.getByRole("heading", { name: "Guarda esta página" })).toBeTruthy()
    expect(screen.getByText(/Cuando el supervisor autorice el inicio, aquí dirá que ya puedes empezar/)).toBeTruthy()
    expect(screen.getByRole("button", { name: "Actualizar" })).toBeTruthy()
    expect(screen.getByRole("button", { name: "Copiar enlace" })).toBeTruthy()
  })

  it("«Actualizar» vuelve a pedir la página al servidor y deja dicho cuándo se revisó", async () => {
    render(<ResultWaitNotice />)
    fireEvent.click(screen.getByRole("button", { name: "Actualizar" }))
    expect(router.refresh).toHaveBeenCalledTimes(1)
    expect(await screen.findByText(/Revisado el \d{2}-\d{2}-\d{4} \d{2}:\d{2}\. Todavía sin autorización\./)).toBeTruthy()
  })

  it("«Copiar enlace» copia la dirección de esta página y lo confirma", async () => {
    const writeText = vi.fn(async () => {})
    Object.defineProperty(window.navigator, "clipboard", { configurable: true, value: { writeText } })
    render(<ResultWaitNotice />)
    fireEvent.click(screen.getByRole("button", { name: "Copiar enlace" }))
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(window.location.href))
    expect(await screen.findByText(/Enlace copiado/)).toBeTruthy()
  })

  it("si no se puede copiar, lo dice y da una salida", async () => {
    const writeText = vi.fn(async () => { throw new Error("denegado") })
    Object.defineProperty(window.navigator, "clipboard", { configurable: true, value: { writeText } })
    render(<ResultWaitNotice />)
    fireEvent.click(screen.getByRole("button", { name: "Copiar enlace" }))
    expect(await screen.findByText(/No se pudo copiar el enlace\. Deja esta página abierta/)).toBeTruthy()
    expect(screen.queryByText(/Enlace copiado/)).toBeNull()
  })

  it("sin señal apaga «Actualizar», lo explica y no pide nada al servidor; al volver la señal se enciende", async () => {
    setOnline(false)
    render(<ResultWaitNotice />)
    const refresh = screen.getByRole("button", { name: "Actualizar" })
    expect(refresh.hasAttribute("disabled")).toBe(true)
    expect(screen.getByText(/Sin señal: no se puede actualizar/)).toBeTruthy()
    fireEvent.click(refresh)
    expect(router.refresh).not.toHaveBeenCalled()

    setOnline(true)
    await waitFor(() => expect(screen.getByRole("button", { name: "Actualizar" }).hasAttribute("disabled")).toBe(false))
    expect(screen.queryByText(/Sin señal/)).toBeNull()
  })

  it("el aviso más reciente reemplaza al anterior: no quedan dos mensajes a la vez", async () => {
    const writeText = vi.fn(async () => {})
    Object.defineProperty(window.navigator, "clipboard", { configurable: true, value: { writeText } })
    render(<ResultWaitNotice />)
    fireEvent.click(screen.getByRole("button", { name: "Copiar enlace" }))
    expect(await screen.findByText(/Enlace copiado/)).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: "Actualizar" }))
    expect(await screen.findByText(/Revisado el/)).toBeTruthy()
    expect(screen.queryByText(/Enlace copiado/)).toBeNull()
  })
})
