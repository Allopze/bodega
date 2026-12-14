// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  unsubscribePushAction: vi.fn(async (_endpoint: string): Promise<unknown> => ({ ok: true })),
}))
vi.mock("@/app/(app)/notificaciones/actions", () => ({ unsubscribePushAction: mocks.unsubscribePushAction }))

import { releasePlatformPush } from "@/lib/push/platform-release"

const ENDPOINT = "https://fcm.googleapis.com/fcm/send/mi-navegador"

/** Un navegador con push: `serviceWorker.getRegistration("/")` entrega un registro con (o sin) suscripción. */
function browserWith(options: { subscription?: { endpoint: string; unsubscribe: () => Promise<boolean> } | null; registration?: boolean } = {}) {
  const getRegistration = vi.fn(async (_scope?: string) => (options.registration === false ? undefined : {
    pushManager: { getSubscription: async () => options.subscription ?? null },
  }))
  Object.defineProperty(navigator, "serviceWorker", { value: { getRegistration }, configurable: true })
  Object.defineProperty(window, "PushManager", { value: class {}, configurable: true })
  Object.defineProperty(window, "Notification", { value: class {}, configurable: true })
  return { getRegistration }
}

describe("cerrar sesión en la plataforma: los avisos al teléfono de quien se va (AV-6)", () => {
  beforeEach(() => { mocks.unsubscribePushAction.mockReset().mockResolvedValue({ ok: true }) })
  afterEach(() => { vi.useRealTimers() })

  it("quita la suscripción del navegador y avisa al servidor, en ese orden, con el endpoint de este navegador", async () => {
    const order: string[] = []
    const { getRegistration } = browserWith({ subscription: { endpoint: ENDPOINT, unsubscribe: async () => { order.push("navegador"); return true } } })
    mocks.unsubscribePushAction.mockImplementation(async () => { order.push("servidor"); return { ok: true } })

    await releasePlatformPush()

    expect(getRegistration).toHaveBeenCalledWith("/")
    expect(order).toEqual(["navegador", "servidor"])
    expect(mocks.unsubscribePushAction).toHaveBeenCalledWith(ENDPOINT)
  })

  it("si el navegador no tenía suscripción, no hay nada que avisar al servidor", async () => {
    browserWith({ subscription: null })
    await releasePlatformPush()
    expect(mocks.unsubscribePushAction).not.toHaveBeenCalled()
  })

  it("sin worker de avisos registrado, tampoco", async () => {
    browserWith({ registration: false })
    await releasePlatformPush()
    expect(mocks.unsubscribePushAction).not.toHaveBeenCalled()
  })

  it("en un navegador sin push no toca nada", async () => {
    const getRegistration = vi.fn()
    Object.defineProperty(navigator, "serviceWorker", { value: { getRegistration }, configurable: true })
    // jsdom no trae `PushManager` ni `Notification`.
    delete (window as unknown as Record<string, unknown>).PushManager
    delete (window as unknown as Record<string, unknown>).Notification
    await releasePlatformPush()
    expect(getRegistration).not.toHaveBeenCalled()
    expect(mocks.unsubscribePushAction).not.toHaveBeenCalled()
  })

  it("si el servidor falla, o el navegador no deja quitar la suscripción, no lanza: el cierre de sesión sigue", async () => {
    browserWith({ subscription: { endpoint: ENDPOINT, unsubscribe: async () => true } })
    mocks.unsubscribePushAction.mockRejectedValue(new Error("sin red"))
    await expect(releasePlatformPush()).resolves.toBeUndefined()

    browserWith({ subscription: { endpoint: ENDPOINT, unsubscribe: async () => { throw new Error("bloqueado") } } })
    mocks.unsubscribePushAction.mockClear()
    await expect(releasePlatformPush()).resolves.toBeUndefined()
    expect(mocks.unsubscribePushAction).not.toHaveBeenCalled()
  })

  it("si el servidor no contesta, no bloquea: sigue al vencer el tope de tiempo", async () => {
    vi.useFakeTimers()
    browserWith({ subscription: { endpoint: ENDPOINT, unsubscribe: async () => true } })
    mocks.unsubscribePushAction.mockReturnValue(new Promise(() => undefined))
    let done = false
    const release = releasePlatformPush(2_500).then(() => { done = true })
    await vi.advanceTimersByTimeAsync(2_400)
    expect(done).toBe(false)
    await vi.advanceTimersByTimeAsync(200)
    await release
    expect(done).toBe(true)
  })
})
