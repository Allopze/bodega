import { beforeEach, describe, expect, it, vi } from "vitest"

const mockRequirePermission = vi.fn()
const mockRequireRecord = vi.fn()
const mockRedirect = vi.fn((url: string) => { throw new Error(`REDIRECT:${url}`) })
const mockNotFound = vi.fn(() => { throw new Error("NOT_FOUND") })

vi.mock("next/navigation", () => ({
  redirect: (url: string) => mockRedirect(url),
  notFound: () => mockNotFound(),
}))
vi.mock("@/lib/auth/can", () => ({ requirePermission: (...args: unknown[]) => mockRequirePermission(...args) }))
vi.mock("@/lib/routing/require-record", () => ({ requireRecord: (...args: unknown[]) => mockRequireRecord(...args) }))

import Layout from "./layout"

const params = (origen: string, id = "load-1") => Promise.resolve({ origen, id })

// TRV-14: la existencia de una carga no se puede sondear sin el permiso de verla.
describe("layout de la ficha de carga", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockRequirePermission.mockResolvedValue({ user: { id: "u-1" } })
    mockRequireRecord.mockResolvedValue(undefined)
  })

  it("sin permiso redirige a /forbidden y no consulta si el registro existe", async () => {
    mockRequirePermission.mockRejectedValue(new Error("Forbidden"))
    await expect(Layout({ children: null, params: params("factura") })).rejects.toThrow("REDIRECT:/forbidden")
    expect(mockRequireRecord).not.toHaveBeenCalled()
  })

  it("con permiso comprueba que el registro exista (404 real)", async () => {
    await Layout({ children: "ficha", params: params("terreno") })
    expect(mockRequirePermission).toHaveBeenCalledWith("combustibles:view", expect.any(String))
    expect(mockRequireRecord).toHaveBeenCalledTimes(1)
  })

  it("un origen desconocido sigue siendo 404", async () => {
    await expect(Layout({ children: null, params: params("otro") })).rejects.toThrow("NOT_FOUND")
    expect(mockRequireRecord).not.toHaveBeenCalled()
  })
})
