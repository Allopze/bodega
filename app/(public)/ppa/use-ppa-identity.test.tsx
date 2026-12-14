// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"

const lookup = vi.fn()
const toastError = vi.fn()
vi.mock("./actions", () => ({ findWorkerByRutAction: (rut: string) => lookup(rut) }))
vi.mock("@/lib/toast", () => ({ toast: { success: vi.fn(), error: (m: string) => toastError(m) } }))

import { usePpaIdentity } from "./use-ppa-identity"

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
    expect(lookup).toHaveBeenCalledWith("11111111-1")
    expect(result.current.matchedWorker?.name).toBe("Ana P.")
  })
})
