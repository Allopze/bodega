// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const cache = vi.hoisted(() => ({
  entries: {} as Record<string, unknown>,
}))
vi.mock("@/lib/pwa/tae-offline-queue", () => ({
  getTaeIdentity: vi.fn(async (_scopeKey: string, role: string) => cache.entries[role] ?? null),
  saveTaeIdentity: vi.fn(async () => {}),
}))
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() }))
vi.mock("@/lib/toast", () => ({ toast }))

const { useFieldIdentity } = await import("./use-field-identity")

const TRANSPORT = { url: "/api/tae/identity", body: (rut: string) => ({ accessToken: "tok", rut }) }
const SCOPE = "ws-1:lp-1"

function setOnline(value: boolean) {
  Object.defineProperty(window.navigator, "onLine", { configurable: true, get: () => value })
}

beforeEach(() => {
  vi.clearAllMocks()
  cache.entries = {}
  setOnline(true)
})
afterEach(() => {
  vi.unstubAllGlobals()
  setOnline(true)
})

describe("useFieldIdentity: «Verificar»", () => {
  it("consulta el RUT que se escribió, no el del primer pintado", async () => {
    // Revisión 2026-12-08: el envoltorio de `verify` se memorizaba sólo con el
    // transporte y se quedaba con la versión del primer pintado (RUT vacío):
    // «Verificar» no llegaba a consultar nada.
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ ok: true, data: { id: "w-1", name: "Juan Pérez" } }), { status: 200 }))
    vi.stubGlobal("fetch", fetchMock)
    const { result } = renderHook(() => useFieldIdentity("driver", TRANSPORT, SCOPE, "alias-1"))

    act(() => { result.current.setRut("12345678-9") })
    await act(async () => { await result.current.verify() })

    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(JSON.parse(String((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body))).toEqual({ accessToken: "tok", rut: "12345678-9" })
    expect(result.current.matched).toEqual({ id: "w-1", name: "Juan Pérez" })
  })

  it("sin red avisa que se escriba el nombre, en vez de «No se pudo verificar el RUT»", async () => {
    setOnline(false)
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("Failed to fetch") }))
    const { result } = renderHook(() => useFieldIdentity("driver", TRANSPORT, SCOPE, "alias-1"))

    act(() => { result.current.setRut("12345678-9") })
    await act(async () => { await result.current.verify() })

    expect(toast.error).toHaveBeenCalledWith("Sin conexión. Completa el nombre manualmente; quedará observado para revisión.")
    expect(result.current.matched).toBeNull()
  })

  it("con la señal colgada (corte por tiempo) también pide escribir el nombre", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new DOMException("signal timed out", "TimeoutError") }))
    const { result } = renderHook(() => useFieldIdentity("driver", TRANSPORT, SCOPE, "alias-1"))

    act(() => { result.current.setRut("12345678-9") })
    await act(async () => { await result.current.verify() })

    expect(toast.error).toHaveBeenCalledWith("La conexión no respondió. Completa el nombre manualmente; quedará observado para revisión.")
  })

  it("un RUT que el servidor no encuentra sigue diciendo que no se pudo verificar", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ ok: false }), { status: 200 })))
    const { result } = renderHook(() => useFieldIdentity("driver", TRANSPORT, SCOPE, "alias-1"))

    act(() => { result.current.setRut("12345678-9") })
    await act(async () => { await result.current.verify() })

    expect(toast.error).toHaveBeenCalledWith("No se pudo verificar el RUT")
  })
})

describe("useFieldIdentity: la verificación recuperada de un borrador (M4)", () => {
  const flush = () => act(async () => { await Promise.resolve(); await Promise.resolve() })

  it("vuelve si el caché tiene a esa misma persona, verificada con el alias de esta carga", async () => {
    cache.entries.driver = { id: "w-1", name: "Juan Pérez", loadAlias: "alias-1" }
    const { result } = renderHook(() => useFieldIdentity("driver", TRANSPORT, SCOPE, "alias-1", "w-1"))
    await waitFor(() => expect(result.current.matched).toEqual({ id: "w-1", name: "Juan Pérez" }))
  })

  it("no vuelve si el borrador no dice que esté verificada (se escribió a mano o se pulsó «Cambiar»)", async () => {
    cache.entries.driver = { id: "w-1", name: "Juan Pérez", loadAlias: "alias-1" }
    const { result } = renderHook(() => useFieldIdentity("driver", TRANSPORT, SCOPE, "alias-1", null))
    await flush()
    expect(result.current.matched).toBeNull()
  })

  it("no vuelve si la verificación del caché es de otra carga", async () => {
    cache.entries.driver = { id: "w-1", name: "Juan Pérez", loadAlias: "alias-anterior" }
    const { result } = renderHook(() => useFieldIdentity("driver", TRANSPORT, SCOPE, "alias-1", "w-1"))
    await flush()
    expect(result.current.matched).toBeNull()
  })

  it("no vuelve si el caché verificó a otra persona que la que dice el borrador", async () => {
    cache.entries.driver = { id: "w-2", name: "Pedro Soto", loadAlias: "alias-1" }
    const { result } = renderHook(() => useFieldIdentity("driver", TRANSPORT, SCOPE, "alias-1", "w-1"))
    await flush()
    expect(result.current.matched).toBeNull()
  })
})
