// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { clearShellCache, MANT_LOGIN_URL, signOutToMantLogin } from "../session"

const mocks = vi.hoisted(() => ({
  signOut: vi.fn(async (): Promise<void> => undefined),
  getActiveAccountId: vi.fn(async (): Promise<string | null> => "u-ana"),
  releaseMantPush: vi.fn(async (_userId?: string | null): Promise<void> => undefined),
}))
vi.mock("next-auth/react", () => ({ signOut: mocks.signOut, getSession: vi.fn(async () => null) }))
vi.mock("../accounts", () => ({ getActiveAccountId: mocks.getActiveAccountId }))
vi.mock("../push", () => ({ releaseMantPush: mocks.releaseMantPush }))

beforeEach(() => {
  mocks.signOut.mockReset().mockResolvedValue(undefined)
  mocks.getActiveAccountId.mockReset().mockResolvedValue("u-ana")
  mocks.releaseMantPush.mockReset().mockResolvedValue(undefined)
})

/** Cache Storage falso: anota qué se borra. */
function fakeCaches(keys: string[]) {
  const deleted: string[] = []
  vi.stubGlobal("caches", {
    keys: async () => keys,
    delete: async (key: string) => { deleted.push(key); return true },
  })
  return deleted
}

afterEach(() => { vi.unstubAllGlobals() })

describe("cerrar sesión en una tablet compartida", () => {
  it("borra las cachés del shell de la app y deja las demás", async () => {
    const deleted = fakeCaches(["mant-shell-v2", "mant-static-v2", "otra-cache"])
    await clearShellCache()
    expect(deleted).toEqual(["mant-shell-v2"])
  })

  it("tolera un navegador sin Cache Storage", async () => {
    vi.stubGlobal("caches", undefined)
    await expect(clearShellCache()).resolves.toBeUndefined()
  })

  it("al cerrar sesión borra el shell antes de recargar el login", async () => {
    const deleted = fakeCaches(["mant-shell-v2", "mant-static-v2"])
    // jsdom no navega: la asignación a `location.href` no debe impedir que el borrado ocurra antes.
    await signOutToMantLogin().catch(() => {})
    expect(deleted).toEqual(["mant-shell-v2"])
    expect(MANT_LOGIN_URL).toBe("/m/mantencion/entrar")
  })

  // Teléfono compartido: los avisos (web push) son del teléfono, no de la cuenta. Quien entra después no debe oír los de quien se fue.
  it("al salir, quita los avisos al teléfono de la cuenta activa ANTES de cerrar la sesión", async () => {
    fakeCaches([])
    const order: string[] = []
    mocks.releaseMantPush.mockImplementation(async (userId) => { order.push(`avisos:${userId}`) })
    mocks.signOut.mockImplementation(async () => { order.push("signOut") })
    await signOutToMantLogin().catch(() => {})
    expect(order).toEqual(["avisos:u-ana", "signOut"])
  })

  it("si quitar los avisos falla, igual cierra la sesión", async () => {
    fakeCaches([])
    mocks.releaseMantPush.mockRejectedValue(new Error("IndexedDB bloqueado"))
    await signOutToMantLogin().catch(() => {})
    expect(mocks.signOut).toHaveBeenCalled()
  })

  it("si quitar los avisos no responde, no bloquea la salida: sigue a los 3 segundos", async () => {
    fakeCaches([])
    vi.useFakeTimers()
    try {
      mocks.releaseMantPush.mockReturnValue(new Promise(() => undefined))
      const exit = signOutToMantLogin().catch(() => {})
      await vi.advanceTimersByTimeAsync(2_900)
      expect(mocks.signOut).not.toHaveBeenCalled()
      await vi.advanceTimersByTimeAsync(300)
      await vi.advanceTimersByTimeAsync(1_000)
      await exit
      expect(mocks.signOut).toHaveBeenCalled()
    } finally {
      vi.useRealTimers()
    }
  })
})
