/** «Mis pendientes» muestra las mismas ausencias que la bandeja `por_resolver`, y nunca de qué es una de salud. */
import path from "node:path"
import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest"
import * as schema from "@/db/schema"
import { hrActor, hrSession, hrUserId, hrWorkerId, seedHrFixture, type HrCastKey } from "@/lib/testing/hr-fixture"
import { migratePGlite } from "@/lib/testing/pglite-migrate"

const pg = new PGlite()
const testDb = drizzle(pg, { schema })
const testGlobal = globalThis as typeof globalThis & { __db?: typeof testDb }
// @ts-expect-error PGlite es compatible en tiempo de ejecución
testGlobal.__db = testDb

vi.mock("@/lib/services/hr/documents", () => ({ certificatesByAbsence: vi.fn(async () => new Map<string, string>()) }))

const { getOperationalWorkQueue } = await import("@/lib/services/operational-work-queue")
const { getMyTeam, listAbsences } = await import("@/lib/services/hr/absences")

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
    expect(inbox.counts.porResolver).toBe(inbox.total)
  })

  it("la jefatura directa, sin permisos de RR. HH., recibe lo de su equipo y va a «Mi equipo»", async () => {
    const items = await queue("luis")
    // La de Pedro está en manos de la faena, pero su jefatura directa también puede resolverla.
    expect(items.map((item) => item.sourceId).sort()).toEqual(["q-ana", "q-pedro"])
    expect(items.find((item) => item.sourceId === "q-ana")).toMatchObject({ href: "/mi/equipo/q-ana", title: "Resolver vacaciones de Ana Soto", sourceDueAt: "2027-01-04" })
    expect((await getMyTeam(hrActor("luis"))).pending.map((view) => view.id)).toEqual(["q-ana", "q-pedro"])
    expect(await queue("ana")).toEqual([])
  })

  it("la jefatura directa la recibe aunque su cuenta no tenga ninguna faena asignada", async () => {
    const session = hrSession("luis")
    const items = await getOperationalWorkQueue({ ...session, user: { ...session.user, worksiteIds: [], primaryWorksiteId: null } }, { module: "rrhh", limit: 100 })
    expect(items.items.map((item) => item.sourceId).sort()).toEqual(["q-ana", "q-pedro"])
  })

  it("el título no dice de qué es una de salud, tampoco a Recursos Humanos", async () => {
    const health = (await queue("paula")).find((item) => item.sourceId === "q-salud")!
    expect(health).toMatchObject({ title: "Resolver ausencia de Ana Soto", href: "/rrhh/ausencias/q-salud" })
  })
})
