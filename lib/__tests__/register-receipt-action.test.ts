/**
 * Unit tests for registerReceipt action — access control and validation.
 *
 * Uses the same pattern as other action tests: mock auth + service layer,
 * verify each guard in the action fires correctly.
 */

import { describe, it, expect, vi, beforeEach } from "vitest"
import type { Session } from "next-auth"

const mockAuthFn = vi.hoisted(() => vi.fn())
const mockRegisterReceipt = vi.hoisted(() => vi.fn())
const mockRedirect = vi.hoisted(() => vi.fn(() => ({ ok: true, message: "redirect" })))
const mockDbState = vi.hoisted(() => ({
  order: { id: "oc-1", worksiteId: "ws-1" } as { id: string; worksiteId: string } | undefined,
}))

// El guard de módulo consulta `system_settings` en cada verificación de permiso
// (CO-007). Estas pruebas mockean sólo las tablas de su caso, así que se
// declara aquí que ningún módulo está apagado; el guard tiene sus propias
// regresiones en lib/__tests__/module-toggles.test.ts.
vi.mock("@/lib/services/module-toggles", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/services/module-toggles")>()),
  assertPermissionModuleEnabled: vi.fn(async () => {}),
  assertRouteModuleEnabled: vi.fn(async () => {}),
  getNavigationToggleState: vi.fn(async () => ({ enabledModuleIds: new Set<string>(), disabledSubmoduleHrefs: new Set<string>() })),
}))

vi.mock("@/lib/auth/auth", () => ({ auth: mockAuthFn }))
vi.mock("@/lib/services/receiving", () => ({ registerReceiptOnce: mockRegisterReceipt }))
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn() }))
vi.mock("next/navigation", () => ({ redirect: mockRedirect }))
vi.mock("@/db", () => ({
  db: {
    query: {
      purchaseOrders: {
        findFirst: vi.fn(() => mockDbState.order),
      },
    },
  },
}))

import { registerReceiptAction } from "@/app/(app)/recepcion/actions"

function makeSession(overrides: Partial<Session["user"]> = {}): Session {
  return {
    expires: "2099-01-01",
    user: {
      id: "user-1",
      email: "admin@test.cl",
      name: "Admin",
      roles: ["administrador"],
      permissions: ["receiving:register_faena", "receiving:register_office"],
      worksiteIds: ["ws-1"],
      primaryWorksiteId: "ws-1",
      avatarColor: "#000",
      isActive: true,
      ...overrides,
    },
  }
}

function makeFormData(overrides: Record<string, string> = {}): FormData {
  const fd = new FormData()
  fd.set("purchaseOrderId", "oc-1")
  fd.set("stage", "office")
  fd.set("itemsJson", JSON.stringify([
    { purchaseOrderItemId: "poi-1", quantityReceived: 10 },
  ]))
  for (const [k, v] of Object.entries(overrides)) {
    if (v === "") fd.delete(k)
    else fd.set(k, v)
  }
  return fd
}

describe("registerReceiptAction", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockDbState.order = { id: "oc-1", worksiteId: "ws-1" }
  })

  it("returns error if user lacks permission", async () => {
    mockAuthFn.mockResolvedValueOnce(makeSession({ permissions: [] }))
    const res = await registerReceiptAction({ ok: false, message: "" }, makeFormData())
    expect(res.ok).toBe(false)
    expect(res.message).toMatch(/permisos/i)
    expect(mockRegisterReceipt).not.toHaveBeenCalled()
  })

  it("returns error if items JSON is invalid", async () => {
    mockAuthFn.mockResolvedValueOnce(makeSession())
    const fd = makeFormData({ itemsJson: "{bad" })
    const res = await registerReceiptAction({ ok: false, message: "" }, fd)
    expect(res.ok).toBe(false)
    expect(res.message).toContain("ítems")
    expect(mockRegisterReceipt).not.toHaveBeenCalled()
  })

  it("returns error if Zod validation fails", async () => {
    mockAuthFn.mockResolvedValueOnce(makeSession())
    const fd = makeFormData({ purchaseOrderId: "" })
    const res = await registerReceiptAction({ ok: false, message: "" }, fd)
    expect(res.ok).toBe(false)
    expect(res.fieldErrors).toBeDefined()
    expect(mockRegisterReceipt).not.toHaveBeenCalled()
  })

  it("F41: con todas las cantidades en 0 dice qué falta, no «Revisa los datos de recepción»", async () => {
    mockAuthFn.mockResolvedValueOnce(makeSession())
    const res = await registerReceiptAction({ ok: false, message: "" }, makeFormData({ itemsJson: "[]" }))
    expect(res.ok).toBe(false)
    expect(res.message).toBe("Ingresa al menos una cantidad (recibida, rechazada o dañada)")
    expect(mockRegisterReceipt).not.toHaveBeenCalled()

    mockAuthFn.mockResolvedValueOnce(makeSession())
    const zeros = await registerReceiptAction({ ok: false, message: "" }, makeFormData({
      itemsJson: JSON.stringify([{ purchaseOrderItemId: "poi-1", quantityReceived: 0, quantityRejected: 0, quantityDamaged: 0 }]),
    }))
    expect(zeros.message).toBe("Ingresa al menos una cantidad (recibida, rechazada o dañada)")
    expect(mockRegisterReceipt).not.toHaveBeenCalled()
  })

  it("F41: un rechazo total (recibido en 0) sigue siendo una cantidad que registrar", async () => {
    mockAuthFn.mockResolvedValueOnce(makeSession())
    mockRegisterReceipt.mockResolvedValueOnce({ receiptId: "rec-rej", replayed: false })
    await registerReceiptAction({ ok: false, message: "" }, makeFormData({
      itemsJson: JSON.stringify([{ purchaseOrderItemId: "poi-1", quantityReceived: 0, quantityRejected: 3 }]),
    }))
    expect(mockRegisterReceipt).toHaveBeenCalled()
  })

  it("propagates service error", async () => {
    mockAuthFn.mockResolvedValueOnce(makeSession())
    mockRegisterReceipt.mockRejectedValueOnce(new Error("OC no encontrada"))
    const res = await registerReceiptAction({ ok: false, message: "" }, makeFormData())
    expect(res.ok).toBe(false)
    expect(res.message).toContain("OC no encontrada")
  })

  it("registers receipt successfully", async () => {
    mockAuthFn.mockResolvedValueOnce(makeSession())
    mockRegisterReceipt.mockResolvedValueOnce({ receiptId: "rec-1", replayed: false })
    const res = await registerReceiptAction({ ok: false, message: "" }, makeFormData())
    expect(res).toBeUndefined()
    expect(mockRegisterReceipt).toHaveBeenCalledWith(expect.any(Object), "all")
    expect(mockRedirect).toHaveBeenCalledWith("/recepcion/rec-1")
  })

  it("pasa el id de envío del formulario y, si era un reintento ya registrado, abre esa recepción", async () => {
    mockAuthFn.mockResolvedValueOnce(makeSession())
    mockRegisterReceipt.mockResolvedValueOnce({ receiptId: "rec-previa", replayed: true })
    const res = await registerReceiptAction({ ok: false, message: "" }, makeFormData({ clientSubmissionId: "V1StGXR8_Z5jdHi6B-myT" }))
    expect(res).toBeUndefined()
    expect(mockRegisterReceipt).toHaveBeenCalledWith(expect.objectContaining({ clientSubmissionId: "V1StGXR8_Z5jdHi6B-myT" }), "all")
    expect(mockRedirect).toHaveBeenCalledWith("/recepcion/rec-previa")
  })

  it("un id de envío con forma rara no viaja: se registra sin deduplicar", async () => {
    mockAuthFn.mockResolvedValueOnce(makeSession())
    mockRegisterReceipt.mockResolvedValueOnce({ receiptId: "rec-2", replayed: false })
    await registerReceiptAction({ ok: false, message: "" }, makeFormData({ clientSubmissionId: "'; drop table receipts --" }))
    expect(mockRegisterReceipt).toHaveBeenCalledWith(expect.objectContaining({ clientSubmissionId: null }), "all")
  })

  it("checks faena-stage permission vs office", async () => {
    // User only has office permission
    mockAuthFn.mockResolvedValueOnce(makeSession({ permissions: ["receiving:register_office"] }))
    const fd = makeFormData({ stage: "faena" })
    const res = await registerReceiptAction({ ok: false, message: "" }, fd)
    expect(res.ok).toBe(false)
    expect(res.message).toContain("permisos")
    expect(mockRegisterReceipt).not.toHaveBeenCalled()
  })
})
