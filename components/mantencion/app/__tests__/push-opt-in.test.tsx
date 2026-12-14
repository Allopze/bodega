// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type { AppData } from "../app-context"
import { AppDataProvider } from "../app-context"

const mocks = vi.hoisted(() => ({
  getPushConfig: vi.fn(),
  registerPush: vi.fn(),
  unregisterPush: vi.fn(),
  owner: null as string | null,
  support: true,
  permission: "default" as NotificationPermission | "unsupported",
  subscription: null as null | { endpoint: string },
  subscribeBrowser: vi.fn(),
  unsubscribeBrowser: vi.fn(),
  environment: "android:web",
}))

vi.mock("@/lib/mantencion/client/push", () => ({
  getPushConfig: mocks.getPushConfig,
  registerPush: mocks.registerPush,
  unregisterPush: mocks.unregisterPush,
  readPushOwner: () => mocks.owner,
  writePushOwner: (id: string) => { mocks.owner = id },
  clearPushOwner: () => { mocks.owner = null },
}))
vi.mock("@/lib/mantencion/client/install", () => ({
  environmentSnapshot: () => mocks.environment,
  parseEnvironment: (value: string) => { const [platform, mode] = value.split(":"); return { platform, standalone: mode === "app" } },
}))
vi.mock("@/lib/push/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/push/client")>()),
  browserSupportsPush: () => mocks.support,
  currentPermission: () => mocks.permission,
  currentSubscription: async () => mocks.subscription,
  subscribeBrowser: mocks.subscribeBrowser,
  unsubscribeBrowser: mocks.unsubscribeBrowser,
}))

import { PushOptIn } from "../push-opt-in"

const account = { userId: "u1", name: "Mecánico Uno", token: "token-secreto", status: "ok" } as AppData["account"]

function renderOptIn(online = true) {
  const data = { account, accounts: [account], queue: [], online, now: Date.now() } as unknown as AppData
  return render(<AppDataProvider value={data}><PushOptIn /></AppDataProvider>)
}

const SUBSCRIPTION = { endpoint: "https://fcm.googleapis.com/fcm/send/x", keys: { p256dh: "p", auth: "a" } }

beforeEach(() => {
  Object.assign(mocks, { owner: null, support: true, permission: "default", subscription: null, environment: "android:web" })
  mocks.getPushConfig.mockReset().mockResolvedValue({ kind: "ok", value: { enabled: true, publicKey: "clave" } })
  mocks.registerPush.mockReset().mockResolvedValue({ kind: "ok", value: true })
  mocks.unregisterPush.mockReset().mockResolvedValue({ kind: "ok", value: true })
  mocks.subscribeBrowser.mockReset().mockResolvedValue({ ok: true, subscription: SUBSCRIPTION })
  mocks.unsubscribeBrowser.mockReset().mockResolvedValue(SUBSCRIPTION.endpoint)
  // El navegador de pruebas no tiene service worker: la suscripción es lo que cuenta.
  Object.defineProperty(globalThis.navigator, "serviceWorker", { value: { getRegistration: async () => ({}) }, configurable: true })
})
afterEach(cleanup)

describe("«Avisos en este teléfono» (AV-5)", () => {
  it("con el servidor sin avisos habilitados no muestra nada", async () => {
    mocks.getPushConfig.mockResolvedValue({ kind: "ok", value: { enabled: false, publicKey: null } })
    const { container } = renderOptIn()
    await waitFor(() => expect(mocks.getPushConfig).toHaveBeenCalledWith("token-secreto"))
    expect(container.textContent).toBe("")
  })

  it("sin señal y sin saber si hay avisos, no muestra nada (no inventa un estado)", () => {
    const { container } = renderOptIn(false)
    expect(mocks.getPushConfig).not.toHaveBeenCalled()
    expect(container.textContent).toBe("")
  })

  it("desactivado: ofrece activar y, al tocar, pide el permiso, da de alta en el servidor y queda activado", async () => {
    renderOptIn()
    const button = await screen.findByRole("button", { name: "Activar avisos en este teléfono" })
    mocks.permission = "granted"
    mocks.subscription = { endpoint: SUBSCRIPTION.endpoint }
    fireEvent.click(button)
    expect(await screen.findByRole("button", { name: "Desactivar los avisos" })).toBeTruthy()
    expect(mocks.subscribeBrowser).toHaveBeenCalledWith(expect.any(Function), "clave")
    expect(mocks.registerPush).toHaveBeenCalledWith("token-secreto", SUBSCRIPTION)
    expect(mocks.owner).toBe("u1")
    expect(screen.getByText(/Avisos activados/)).toBeTruthy()
  })

  it("si el servidor no acepta el alta, deshace la suscripción del teléfono y lo dice", async () => {
    mocks.registerPush.mockResolvedValue({ kind: "error", message: "No pudimos completar el cambio de avisos. Inténtalo de nuevo." })
    renderOptIn()
    fireEvent.click(await screen.findByRole("button", { name: "Activar avisos en este teléfono" }))
    expect((await screen.findByRole("alert")).textContent).toMatch(/No pudimos completar/)
    expect(mocks.unsubscribeBrowser).toHaveBeenCalledTimes(1)
    expect(mocks.owner).toBeNull()
    expect(screen.getByRole("button", { name: "Activar avisos en este teléfono" })).toBeTruthy()
  })

  it("si el usuario no da el permiso, lo dice con palabras de la app y no toca el servidor", async () => {
    mocks.subscribeBrowser.mockResolvedValue({ ok: false, reason: "dismissed" })
    renderOptIn()
    fireEvent.click(await screen.findByRole("button", { name: "Activar avisos en este teléfono" }))
    expect((await screen.findByRole("alert")).textContent).toMatch(/No diste el permiso/)
    expect(mocks.registerPush).not.toHaveBeenCalled()
  })

  it("activado para esta cuenta: ofrece desactivar, quita la suscripción y la da de baja en el servidor", async () => {
    Object.assign(mocks, { owner: "u1", permission: "granted", subscription: { endpoint: SUBSCRIPTION.endpoint } })
    renderOptIn()
    const button = await screen.findByRole("button", { name: "Desactivar los avisos" })
    mocks.permission = "default"
    mocks.subscription = null
    fireEvent.click(button)
    expect(await screen.findByRole("button", { name: "Activar avisos en este teléfono" })).toBeTruthy()
    expect(mocks.unregisterPush).toHaveBeenCalledWith("token-secreto", SUBSCRIPTION.endpoint)
    expect(mocks.owner).toBeNull()
  })

  it("teléfono compartido: si la suscripción quedó a nombre de otra cuenta, ofrece activar de nuevo", async () => {
    Object.assign(mocks, { owner: "u-otro", permission: "granted", subscription: { endpoint: SUBSCRIPTION.endpoint } })
    renderOptIn()
    expect(await screen.findByRole("button", { name: "Activar avisos en este teléfono" })).toBeTruthy()
    expect(screen.queryByRole("button", { name: "Desactivar los avisos" })).toBeNull()
  })

  it("bloqueado en el navegador: explica cómo desbloquear y no ofrece un botón que no serviría", async () => {
    mocks.permission = "denied"
    renderOptIn()
    expect(await screen.findByText(/Bloqueaste los avisos/)).toBeTruthy()
    expect(screen.queryByRole("button")).toBeNull()
  })

  it("iPhone con la app sin instalar: explica que sólo funciona con la app instalada", async () => {
    Object.assign(mocks, { support: false, environment: "ios:web", permission: "unsupported" })
    renderOptIn()
    expect(await screen.findByText(/sólo funcionan con la app instalada/)).toBeTruthy()
    expect(screen.queryByRole("button")).toBeNull()
  })

  it("navegador que no soporta push: lo dice", async () => {
    Object.assign(mocks, { support: false, environment: "android:web", permission: "unsupported" })
    renderOptIn()
    expect(await screen.findByText(/no permite avisos de la app/)).toBeTruthy()
  })

  it("sin credencial vigente (hay que entrar de nuevo) no ofrece nada", () => {
    const stale = { ...account, status: "needs_login" } as AppData["account"]
    const data = { account: stale, accounts: [stale], queue: [], online: true, now: Date.now() } as unknown as AppData
    const { container } = render(<AppDataProvider value={data}><PushOptIn /></AppDataProvider>)
    expect(mocks.getPushConfig).not.toHaveBeenCalled()
    expect(container.textContent).toBe("")
  })
})
