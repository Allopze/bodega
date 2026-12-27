/**
 * Administrar usuarios no alcanza para entrar como un trabajador: ni asociando su ficha a una cuenta propia, ni
 * cambiando el correo con que recupera la contraseña, ni leyendo el enlace de su invitación.
 */
import path from "node:path"
import { PGlite } from "@electric-sql/pglite"
import { and, eq, isNull } from "drizzle-orm"
import { drizzle } from "drizzle-orm/pglite"
import type { Session } from "next-auth"
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import * as schema from "@/db/schema"
import { SYSTEM_PERMISSIONS, SYSTEM_ROLE_PERMISSIONS, SYSTEM_ROLES } from "@/lib/auth/system-rbac"
import { HR_OPEN_WORKSITE, hrSession, hrUserId, hrWorkerId, seedHrFixture, type HrCastKey } from "@/lib/testing/hr-fixture"
import { migratePGlite } from "@/lib/testing/pglite-migrate"

const current = vi.hoisted(() => ({ session: null as unknown }))
const sendInvitationEmail = vi.hoisted(() => vi.fn())
vi.mock("@/lib/auth/auth", () => ({ auth: async () => current.session }))
vi.mock("@/lib/email/smtp", () => ({ getAppBaseUrl: () => "http://localhost", sendInvitationEmail }))
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }))
vi.mock("next/headers", () => ({ headers: async () => new Headers() }))

const pg = new PGlite()
const testDb = drizzle(pg, { schema })
const testGlobal = globalThis as typeof globalThis & { __db?: typeof testDb }
// @ts-expect-error PGlite es compatible en tiempo de ejecución
testGlobal.__db = testDb

const roleId = (name: string) => SYSTEM_ROLES.find((role) => role.name === name)!.id
const PENDING = "u-pendiente"

/** Una cuenta que administra usuarios, con los permisos reales de su rol y los que se sumen. */
function sessionOf(role: string, extra: string[] = []): Session {
  const names = new Map(SYSTEM_PERMISSIONS.map((permission) => [permission.id, permission.name]))
  const permissions = SYSTEM_ROLE_PERMISSIONS.filter((grant) => grant.roleId === roleId(role)).map((grant) => names.get(grant.permissionId)!)
  const base = hrSession("admin")
  return { ...base, user: { ...base.user, id: "u-quien-administra", roles: [role], permissions: [...permissions, ...extra], isGlobal: true } }
}

beforeAll(async () => {
  await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))
  await seedHrFixture(testDb)
  await testDb.insert(schema.users).values([
    { id: "u-quien-administra", name: "Quien Administra", email: "administra@hr.test", hashedPassword: "hash" },
    { id: "u-jefatura", name: "Jefa Prueba", email: "jefa@hr.test", hashedPassword: "hash" },
    { id: PENDING, name: "Pedro Lagos", email: "pedro@hr.test", hashedPassword: "pending-password:x" },
  ])
  await testDb.insert(schema.userRoles).values([
    { userId: "u-jefatura", roleId: roleId("jefa_chome") }, { userId: PENDING, roleId: roleId("trabajador") },
  ])
})
afterAll(async () => {
  delete testGlobal.__db
  await pg.close()
})
beforeEach(() => {
  current.session = sessionOf("secretaria")
  sendInvitationEmail.mockReset().mockResolvedValue({ sent: true })
})

async function account(id: string) {
  const [row] = await testDb.select().from(schema.users).where(eq(schema.users.id, id))
  return row!
}

/** Lo que envía «Editar usuario» sin tocar nada, más los cambios. */
async function editForm(id: string, role: string, changes: Record<string, string> = {}) {
  const row = await account(id)
  const form = new FormData()
  for (const [key, value] of Object.entries({
    id, name: row.name, email: row.email, isActive: "on", workerId: row.workerId ?? "", roleIds: roleId(role),
    worksiteId: HR_OPEN_WORKSITE, primaryWorksiteId: HR_OPEN_WORKSITE, ...changes,
  })) form.set(key, value)
  return form
}
const update = async (id: string, role: string, changes?: Record<string, string>) =>
  (await import("./update")).updateUser({ ok: false }, await editForm(id, role, changes))

const newAccount = (workerId: string) => {
  const form = new FormData()
  for (const [key, value] of Object.entries({
    email: "casilla.propia@correo.test", roleIds: roleId("trabajador"), workerId, expiresInDays: "7", isActive: "on",
    worksiteId: HR_OPEN_WORKSITE, primaryWorksiteId: HR_OPEN_WORKSITE,
  })) form.set(key, value)
  return form
}

describe("asociar una cuenta a un trabajador", () => {
  it.each(["secretaria", "prevencionista"])("%s no crea ni invita una cuenta con la ficha de otra persona", async (role) => {
    current.session = sessionOf(role)
    const { createUser } = await import("./create")
    const { inviteUser } = await import("./invite")
    for (const action of [createUser, inviteUser]) {
      const result = await action({ ok: false }, newAccount(hrWorkerId("pedro")))
      expect(result.fieldErrors?.workerId?.[0]).toContain("Sólo un administrador")
    }
    expect(await testDb.select().from(schema.userInvitations)).toEqual([])
    expect(sendInvitationEmail).not.toHaveBeenCalled()
  })

  it("Secretaría no la cambia ni la quita, y al guardar lo demás la conserva", async () => {
    for (const workerId of [hrWorkerId("pedro"), ""]) {
      expect((await update(hrUserId("ana"), "trabajador", { workerId })).fieldErrors?.workerId?.[0]).toContain("Sólo un administrador")
    }
    expect(await update(hrUserId("ana"), "trabajador", { name: "Ana Soto Pino" })).toMatchObject({ ok: true })
    expect(await account(hrUserId("ana"))).toMatchObject({ name: "Ana Soto Pino", workerId: hrWorkerId("ana") })
  })

  it("un administrador sí, y también Recursos Humanos si administra usuarios", async () => {
    current.session = sessionOf("gerente_legal_rrhh", ["admin:users"])
    expect(await update(PENDING, "trabajador", { workerId: hrWorkerId("pedro") })).toMatchObject({ ok: true })
    expect((await account(PENDING)).workerId).toBe(hrWorkerId("pedro"))
    current.session = sessionOf("administrador")
    expect(await update(PENDING, "trabajador", { workerId: "" })).toMatchObject({ ok: true })
    expect((await account(PENDING)).workerId).toBeNull()
  })
})

describe("cambiar el correo de una cuenta", () => {
  it("Secretaría no cambia el de un trabajador ni el de Recursos Humanos, con o sin ficha", async () => {
    const attempts: [HrCastKey, string, string][] = [
      ["ana", "trabajador", "es de un trabajador"], ["paula", "gerente_legal_rrhh", "datos laborales de otras personas"],
    ]
    for (const [key, role, reason] of attempts) {
      const result = await update(hrUserId(key), role, { email: "otra.casilla@correo.test" })
      expect(result.fieldErrors?.email?.[0]).toContain(reason)
      expect((await account(hrUserId(key))).email).toBe(`${key}@hr.test`)
    }
    await testDb.update(schema.users).set({ workerId: null, isActive: false }).where(eq(schema.users.id, hrUserId("paula")))
    expect((await update(hrUserId("paula"), "gerente_legal_rrhh", { email: "otra.casilla@correo.test" })).fieldErrors?.email).toBeDefined()
    await testDb.update(schema.users).set({ workerId: hrWorkerId("paula"), isActive: true }).where(eq(schema.users.id, hrUserId("paula")))
  })

  it("sigue corrigiendo el de las demás cuentas, y un administrador cualquiera", async () => {
    expect(await update("u-jefatura", "jefa_chome", { email: "jefatura@hr.test" })).toMatchObject({ ok: true })
    current.session = sessionOf("administrador")
    expect(await update(hrUserId("ana"), "trabajador", { email: "ana.soto@hr.test" })).toMatchObject({ ok: true })
    expect((await account(hrUserId("ana"))).email).toBe("ana.soto@hr.test")
  })
})

describe("reenviar la invitación de un trabajador", () => {
  it("si el correo no sale, el enlace sólo se muestra a quien puede asociar la cuenta", async () => {
    sendInvitationEmail.mockResolvedValue({ sent: false })
    const { resendInvitation } = await import("./invitations")
    const live = async () => (await testDb.select().from(schema.userInvitations).where(and(
      eq(schema.userInvitations.workerId, hrWorkerId("pedro")), isNull(schema.userInvitations.replacedAt),
    )))[0]!
    const resend = async () => {
      const form = new FormData()
      form.set("id", (await live()).id)
      return resendInvitation({ ok: false }, form)
    }
    await testDb.insert(schema.userInvitations).values({
      id: "inv-pedro", email: "pedro.lagos@correo.test", workerId: hrWorkerId("pedro"), tokenHash: "hash-pedro",
      roleIdsJson: "[]", worksiteAssignmentsJson: "[]", expiresAt: "2099-01-01T00:00:00Z",
    })

    const hidden = await resend()
    expect(hidden.ok).toBe(true)
    expect(hidden.data).toBeUndefined()
    expect(hidden.message).toContain("pide a un administrador")

    current.session = sessionOf("administrador")
    expect((await resend()).data).toMatchObject({ inviteUrl: expect.stringContaining("token=") })
  })
})
