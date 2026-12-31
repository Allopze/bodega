// @vitest-environment jsdom

import { act, renderHook } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  signOut: vi.fn(async (): Promise<void> => {}),
  getSession: vi.fn(async (_options?: { broadcast?: boolean }): Promise<{ user: { id: string } } | null> => null),
  clearAllInspectionDrafts: vi.fn(),
  purgeIncidentOfflineData: vi.fn(async (): Promise<void> => {}),
  clearPpaQueue: vi.fn(async (): Promise<void> => {}),
  clearInspectionSubmissionQueue: vi.fn(async (): Promise<void> => {}),
  releasePlatformPush: vi.fn(async (): Promise<void> => {}),
}))

vi.mock("next-auth/react", () => ({ signOut: mocks.signOut, getSession: mocks.getSession }))
vi.mock("@/lib/prevention/inspection-draft-storage", () => ({ clearAllInspectionDrafts: mocks.clearAllInspectionDrafts }))
vi.mock("@/app/(app)/prevencion/incidentes/reportar/offline-incident-queue", () => ({
  purgeIncidentOfflineData: mocks.purgeIncidentOfflineData,
}))
vi.mock("@/lib/pwa/offline-queue", () => ({ clearPpaQueue: mocks.clearPpaQueue }))
vi.mock("@/lib/push/platform-release", () => ({ releasePlatformPush: mocks.releasePlatformPush }))
vi.mock("@/app/(app)/prevencion/inspecciones/[runId]/offline-inspection-queue", () => ({
  clearInspectionSubmissionQueue: mocks.clearInspectionSubmissionQueue,
}))

import { useSignOut } from "@/components/layout/use-sign-out"

describe("useSignOut", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.purgeIncidentOfflineData.mockReset().mockResolvedValue(undefined)
    mocks.releasePlatformPush.mockReset().mockResolvedValue(undefined)
    // La navegación final a /login no se puede ejecutar en jsdom.
    Object.defineProperty(window, "location", { configurable: true, value: { href: "" } })
  })

  /*
   * Lo que el trabajo sin conexión dejó en este equipo (respuestas de
   * inspecciones en localStorage; borradores de incidentes y RE-20 y colas en
   * IndexedDB) vive en claro. En un equipo de faena compartido no puede
   * sobrevivir al cambio de usuario.
   */
  it("vacía el espejo local de inspecciones junto con las colas offline, antes de cerrar la sesión", async () => {
    const order: string[] = []
    mocks.clearAllInspectionDrafts.mockImplementation(() => { order.push("drafts") })
    mocks.clearInspectionSubmissionQueue.mockImplementation(async () => { order.push("cola") })
    mocks.signOut.mockImplementation(async () => { order.push("signOut") })

    const { result } = renderHook(() => useSignOut())
    await act(async () => { await result.current.handleSignOut() })

    expect(mocks.clearAllInspectionDrafts).toHaveBeenCalledTimes(1)
    expect(mocks.clearInspectionSubmissionQueue).toHaveBeenCalledTimes(1)
    expect(mocks.purgeIncidentOfflineData).toHaveBeenCalledTimes(1)
    expect(mocks.clearPpaQueue).toHaveBeenCalledTimes(1)
    expect(order.indexOf("drafts")).toBeLessThan(order.indexOf("signOut"))
    expect(order.indexOf("cola")).toBeLessThan(order.indexOf("signOut"))
    expect(window.location.href).toBe("/login")
  })

  it("borra el borrador de nueva nota de pedido de todas las personas del equipo antes de cerrar la sesión, sin tocar claves ajenas", async () => {
    const order: string[] = []
    localStorage.setItem("chome:np-nueva-borrador:u-1", "{}")
    localStorage.setItem("chome:np-nueva-borrador:u-2", "{}")
    localStorage.setItem("chome:otra-cosa", "se queda")
    mocks.signOut.mockImplementation(async () => {
      order.push(`signOut:${localStorage.getItem("chome:np-nueva-borrador:u-1") ?? "sin borrador"}`)
    })

    const { result } = renderHook(() => useSignOut())
    await act(async () => { await result.current.handleSignOut() })

    expect(order[0]).toBe("signOut:sin borrador")
    expect(localStorage.getItem("chome:np-nueva-borrador:u-1")).toBeNull()
    expect(localStorage.getItem("chome:np-nueva-borrador:u-2")).toBeNull()
    expect(localStorage.getItem("chome:otra-cosa")).toBe("se queda")
    localStorage.clear()
  })

  it("borra los borradores chome:draft:* de local y session sin tocar claves ajenas", async () => {
    localStorage.setItem("chome:draft:solicitud:u-1", "{}")
    sessionStorage.setItem("chome:draft:publico", "{}")
    localStorage.setItem("chome:otra-cosa", "se queda")
    const { result } = renderHook(() => useSignOut())
    await act(async () => { await result.current.handleSignOut() })
    expect(localStorage.getItem("chome:draft:solicitud:u-1")).toBeNull()
    expect(sessionStorage.getItem("chome:draft:publico")).toBeNull()
    expect(localStorage.getItem("chome:otra-cosa")).toBe("se queda")
    localStorage.clear()
  })

  it("borra el propósito de acceso a datos reservados de todas las personas del equipo (AR-3), sin tocar claves ajenas", async () => {
    sessionStorage.setItem("chome:sensitive-purpose:u-1", "Investigación del accidente")
    sessionStorage.setItem("chome:sensitive-purpose:u-2", "Otra")
    sessionStorage.setItem("chome:otra-cosa", "se queda")
    const { result } = renderHook(() => useSignOut())
    await act(async () => { await result.current.handleSignOut() })
    expect(sessionStorage.getItem("chome:sensitive-purpose:u-1")).toBeNull()
    expect(sessionStorage.getItem("chome:sensitive-purpose:u-2")).toBeNull()
    expect(sessionStorage.getItem("chome:otra-cosa")).toBe("se queda")
    sessionStorage.clear()
  })

  it("desde una app instalable sale a su propio ingreso", async () => {
    const { result } = renderHook(() => useSignOut("/mi/entrar"))
    await act(async () => { await result.current.handleSignOut() })
    expect(mocks.releasePlatformPush).toHaveBeenCalled()
    expect(window.location.href).toBe("/mi/entrar")
  })

  it("purga los borradores de incidentes y RE-20 antes de cerrar la sesión", async () => {
    const order: string[] = []
    mocks.purgeIncidentOfflineData.mockImplementation(async () => { order.push("incidentes") })
    mocks.signOut.mockImplementation(async () => { order.push("signOut") })

    const { result } = renderHook(() => useSignOut())
    await act(async () => { await result.current.handleSignOut() })

    expect(order.indexOf("incidentes")).toBeGreaterThanOrEqual(0)
    expect(order.indexOf("incidentes")).toBeLessThan(order.indexOf("signOut"))
  })

  it("si la purga de borradores falla (sin almacenamiento, borrador bloqueado), igual cierra la sesión", async () => {
    mocks.purgeIncidentOfflineData.mockRejectedValue(new Error("IndexedDB bloqueado"))
    const { result } = renderHook(() => useSignOut())
    await act(async () => { await result.current.handleSignOut() })
    expect(mocks.clearPpaQueue).toHaveBeenCalled()
    expect(mocks.clearInspectionSubmissionQueue).toHaveBeenCalled()
    expect(mocks.signOut).toHaveBeenCalled()
    expect(window.location.href).toBe("/login")
  })

  it("si la limpieza del espejo falla, igual cierra la sesión y navega a /login", async () => {
    mocks.clearAllInspectionDrafts.mockImplementation(() => { throw new Error("bloqueado") })
    const { result } = renderHook(() => useSignOut())
    await act(async () => { await result.current.handleSignOut() })
    expect(mocks.signOut).toHaveBeenCalled()
    expect(window.location.href).toBe("/login")
  })

  /*
   * Equipo compartido: la suscripción de avisos al teléfono es del navegador, no de la sesión. Si no se quita al salir, los
   * avisos de quien se va siguen sonando cuando entra otra persona.
   */
  it("quita los avisos al teléfono de este navegador ANTES de cerrar la sesión (la baja en el servidor necesita la sesión viva)", async () => {
    const order: string[] = []
    mocks.releasePlatformPush.mockImplementation(async () => { order.push("avisos") })
    mocks.signOut.mockImplementation(async () => { order.push("signOut") })

    const { result } = renderHook(() => useSignOut())
    await act(async () => { await result.current.handleSignOut() })

    expect(mocks.releasePlatformPush).toHaveBeenCalledTimes(1)
    expect(order).toEqual(["avisos", "signOut"])
    expect(window.location.href).toBe("/login")
  })

  // En un equipo compartido, la respuesta que venía en camino al salir dejaba dentro a quien ya se fue.
  it("si una respuesta tardía revive la sesión, la vuelve a cerrar antes de ir al login", async () => {
    mocks.getSession.mockResolvedValueOnce({ user: { id: "u-1" } })
    const { result } = renderHook(() => useSignOut())
    await act(async () => { await result.current.handleSignOut() })
    expect(mocks.signOut).toHaveBeenCalledTimes(2)
    // Avisar a los demás lectores haría que uno la leyera en paralelo, y esa lectura la escribe otra vez.
    expect(mocks.getSession.mock.calls).toEqual([[{ broadcast: false }], [{ broadcast: false }]])
    expect(window.location.href).toBe("/login")
  })

  it("si quitar los avisos falla, igual cierra la sesión y navega a /login", async () => {
    mocks.releasePlatformPush.mockRejectedValue(new Error("sin red"))
    const { result } = renderHook(() => useSignOut())
    await act(async () => { await result.current.handleSignOut() })
    expect(mocks.signOut).toHaveBeenCalled()
    expect(window.location.href).toBe("/login")
  })
})
