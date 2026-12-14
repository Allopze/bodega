// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

const success = vi.fn()
vi.mock("@/lib/toast", () => ({ toast: { success: (m: string) => success(m), error: vi.fn() } }))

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
  beforeEach(() => success.mockClear())
  it("avisa el éxito por defecto (carga de combustible)", async () => {
    await verifyWith()
    expect(success).toHaveBeenCalledWith("Identidad verificada")
  })
  it("con announceSuccess:false verifica sin toast", async () => {
    const r = await verifyWith(false)
    expect(r.matched).toEqual({ id: "1" })
    expect(success).not.toHaveBeenCalled()
  })
})
