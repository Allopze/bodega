import path from "node:path"
import { PGlite } from "@electric-sql/pglite"
import { asc, eq, type SQL } from "drizzle-orm"
import { drizzle } from "drizzle-orm/pglite"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import * as schema from "@/db/schema"
import type { WorksiteScope } from "@/lib/auth/scope"
import { onlySelfService, operatingAccount } from "@/lib/auth/self-service-accounts"
import { HR_OPEN_WORKSITE, hrName, hrSession, hrUserId, seedHrFixture } from "@/lib/testing/hr-fixture"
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

const accounts = async (where: SQL) => (await testDb.select({ id: schema.users.id }).from(schema.users).where(where).orderBy(asc(schema.users.id)))
  .map((row) => row.id)
const offered = () => accounts(operatingAccount)

describe("cuentas de sólo lo propio", () => {
  it("no se ofrecen; con otro rol o un permiso directo, sí", async () => {
    // Ana, Luis y Tomás sólo tienen el rol `trabajador`.
    expect(await offered()).toEqual(["admin", "bruno", "marta", "paula"].map((key) => hrUserId(key as "admin")).sort())
    await testDb.insert(schema.userRoles).values({ userId: hrUserId("luis"), roleId: "rol-aprobador-np" })
    const [permission] = await testDb.select({ id: schema.permissions.id }).from(schema.permissions).limit(1)
    await testDb.insert(schema.userPermissions).values({ userId: hrUserId("tomas"), permissionId: permission!.id })
    expect(await offered()).toEqual(expect.arrayContaining([hrUserId("luis"), hrUserId("tomas")]))
    expect(await offered()).not.toContain(hrUserId("ana"))
    expect(await accounts(onlySelfService)).toEqual([hrUserId("ana")])
    await testDb.delete(schema.userRoles).where(eq(schema.userRoles.roleId, "rol-aprobador-np"))
    await testDb.delete(schema.userPermissions)
  })

  it("una cuenta sin ningún rol se sigue ofreciendo, y una desactivada no", async () => {
    await testDb.delete(schema.userRoles).where(eq(schema.userRoles.userId, hrUserId("bruno")))
    await testDb.update(schema.users).set({ isActive: false }).where(eq(schema.users.id, hrUserId("admin")))
    expect(await offered()).toEqual([hrUserId("bruno"), hrUserId("marta"), hrUserId("paula")])
    expect(await accounts(onlySelfService)).toEqual([hrUserId("ana"), hrUserId("luis"), hrUserId("tomas")])
    await testDb.update(schema.users).set({ isActive: true }).where(eq(schema.users.id, hrUserId("admin")))
  })

  it("los selectores la usan: ni responsables, ni destinatarios, ni supervisores de un papel", async () => {
    const all: WorksiteScope = { mode: "all", ids: [] }
    const { worksiteResponsibleOptions } = await import("@/lib/services/miper/shared")
    const { listWorksiteAssignableUsers } = await import("@/lib/services/prevention-capa")
    const { listDocumentRecipientOptions } = await import("@/lib/services/prevention-documents/distribution")
    const { listFleetReportCandidates } = await import("@/lib/services/fleet-daily-report")
    const { listIntakePeople } = await import("@/lib/services/prevention-inspections/paper-intake")
    const { loadVehicleFormCatalogs } = await import("@/app/(app)/combustibles/vehiculos/form-catalogs")
    const lists = {
      miper: await worksiteResponsibleOptions(testDb as never, HR_OPEN_WORKSITE, hrUserId("marta")),
      capa: await listWorksiteAssignableUsers({ worksiteId: HR_OPEN_WORKSITE, scope: all }),
      documentos: await listDocumentRecipientOptions(all),
      documentosFaena: await listDocumentRecipientOptions({ mode: "some", ids: [HR_OPEN_WORKSITE] }),
      informe: await listFleetReportCandidates(),
      vehiculos: (await loadVehicleFormCatalogs(hrSession("admin"))).users,
    }
    for (const [list, people] of Object.entries(lists)) {
      const ids = people.map((person) => person.id)
      expect(ids, list).toContain(hrUserId("marta"))
      for (const key of ["ana", "luis"] as const) expect(ids, list).not.toContain(hrUserId(key))
    }
    // En el papel siguen como trabajadores: lo que no cuenta es su cuenta.
    const intake = await listIntakePeople(HR_OPEN_WORKSITE, all)
    expect(intake.find((person) => person.name === hrName("ana"))).toMatchObject({ hasAccount: false })
    expect(intake.find((person) => person.name === hrName("marta"))).toMatchObject({ hasAccount: true })
    expect(intake.filter((person) => person.name === hrName("ana"))).toHaveLength(1)
  })
})
