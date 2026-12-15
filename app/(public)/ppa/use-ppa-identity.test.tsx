// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"

const lookup = vi.fn()
const toastError = vi.fn()
const toastDismiss = vi.fn()
vi.mock("./actions", () => ({ findWorkerByRutAction: (rut: string, access?: unknown) => lookup(rut, access) }))
vi.mock("@/lib/toast", () => ({
  toast: {
    success: vi.fn(),
    error: (m: string, o?: { id?: string }) => toastError(m, o),
    dismiss: (id?: string) => toastDismiss(id),
  },
}))

import { PPA_RUT_TOAST_ID, usePpaIdentity } from "./use-ppa-identity"

describe("usePpaIdentity (PPA-3)", () => {
  it("un RUT mal escrito se corrige sin gastar la cuota del servidor", async () => {
    const { result } = renderHook(() => usePpaIdentity({ hasFaenaParam: true, onWorksiteChange: () => {} }))
    act(() => result.current.setRutSearch("12345678-0"))
    let ok = true
    await act(async () => { ok = await result.current.handleVerifyRut() })
    expect(ok).toBe(false)
    expect(lookup).not.toHaveBeenCalled()
    expect(toastError.mock.calls[0]?.[0]).toMatch(/dígito verificador/)
  })
  it("un RUT válido consulta al servidor y devuelve true si lo encuentra", async () => {
    lookup.mockResolvedValue({ ok: true, worker: { id: "w1", name: "Ana P.", rut: null, position: null, worksiteId: "f1" } })
    const { result } = renderHook(() => usePpaIdentity({ hasFaenaParam: true, onWorksiteChange: () => {} }))
    act(() => result.current.setRutSearch("11111111-1"))
    let ok = false
    await act(async () => { ok = await result.current.handleVerifyRut() })
    expect(ok).toBe(true)
    expect(lookup).toHaveBeenCalledWith("11111111-1", undefined)
    expect(result.current.matchedWorker?.name).toBe("Ana P.")
  })
  it("PPA-6: con un enlace de faena abierto o recordado lo manda al servidor, que decide la cuota", async () => {
    lookup.mockResolvedValue({ ok: true, worker: { id: "w1", name: "Ana P.", rut: null, position: null, worksiteId: "f1" } })
    const { result } = renderHook(() => usePpaIdentity({
      hasFaenaParam: true, onWorksiteChange: () => {}, access: { worksiteId: "f1", token: "t".repeat(64) },
    }))
    act(() => result.current.setRutSearch("11111111-1"))
    await act(async () => { await result.current.handleVerifyRut() })
    expect(lookup).toHaveBeenCalledWith("11111111-1", { worksiteId: "f1", accessToken: "t".repeat(64) })
  })

  // A13: los errores de RUT se apilaban 8 s sobre «Verificado: …».
  it("A13: los errores de RUT comparten id (el nuevo reemplaza al anterior) y verificar bien retira el aviso", async () => {
    toastError.mockClear()
    toastDismiss.mockClear()
    const { result } = renderHook(() => usePpaIdentity({ hasFaenaParam: true, onWorksiteChange: () => {} }))
    act(() => result.current.setRutSearch("12345678-0"))
    await act(async () => { await result.current.handleVerifyRut() })
    act(() => result.current.setRutSearch("1234"))
    await act(async () => { await result.current.handleVerifyRut() })
    expect(toastError).toHaveBeenCalledTimes(2)
    expect(toastError.mock.calls.every(([, o]) => o?.id === PPA_RUT_TOAST_ID)).toBe(true)
    expect(toastDismiss).not.toHaveBeenCalled()

    lookup.mockResolvedValue({ ok: true, worker: { id: "w1", name: "Ana P.", rut: null, position: null, worksiteId: "f1" } })
    act(() => result.current.setRutSearch("11111111-1"))
    await act(async () => { await result.current.handleVerifyRut() })
    expect(toastDismiss).toHaveBeenCalledWith(PPA_RUT_TOAST_ID)
  })
  it("A13: pasar al modo manual retira el error de RUT", () => {
    toastDismiss.mockClear()
    const { result } = renderHook(() => usePpaIdentity({ hasFaenaParam: true, onWorksiteChange: () => {} }))
    act(() => result.current.toggleManual())
    expect(toastDismiss).toHaveBeenCalledWith(PPA_RUT_TOAST_ID)
  })
})
