/**
 * UIUX-04: el techo de concesión tiene que llegar a las tres acciones, no sólo
 * existir en el helper. Esto cubre el cableado: que `createUser`, `updateUser` e
 * `inviteUser` pasen el conjunto efectivo del actor a la validación, que la
 * edición de la propia ficha se rechace antes de escribir y que la UI reciba el
 * mismo predicado (la UI refleja; el servidor decide).
 */
import { beforeEach, describe, expect, it, vi } from "vitest"

const mockRequirePermission = vi.hoisted(() => vi.fn())
const mockCanManageUserInAdminScope = vi.hoisted(() => vi.fn(() => true))
const mockUserHasAdministratorRole = vi.hoisted(() => vi.fn(() => false))
const mockValidateRoleWorksiteRules = vi.hoisted(() => vi.fn<() => unknown>(() => null))
const mockValidatePermissionRules = vi.hoisted(() => vi.fn<() => unknown>(() => null))
const mockUserGrantIds = vi.hoisted(() => vi.fn(() => ({ roleIds: ["rol-jefa"], permissionIds: ["p-bil-pay"] })))
const mockFindFirstUser = vi.hoisted(() => vi.fn())
const mockRecordAudit = vi.hoisted(() => vi.fn())
const mockInsertValues = vi.hoisted(() => vi.fn())

vi.mock("@/db", () => {
  const db = {
    query: {
      users: { findFirst: mockFindFirstUser },
      userInvitations: { findFirst: vi.fn() },
      roles: { findMany: vi.fn(() => []) },
      permissions: { findMany: vi.fn(() => []) },
      workers: { findFirst: vi.fn() },
    },
    insert: vi.fn(() => ({ values: mockInsertValues })),
    update: vi.fn(() => ({ set: vi.fn(() => ({ where: vi.fn(() => ({ returning: vi.fn(() => []) })) })) })),
    delete: vi.fn(() => ({ where: vi.fn() })),
    transaction: vi.fn(async (fn: (tx: unknown) => unknown) => fn(db)),
    select: vi.fn(() => ({ from: vi.fn(() => ({ innerJoin: vi.fn(() => ({ where: vi.fn(() => Promise.resolve([])) })) })) })),
  }
  return { db }
})

vi.mock("@/lib/auth/can", () => ({
  requirePermission: mockRequirePermission,
  canAccessWorksite: vi.fn(() => true),
  can: vi.fn(() => false),
}))
vi.mock("@/lib/auth/admin-user-scope", () => ({ canManageUserInAdminScope: mockCanManageUserInAdminScope }))
vi.mock("@/lib/auth/rbac", () => ({ clearUserRbacCache: vi.fn() }))
vi.mock("@/lib/audit", () => ({ recordAudit: mockRecordAudit, recordStatusChange: vi.fn() }))
vi.mock("@/lib/email/smtp", () => ({
  getAppBaseUrl: vi.fn(() => "http://localhost:3000"),
  sendInvitationEmail: vi.fn(() => Promise.resolve({ sent: true })),
}))
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }))
vi.mock("@/lib/id", () => ({ nanoid: vi.fn(() => "uid-test") }))
vi.mock("@/lib/auth/bootstrap", () => ({
  generateInvitationToken: vi.fn(() => "token"),
  hashInvitationToken: vi.fn(() => "hash"),
}))
vi.mock("@/lib/auth/password-setup", () => ({
  createPendingPasswordMarker: vi.fn(() => "pending-password:test"),
  isPasswordSetupPending: vi.fn(() => true),
  displayNameFromEmail: vi.fn((email: string) => email.split("@")[0]),
}))
vi.mock("../actions.helpers", () => ({
  SELF_ACCOUNT_GUARD_MESSAGE: "No puedes desactivar tu propia cuenta. Pídeselo a otro administrador.",
  SELF_EDIT_GUARD_MESSAGE: "Tu propia ficha la edita otro administrador. Tu contraseña y tus avisos se cambian en Mi perfil.",
  buildWorksiteAssignments: vi.fn(() => []),
  validateWorksiteAssignmentScope: vi.fn(() => null),
  validateRoleWorksiteRules: mockValidateRoleWorksiteRules,
  validatePermissionRules: mockValidatePermissionRules,
  canManageAdministratorRole: vi.fn(() => false),
  userGrantIds: mockUserGrantIds,
  userHasAdministratorRole: mockUserHasAdministratorRole,
  uniqueIds: (ids: string[]) => [...new Set(ids)],
  hashStr: vi.fn(() => 42),
}))
vi.mock("./worker-association", () => ({
  validateWorkerAssociation: vi.fn(async () => ({ worker: null, error: null })),
}))

import { createUser } from "./create"
import { updateUser } from "./update"
import { inviteUser } from "./invite"
import type { ActionState } from "@/lib/validation/masters"

const prevState: ActionState = { ok: false, message: "" }

function secretariaSession(overrides: Record<string, unknown> = {}) {
  return {
    expires: "2099-01-01",
    user: {
      id: "user-secretaria",
      email: "secretaria@chome.cl",
      name: "Secretaría",
      roles: ["secretaria"],
      permissions: ["admin:users", "admin:worksites", "admin:workers"],
      worksiteIds: [],
      primaryWorksiteId: null,
      avatarColor: null,
      isActive: true,
      isGlobal: true,
      ...overrides,
    },
  }
}

function formData(fields: Record<string, string> = {}): FormData {
  const fd = new FormData()
  fd.set("name", "Nueva Persona")
  fd.set("email", "nueva@chome.cl")
  fd.set("roleIds", "rol-jefa")
  fd.set("expiresInDays", "7")
  fd.set("isActive", "on")
  for (const [key, value] of Object.entries(fields)) fd.set(key, value)
  return fd
}

describe("el techo llega a las acciones", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockRequirePermission.mockResolvedValue(secretariaSession())
    mockFindFirstUser.mockResolvedValue(undefined)
    mockValidateRoleWorksiteRules.mockReturnValue(null)
    mockValidatePermissionRules.mockReturnValue(null)
    mockUserGrantIds.mockReturnValue({ roleIds: ["rol-jefa"], permissionIds: ["p-bil-pay"] })
    mockUserHasAdministratorRole.mockReturnValue(false)
  })

  it("createUser valida contra el conjunto efectivo del actor, no contra «es administrador»", async () => {
    await createUser(prevState, formData())

    expect(mockValidateRoleWorksiteRules).toHaveBeenCalledWith(
      ["rol-jefa"],
      [],
      { canManageAdmins: false, permissionNames: new Set(["admin:users", "admin:worksites", "admin:workers"]) },
    )
    expect(mockValidatePermissionRules).toHaveBeenCalledWith(
      [],
      { canManageAdmins: false, permissionNames: new Set(["admin:users", "admin:worksites", "admin:workers"]) },
    )
  })

  it("inviteUser valida contra el conjunto efectivo del actor", async () => {
    await inviteUser(prevState, formData())

    expect(mockValidateRoleWorksiteRules).toHaveBeenCalledWith(
      ["rol-jefa"],
      [],
      { canManageAdmins: false, permissionNames: new Set(["admin:users", "admin:worksites", "admin:workers"]) },
    )
  })

  it("updateUser mide sólo lo que se concede: le pasa los roles y permisos que la ficha ya tiene", async () => {
    mockFindFirstUser.mockResolvedValueOnce({
      id: "u-1", name: "Otra Persona", email: "otra@chome.cl",
      isActive: true, emailNotifications: true, workerId: null,
    })

    await updateUser(prevState, formData({ id: "u-1", email: "otra@chome.cl" }))

    expect(mockValidateRoleWorksiteRules).toHaveBeenCalledWith(
      ["rol-jefa"],
      [],
      { canManageAdmins: false, permissionNames: new Set(["admin:users", "admin:worksites", "admin:workers"]) },
      ["rol-jefa"],
    )
    expect(mockValidatePermissionRules).toHaveBeenCalledWith(
      [],
      { canManageAdmins: false, permissionNames: new Set(["admin:users", "admin:worksites", "admin:workers"]) },
      ["p-bil-pay"],
    )
  })

  it("updateUser rechaza editar la propia ficha sin escribir nada", async () => {
    const res = await updateUser(prevState, formData({ id: "user-secretaria", email: "secretaria@chome.cl" }))

    expect(res.ok).toBe(false)
    // El aviso dice lo que pasó (editar) y adónde ir, no «desactivar».
    expect(res.message).toBe("Tu propia ficha la edita otro administrador. Tu contraseña y tus avisos se cambian en Mi perfil.")
    expect(mockValidateRoleWorksiteRules).not.toHaveBeenCalled()
    expect(mockInsertValues).not.toHaveBeenCalled()
    expect(mockRecordAudit).not.toHaveBeenCalled()
  })

  it("updateUser propaga el rechazo del techo como error de campo", async () => {
    mockFindFirstUser.mockResolvedValueOnce({
      id: "u-1", name: "Otra Persona", email: "otra@chome.cl",
      isActive: true, emailNotifications: true, workerId: null,
    })
    mockValidateRoleWorksiteRules.mockReturnValueOnce({
      ok: false,
      fieldErrors: { roleIds: ["Solo puedes asignar roles cuyos permisos también tengas: Jefatura"] },
    })

    const res = await updateUser(prevState, formData({ id: "u-1", email: "otra@chome.cl" }))

    expect(res.ok).toBe(false)
    expect(res.fieldErrors?.roleIds?.[0]).toContain("Solo puedes asignar roles cuyos permisos también tengas")
    expect(mockInsertValues).not.toHaveBeenCalled()
  })
})
