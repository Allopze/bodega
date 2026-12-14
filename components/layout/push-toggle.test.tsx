// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  support: true,
  permission: "default" as NotificationPermission | "unsupported",
  subscription: null as null | { endpoint: string },
  status: { ok: true, data: { enabled: true, publicKey: "clave", registered: false } } as { ok: boolean; message?: string; data?: { enabled: boolean; publicKey: string | null; registered: boolean } },
  getPushStatusAction: vi.fn(),
  subscribePushAction: vi.fn(),
  unsubscribePushAction: vi.fn(),
  subscribeBrowser: vi.fn(),
  unsubscribeBrowser: vi.fn(),
}))

vi.mock("@/app/(app)/notificaciones/actions", () => ({
  getPushStatusAction: mocks.getPushStatusAction,
  subscribePushAction: mocks.subscribePushAction,
  unsubscribePushAction: mocks.unsubscribePushAction,
}))
vi.mock("@/lib/push/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/push/client")>()),
  browserSupportsPush: () => mocks.support,
  currentPermission: () => mocks.permission,
  currentSubscription: async () => mocks.subscription,
  subscribeBrowser: mocks.subscribeBrowser,
  unsubscribeBrowser: mocks.unsubscribeBrowser,
  waitForActiveWorker: async () => ({}),
}))
vi.mock("@/lib/observability/sentry-client", () => ({ reportBoundaryError: vi.fn() }))
vi.mock("@/lib/toast", () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

import { PushToggle } from "./push-toggle"

const SUBSCRIPTION = { endpoint: "https://fcm.googleapis.com/fcm/send/x", keys: { p256dh: "p", auth: "a" } }

beforeEach(() => {
  Object.assign(mocks, { support: true, permission: "default", subscription: null, status: { ok: true, data: { enabled: true, publicKey: "clave", registered: false } } })
  mocks.getPushStatusAction.mockReset().mockImplementation(async () => mocks.status)
  mocks.subscribePushAction.mockReset().mockResolvedValue({ ok: true })
  mocks.unsubscribePushAction.mockReset().mockResolvedValue({ ok: true })
  mocks.subscribeBrowser.mockReset().mockResolvedValue({ ok: true, subscription: SUBSCRIPTION })
  mocks.unsubscribeBrowser.mockReset().mockResolvedValue(SUBSCRIPTION.endpoint)
  Object.defineProperty(globalThis.navigator, "serviceWorker", {
    value: { getRegistration: async () => ({}), register: async () => ({ active: {} }) },
    configurable: true,
  })
})
afterEach(cleanup)

describe("PushToggle · avisos en este dispositivo (AV-6)", () => {
  it("navegador sin push: no muestra nada y no consulta al servidor", async () => {
    mocks.support = false
    const { container } = render(<PushToggle />)
    await Promise.resolve()
    expect(container.textContent).toBe("")
    expect(mocks.getPushStatusAction).not.toHaveBeenCalled()
  })

  it("servidor sin avisos habilitados: no ofrece nada", async () => {
    mocks.status = { ok: true, data: { enabled: false, publicKey: null, registered: false } }
    const { container } = render(<PushToggle />)
    await waitFor(() => expect(mocks.getPushStatusAction).toHaveBeenCalled())
    expect(container.textContent).toBe("")
  })

  it("desactivado: ofrece activar y, al tocar, pide permiso, guarda en el servidor y queda activado", async () => {
    render(<PushToggle />)
    const button = await screen.findByRole("button", { name: /Activar avisos en este dispositivo/ })
    // No registra nada hasta que la persona lo pide.
    expect(mocks.subscribeBrowser).not.toHaveBeenCalled()
    mocks.permission = "granted"
    mocks.subscription = { endpoint: SUBSCRIPTION.endpoint }
    mocks.status = { ok: true, data: { enabled: true, publicKey: "clave", registered: true } }
    fireEvent.click(button)
    expect(await screen.findByText("Avisos activados en este dispositivo")).toBeTruthy()
    expect(mocks.subscribeBrowser).toHaveBeenCalledWith(expect.any(Function), "clave")
    expect(mocks.subscribePushAction).toHaveBeenCalledWith(SUBSCRIPTION)
  })

  it("si el servidor no acepta la suscripción, la deshace en el navegador y lo dice", async () => {
    mocks.subscribePushAction.mockResolvedValue({ ok: false, message: "Cambiaste los avisos demasiadas veces seguidas." })
    render(<PushToggle />)
    fireEvent.click(await screen.findByRole("button", { name: /Activar avisos en este dispositivo/ }))
    expect((await screen.findByRole("alert")).textContent).toMatch(/demasiadas veces/)
    expect(mocks.unsubscribeBrowser).toHaveBeenCalledTimes(1)
  })

  it("si no se da el permiso, lo dice con palabras de la plataforma y no toca el servidor", async () => {
    mocks.subscribeBrowser.mockResolvedValue({ ok: false, reason: "dismissed" })
    render(<PushToggle />)
    fireEvent.click(await screen.findByRole("button", { name: /Activar avisos en este dispositivo/ }))
    expect((await screen.findByRole("alert")).textContent).toMatch(/No diste el permiso/)
    expect(mocks.subscribePushAction).not.toHaveBeenCalled()
  })

  it("activado para esta persona: ofrece desactivar y da de baja navegador y servidor", async () => {
    Object.assign(mocks, { permission: "granted", subscription: { endpoint: SUBSCRIPTION.endpoint }, status: { ok: true, data: { enabled: true, publicKey: "clave", registered: true } } })
    render(<PushToggle />)
    const button = await screen.findByRole("button", { name: "Desactivar" })
    Object.assign(mocks, { permission: "default", subscription: null, status: { ok: true, data: { enabled: true, publicKey: "clave", registered: false } } })
    fireEvent.click(button)
    expect(await screen.findByRole("button", { name: /Activar avisos en este dispositivo/ })).toBeTruthy()
    expect(mocks.unsubscribePushAction).toHaveBeenCalledWith(SUBSCRIPTION.endpoint)
  })

  it("equipo compartido: si el navegador tiene la suscripción pero es de otra persona, ofrece activar", async () => {
    Object.assign(mocks, { permission: "granted", subscription: { endpoint: SUBSCRIPTION.endpoint }, status: { ok: true, data: { enabled: true, publicKey: "clave", registered: false } } })
    render(<PushToggle />)
    expect(await screen.findByRole("button", { name: /Activar avisos en este dispositivo/ })).toBeTruthy()
    expect(screen.queryByRole("button", { name: "Desactivar" })).toBeNull()
  })

  it("bloqueado en el navegador: explica cómo desbloquear y no ofrece un botón que no serviría", async () => {
    mocks.permission = "denied"
    render(<PushToggle />)
    expect(await screen.findByText(/Bloqueaste los avisos en este navegador/)).toBeTruthy()
    expect(screen.queryByRole("button")).toBeNull()
  })
})
