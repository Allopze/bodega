import path from "node:path"
import { PGlite } from "@electric-sql/pglite"
import { eq } from "drizzle-orm"
import { drizzle } from "drizzle-orm/pglite"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import * as schema from "@/db/schema"
import { HR_CLOSED_WORKSITE, HR_OPEN_WORKSITE, hrActor, hrSession, hrUserId, hrWorkerId, seedHrFixture } from "@/lib/testing/hr-fixture"
import { migratePGlite } from "@/lib/testing/pglite-migrate"

const pg = new PGlite()
const testDb = drizzle(pg, { schema })
const testGlobal = globalThis as typeof globalThis & { __db?: typeof testDb }
// @ts-expect-error PGlite es compatible en tiempo de ejecución
testGlobal.__db = testDb

beforeAll(async () => {
  await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))
  await seedHrFixture(testDb)
})
afterAll(async () => {
  delete testGlobal.__db
  await pg.close()
})

const actor = () => import("./actor")

describe("quién ejecuta y a quién se avisa en Recursos Humanos", () => {
  it("la cuenta trae su ficha, que la sesión no lleva", async () => {
    const { loadHrActor } = await actor()
    expect(await loadHrActor(hrSession("ana"))).toEqual(hrActor("ana"))
    expect((await loadHrActor(hrSession("bruno"))).workerId).toBeNull()
  })

  it("avisa a Recursos Humanos y no al administrador del sistema, salvo que no quede nadie más", async () => {
    const { getHrRecipientIds } = await actor()
    expect(await getHrRecipientIds("rrhh:absences:manage")).toEqual([hrUserId("paula")])
    // Paula pide lo suyo: no se lo puede resolver ella.
    expect(await getHrRecipientIds("rrhh:absences:manage", { exclude: [hrUserId("paula")] })).toEqual([hrUserId("admin")])
  })

  it("aprueba en la faena quien está asignado a ella, no los roles globales", async () => {
    const { getWorksiteAbsenceApproverIds } = await actor()
    expect(await getWorksiteAbsenceApproverIds(HR_OPEN_WORKSITE)).toEqual([hrUserId("marta")])
    expect(await getWorksiteAbsenceApproverIds(HR_CLOSED_WORKSITE)).toEqual([hrUserId("bruno")])
  })

  it("el menú ofrece /mi a quien tiene su faena abierta o es jefatura de alguien en una abierta", async () => {
    const { hasMyHr } = await actor()
    expect(await hasMyHr(hrUserId("ana"))).toBe(true)
    expect(await hasMyHr(hrUserId("tomas"))).toBe(false)
    expect(await hasMyHr(hrUserId("bruno"))).toBe(false)
    await testDb.update(schema.hrPeople).set({ managerWorkerId: null, managerUserId: hrUserId("bruno") }).where(eq(schema.hrPeople.workerId, hrWorkerId("pedro")))
    expect(await hasMyHr(hrUserId("bruno"))).toBe(true)
  })
})
