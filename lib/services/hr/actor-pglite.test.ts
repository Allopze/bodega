import path from "node:path"
import { PGlite } from "@electric-sql/pglite"
import { and, eq } from "drizzle-orm"
import type { Session } from "next-auth"
import { drizzle } from "drizzle-orm/pglite"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import * as schema from "@/db/schema"
import { HR_CLOSED_WORKSITE, HR_OPEN_WORKSITE, hrActor, hrSession, hrUserId, hrWorkerId, seedHrFixture, type HrCastKey } from "@/lib/testing/hr-fixture"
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

/** La misma cuenta con un rol global de más, que no es de Recursos Humanos. */
function withGlobalRole(key: "marta"): Session {
  const session = hrSession(key)
  return { ...session, user: { ...session.user, roles: [...session.user.roles, "aprobador_np"], isGlobal: true } }
}
const works = (key: HrCastKey, isActive: boolean) =>
  testDb.update(schema.workers).set({ isActive }).where(eq(schema.workers.id, hrWorkerId(key)))
const enabled = (key: HrCastKey, isActive: boolean) => testDb.update(schema.users).set({ isActive }).where(eq(schema.users.id, hrUserId(key)))
const link = (key: HrCastKey, workerId: string | null) => testDb.update(schema.users).set({ workerId }).where(eq(schema.users.id, hrUserId(key)))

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

  it("quien es de Recursos Humanos lo sigue siendo aunque además administre el sistema", async () => {
    const { getHrRecipientIds } = await actor()
    const { userPermissions, userRoles } = schema
    await testDb.insert(userRoles).values({ userId: hrUserId("paula"), roleId: "rol-admin" })
    expect(await getHrRecipientIds("rrhh:absences:manage")).toEqual([hrUserId("paula")])
    expect(await getHrRecipientIds("rrhh:absences:manage", { exclude: [hrUserId("paula")] })).toEqual([hrUserId("admin")])

    // Un permiso dado a la cuenta vale lo mismo que el del cargo.
    await testDb.insert(userPermissions).values({ userId: hrUserId("bruno"), permissionId: "p-rrhh-abs-manage" })
    expect(await getHrRecipientIds("rrhh:absences:manage")).toEqual([hrUserId("bruno"), hrUserId("paula")])
    await testDb.delete(userPermissions).where(eq(userPermissions.userId, hrUserId("bruno")))

    // Sólo con administradores, les llega a todos.
    await testDb.delete(userRoles).where(and(eq(userRoles.userId, hrUserId("paula")), eq(userRoles.roleId, "rol-gerente-legal")))
    expect([...await getHrRecipientIds("rrhh:absences:manage")].sort()).toEqual([hrUserId("admin"), hrUserId("paula")])
    await testDb.update(userRoles).set({ roleId: "rol-gerente-legal" }).where(eq(userRoles.userId, hrUserId("paula")))
  })

  it("aprueba en la faena quien está asignado a ella, no los roles globales", async () => {
    const { getWorksiteAbsenceApproverIds } = await actor()
    expect(await getWorksiteAbsenceApproverIds(HR_OPEN_WORKSITE)).toEqual([hrUserId("marta")])
    expect(await getWorksiteAbsenceApproverIds(HR_CLOSED_WORKSITE)).toEqual([hrUserId("bruno")])
    await enabled("marta", false)
    expect(await getWorksiteAbsenceApproverIds(HR_OPEN_WORKSITE)).toEqual([])
    await enabled("marta", true)
  })

  it("un rol global de más no amplía las faenas donde se aprueba, ni saca a quien aprueba de la suya", async () => {
    const { getWorksiteAbsenceApproverIds, loadHrActor } = await actor()
    expect((await loadHrActor(withGlobalRole("marta"))).scope).toEqual({ mode: "some", ids: [HR_OPEN_WORKSITE] })
    expect((await loadHrActor(hrSession("paula"))).scope).toEqual({ mode: "all", ids: [] })
    await testDb.insert(schema.userRoles).values({ userId: hrUserId("marta"), roleId: "rol-aprobador-np" })
    // Paula asignada a la faena sigue siendo Recursos Humanos, no quien conoce el turno.
    await testDb.insert(schema.worksiteUsers).values({ userId: hrUserId("paula"), worksiteId: HR_OPEN_WORKSITE })
    expect(await getWorksiteAbsenceApproverIds(HR_OPEN_WORKSITE)).toEqual([hrUserId("marta")])
    // Administrar además el sistema no saca a Marta, y quien sólo lo administra no entra.
    await testDb.insert(schema.userRoles).values({ userId: hrUserId("marta"), roleId: "rol-admin" })
    await testDb.insert(schema.worksiteUsers).values({ userId: hrUserId("admin"), worksiteId: HR_OPEN_WORKSITE })
    expect(await getWorksiteAbsenceApproverIds(HR_OPEN_WORKSITE)).toEqual([hrUserId("marta")])
    await testDb.delete(schema.userRoles).where(and(eq(schema.userRoles.userId, hrUserId("marta")), eq(schema.userRoles.roleId, "rol-admin")))
  })

  it("quien ya no trabaja no aprueba en ninguna parte aunque su cuenta siga activa", async () => {
    const { getWorksiteAbsenceApproverIds, loadHrActor } = await actor()
    await works("marta", false)
    expect(await loadHrActor(hrSession("marta"))).toMatchObject({ retired: true, scope: { mode: "none" } })
    expect(await getWorksiteAbsenceApproverIds(HR_OPEN_WORKSITE)).toEqual([])
    await works("marta", true)
    expect((await loadHrActor(hrSession("marta"))).retired).toBeUndefined()
  })

  it("una cuenta sin ficha que se llama como una persona puede ser ella; vinculada a otra ficha, no", async () => {
    const { accountIdsOf, loadHrActor, mayBeSelf } = await actor()
    await testDb.insert(schema.workers).values({ id: "w-hr-tocayo", firstName: "Brúno Andrés", lastName: "Mora Pinto", worksiteId: HR_OPEN_WORKSITE })
    const bruno = await loadHrActor(hrSession("bruno"))
    expect(bruno.lookalikeWorkerIds).toEqual(["w-hr-tocayo"])
    expect(mayBeSelf(bruno, "w-hr-tocayo")).toBe(true)
    expect(mayBeSelf(bruno, hrWorkerId("ana"))).toBe(false)
    expect(await accountIdsOf(testDb as never, "w-hr-tocayo")).toEqual([hrUserId("bruno")])
    expect(await accountIdsOf(testDb as never, hrWorkerId("ana"))).toEqual([hrUserId("ana")])
    // Sólo se busca a quien decide sobre otros: es leer todas las fichas.
    const having = (...permissions: string[]) => ({ ...hrSession("bruno"), user: { ...hrSession("bruno").user, permissions } })
    expect(await loadHrActor(having("rrhh:self:use", "requests:create"))).not.toHaveProperty("lookalikeWorkerIds")
    expect(await loadHrActor(having("rrhh:absences:approve"))).toHaveProperty("lookalikeWorkerIds")
    await enabled("bruno", false)
    expect(await accountIdsOf(testDb as never, "w-hr-tocayo")).toEqual([])
    await enabled("bruno", true)
    // Vinculada a una ficha, el nombre deja de importar.
    await link("bruno", hrWorkerId("pedro"))
    expect(await accountIdsOf(testDb as never, "w-hr-tocayo")).toEqual([])
    await link("bruno", "w-hr-tocayo")
    expect(await loadHrActor(hrSession("bruno"))).not.toHaveProperty("lookalikeWorkerIds")
    expect(await accountIdsOf(testDb as never, "w-hr-tocayo")).toEqual([hrUserId("bruno")])
    await link("bruno", null)
    await testDb.delete(schema.workers).where(eq(schema.workers.id, "w-hr-tocayo"))
  })

  it("el menú ofrece /mi a quien tiene su faena abierta o es jefatura de alguien en una abierta", async () => {
    const { hasMyHr } = await actor()
    expect(await hasMyHr(hrUserId("ana"))).toBe(true)
    expect(await hasMyHr(hrUserId("tomas"))).toBe(false)
    expect(await hasMyHr(hrUserId("bruno"))).toBe(false)
    const setManager = (manager: object) => testDb.update(schema.hrPeople).set({ managerWorkerId: null, managerUserId: null, ...manager })
      .where(eq(schema.hrPeople.workerId, hrWorkerId("pedro")))
    await setManager({ managerWorkerId: hrWorkerId("tomas") })
    expect(await hasMyHr(hrUserId("tomas"))).toBe(true)
    await setManager({ managerUserId: hrUserId("bruno") })
    expect(await hasMyHr(hrUserId("bruno"))).toBe(true)
    // La jefatura que ya no trabaja no tiene equipo; lo suyo, mientras su ficha siga ahí, tampoco se lo ofrece.
    await works("luis", false)
    expect(await hasMyHr(hrUserId("luis"))).toBe(false)
    await works("luis", true)
  })
})
