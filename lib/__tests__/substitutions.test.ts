import path from "node:path"
import { PGlite } from "@electric-sql/pglite"
import { eq } from "drizzle-orm"
import { drizzle } from "drizzle-orm/pglite"
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest"
import { migratePGlite } from "@/lib/testing/pglite-migrate"
import * as schema from "@/db/schema"

const pg = new PGlite()
const inMemoryDb = drizzle(pg, { schema })
const testGlobal = globalThis as typeof globalThis & { __db?: typeof inMemoryDb }
// @ts-expect-error PGlite compatibility
testGlobal.__db = inMemoryDb

vi.mock("@/db", () => ({
  get db() {
    return testGlobal.__db
  },
}))

vi.mock("@/lib/logger", () => ({
  logger: {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  },
}))

const auditSpy = vi.hoisted(() => ({ fail: false }))

vi.mock("@/lib/audit", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/audit")>()
  return {
    ...actual,
    recordAudit: (...args: Parameters<typeof actual.recordAudit>) => {
      if (auditSpy.fail) return Promise.reject(new Error("auditoría caída"))
      return actual.recordAudit(...args)
    },
  }
})

await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))

afterAll(async () => {
  delete testGlobal.__db
  await pg.close()
})

const ADMIN_ID = "u-sub-admin"
const ORIGINAL_USER = "u-orig-1"

/** Quien crea con `admin:manage_admins` y alcance global: sin techo. */
const FULL_GRANT = {
  ceiling: { canManageAdmins: true, permissionNames: new Set<string>() },
  canAssignWorksite: () => true,
}

/** Quien crea con `admin:users` a secas: sólo concede lo que ejerce. */
function grantWithout(permissionNames: string[] = [], worksiteIds?: string[]) {
  return {
    ceiling: { canManageAdmins: false, permissionNames: new Set(permissionNames) },
    canAssignWorksite: (worksiteId: string) => worksiteIds === undefined || worksiteIds.includes(worksiteId),
  }
}

beforeEach(async () => {
  auditSpy.fail = false
  await inMemoryDb.delete(schema.auditLog)
  await inMemoryDb.delete(schema.worksiteUsers)
  await inMemoryDb.delete(schema.userRoles)
  await inMemoryDb.delete(schema.userInvitations)
  await inMemoryDb.delete(schema.rolePermissions)
  await inMemoryDb.delete(schema.permissions)
  await inMemoryDb.delete(schema.roles)
  await inMemoryDb.delete(schema.worksites)
  await inMemoryDb.delete(schema.users)

  await inMemoryDb.insert(schema.users).values({
    id: ADMIN_ID,
    name: "Jefe Prevencion",
    email: "jefe@example.test",
    hashedPassword: "x",
  })

  await inMemoryDb.insert(schema.users).values({
    id: ORIGINAL_USER,
    name: "Prevencionista Titular",
    email: "titular@example.test",
    hashedPassword: "x",
  })

  await inMemoryDb.insert(schema.roles).values({
    id: "r-prevencionista",
    name: "prevencionista",
    label: "Prevencionista",
  })

  await inMemoryDb.insert(schema.userRoles).values({
    userId: ORIGINAL_USER,
    roleId: "r-prevencionista",
  })
})

describe("Substitutions Service (R7)", () => {
  it("crea una cuenta temporal de reemplazo heredando roles del titular", async () => {
    const { createTemporarySubstituteUser, listActiveSubstitutions } = await import("@/lib/services/substitutions")
    const { hashInvitationToken } = await import("@/lib/auth/bootstrap")
    const { isPasswordSetupPending } = await import("@/lib/auth/password-setup")

    const tempUser = await createTemporarySubstituteUser({
      name: "Reemplazo Temporal",
      email: "reemplazo@example.test",
      substituteForUserId: ORIGINAL_USER,
      validUntilDays: 15,
    }, ADMIN_ID, FULL_GRANT)

    expect(tempUser!.isTemporary).toBe(true)
    expect(tempUser!.substituteForUserId).toBe(ORIGINAL_USER)
    expect(tempUser!.validUntil).toBeDefined()
    expect(isPasswordSetupPending(tempUser!.hashedPassword)).toBe(true)

    const activeList = await listActiveSubstitutions()
    expect(activeList).toHaveLength(1)
    expect(activeList[0]!.user.email).toBe("reemplazo@example.test")

    // Verificar que heredó el rol
    const roles = await inMemoryDb.select().from(schema.userRoles).where(eq(schema.userRoles.userId, tempUser!.id))
    expect(roles).toHaveLength(1)
    expect(roles[0]!.roleId).toBe("r-prevencionista")

    const [invitation] = await inMemoryDb.select().from(schema.userInvitations).where(eq(schema.userInvitations.email, tempUser!.email))
    expect(invitation).toMatchObject({
      name: tempUser!.name,
      invitedByUserId: ADMIN_ID,
      roleIdsJson: JSON.stringify(["r-prevencionista"]),
    })
    expect(Date.parse(invitation!.expiresAt)).toBe(Date.parse(tempUser!.validUntil!))
    expect(invitation!.tokenHash).toBe(hashInvitationToken(tempUser!.invitationToken))
  })

  it("rechaza crear la suplencia de un administrador sin admin:manage_admins", async () => {
    const { createTemporarySubstituteUser } = await import("@/lib/services/substitutions")

    await inMemoryDb.insert(schema.roles).values({ id: "rol-admin", name: "administrador", label: "Administrador" })
    await inMemoryDb.insert(schema.userRoles).values({ userId: ORIGINAL_USER, roleId: "rol-admin" })

    await expect(createTemporarySubstituteUser({
      name: "Suplente Escalador",
      email: "escalador@example.test",
      substituteForUserId: ORIGINAL_USER,
      validUntilDays: 90,
    }, ADMIN_ID, grantWithout())).rejects.toThrow(/Solo un administrador/)

    // La transacción revierte: ni usuario temporal ni invitación quedan creados.
    const leftovers = await inMemoryDb.select().from(schema.users).where(eq(schema.users.email, "escalador@example.test"))
    expect(leftovers).toHaveLength(0)
    const invitations = await inMemoryDb.select().from(schema.userInvitations).where(eq(schema.userInvitations.email, "escalador@example.test"))
    expect(invitations).toHaveLength(0)

    // Con el permiso sí se permite.
    const allowed = await createTemporarySubstituteUser({
      name: "Suplente Legitimo",
      email: "legitimo@example.test",
      substituteForUserId: ORIGINAL_USER,
      validUntilDays: 90,
    }, ADMIN_ID, FULL_GRANT)
    expect(allowed!.isTemporary).toBe(true)
  })

  it("UIUX-04: rechaza heredar un rol cuyos permisos quien crea no tiene", async () => {
    const { createTemporarySubstituteUser } = await import("@/lib/services/substitutions")

    await inMemoryDb.insert(schema.permissions).values([
      { id: "p-confirm", name: "billing:confirm_payments", module: "billing" },
      { id: "p-stock", name: "warehouse:view_stock", module: "warehouse" },
    ])
    await inMemoryDb.insert(schema.roles).values({ id: "r-jefa", name: "jefa_chome", label: "Jefa Chome" })
    await inMemoryDb.insert(schema.rolePermissions).values([
      { roleId: "r-jefa", permissionId: "p-confirm" },
      { roleId: "r-jefa", permissionId: "p-stock" },
    ])
    await inMemoryDb.insert(schema.userRoles).values({ userId: ORIGINAL_USER, roleId: "r-jefa" })

    // Secretaría: `admin:users` y ver stock, pero no confirmar pagos.
    await expect(createTemporarySubstituteUser({
      name: "Suplente Jefa",
      email: "suplente-jefa@example.test",
      substituteForUserId: ORIGINAL_USER,
      validUntilDays: 30,
    }, ADMIN_ID, grantWithout(["admin:users", "warehouse:view_stock"])))
      .rejects.toThrow(/Jefa Chome \(incluye billing:confirm_payments\)/)

    const leftovers = await inMemoryDb.select().from(schema.users).where(eq(schema.users.email, "suplente-jefa@example.test"))
    expect(leftovers).toHaveLength(0)
    const invitations = await inMemoryDb.select().from(schema.userInvitations).where(eq(schema.userInvitations.email, "suplente-jefa@example.test"))
    expect(invitations).toHaveLength(0)

    // Quien ejerce todos los permisos del rol sí puede crearla.
    const allowed = await createTemporarySubstituteUser({
      name: "Suplente Jefa",
      email: "suplente-jefa@example.test",
      substituteForUserId: ORIGINAL_USER,
      validUntilDays: 30,
    }, ADMIN_ID, grantWithout(["admin:users", "warehouse:view_stock", "billing:confirm_payments"]))
    const inherited = await inMemoryDb.select().from(schema.userRoles).where(eq(schema.userRoles.userId, allowed!.id))
    expect(inherited.map((row) => row.roleId).sort()).toEqual(["r-jefa", "r-prevencionista"])
  })

  it("UIUX-04: rechaza la suplencia de un titular con faenas fuera del alcance de quien crea", async () => {
    const { createTemporarySubstituteUser, SUBSTITUTE_WORKSITE_SCOPE_MESSAGE } = await import("@/lib/services/substitutions")

    await inMemoryDb.insert(schema.worksites).values([
      { id: "ws-propia", name: "Faena Propia", code: "SUB-PROPIA" },
      { id: "ws-ajena", name: "Faena Ajena", code: "SUB-AJENA" },
    ])
    await inMemoryDb.insert(schema.worksiteUsers).values([
      { userId: ORIGINAL_USER, worksiteId: "ws-propia", isPrimary: true },
      { userId: ORIGINAL_USER, worksiteId: "ws-ajena", isPrimary: false },
    ])

    await expect(createTemporarySubstituteUser({
      name: "Suplente Ajeno",
      email: "suplente-ajeno@example.test",
      substituteForUserId: ORIGINAL_USER,
      validUntilDays: 30,
    }, ADMIN_ID, grantWithout(["admin:users"], ["ws-propia"]))).rejects.toThrow(SUBSTITUTE_WORKSITE_SCOPE_MESSAGE)

    const leftovers = await inMemoryDb.select().from(schema.users).where(eq(schema.users.email, "suplente-ajeno@example.test"))
    expect(leftovers).toHaveLength(0)

    const allowed = await createTemporarySubstituteUser({
      name: "Suplente Ajeno",
      email: "suplente-ajeno@example.test",
      substituteForUserId: ORIGINAL_USER,
      validUntilDays: 30,
    }, ADMIN_ID, grantWithout(["admin:users"], ["ws-propia", "ws-ajena"]))
    const worksites = await inMemoryDb.select().from(schema.worksiteUsers).where(eq(schema.worksiteUsers.userId, allowed!.id))
    expect(worksites.map((row) => row.worksiteId).sort()).toEqual(["ws-ajena", "ws-propia"])
  })

  it("rechaza reactivar una suplencia de administrador sin admin:manage_admins", async () => {
    const { createTemporarySubstituteUser, extendTemporarySubstituteValidity, revokeTemporarySubstitute } = await import("@/lib/services/substitutions")

    await inMemoryDb.insert(schema.roles).values({ id: "rol-admin", name: "administrador", label: "Administrador" })
    await inMemoryDb.insert(schema.userRoles).values({ userId: ORIGINAL_USER, roleId: "rol-admin" })

    const tempUser = await createTemporarySubstituteUser({
      name: "Suplente Admin",
      email: "suplente-admin@example.test",
      substituteForUserId: ORIGINAL_USER,
      validUntilDays: 7,
    }, ADMIN_ID, FULL_GRANT)
    await revokeTemporarySubstitute(tempUser!.id, ADMIN_ID)

    await expect(extendTemporarySubstituteValidity(tempUser!.id, 30, ADMIN_ID, false)).rejects.toThrow(/Solo un administrador/)

    const [stillRevoked] = await inMemoryDb.select().from(schema.users).where(eq(schema.users.id, tempUser!.id))
    expect(stillRevoked!.isActive).toBe(false)
  })

  it("permite extender vigencia y revocar la cuenta", async () => {
    const { createTemporarySubstituteUser, extendTemporarySubstituteValidity, revokeTemporarySubstitute } = await import("@/lib/services/substitutions")

    const tempUser = await createTemporarySubstituteUser({
      name: "Reemplazo 2",
      email: "reemplazo2@example.test",
      substituteForUserId: ORIGINAL_USER,
      validUntilDays: 7,
    }, ADMIN_ID, FULL_GRANT)

    const extended = await extendTemporarySubstituteValidity(tempUser!.id, 10, ADMIN_ID, true)
    expect(extended!.isActive).toBe(true)

    const revoked = await revokeTemporarySubstitute(tempUser!.id, ADMIN_ID)
    expect(revoked!.isActive).toBe(false)
  })

  it("desactiva cuentas temporales vencidas automáticamente", async () => {
    const { expireLapsedTemporaryUsers } = await import("@/lib/services/substitutions")

    // Insertar cuenta vencida
    const pastDate = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()
    await inMemoryDb.insert(schema.users).values({
      id: "u-expired-1",
      name: "Usuario Vencido",
      email: "vencido@example.test",
      hashedPassword: "x",
      isActive: true,
      isTemporary: true,
      validUntil: pastDate,
      substituteForUserId: ORIGINAL_USER,
    })

    const res = await expireLapsedTemporaryUsers()
    expect(res.expiredCount).toBe(1)

    const [user] = await inMemoryDb.select().from(schema.users).where(eq(schema.users.id, "u-expired-1"))
    expect(user!.isActive).toBe(false)
  })

  it("niega el snapshot RBAC de una suplencia vencida aunque el cron no haya corrido", async () => {
    const { getUserRbacById } = await import("@/lib/auth/rbac")
    await inMemoryDb.insert(schema.users).values({
      id: "u-expired-auth",
      name: "Suplente vencido",
      email: "vencido-auth@example.test",
      hashedPassword: "x",
      isActive: true,
      isTemporary: true,
      validUntil: new Date(Date.now() - 1_000).toISOString(),
    })
    await inMemoryDb.insert(schema.userRoles).values({ userId: "u-expired-auth", roleId: "r-prevencionista" })

    await expect(getUserRbacById("u-expired-auth", true)).resolves.toBeNull()
  })

  it("deja la fila de auditoría al crear la suplencia", async () => {
    const { createTemporarySubstituteUser } = await import("@/lib/services/substitutions")

    const tempUser = await createTemporarySubstituteUser({
      name: "Reemplazo Auditado",
      email: "auditado@example.test",
      substituteForUserId: ORIGINAL_USER,
      validUntilDays: 15,
    }, ADMIN_ID, FULL_GRANT)

    const [audit] = await inMemoryDb.select().from(schema.auditLog)
      .where(eq(schema.auditLog.entityId, tempUser!.id))
    expect(audit).toMatchObject({
      userId: ADMIN_ID,
      userEmail: "jefe@example.test",
      action: "create",
      entityType: "user",
    })
    expect(JSON.parse(audit!.newState!)).toMatchObject({
      email: "auditado@example.test",
      validUntil: tempUser!.validUntil,
      isActive: true,
      substituteForUserId: ORIGINAL_USER,
      roles: ["r-prevencionista"],
    })
    expect(audit!.reason).toMatch(/Prevencionista Titular/)

    auditSpy.fail = true
    await expect(createTemporarySubstituteUser({
      name: "Suplente Sin Auditoría",
      email: "sin-auditoria@example.test",
      substituteForUserId: ORIGINAL_USER,
      validUntilDays: 15,
    }, ADMIN_ID, FULL_GRANT)).rejects.toThrow(/auditoría caída/)
    auditSpy.fail = false

    const leftovers = await inMemoryDb.select().from(schema.users)
      .where(eq(schema.users.email, "sin-auditoria@example.test"))
    expect(leftovers).toHaveLength(0)
  })

  it("deja la fila de auditoría al extender la vigencia", async () => {
    const { createTemporarySubstituteUser, extendTemporarySubstituteValidity } = await import("@/lib/services/substitutions")

    const tempUser = await createTemporarySubstituteUser({
      name: "Reemplazo Extendido",
      email: "extendido@example.test",
      substituteForUserId: ORIGINAL_USER,
      validUntilDays: 7,
    }, ADMIN_ID, FULL_GRANT)

    await extendTemporarySubstituteValidity(tempUser!.id, 10, ADMIN_ID, true)

    const audits = await inMemoryDb.select().from(schema.auditLog)
      .where(eq(schema.auditLog.entityId, tempUser!.id))
    const extended = audits.find((row) => row.reason?.includes("Vigencia extendida"))
    expect(extended).toMatchObject({ userId: ADMIN_ID, action: "update", entityType: "user" })
    expect(JSON.parse(extended!.oldState!)).toMatchObject({ validUntil: tempUser!.validUntil })
    expect(JSON.parse(extended!.newState!)).toMatchObject({
      isActive: true,
      substituteForUserId: ORIGINAL_USER,
      roles: ["r-prevencionista"],
    })
    expect(Date.parse(JSON.parse(extended!.newState!).validUntil)).toBeGreaterThan(Date.parse(tempUser!.validUntil!))
  })

  it("deja la fila de auditoría al revocar la suplencia", async () => {
    const { createTemporarySubstituteUser, revokeTemporarySubstitute } = await import("@/lib/services/substitutions")

    const tempUser = await createTemporarySubstituteUser({
      name: "Reemplazo Revocado",
      email: "revocado@example.test",
      substituteForUserId: ORIGINAL_USER,
      validUntilDays: 15,
    }, ADMIN_ID, FULL_GRANT)

    await revokeTemporarySubstitute(tempUser!.id, ADMIN_ID)

    const audits = await inMemoryDb.select().from(schema.auditLog)
      .where(eq(schema.auditLog.entityId, tempUser!.id))
    const revoked = audits.find((row) => row.reason?.includes("revocada"))
    expect(revoked).toMatchObject({ userId: ADMIN_ID, action: "update", entityType: "user" })
    expect(JSON.parse(revoked!.oldState!)).toMatchObject({ isActive: true, substituteForUserId: ORIGINAL_USER })
    expect(JSON.parse(revoked!.newState!)).toMatchObject({
      isActive: false,
      substituteForUserId: ORIGINAL_USER,
      roles: ["r-prevencionista"],
    })
  })

  it("deja la fila de auditoría al vencer una cuenta temporal", async () => {
    const { expireLapsedTemporaryUsers } = await import("@/lib/services/substitutions")

    await inMemoryDb.insert(schema.users).values({
      id: "u-expired-audit",
      name: "Suplente Vencido",
      email: "vencido-audit@example.test",
      hashedPassword: "x",
      isActive: true,
      isTemporary: true,
      validUntil: new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString(),
      substituteForUserId: ORIGINAL_USER,
    })
    await inMemoryDb.insert(schema.userRoles).values({ userId: "u-expired-audit", roleId: "r-prevencionista" })

    await expireLapsedTemporaryUsers()

    const [audit] = await inMemoryDb.select().from(schema.auditLog)
      .where(eq(schema.auditLog.entityId, "u-expired-audit"))
    expect(audit).toMatchObject({ userId: null, userEmail: "sistema@chome.cl", action: "update", entityType: "user" })
    expect(JSON.parse(audit!.oldState!)).toMatchObject({ isActive: true, substituteForUserId: ORIGINAL_USER })
    expect(JSON.parse(audit!.newState!)).toMatchObject({ isActive: false, roles: ["r-prevencionista"] })
  })
})
