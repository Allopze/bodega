/**
 * Unit tests for fleet admin settings action.
 */

import { describe, it, expect, vi, beforeEach } from "vitest"

const mockRequirePermission = vi.hoisted(() => vi.fn())
const mockRecordAudit = vi.hoisted(() => vi.fn())
const mockGetFleetAdminSettings = vi.hoisted(() => vi.fn())
const mockUpdateSystemSettingNumber = vi.hoisted(() => vi.fn())
const tx = vi.hoisted(() => ({ execute: vi.fn(async () => undefined) }))
const mockTransaction = vi.hoisted(() => vi.fn())

vi.mock("@/db", () => ({ db: { transaction: mockTransaction } }))

vi.mock("@/lib/auth/can", () => ({
  requirePermission: mockRequirePermission,
}))
vi.mock("@/lib/audit", () => ({
  recordAudit: mockRecordAudit,
}))
vi.mock("@/lib/services/system-settings", () => ({
  getFleetAdminSettings: mockGetFleetAdminSettings,
  updateSystemSettingNumber: mockUpdateSystemSettingNumber,
}))
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn() }))

import { saveFleetAdminSettingsAction } from "@/app/(app)/admin/flota-catalogos/actions"
import type { ActionState } from "@/lib/validation/masters"

const prevState: ActionState = { ok: false, message: "" }

function makeSession() {
  return {
    expires: "2099-01-01",
    user: {
      id: "user-1",
      email: "admin@test.cl",
      name: "Admin",
      roles: ["administrador"],
      permissions: ["admin:fleet_catalog"],
      worksiteIds: [],
      primaryWorksiteId: "",
      avatarColor: "#000",
      isActive: true,
    },
  }
}

describe("saveFleetAdminSettingsAction", () => {
  beforeEach(() => {
    vi.resetAllMocks()
    tx.execute.mockResolvedValue(undefined)
    // La transacción simulada ejecuta el callback con el `tx` y propaga su error (como un ROLLBACK).
    mockTransaction.mockImplementation(async (callback: (executor: unknown) => Promise<unknown>) => callback(tx))
  })

  it("requires admin:fleet_catalog", async () => {
    mockRequirePermission.mockRejectedValueOnce(new Error("No permission"))
    const fd = new FormData(); fd.set("warningDays", "30"); fd.set("defaultVehicleStatus", "operativo")
    const res = await saveFleetAdminSettingsAction(prevState, fd)
    expect(res.ok).toBe(false)
    expect(res.message).toContain("Sin permisos")
  })

  it("rejects warning days outside the allowed range", async () => {
    mockRequirePermission.mockResolvedValueOnce(makeSession())
    const fd = new FormData(); fd.set("warningDays", "0"); fd.set("defaultVehicleStatus", "operativo")
    const res = await saveFleetAdminSettingsAction(prevState, fd)
    expect(res.ok).toBe(false)
    // El error va en el campo que lo causa, no en un aviso genérico.
    expect(res.fieldErrors?.warningDays?.[0]).toContain("días de aviso")
  })

  it("un campo vacío es un error del campo, no un guardado en cero", async () => {
    mockRequirePermission.mockResolvedValueOnce(makeSession())
    const fd = new FormData(); fd.set("warningDays", "")
    const res = await saveFleetAdminSettingsAction(prevState, fd)
    expect(res.ok).toBe(false)
    expect(res.fieldErrors?.warningDays?.[0]).toBe("Indica los días de aviso, de 1 a 365")
  })

  it("persists and audits the warning days; the default vehicle status is retired (2026-12-02)", async () => {
    mockRequirePermission.mockResolvedValueOnce(makeSession())
    mockGetFleetAdminSettings.mockResolvedValueOnce({
      warningDays: 30,
      defaultVehicleStatus: "operativo",
    })

    const fd = new FormData(); fd.set("warningDays", "45"); fd.set("defaultVehicleStatus", "mantencion")
    const res = await saveFleetAdminSettingsAction(prevState, fd)
    expect(res.ok).toBe(true)
    expect(mockUpdateSystemSettingNumber).toHaveBeenCalledWith({
      key: "fleet.document.warning_days",
      value: 45,
      min: 1,
      max: 365,
    }, tx)
    expect(mockRecordAudit).toHaveBeenCalledWith(expect.objectContaining({
      entityType: "fleet_admin_setting",
      newState: { warningDays: 45 },
    }), tx)
  })

  it("TRV-6: la clave, la lectura del «antes» y la auditoría comparten UNA transacción", async () => {
    mockRequirePermission.mockResolvedValueOnce(makeSession())
    mockGetFleetAdminSettings.mockResolvedValueOnce({ warningDays: 30, defaultVehicleStatus: "operativo" })

    const fd = new FormData(); fd.set("warningDays", "45"); fd.set("defaultVehicleStatus", "mantencion")
    await saveFleetAdminSettingsAction(prevState, fd)

    expect(mockTransaction).toHaveBeenCalledTimes(1)
    expect(tx.execute).toHaveBeenCalledTimes(1)
    expect(mockGetFleetAdminSettings).toHaveBeenCalledWith(tx)
    expect(mockUpdateSystemSettingNumber).toHaveBeenCalledTimes(1)
    for (const call of mockUpdateSystemSettingNumber.mock.calls) expect(call[1]).toBe(tx)
  })

  it("TRV-6: si falla la escritura no se audita y el guardado informa el error (la transacción revierte)", async () => {
    mockRequirePermission.mockResolvedValueOnce(makeSession())
    mockGetFleetAdminSettings.mockResolvedValueOnce({ warningDays: 30, defaultVehicleStatus: "operativo" })
    mockUpdateSystemSettingNumber.mockRejectedValueOnce(new Error("falló la escritura"))

    const fd = new FormData(); fd.set("warningDays", "45"); fd.set("defaultVehicleStatus", "mantencion")
    const res = await saveFleetAdminSettingsAction(prevState, fd)

    expect(res.ok).toBe(false)
    expect(mockRecordAudit).not.toHaveBeenCalled()
  })
})
