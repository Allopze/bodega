/**
 * Acciones de Suplencias: extender y revocar escriben sobre un `userId` que llega
 * del cliente. Como editar, activar o borrar en Usuarios, sólo valen dentro de
 * las faenas de quien administra, y extender respeta el mismo tope de días que
 * la creación.
 */
import { beforeEach, describe, expect, it, vi } from "vitest"

const mockCanManageUserInAdminScope = vi.hoisted(() => vi.fn(async () => true))
const mockExtend = vi.hoisted(() => vi.fn(async () => ({})))
const mockRevoke = vi.hoisted(() => vi.fn(async () => ({})))
const session = { user: { id: "admin-faena", name: "Admin Faena" } }

vi.mock("@/db", () => ({ db: {} }))
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }))
vi.mock("@/lib/email/smtp", () => ({ getAppBaseUrl: vi.fn(), sendInvitationEmail: vi.fn() }))
vi.mock("@/lib/auth/can", () => ({
  guardPermission: vi.fn(async () => ({ session, error: null })),
  can: vi.fn(() => false),
}))
vi.mock("@/lib/auth/admin-user-scope", () => ({ canManageUserInAdminScope: mockCanManageUserInAdminScope }))
vi.mock("@/lib/services/substitutions", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/services/substitutions")>(),
  createTemporarySubstituteUser: vi.fn(),
  extendTemporarySubstituteValidity: mockExtend,
  revokeTemporarySubstitute: mockRevoke,
}))

import {
  extendTemporarySubstituteAction,
  revokeTemporarySubstituteAction,
} from "@/app/(app)/admin/suplencias/actions"

describe("Suplencias: alcance y tope de días", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockCanManageUserInAdminScope.mockResolvedValue(true)
  })

  it("no extiende la suplencia de un usuario fuera de las faenas de quien administra", async () => {
    mockCanManageUserInAdminScope.mockResolvedValue(false)

    const result = await extendTemporarySubstituteAction({ userId: "temp-otra-faena", additionalDays: 15 })

    expect(result.ok).toBe(false)
    expect(mockCanManageUserInAdminScope).toHaveBeenCalledWith({}, session, "temp-otra-faena")
    expect(mockExtend).not.toHaveBeenCalled()
  })

  it("no revoca la suplencia de un usuario fuera de las faenas de quien administra", async () => {
    mockCanManageUserInAdminScope.mockResolvedValue(false)

    const result = await revokeTemporarySubstituteAction("temp-otra-faena")

    expect(result.ok).toBe(false)
    expect(mockRevoke).not.toHaveBeenCalled()
  })

  it.each([36500, 0, -100000, 1.5])("rechaza extender %s días: el tope es el de la creación (1 a 90)", async (days) => {
    const result = await extendTemporarySubstituteAction({ userId: "temp-1", additionalDays: days })

    expect(result).toEqual({ ok: false, message: "La extensión debe ser de 1 a 90 días." })
    expect(mockExtend).not.toHaveBeenCalled()
  })

  it("dentro del alcance y del tope, extiende y revoca", async () => {
    await expect(extendTemporarySubstituteAction({ userId: "temp-1", additionalDays: 15 }))
      .resolves.toMatchObject({ ok: true })
    expect(mockExtend).toHaveBeenCalledWith("temp-1", 15, "admin-faena", false)

    await expect(revokeTemporarySubstituteAction("temp-1")).resolves.toMatchObject({ ok: true })
    expect(mockRevoke).toHaveBeenCalledWith("temp-1", "admin-faena")
  })
})
