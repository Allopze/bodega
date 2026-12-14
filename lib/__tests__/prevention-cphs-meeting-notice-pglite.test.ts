/**
 * PV-9b (F48, D9): convocar una sesión avisa a los integrantes con cuenta y `cphs:view` y devuelve quiénes no tienen cuenta.
 * Dueños reales (`resolveWorksiteOwners` sin mock), sembrados con roles; sólo se intercepta el envío.
 */
import path from "node:path"
import { PGlite } from "@electric-sql/pglite"
import { inArray } from "drizzle-orm"
import { drizzle } from "drizzle-orm/pglite"
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest"
import { migratePGlite } from "@/lib/testing/pglite-migrate"
import * as schema from "@/db/schema"

const pg = new PGlite()
const inMemoryDb = drizzle(pg, { schema })
const testGlobal = globalThis as typeof globalThis & { __db?: typeof inMemoryDb }
// @ts-expect-error PGlite compatibility
testGlobal.__db = inMemoryDb

vi.mock("@/db", () => ({ get db() { return testGlobal.__db } }))
vi.mock("@/lib/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }))

const mocks = vi.hoisted(() => ({
  createNotifications: vi.fn(async (..._args: unknown[]) => {}),
  ownersFail: false,
}))
vi.mock("@/lib/services/notifications", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/services/notifications")>()),
  createNotifications: mocks.createNotifications,
}))
vi.mock("@/lib/services/notification-owners", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/services/notification-owners")>()
  return {
    ...actual,
    resolveWorksiteOwners: (...args: Parameters<typeof actual.resolveWorksiteOwners>) => {
      if (mocks.ownersFail) throw new Error("no se pudo leer a los titulares")
      return actual.resolveWorksiteOwners(...args)
    },
  }
})

await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))
const cphs = await import("@/lib/services/prevention-cphs")
afterAll(async () => { delete testGlobal.__db; await pg.close() })

const WS = "ws-nt-1"
const VIEW = "prevention:cphs:view"
const MANAGE = "prevention:cphs:manage"
const ACCESS = { userId: "u-conv", scope: { mode: "all" as const, ids: [] as [] }, permissions: [VIEW, MANAGE] }

const noticeCalls = () => mocks.createNotifications.mock.calls
  .map((call) => call as unknown as [string[], { title: string; dedupeKey?: string; entityHref?: string; type: string }])
  .filter(([, payload]) => payload.dedupeKey?.startsWith("cphs-meeting-convened:"))

beforeEach(async () => {
  mocks.ownersFail = false
  // Todo lo que cuelga de personas, faenas y roles (comité, sesiones, bitácora); lo sembrado por la migración queda.
  await pg.exec("TRUNCATE TABLE users, worksites, workers, roles, permissions CASCADE")
  await inMemoryDb.insert(schema.worksites).values({ id: WS, name: "Faena NT", code: "FNT", isActive: true })
  await inMemoryDb.insert(schema.workers).values([
    { id: "w-conv", rut: "10000000-1", firstName: "Carla", lastName: "Convoca", worksiteId: WS },
    { id: "w-ana", rut: "11111111-1", firstName: "Ana", lastName: "Pérez", worksiteId: WS },
    { id: "w-beto", rut: "22222222-2", firstName: "Beto", lastName: "Rojas", worksiteId: WS },
    { id: "w-eva", rut: "33333333-3", firstName: "Eva", lastName: "Soto", worksiteId: WS },
    { id: "w-ines", rut: "44444444-4", firstName: "Inés", lastName: "Vega", worksiteId: WS },
  ] as never)
  await inMemoryDb.insert(schema.users).values([
    { id: "u-conv", name: "Carla Convoca", email: "conv@nt.test", hashedPassword: "x", isActive: true, workerId: "w-conv" },
    // Integrante con cuenta y acceso al comité.
    { id: "u-ana", name: "Ana Pérez", email: "ana@nt.test", hashedPassword: "x", isActive: true, workerId: "w-ana" },
    // Integrante con cuenta pero sin acceso al comité.
    { id: "u-beto", name: "Beto Rojas", email: "beto@nt.test", hashedPassword: "x", isActive: true, workerId: "w-beto" },
    // Integrante con cuenta desactivada.
    { id: "u-ines", name: "Inés Vega", email: "ines@nt.test", hashedPassword: "x", isActive: false, workerId: "w-ines" },
    // Con acceso al comité pero no integra: no se le avisa.
    { id: "u-ajeno", name: "Prevencionista", email: "prev@nt.test", hashedPassword: "x", isActive: true },
  ])
  await inMemoryDb.insert(schema.permissions).values([VIEW, MANAGE].map((name) => ({ id: `perm-${name}`, name, module: "prevention" })))
  await inMemoryDb.insert(schema.roles).values([
    { id: "role-nt-view", name: "nt_view", label: "Ve el comité", isGlobal: false },
    { id: "role-nt-view-global", name: "nt_view_global", label: "Ve el comité (todas)", isGlobal: true },
    { id: "role-nt-manage", name: "nt_manage", label: "Convoca", isGlobal: false },
  ])
  await inMemoryDb.insert(schema.rolePermissions).values([
    { roleId: "role-nt-view", permissionId: `perm-${VIEW}` },
    { roleId: "role-nt-view-global", permissionId: `perm-${VIEW}` },
    { roleId: "role-nt-manage", permissionId: `perm-${MANAGE}` },
  ])
  await inMemoryDb.insert(schema.userRoles).values([
    { userId: "u-conv", roleId: "role-nt-manage" }, { userId: "u-conv", roleId: "role-nt-view" },
    { userId: "u-ana", roleId: "role-nt-view" },
    { userId: "u-ines", roleId: "role-nt-view" },
    { userId: "u-ajeno", roleId: "role-nt-view-global" },
  ])
  await inMemoryDb.insert(schema.worksiteUsers).values(["u-conv", "u-ana", "u-ines"].map((userId) => ({ userId, worksiteId: WS })))
  await inMemoryDb.insert(schema.preventionCommittees).values({ id: "c-nt", worksiteId: WS, name: "CPHS Faena NT", constitutedOn: "2026-01-10", mandateEndsOn: "2028-01-10", createdByUserId: "u-conv" })
  await inMemoryDb.insert(schema.preventionCommitteeMembers).values([
    { id: "m-conv", committeeId: "c-nt", workerId: "w-conv", representation: "company", seat: "titular" },
    { id: "m-ana", committeeId: "c-nt", workerId: "w-ana", representation: "company", seat: "suplente" },
    { id: "m-beto", committeeId: "c-nt", workerId: "w-beto", representation: "workers", seat: "titular" },
    { id: "m-eva", committeeId: "c-nt", workerId: "w-eva", representation: "workers", seat: "suplente" },
    { id: "m-ines", committeeId: "c-nt", workerId: "w-ines", representation: "workers", seat: "suplente" },
  ])
  mocks.createNotifications.mockClear()
})

const input = { committeeId: "c-nt", meetingType: "ordinary", scheduledFor: "2027-02-10T14:00:00.000Z", agenda: "Revisión de los accidentes del mes y de las medidas." }

describe("convocar una sesión avisa a los integrantes (PV-9b, D9)", () => {
  it("avisa sólo a quien integra el comité, tiene cuenta y puede abrirlo; el resto vuelve como «sin cuenta»", async () => {
    const meeting = await cphs.scheduleCommitteeMeeting(input, ACCESS)

    expect(meeting).toMatchObject({ meetingType: "ordinary", notified: 1 })
    // Sin cuenta (Eva), sin acceso (Beto) y con la cuenta desactivada (Inés): hay que avisarles por fuera. Quien convoca no aparece.
    expect(meeting.withoutAccount).toEqual(["Rojas, Beto", "Soto, Eva", "Vega, Inés"])
    expect(meeting.noticeFailed).toBeUndefined()

    await vi.waitFor(() => expect(noticeCalls()).toHaveLength(1))
    const [recipients, payload] = noticeCalls()[0]!
    expect(recipients).toEqual(["u-ana"])
    expect(payload).toMatchObject({
      type: "system_alert",
      title: `Te convocaron a una sesión del comité: ${meeting.code}`,
      dedupeKey: `cphs-meeting-convened:${meeting.id}`,
      entityHref: "/prevencion/cphs/c-nt#sesiones",
    })
  })

  it("el aviso sale DESPUÉS del commit: una convocatoria rechazada no avisa a nadie", async () => {
    await expect(cphs.scheduleCommitteeMeeting({ ...input, committeeId: "no-existe" }, ACCESS)).rejects.toThrow()
    await expect(cphs.scheduleCommitteeMeeting({ ...input, meetingType: "extraordinary" }, ACCESS)).rejects.toThrow()
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(noticeCalls()).toHaveLength(0)
  })

  it("si nadie puede recibirlo lo dice: nadie avisado y todos en la lista", async () => {
    await inMemoryDb.delete(schema.userRoles).where(inArray(schema.userRoles.userId, ["u-ana", "u-ines"]))
    const meeting = await cphs.scheduleCommitteeMeeting(input, ACCESS)
    expect(meeting.notified).toBe(0)
    expect(meeting.withoutAccount).toEqual(["Pérez, Ana", "Rojas, Beto", "Soto, Eva", "Vega, Inés"])
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(noticeCalls()).toHaveLength(0)
  })

  it("si no se pudo resolver a quién avisar, la sesión queda convocada y se dice que nadie recibió el aviso", async () => {
    mocks.ownersFail = true
    const meeting = await cphs.scheduleCommitteeMeeting(input, ACCESS)
    expect(meeting).toMatchObject({ notified: 0, withoutAccount: [], noticeFailed: true })
    const stored = await inMemoryDb.select().from(schema.preventionCommitteeMeetings)
    expect(stored).toHaveLength(1)
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(noticeCalls()).toHaveLength(0)
  })
})
