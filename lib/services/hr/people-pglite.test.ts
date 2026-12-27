import path from "node:path"
import { PGlite } from "@electric-sql/pglite"
import { and, eq } from "drizzle-orm"
import { drizzle } from "drizzle-orm/pglite"
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import * as schema from "@/db/schema"
import { createPendingPasswordMarker } from "@/lib/auth/password-setup"
import { HR_OPENING_ON, hrActor, hrUserId, hrWorkerId, seedHrFixture } from "@/lib/testing/hr-fixture"
import { migratePGlite } from "@/lib/testing/pglite-migrate"
import { addDaysToPlainDate, todayInChile } from "@/lib/utils"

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
  .where(and(eq(schema.auditLog.entityType, "hr_person"), eq(schema.auditLog.entityId, hrWorkerId(key)))).orderBy(schema.auditLog.createdAt)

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
    await expect(updatePerson(hrActor("paula"), { ...stale, workerId: "no-existe" })).rejects.toMatchObject({ code: "not_found" })
  })

  it("guardar sin haber cambiado nada no sube la versión ni deja rastro", async () => {
    const { updateMyContact, updatePerson } = await people()
    const before = await row("luis")
    const logged = await audits("luis")
    await updatePerson(hrActor("paula"), await form("luis"))
    const { version, mobile, phone, address, commune } = before
    expect(await updateMyContact(hrActor("luis"), { expectedVersion: version, mobile, phone, address, commune })).toBe(version)
    expect(await row("luis")).toEqual(before)
    expect(await audits("luis")).toEqual(logged)
  })

  it("volver a enviar lo que ya se guardó, porque no llegó la respuesta, no choca ni se guarda otra vez", async () => {
    const { updateMyContact, updatePerson } = await people()
    const sent = { ...await form("luis"), mobile: "+56944444444" }
    for (let time = 0; time < 2; time++) await updatePerson(hrActor("paula"), sent)
    expect((await row("luis")).version).toBe(sent.expectedVersion + 1)
    const { version, phone, address, commune } = await row("luis")
    const mine = { expectedVersion: version, mobile: "+56955555555", phone, address, commune }
    for (let time = 0; time < 2; time++) expect(await updateMyContact(hrActor("luis"), mine)).toBe(version + 1)
    expect((await row("luis")).version).toBe(version + 1)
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

  it("tampoco a quien tiene la cuenta apagada o ya no trabaja; y se puede quedar sin ninguna", async () => {
    const { updatePerson } = await people()
    const choose = async (manager: string | null) => updatePerson(hrActor("paula"), { ...await form("ana"), manager })
    const marta = `worker:${hrWorkerId("marta")}`
    await testDb.update(schema.users).set({ isActive: false }).where(eq(schema.users.id, hrUserId("marta")))
    await expect(choose(marta)).rejects.toThrow("cuenta activa")
    await testDb.update(schema.users).set({ isActive: true }).where(eq(schema.users.id, hrUserId("marta")))
    await testDb.update(schema.workers).set({ isActive: false }).where(eq(schema.workers.id, hrWorkerId("marta")))
    await expect(choose(marta)).rejects.toThrow("ya no trabaja en la empresa")
    await testDb.update(schema.workers).set({ isActive: true }).where(eq(schema.workers.id, hrWorkerId("marta")))
    await choose(marta)
    expect(await row("ana")).toMatchObject({ managerWorkerId: hrWorkerId("marta"), managerUserId: null })
    await choose(null)
    expect(await row("ana")).toMatchObject({ managerWorkerId: null, managerUserId: null })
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

  it("la ficha de quien ya no trabaja se sigue abriendo, sin nada por completar; no se edita ni está en la lista", async () => {
    const { getPerson, listPeople, updatePerson } = await people()
    await testDb.update(schema.workers).set({ isActive: false }).where(eq(schema.workers.id, hrWorkerId("luis")))
    try {
      expect(await getPerson(hrActor("paula"), hrWorkerId("luis"))).toMatchObject({ isActive: false, gaps: [], name: "Luis Rojas" })
      expect((await listPeople(hrActor("paula"))).rows.map((row) => row.workerId)).not.toContain(hrWorkerId("luis"))
      await expect(updatePerson(hrActor("paula"), { ...await form("luis"), commune: "Los Ángeles" })).rejects.toThrow("ya no trabaja")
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
    const logged = (await audits("ana")).at(-1)!
    expect([logged.userId, JSON.parse(logged.newState!)]).toEqual([hrUserId("ana"), { changedFields: ["mobile", "address", "commune"] }])
    await expect(updateMyContact(hrActor("ana"), { expectedVersion: before.version, mobile: null, phone: null, address: null, commune: null }))
      .rejects.toMatchObject({ code: "conflict" })
    await expect(getMyProfile(hrActor("bruno"))).rejects.toMatchObject({ code: "not_found" })
    await expect(getMyProfile({ ...hrActor("ana"), permissions: [] })).rejects.toMatchObject({ code: "forbidden" })
    await testDb.update(schema.workers).set({ isActive: false }).where(eq(schema.workers.id, hrWorkerId("ana")))
    await expect(getMyProfile(hrActor("ana"))).rejects.toMatchObject({ code: "not_found" })
    await testDb.update(schema.workers).set({ isActive: true }).where(eq(schema.workers.id, hrWorkerId("ana")))
  })
})

describe("la lista de personas", () => {
  const day = (days: number) => addDaysToPlainDate(realToday(), days)
  let contracts = 0
  const contract = (workerId: string, id: string, values: Partial<typeof schema.hrContracts.$inferInsert>) => testDb.insert(schema.hrContracts)
    .values({ id, workerId, contractType: "plazo_fijo", status: "vigente", source: "talana", externalId: `con:${++contracts}`, startsOn: "2020-01-01", ...values })
  /** Alguien de una faena aparte con todo completo, salvo lo que diga cada prueba. */
  async function newPerson(id: string, person: Partial<typeof schema.hrPeople.$inferInsert> = {}, balance: { normal: number; progresivo: number } | null = { normal: 20, progresivo: 0 }) {
    await testDb.insert(schema.workers).values({ id, firstName: id, lastName: "Nueva", worksiteId: "ws-lista" })
    await testDb.insert(schema.hrPeople).values({
      workerId: id, personalEmail: `${id}@correo.test`, seniorityOn: "2022-02-01", managerUserId: hrUserId("bruno"), ...person,
    })
    for (const [bucket, days] of Object.entries(balance ?? {})) {
      await testDb.insert(schema.hrVacationEntries).values({ id: `${bucket}-${id}`, workerId: id, kind: "apertura", bucket, days, effectiveOn: HR_OPENING_ON })
    }
  }
  const account = (workerId: string, values: Partial<typeof schema.users.$inferInsert> = {}) => testDb.insert(schema.users)
    .values({ id: `u-${workerId}`, name: workerId, email: `${workerId}@cuenta.test`, hashedPassword: "hash", workerId, ...values })
  const invitation = (workerId: string, expiresAt: string) => testDb.insert(schema.userInvitations)
    .values({ id: `inv-${workerId}`, email: `${workerId}@correo.test`, workerId, tokenHash: `hash-${workerId}`, expiresAt })
  const list = async (filters: object = {}) => (await people()).listPeople(hrActor("paula"), { worksiteId: "ws-lista", ...filters })
  const ids = async (filters: object) => (await list(filters)).rows.map((item) => item.workerId)

  beforeAll(async () => {
    await testDb.insert(schema.worksites).values({ id: "ws-lista", name: "Faena C", code: "HR-C", isActive: true })
    await testDb.update(schema.users).set({ isActive: false }).where(eq(schema.users.id, hrUserId("tomas")))
    await newPerson("completa")
    await newPerson("con-progresivos", {}, { normal: 20, progresivo: 3 })
    await newPerson("de-empresa", { personalEmail: "alguien@hr.test" }, { normal: 45, progresivo: 0 })
    await newPerson("jefe-apagado", { managerUserId: null, managerWorkerId: hrWorkerId("tomas") })
    await newPerson("jefe-sin-cuenta", { managerUserId: null, managerWorkerId: hrWorkerId("pedro") })
    await newPerson("sin-correo", { personalEmail: null }, { normal: 60, progresivo: 0 })
    await newPerson("sin-jefatura", { managerUserId: null })
    await newPerson("sin-saldo", {}, null)
    await account("completa")
    await account("sin-correo", { hashedPassword: createPendingPasswordMarker() })
    await account("sin-jefatura", { isActive: false })
    await invitation("de-empresa", "2099-01-01T00:00:00Z")
    await invitation("sin-saldo", "2026-01-01T00:00:00Z")
    await contract("completa", "c-indefinido", { contractType: "indefinido" })
    await contract("de-empresa", "c-20", { endsOn: day(20) })
    await contract("sin-correo", "c-5", { endsOn: day(5) })
    await contract("sin-jefatura", "c-31", { endsOn: day(31) })
    await contract("jefe-sin-cuenta", "c-paso", { endsOn: day(-1) })
    await contract("jefe-apagado", "c-ido", { endsOn: day(3), missingSince: "2026-12-01T00:00:00Z" })
  })

  it("dice qué le falta a cada ficha y en qué está su cuenta", async () => {
    expect((await list()).rows.map((item) => [item.workerId, item.gaps, item.account])).toEqual([
      ["completa", [], "activa"],
      ["con-progresivos", ["anios_acreditados"], "sin_cuenta"],
      ["de-empresa", ["correo_empresa"], "invitada"],
      ["jefe-apagado", ["jefatura_sin_cuenta"], "sin_cuenta"],
      ["jefe-sin-cuenta", ["jefatura_sin_cuenta"], "sin_cuenta"],
      ["sin-correo", ["correo"], "invitada"],
      ["sin-jefatura", ["jefatura"], "desactivada"],
      ["sin-saldo", ["saldo"], "sin_cuenta"],
    ])
  })

  it("la ficha trae el correo con que entra, que puede no ser el personal", async () => {
    const { getPerson } = await people()
    const accountEmail = async (id: string) => (await getPerson(hrActor("paula"), id)).accountEmail
    expect(await accountEmail("completa")).toBe("completa@cuenta.test")
    expect(await accountEmail("sin-jefatura")).toBe("sin-jefatura@cuenta.test")
    expect(await accountEmail("con-progresivos")).toBeNull()
    // Con la pura invitación todavía no hay cuenta.
    expect(await accountEmail("de-empresa")).toBeNull()
  })

  it("filtra, y pone arriba lo más urgente: el contrato que termina antes y el saldo más alto", async () => {
    expect((await list()).counts).toEqual({ total: 8, incomplete: 7, ending: 2, accumulated: 2 })
    expect(await ids({ ending: true })).toEqual(["sin-correo", "de-empresa"])
    expect(await ids({ accumulated: true })).toEqual(["sin-correo", "de-empresa"])
    expect(await ids({ incomplete: true })).not.toContain("completa")
    // Los totales cuentan sobre lo que deja el filtro de contrato.
    expect(await list({ contractType: "indefinido" })).toMatchObject({ rows: [{ workerId: "completa" }], counts: { total: 1, incomplete: 0, ending: 0 } })
  })

  it("en cada contrato avisa lo que no calza, para corregirlo en Talana", async () => {
    const id = hrWorkerId("pedro")
    const over = { status: "terminado", endsOn: "2020-12-31" }
    await contract(id, "1-bien", over)
    await contract(id, "2-falta", { ...over, missingSince: "2026-12-01T00:00:00Z" })
    await contract(id, "3-al-reves", { ...over, endsOn: "2019-12-31" })
    await contract(id, "4-indefinido", { ...over, contractType: "indefinido" })
    await contract(id, "5-sin-termino", { status: "terminado" })
    await contract(id, "6-vencido", { endsOn: "2020-12-31" })
    const { listWorkerContracts } = await import("./contracts")
    expect((await listWorkerContracts(id)).map((item) => [item.id, item.warning]).sort()).toEqual([
      ["1-bien", null],
      ["2-falta", expect.stringContaining("Talana ya no trae")],
      ["3-al-reves", expect.stringContaining("anterior al inicio")],
      ["4-indefinido", expect.stringContaining("Dice indefinido")],
      ["5-sin-termino", expect.stringContaining("no tiene fecha de término")],
      ["6-vencido", expect.stringContaining("ya pasó")],
    ])
  })
})
