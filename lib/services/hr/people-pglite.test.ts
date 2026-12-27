import path from "node:path"
import { PGlite } from "@electric-sql/pglite"
import { and, eq } from "drizzle-orm"
import { drizzle } from "drizzle-orm/pglite"
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import * as schema from "@/db/schema"
import { hrActor, hrUserId, hrWorkerId, seedHrFixture } from "@/lib/testing/hr-fixture"
import { migratePGlite } from "@/lib/testing/pglite-migrate"
import { todayInChile } from "@/lib/utils"

const reroute = vi.hoisted(() => vi.fn())
vi.mock("./approvals", () => ({ reroutePendingAbsences: reroute }))
vi.mock("@/lib/utils", async (original) => {
  const utils = await original<typeof import("@/lib/utils")>()
  return { ...utils, todayInChile: vi.fn(utils.todayInChile) }
})
const realToday = (await vi.importActual<typeof import("@/lib/utils")>("@/lib/utils")).todayInChile

const pg = new PGlite()
const testDb = drizzle(pg, { schema })
const testGlobal = globalThis as typeof globalThis & { __db?: typeof testDb }
// @ts-expect-error PGlite es compatible en tiempo de ejecución
testGlobal.__db = testDb

const events: string[] = []

beforeAll(async () => {
  await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))
  await seedHrFixture(testDb)
})
afterAll(async () => {
  delete testGlobal.__db
  await pg.close()
})
beforeEach(() => {
  events.length = 0
  reroute.mockReset()
  reroute.mockImplementation(async () => {
    events.push("reroute")
    return { moved: 0, notify: async () => { events.push("notify") } }
  })
})

const people = () => import("./people")

async function row(key: Parameters<typeof hrWorkerId>[0]) {
  const [person] = await testDb.select().from(schema.hrPeople).where(eq(schema.hrPeople.workerId, hrWorkerId(key)))
  return person!
}

/** Lo que manda el formulario de RR. HH.: todos los campos, partiendo de lo guardado. */
async function form(key: Parameters<typeof hrWorkerId>[0]) {
  const person = await row(key)
  return {
    workerId: person.workerId, expectedVersion: person.version, personalEmail: person.personalEmail, mobile: person.mobile,
    phone: person.phone, address: person.address, commune: person.commune, birthDate: person.birthDate, nationality: person.nationality,
    seniorityOn: person.seniorityOn, priorYears: person.priorYears,
    manager: person.managerWorkerId ? `worker:${person.managerWorkerId}` : person.managerUserId ? `user:${person.managerUserId}` : null,
  }
}

const audits = (key: Parameters<typeof hrWorkerId>[0]) => testDb.select().from(schema.auditLog)
  .where(and(eq(schema.auditLog.entityType, "hr_person"), eq(schema.auditLog.entityId, hrWorkerId(key))))

describe("fichas de Recursos Humanos", () => {
  it("sin rrhh:people:manage no se lista ni se abre ni se edita nada", async () => {
    const { listPeople, getPerson, updatePerson, listManagers } = await people()
    const marta = hrActor("marta")
    const denied = { code: "forbidden" }
    await expect(listPeople(marta)).rejects.toMatchObject(denied)
    await expect(getPerson(marta, hrWorkerId("ana"))).rejects.toMatchObject(denied)
    await expect(listManagers(marta)).rejects.toMatchObject(denied)
    await expect(updatePerson(marta, await form("ana"))).rejects.toMatchObject(denied)
  })

  it("lista sólo personas activas con ficha y dice qué falta", async () => {
    const { listPeople } = await people()
    const all = await listPeople(hrActor("paula"))
    expect(all.counts.total).toBe(6)
    expect(all.rows).toHaveLength(6)
    const luis = all.rows.find((item) => item.workerId === hrWorkerId("luis"))!
    expect(luis.gaps).toEqual(["jefatura"])
  })

  it("ofrece como jefatura a quien tiene cuenta activa, con o sin ficha, y a nadie que se haya ido", async () => {
    const { listManagers } = await people()
    const values = async () => (await listManagers(hrActor("paula"))).map((option) => option.value)
    const before = await values()
    expect(before).toContain(`worker:${hrWorkerId("luis")}`)
    expect(before).toContain(`user:${hrUserId("bruno")}`)
    expect(before).not.toContain(`worker:${hrWorkerId("pedro")}`)
    await testDb.update(schema.workers).set({ isActive: false }).where(eq(schema.workers.id, hrWorkerId("luis")))
    expect(await values()).toEqual(before.filter((value) => value !== `worker:${hrWorkerId("luis")}`))
    await testDb.update(schema.workers).set({ isActive: true }).where(eq(schema.workers.id, hrWorkerId("luis")))
  })

  it("rechaza una versión vieja sin escribir", async () => {
    const { updatePerson } = await people()
    const stale = { ...await form("ana"), mobile: "+56911111111" }
    await updatePerson(hrActor("paula"), stale)
    await expect(updatePerson(hrActor("paula"), { ...stale, mobile: "+56922222222" })).rejects.toMatchObject({ code: "conflict" })
    expect((await row("ana")).mobile).toBe("+56911111111")
  })

  it("registra en la auditoría qué campos cambiaron, sin sus valores", async () => {
    const { updatePerson } = await people()
    await updatePerson(hrActor("paula"), { ...await form("marta"), address: "Calle Inventada 123", personalEmail: "nuevo@correo.test" })
    const [entry] = await audits("marta")
    expect(JSON.parse(entry!.newState!)).toEqual({ changedFields: ["personalEmail", "address"] })
    expect(JSON.stringify(entry)).not.toMatch(/Inventada|nuevo@correo/)
    expect(reroute).not.toHaveBeenCalled()
  })

  it("al cambiar la jefatura reasigna dentro de la transacción y avisa después", async () => {
    const { updatePerson } = await people()
    const before = await row("ana")
    reroute.mockRejectedValueOnce(new Error("falla la reasignación"))
    const input = { ...await form("ana"), manager: `user:${hrUserId("bruno")}` }
    await expect(updatePerson(hrActor("paula"), input)).rejects.toThrow("falla la reasignación")
    // Si la reasignación corriera fuera de la transacción, la jefatura habría quedado cambiada.
    expect(await row("ana")).toMatchObject({ managerWorkerId: before.managerWorkerId, managerUserId: null, version: before.version })

    await updatePerson(hrActor("paula"), input)
    expect(reroute).toHaveBeenLastCalledWith(expect.anything(), [hrWorkerId("ana")])
    expect(events).toEqual(["reroute", "notify"])
    expect(await row("ana")).toMatchObject({ managerWorkerId: null, managerUserId: hrUserId("bruno") })
  })

  it("no deja ser jefatura de sí mismo ni elegir a quien no tiene cuenta, y respeta la que ya venía", async () => {
    const { updatePerson } = await people()
    const paula = hrActor("paula")
    await expect(updatePerson(paula, { ...await form("luis"), manager: `worker:${hrWorkerId("luis")}` })).rejects.toThrow("propia jefatura")
    await expect(updatePerson(paula, { ...await form("luis"), manager: `user:${hrUserId("luis")}` })).rejects.toThrow("propia jefatura")
    await expect(updatePerson(paula, { ...await form("luis"), manager: `worker:${hrWorkerId("pedro")}` })).rejects.toThrow("cuenta activa")
    // La que trajo Talana no tiene cuenta: editar otro dato no la borra ni se queja.
    await testDb.update(schema.hrPeople).set({ managerWorkerId: hrWorkerId("pedro") }).where(eq(schema.hrPeople.workerId, hrWorkerId("tomas")))
    await updatePerson(paula, { ...await form("tomas"), commune: "Comuna de prueba" })
    expect(await row("tomas")).toMatchObject({ managerWorkerId: hrWorkerId("pedro"), commune: "Comuna de prueba" })
  })

  it("nadie se cambia la jefatura ni la antigüedad, tampoco desde una cuenta sin vincular; lo demás de su ficha sí", async () => {
    const { updatePerson, OWN_PERSON_MESSAGE } = await people()
    const paula = hrActor("paula")
    for (const change of [{ manager: `user:${hrUserId("bruno")}` }, { seniorityOn: "2001-01-01" }, { priorYears: 10 }]) {
      await expect(updatePerson(paula, { ...await form("paula"), ...change })).rejects.toThrow(OWN_PERSON_MESSAGE)
      const unlinked = { ...hrActor("admin"), lookalikeWorkerIds: [hrWorkerId("paula")] }
      await expect(updatePerson(unlinked, { ...await form("paula"), ...change })).rejects.toThrow("se llama igual")
    }
    await updatePerson(paula, { ...await form("paula"), commune: "Comuna propia" })
    expect(await row("paula")).toMatchObject({ commune: "Comuna propia", seniorityOn: "2019-07-01", managerUserId: null })
  })

  it("al corregir la antigüedad, los días progresivos ya abonados quedan como corresponde", async () => {
    const { updatePerson } = await people()
    const { grantProgressiveDays } = await import("./balances")
    const granted = () => testDb.select({ on: schema.hrVacationEntries.effectiveOn, days: schema.hrVacationEntries.days }).from(schema.hrVacationEntries)
      .where(and(eq(schema.hrVacationEntries.workerId, hrWorkerId("luis")), eq(schema.hrVacationEntries.kind, "progresivo_anual")))
    await updatePerson(hrActor("paula"), { ...await form("luis"), priorYears: 0 })
    vi.mocked(todayInChile).mockReturnValue("2027-06-01")
    await grantProgressiveDays("2027-06-01")
    expect(await granted()).toEqual([{ on: "2027-05-15", days: 2 }])
    await updatePerson(hrActor("paula"), { ...await form("luis"), seniorityOn: "2010-03-01" })
    expect(await granted()).toEqual([{ on: "2027-03-01", days: 2 }])
    vi.mocked(todayInChile).mockReset().mockImplementation(realToday)
  })

  it("un contacto que el traslado dejó tapado puede quedar así, pero no corregirse a medias", async () => {
    const { updateMyContact, updatePerson } = await people()
    const before = await row("ana")
    await testDb.update(schema.hrPeople).set({ personalEmail: "a•••@correo.test", mobile: "+569••••2222" }).where(eq(schema.hrPeople.workerId, hrWorkerId("ana")))
    await updatePerson(hrActor("paula"), { ...await form("ana"), commune: "Chillán" })
    expect(await row("ana")).toMatchObject({ personalEmail: "a•••@correo.test", mobile: "+569••••2222", commune: "Chillán" })

    await expect(updatePerson(hrActor("paula"), { ...await form("ana"), personalEmail: "ana•••@correo.test", mobile: "+5691•••2222" }))
      .rejects.toMatchObject({ issues: [{ path: ["personalEmail"] }, { path: ["mobile"] }] })
    const { version, phone, address, commune } = await row("ana")
    const mine = { expectedVersion: version, phone, address, commune }
    await expect(updateMyContact(hrActor("ana"), { ...mine, mobile: "+5691•••2222" })).rejects.toMatchObject({ issues: [{ path: ["mobile"] }] })
    await updateMyContact(hrActor("ana"), { ...mine, mobile: "+569••••2222", address: "Los Robles 5" })
    expect(await row("ana")).toMatchObject({ mobile: "+569••••2222", address: "Los Robles 5" })
    await testDb.update(schema.hrPeople).set({ personalEmail: before.personalEmail, mobile: before.mobile }).where(eq(schema.hrPeople.workerId, hrWorkerId("ana")))
  })

  it("avisa cuando la jefatura ya no trabaja, aunque su cuenta siga activa", async () => {
    const { getPerson } = await people()
    await testDb.update(schema.hrPeople).set({ managerWorkerId: hrWorkerId("marta"), managerUserId: null }).where(eq(schema.hrPeople.workerId, hrWorkerId("pedro")))
    expect((await getPerson(hrActor("paula"), hrWorkerId("pedro"))).gaps).not.toContain("jefatura_se_fue")
    await testDb.update(schema.workers).set({ isActive: false }).where(eq(schema.workers.id, hrWorkerId("marta")))
    expect((await getPerson(hrActor("paula"), hrWorkerId("pedro"))).gaps).toContain("jefatura_se_fue")
    await testDb.update(schema.workers).set({ isActive: true }).where(eq(schema.workers.id, hrWorkerId("marta")))
  })

  it("la ficha de quien ya no trabaja se sigue abriendo, sin nada por completar, y no está en la lista", async () => {
    const { getPerson, listPeople } = await people()
    await testDb.update(schema.workers).set({ isActive: false }).where(eq(schema.workers.id, hrWorkerId("luis")))
    try {
      expect(await getPerson(hrActor("paula"), hrWorkerId("luis"))).toMatchObject({ isActive: false, gaps: [], name: "Luis Rojas" })
      expect((await listPeople(hrActor("paula"))).rows.map((row) => row.workerId)).not.toContain(hrWorkerId("luis"))
    } finally {
      await testDb.update(schema.workers).set({ isActive: true }).where(eq(schema.workers.id, hrWorkerId("luis")))
    }
    await expect(getPerson(hrActor("paula"), "no-existe")).rejects.toMatchObject({ code: "not_found" })
  })

  it("«Mis datos» toca sólo la ficha propia y nunca el correo", async () => {
    const { getMyProfile, updateMyContact } = await people()
    const before = await row("ana")
    const others = await row("luis")
    await updateMyContact(hrActor("ana"), {
      expectedVersion: before.version, mobile: "+56933333333", phone: null, address: null, commune: null,
      ...({ workerId: hrWorkerId("luis"), personalEmail: "otro@correo.test" } as object),
    })
    expect(await row("ana")).toMatchObject({ mobile: "+56933333333", personalEmail: before.personalEmail, version: before.version + 1 })
    expect(await row("luis")).toEqual(others)
    expect((await getMyProfile(hrActor("ana"))).mobile).toBe("+56933333333")
    await expect(updateMyContact(hrActor("ana"), { expectedVersion: before.version, mobile: null, phone: null, address: null, commune: null }))
      .rejects.toMatchObject({ code: "conflict" })
    await expect(getMyProfile(hrActor("bruno"))).rejects.toMatchObject({ code: "not_found" })
  })
})
