// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

const success = vi.fn()
const error = vi.fn()
const dismiss = vi.fn()
vi.mock("@/lib/toast", () => ({
  toast: {
    success: (m: string) => success(m),
    error: (m: string, o?: unknown) => error(m, o),
    dismiss: (id?: string) => dismiss(id),
  },
}))

import { useRutIdentity } from "./use-rut-identity"

async function verifyWith(announceSuccess?: boolean) {
  const { result } = renderHook(() =>
    useRutIdentity<{ id: string }>({
      verify: async () => ({ ok: true, matched: { id: "1" } }),
      announceSuccess,
    }),
  )
  act(() => result.current.setRut("1-9"))
  await act(async () => { await result.current.verify() })
  return result.current
}

describe("useRutIdentity", () => {
  beforeEach(() => { success.mockClear(); error.mockClear(); dismiss.mockClear() })
  it("avisa el éxito por defecto (carga de combustible)", async () => {
    await verifyWith()
    expect(success).toHaveBeenCalledWith("Identidad verificada")
  })
  it("con announceSuccess:false verifica sin toast", async () => {
    const r = await verifyWith(false)
    expect(r.matched).toEqual({ id: "1" })
    expect(success).not.toHaveBeenCalled()
  })
  it("verify devuelve true si verificó y false si no (Continuar sigue solo si verificó)", async () => {
    const ok = renderHook(() => useRutIdentity<{ id: string }>({ verify: async () => ({ ok: true, matched: { id: "1" } }) }))
    act(() => ok.result.current.setRut("1-9"))
    let r1 = false
    await act(async () => { r1 = await ok.result.current.verify() })
    expect(r1).toBe(true)
    const bad = renderHook(() => useRutIdentity<{ id: string }>({ verify: async () => ({ ok: false, message: "no" }) }))
    act(() => bad.result.current.setRut("1-9"))
    let r2 = true
    await act(async () => { r2 = await bad.result.current.verify() })
    expect(r2).toBe(false)
  })
  it("con toastId, el error lleva ese id y verificar bien lo retira", async () => {
    let ok = false
    const { result } = renderHook(() =>
      useRutIdentity<{ id: string }>({
        verify: async () => (ok ? { ok: true, matched: { id: "1" } } : { ok: false, message: "no" }),
        toastId: "rut-x",
      }),
    )
    act(() => result.current.setRut("1-9"))
    await act(async () => { await result.current.verify() })
    expect(error).toHaveBeenCalledWith("no", { id: "rut-x" })
    expect(dismiss).not.toHaveBeenCalled()
    ok = true
    await act(async () => { await result.current.verify() })
    expect(dismiss).toHaveBeenCalledWith("rut-x")
  })
  it("sin toastId no toca los avisos ajenos (carga de combustible)", async () => {
    await verifyWith()
    expect(dismiss).not.toHaveBeenCalled()
  })
})
