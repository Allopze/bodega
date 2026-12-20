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
const mockCreate = vi.hoisted(() => vi.fn(async () => ({
  id: "sub-1",
  name: "Suplente",
  email: "suplente@example.test",
  invitationToken: "tok",
})))
const session = {
  user: {
    id: "admin-faena",
    name: "Admin Faena",
    roles: ["admin_faena"],
    isGlobal: false,
    worksiteIds: ["ws-propia"],
    permissions: ["admin:users", "warehouse:view_stock"],
  },
}

vi.mock("@/db", () => ({ db: {} }))
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }))
vi.mock("@/lib/email/smtp", () => ({
  getAppBaseUrl: vi.fn(() => "https://plataforma.test"),
  sendInvitationEmail: vi.fn(async () => ({ sent: true })),
}))
vi.mock("@/lib/auth/can", () => ({
  guardPermission: vi.fn(async () => ({ session, error: null })),
  can: vi.fn(() => false),
}))
vi.mock("@/lib/auth/admin-user-scope", () => ({ canManageUserInAdminScope: mockCanManageUserInAdminScope }))
vi.mock("@/lib/services/substitutions", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/services/substitutions")>(),
  createTemporarySubstituteUser: mockCreate,
  extendTemporarySubstituteValidity: mockExtend,
  revokeTemporarySubstitute: mockRevoke,
}))

import {
  createTemporarySubstituteAction,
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

describe("Suplencias: crear mide alcance y techo como crear un usuario (UIUX-04)", () => {
  const input = {
    substituteForUserId: "titular-1",
    name: "Suplente Uno",
    email: "suplente@example.test",
    validUntilDays: 30,
  }

  beforeEach(() => {
    vi.clearAllMocks()
    mockCanManageUserInAdminScope.mockResolvedValue(true)
  })

  it("no crea la suplencia de un titular fuera de las faenas de quien administra", async () => {
    mockCanManageUserInAdminScope.mockResolvedValue(false)

    const result = await createTemporarySubstituteAction(input)

    expect(result).toEqual({ ok: false, message: "No tienes acceso para crear la suplencia de este usuario" })
    expect(mockCanManageUserInAdminScope).toHaveBeenCalledWith({}, session, "titular-1")
    expect(mockCreate).not.toHaveBeenCalled()
  })

  it("entrega al servicio el techo de concesión y el alcance de faena de quien crea", async () => {
    await expect(createTemporarySubstituteAction(input)).resolves.toMatchObject({ ok: true })

    expect(mockCreate).toHaveBeenCalledTimes(1)
    const [data, actorId, grant] = mockCreate.mock.calls[0] as unknown as [
      unknown,
      string,
      { ceiling: { canManageAdmins: boolean; permissionNames: ReadonlySet<string> }; canAssignWorksite: (id: string) => boolean },
    ]
    expect(data).toEqual(input)
    expect(actorId).toBe("admin-faena")
    expect(grant.ceiling.canManageAdmins).toBe(false)
    expect([...grant.ceiling.permissionNames].sort()).toEqual(["admin:users", "warehouse:view_stock"])
    expect(grant.canAssignWorksite("ws-propia")).toBe(true)
    expect(grant.canAssignWorksite("ws-ajena")).toBe(false)
  })

  it("rechaza datos inválidos sin llegar al servicio", async () => {
    const result = await createTemporarySubstituteAction({ ...input, validUntilDays: 365 })

    expect(result.ok).toBe(false)
    expect(mockCanManageUserInAdminScope).not.toHaveBeenCalled()
    expect(mockCreate).not.toHaveBeenCalled()
  })

  it("dice cada dato inválido bajo su campo y todos a la vez (D2), no en un aviso que los junta", async () => {
    const result = await createTemporarySubstituteAction({ name: "x", email: "no-es-correo", substituteForUserId: "", validUntilDays: 365 })

    expect(result.ok).toBe(false)
    expect(result.message).toBeUndefined()
    expect(result.fieldErrors).toEqual({
      name: ["Escribe un nombre de 3 a 100 caracteres"],
      email: ["Escribe un correo válido"],
      substituteForUserId: ["Selecciona al titular que se reemplaza"],
      validUntilDays: ["La vigencia debe ser de 1 a 90 días"],
    })
  })

  it("un correo ya registrado vuelve bajo el campo Correo", async () => {
    mockCreate.mockRejectedValueOnce(new Error("Este correo ya está registrado."))

    const result = await createTemporarySubstituteAction(input)

    expect(result).toMatchObject({
      ok: false,
      message: "Este correo ya está registrado.",
      fieldErrors: { email: ["Este correo ya está registrado."] },
    })
  })
})
