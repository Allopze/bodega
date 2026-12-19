// @vitest-environment jsdom
import { renderHook } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const router = vi.hoisted(() => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }))
vi.mock("next/navigation", () => ({ useRouter: () => router }))

import { useHighlightSaved } from "./use-highlight-saved"

beforeEach(() => {
  router.replace.mockClear()
  router.push.mockClear()
  router.refresh.mockClear()
})

afterEach(() => {
  window.history.replaceState(null, "", "/")
})

describe("useHighlightSaved", () => {
  it("navega a la misma lista, con sus filtros, más ?resaltar=<id>", () => {
    window.history.replaceState(null, "", "/ti/tickets?estado=abierto&pagina=2")
    const { result } = renderHook(() => useHighlightSaved())
    result.current("tk-7")
    expect(router.replace).toHaveBeenCalledTimes(1)
    expect(router.replace).toHaveBeenCalledWith("/ti/tickets?estado=abierto&pagina=2&resaltar=tk-7", { scroll: false })
  })

  it("no refresca: la acción ya revalidó y la navegación trae los datos nuevos", () => {
    window.history.replaceState(null, "", "/admin/faenas")
    const { result } = renderHook(() => useHighlightSaved())
    result.current("ws-1")
    expect(router.refresh).not.toHaveBeenCalled()
    expect(router.push).not.toHaveBeenCalled()
  })

  it("sin id (la acción no lo devolvió) no navega", () => {
    const { result } = renderHook(() => useHighlightSaved())
    result.current(undefined)
    result.current("")
    result.current(null)
    result.current(42)
    expect(router.replace).not.toHaveBeenCalled()
  })

  it("devuelve la misma función entre renders", () => {
    const { result, rerender } = renderHook(() => useHighlightSaved())
    const first = result.current
    rerender()
    expect(result.current).toBe(first)
  })
})
