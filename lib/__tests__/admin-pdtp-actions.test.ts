/**
 * Unit tests for PDTP catalog admin actions.
 */

import { describe, it, expect, vi, beforeEach } from "vitest"

const mockRequirePermission = vi.hoisted(() => vi.fn())
const mockRecordAudit = vi.hoisted(() => vi.fn())
const mockUpsertResponsible = vi.hoisted(() => vi.fn())
const mockUpsertSheet = vi.hoisted(() => vi.fn())
const mockParseDefaultScopeRoles = vi.hoisted(() => vi.fn((_raw: unknown, registry: string[]) => registry.slice(0, 1)))
const mockSetResponsibleActive = vi.hoisted(() => vi.fn())
const mockSetSheetActive = vi.hoisted(() => vi.fn())

vi.mock("@/lib/auth/can", () => ({
  requirePermission: mockRequirePermission,
}))
vi.mock("@/lib/audit", () => ({
  recordAudit: mockRecordAudit,
}))
vi.mock("@/lib/services/pdtp/admin-catalogs", () => ({
  upsertPdtpResponsible: mockUpsertResponsible,
  upsertPdtpSheet: mockUpsertSheet,
  parseDefaultScopeRoles: mockParseDefaultScopeRoles,
  listRoleSlugs: vi.fn(() => ["administrador", "prevencionista", "jefe_terreno"]),
  setPdtpResponsibleActive: mockSetResponsibleActive,
  setPdtpSheetActive: mockSetSheetActive,
}))
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn() }))

import {
  savePdtpResponsibleAction,
  savePdtpSheetAction,
  togglePdtpResponsibleActiveAction,
  togglePdtpSheetActiveAction,
} from "@/app/(app)/admin/pdtp-catalogos/actions"
import type { ActionState } from "@/lib/validation/masters"

const prevState: ActionState = { ok: false, message: "" }

function makeSession() {
  return {
    expires: "2099-01-01",
    user: {
      id: "user-1",
      email: "admin@test.cl",
      name: "Admin",
      roles: ["prevencionista"],
      permissions: ["admin:pdtp_catalog"],
      worksiteIds: [],
      primaryWorksiteId: "",
      avatarColor: "#000",
      isActive: true,
    },
  }
}

describe("savePdtpResponsibleAction", () => {
  beforeEach(() => vi.resetAllMocks())

  it("requires admin:pdtp_catalog", async () => {
    mockRequirePermission.mockRejectedValueOnce(new Error("No permission"))
    const fd = new FormData(); fd.set("slug", "x"); fd.set("displayName", "X"); fd.set("kind", "role")
    const res = await savePdtpResponsibleAction(prevState, fd)
    expect(res.ok).toBe(false)
    expect(res.message).toContain("Sin permisos")
  })

  it("rejects missing display name", async () => {
    mockRequirePermission.mockResolvedValueOnce(makeSession())
    const fd = new FormData(); fd.set("slug", "x"); fd.set("kind", "role")
    const res = await savePdtpResponsibleAction(prevState, fd)
    expect(res.ok).toBe(false)
    // Desde L6 el error viaja en el campo (todos a la vez), no en un mensaje suelto.
    expect(res.fieldErrors?.displayName?.[0]).toContain("nombre del responsable")
  })

  it("upserts and audits as pdtp_responsible", async () => {
    mockRequirePermission.mockResolvedValueOnce(makeSession())
    mockUpsertResponsible.mockResolvedValueOnce({
      slug: "x", displayName: "X", kind: "role", roleName: null, notes: null,
    })
    const fd = new FormData()
    fd.set("slug", "x")
    fd.set("displayName", "X")
    fd.set("kind", "role")
    const res = await savePdtpResponsibleAction(prevState, fd)
    expect(res.ok).toBe(true)
    expect(mockUpsertResponsible).toHaveBeenCalledWith(expect.objectContaining({
      displayName: "X", kind: "role",
    }))
    expect(mockRecordAudit).toHaveBeenCalledWith(expect.objectContaining({
      entityType: "pdtp_responsible",
      entityId: "x",
    }))
  })
})

describe("savePdtpSheetAction", () => {
  beforeEach(() => vi.resetAllMocks())

  it("requires admin:pdtp_catalog", async () => {
    mockRequirePermission.mockRejectedValueOnce(new Error("No permission"))
    const fd = new FormData()
    fd.set("code", "C"); fd.set("label", "L"); fd.set("area", "A")
    const res = await savePdtpSheetAction(prevState, fd)
    expect(res.ok).toBe(false)
    expect(res.message).toContain("Sin permisos")
  })

  it("rejects missing code", async () => {
    mockRequirePermission.mockResolvedValueOnce(makeSession())
    const fd = new FormData(); fd.set("label", "L"); fd.set("area", "A")
    const res = await savePdtpSheetAction(prevState, fd)
    expect(res.ok).toBe(false)
    expect(res.fieldErrors?.code?.[0]).toContain("código de la hoja")
  })

  it("calls parseDefaultScopeRoles and audits properly", async () => {
    mockRequirePermission.mockResolvedValueOnce(makeSession())
    mockUpsertSheet.mockResolvedValueOnce({
      id: "sht-1", code: "HOJA-1", label: "Hoja 1", area: "Operacional", defaultScopeRoles: ["administrador"],
    })
    const fd = new FormData()
    fd.set("code", "HOJA-1")
    fd.set("label", "Hoja 1")
    fd.set("area", "Operacional")
    fd.set("defaultScopeRoles", "administrador,prevencionista")

    const res = await savePdtpSheetAction(prevState, fd)

    expect(res.ok).toBe(true)
    expect(mockParseDefaultScopeRoles).toHaveBeenCalledTimes(1)
    expect(mockUpsertSheet).toHaveBeenCalledWith(expect.objectContaining({
      code: "HOJA-1",
      defaultScopeRoles: expect.any(Array),
    }))
    expect(mockRecordAudit).toHaveBeenCalledWith(expect.objectContaining({
      entityType: "pdtp_sheet",
      entityId: "sht-1",
    }))
  })
})

describe("togglePdtpResponsibleActiveAction", () => {
  beforeEach(() => vi.resetAllMocks())

  it("deactivates a responsible", async () => {
    mockRequirePermission.mockResolvedValueOnce(makeSession())
    mockSetResponsibleActive.mockResolvedValueOnce({
      row: { slug: "x", displayName: "X", kind: "role", roleName: null, notes: null, isActive: false },
      previousIsActive: true,
    })
    const fd = new FormData(); fd.set("slug", "x"); fd.set("activate", "false")
    const res = await togglePdtpResponsibleActiveAction(prevState, fd)
    expect(res.ok).toBe(true)
    expect(mockRecordAudit).toHaveBeenCalledWith(expect.objectContaining({
      entityType: "pdtp_responsible",
      entityId: "x",
      oldState: { isActive: true },
      newState: { isActive: false },
    }))
  })

  it("reactivates a responsible", async () => {
    mockRequirePermission.mockResolvedValueOnce(makeSession())
    mockSetResponsibleActive.mockResolvedValueOnce({
      row: { slug: "x", displayName: "X", kind: "role", roleName: null, notes: null, isActive: true },
      previousIsActive: false,
    })
    const fd = new FormData(); fd.set("slug", "x"); fd.set("activate", "true")
    const res = await togglePdtpResponsibleActiveAction(prevState, fd)
    expect(res.ok).toBe(true)
    expect(mockRecordAudit).toHaveBeenCalledWith(expect.objectContaining({
      oldState: { isActive: false },
      newState: { isActive: true },
    }))
  })
})

describe("togglePdtpSheetActiveAction", () => {
  beforeEach(() => vi.resetAllMocks())

  it("deactivates a sheet", async () => {
    mockRequirePermission.mockResolvedValueOnce(makeSession())
    mockSetSheetActive.mockResolvedValueOnce({
      row: { id: "sht-1", code: "HOJA-1", label: "Hoja 1", area: "Op", defaultScopeRoles: [], isActive: false },
      previousIsActive: true,
    })
    const fd = new FormData(); fd.set("id", "sht-1"); fd.set("activate", "false")
    const res = await togglePdtpSheetActiveAction(prevState, fd)
    expect(res.ok).toBe(true)
    expect(mockRecordAudit).toHaveBeenCalledWith(expect.objectContaining({
      entityType: "pdtp_sheet",
      entityId: "sht-1",
      oldState: { isActive: true },
      newState: { isActive: false },
    }))
  })

  it("reactivates a sheet", async () => {
    mockRequirePermission.mockResolvedValueOnce(makeSession())
    mockSetSheetActive.mockResolvedValueOnce({
      row: { id: "sht-2", code: "HOJA-2", label: "Hoja 2", area: "Admin", defaultScopeRoles: [], isActive: true },
      previousIsActive: false,
    })
    const fd = new FormData(); fd.set("id", "sht-2"); fd.set("activate", "true")
    const res = await togglePdtpSheetActiveAction(prevState, fd)
    expect(res.ok).toBe(true)
    expect(mockRecordAudit).toHaveBeenCalledWith(expect.objectContaining({
      entityType: "pdtp_sheet",
      entityId: "sht-2",
      oldState: { isActive: false },
      newState: { isActive: true },
    }))
  })
})
