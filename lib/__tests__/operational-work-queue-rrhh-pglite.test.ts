/** «Mis pendientes» muestra las mismas ausencias que la bandeja `por_resolver`, y nunca de qué es una de salud. */
import path from "node:path"
import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import { eq } from "drizzle-orm"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import * as schema from "@/db/schema"
import { hrActor, hrSession, hrUserId, hrWorkerId, seedHrFixture, type HrCastKey } from "@/lib/testing/hr-fixture"
import { migratePGlite } from "@/lib/testing/pglite-migrate"

const pg = new PGlite()
const testDb = drizzle(pg, { schema })
const testGlobal = globalThis as typeof globalThis & { __db?: typeof testDb }
// @ts-expect-error PGlite es compatible en tiempo de ejecución
testGlobal.__db = testDb

const { getOperationalWorkQueue } = await import("@/lib/services/operational-work-queue")
const { countAbsences, getMyTeam, listAbsences } = await import("@/lib/services/hr/absences")
const { loadHrActor } = await import("@/lib/services/hr/actor")

beforeAll(async () => {
  await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))
  await seedHrFixture(testDb)
  const absence = (id: string, key: HrCastKey, level: string, approver: HrCastKey | null, extra: object = {}) => ({
    id, workerId: hrWorkerId(key), type: "vacaciones", vacationBucket: "normal" as string | null, startsOn: "2027-01-04",
    endsOn: "2027-01-08", businessDays: 5, calendarDays: 5, status: "solicitada", approverLevel: level,
    approverUserId: approver ? hrUserId(approver) : null, requestedAt: "2026-12-10T12:00:00Z", source: "chome", ...extra,
  })
  await testDb.insert(schema.hrAbsences).values([
    absence("q-ana", "ana", "jefatura", "luis"),
    absence("q-pedro", "pedro", "faena", "marta"),
    absence("q-marta", "marta", "rrhh", null),
    absence("q-paula", "paula", "faena", "marta"),
    absence("q-tomas", "tomas", "jefatura", "luis"),
    absence("q-salud", "ana", "rrhh", null, { type: "permiso_con_goce", legalKind: "examenes_preventivos", vacationBucket: null }),
    absence("q-boda", "pedro", "rrhh", null, { type: "permiso_con_goce", legalKind: "matrimonio", vacationBucket: null }),
    absence("q-lista", "luis", "faena", "marta", { status: "aprobada" }),
  ])
})
afterAll(async () => {
  delete testGlobal.__db
  await pg.close()
})

const queue = async (key: HrCastKey) =>
  (await getOperationalWorkQueue(hrSession(key), { module: "rrhh", view: "team", limit: 100 })).items

describe("ausencias en «Mis pendientes»", () => {
  it.each(["paula", "admin", "marta", "bruno"] as const)("%s ve lo mismo que en la bandeja por resolver", async (key) => {
    const inbox = await listAbsences(hrActor(key), { view: "por_resolver", page: 1, pageSize: 100 })
    expect((await queue(key)).map((item) => item.sourceId).sort()).toEqual(inbox.rows.map((row) => row.id).sort())
    expect(inbox.rows.every((row) => row.can.approve)).toBe(true)
    expect((await countAbsences(hrActor(key))).porResolver).toBe(inbox.total)
  })

  it("la jefatura directa, sin permisos de RR. HH., recibe lo de su equipo y va a «Mi equipo»", async () => {
    const items = await queue("luis")
    // La de Pedro está en manos de la faena, pero su jefatura directa también puede resolverla.
    expect(items.map((item) => item.sourceId).sort()).toEqual(["q-ana", "q-pedro"])
    expect(items.find((item) => item.sourceId === "q-ana")).toMatchObject({ href: "/mi/equipo/q-ana", title: "Resolver vacaciones de Ana Soto", sourceDueAt: "2027-01-04" })
    expect((await getMyTeam(hrActor("luis"))).pending.map((view) => view.id).sort()).toEqual(["q-ana", "q-pedro"])
    expect(await queue("ana")).toEqual([])
  })

  it("la jefatura directa la recibe aunque su cuenta no tenga ninguna faena asignada", async () => {
    const session = hrSession("luis")
    const items = await getOperationalWorkQueue({ ...session, user: { ...session.user, worksiteIds: [], primaryWorksiteId: null } }, { module: "rrhh", limit: 100 })
    expect(items.items.map((item) => item.sourceId).sort()).toEqual(["q-ana", "q-pedro"])
  })

  it("el título no dice de qué es una reservada, tampoco a Recursos Humanos", async () => {
    const items = await queue("paula")
    expect(items.find((item) => item.sourceId === "q-salud")).toMatchObject({ title: "Resolver ausencia de Ana Soto", href: "/rrhh/ausencias/q-salud" })
    expect(items.find((item) => item.sourceId === "q-boda")).toMatchObject({ title: "Resolver ausencia de Pedro Lagos" })
  })

  /** La bandeja de la cuenta tal como quedó en la base, contra «Mis pendientes». */
  async function sameAsInbox(key: HrCastKey) {
    const inbox = await listAbsences(await loadHrActor(hrSession(key)), { view: "por_resolver", page: 1, pageSize: 100 })
    const ids = inbox.rows.map((row) => row.id).sort()
    expect((await queue(key)).map((item) => item.sourceId).sort()).toEqual(ids)
    return ids
  }

  it("una cuenta de Recursos Humanos sin vincular no recibe lo de quien se llama como ella", async () => {
    const before = await sameAsInbox("admin")
    await testDb.update(schema.users).set({ name: "Ana Soto Pérez" }).where(eq(schema.users.id, hrUserId("admin")))
    expect(await sameAsInbox("admin")).toEqual(before.filter((id) => id !== "q-ana" && id !== "q-salud"))
    await testDb.update(schema.users).set({ name: "Administrador Sistema" }).where(eq(schema.users.id, hrUserId("admin")))
  })

  it("quien ya no trabaja no recibe nada, ni como jefatura ni por su faena", async () => {
    await testDb.update(schema.workers).set({ isActive: false }).where(eq(schema.workers.id, hrWorkerId("marta")))
    await testDb.update(schema.workers).set({ isActive: false }).where(eq(schema.workers.id, hrWorkerId("luis")))
    expect(await sameAsInbox("marta")).toEqual([])
    expect(await queue("luis")).toEqual([])
    await testDb.update(schema.workers).set({ isActive: true })
  })
})
