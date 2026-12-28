import path from "node:path"
import { PGlite } from "@electric-sql/pglite"
import { and, eq } from "drizzle-orm"
import { drizzle } from "drizzle-orm/pglite"
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import * as schema from "@/db/schema"
import { hrUserId, hrWorkerId, seedHrFixture } from "@/lib/testing/hr-fixture"
import { migratePGlite } from "@/lib/testing/pglite-migrate"

const balances = vi.hoisted(() => ({ overTwoPeriods: new Set<string>() }))
vi.mock("./balances", () => ({
  getVacationBalances: async (ids: string[]) =>
    new Map(ids.map((id) => [id, { known: true, overTwoPeriods: balances.overTwoPeriods.has(id) }])),
}))
vi.mock("@/lib/email/smtp", () => ({
  getAppBaseUrl: () => "http://localhost",
  sendEmail: async () => ({ sent: true }),
  sendBatchEmails: async () => ({ sent: true, count: 0 }),
}))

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
beforeEach(async () => {
  balances.overTwoPeriods.clear()
  await testDb.delete(schema.notifications)
  await testDb.delete(schema.hrContracts)
})

const run = async (day: string) => (await import("./alerts")).runHrDailyAlerts(new Date(`${day}T12:00:00Z`))

const contract = (id: string, key: "ana" | "pedro", values: Partial<typeof schema.hrContracts.$inferInsert>) =>
  testDb.insert(schema.hrContracts).values({
    id, workerId: hrWorkerId(key), contractType: "plazo_fijo", status: "vigente", source: "chome", startsOn: "2026-01-01", ...values,
  })

const sent = (type: "hr_contract_ending" | "hr_vacation_accumulated") => testDb.select().from(schema.notifications)
  .where(and(eq(schema.notifications.type, type), eq(schema.notifications.userId, hrUserId("paula"))))

describe("avisos diarios de Recursos Humanos", () => {
  it("un contrato que aparece con 12 días recibe un aviso, y otro al entrar en los 5 aunque se salte un día", async () => {
    await contract("c-ana", "ana", { endsOn: "2027-01-31" })
    await run("2026-12-31") // faltan 31: todavía nada
    expect(await sent("hr_contract_ending")).toHaveLength(0)
    await run("2027-01-19") // faltan 12
    await run("2027-01-19")
    await run("2027-01-20")
    expect(await sent("hr_contract_ending")).toHaveLength(1)
    await run("2027-01-27") // faltan 4: no se corrió con 5
    await run("2027-01-31")
    await run("2027-02-01")
    const notices = await sent("hr_contract_ending")
    expect(notices.map((notice) => notice.body).sort()).toEqual([
      "Su contrato (plazo fijo) termina en 12 días, el 31-01-2027.", "Su contrato (plazo fijo) termina en 4 días, el 31-01-2027.",
    ])
    expect(notices[0]!.entityHref).toBe(`/rrhh/personas/${hrWorkerId("ana")}`)
  })

  it("los que entran el mismo día van en un solo aviso; uno con otra fecha de término vuelve a avisar", async () => {
    await contract("c-ana", "ana", { endsOn: "2027-01-31" })
    await contract("c-pedro", "pedro", { endsOn: "2027-01-28" })
    expect(await run("2027-01-04")).toMatchObject({ contractEndings: 2 })
    await run("2027-01-05")
    const [both, ...rest] = await sent("hr_contract_ending")
    expect(rest).toEqual([])
    expect(both).toMatchObject({
      title: "2 contratos por terminar", body: "Pedro Lagos, el 28-01-2027; Ana Soto, el 31-01-2027.", entityHref: "/rrhh?ver=por-terminar",
    })
    await testDb.update(schema.hrContracts).set({ endsOn: "2027-01-30" }).where(eq(schema.hrContracts.id, "c-ana"))
    await run("2027-01-05")
    expect((await sent("hr_contract_ending")).map((notice) => notice.title).sort()).toEqual(["2 contratos por terminar", "Contrato por terminar: Ana Soto"])
  })

  it("si el aviso no se pudo guardar, sale en la corrida siguiente", async () => {
    await contract("c-ana", "ana", { endsOn: "2027-01-31" })
    await pg.exec(`CREATE FUNCTION falla() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'falla'; END $$;
      CREATE TRIGGER falla BEFORE INSERT ON notifications FOR EACH ROW EXECUTE FUNCTION falla()`)
    await expect(run("2027-01-04")).rejects.toThrow()
    await pg.exec("DROP TRIGGER falla ON notifications; DROP FUNCTION falla")
    await run("2027-01-05")
    expect(await sent("hr_contract_ending")).toHaveLength(1)
  })

  it("si nadie tiene todavía el rol de Recursos Humanos, no se da por avisado: sale cuando alguien lo tenga", async () => {
    await contract("c-ana", "ana", { endsOn: "2027-01-31" })
    await testDb.update(schema.users).set({ isActive: false })
    expect(await run("2027-01-04")).toMatchObject({ contractEndings: 1 })
    await testDb.update(schema.users).set({ isActive: true })
    await run("2027-01-05")
    expect(await sent("hr_contract_ending")).toHaveLength(1)
  })

  it("no avisa por un plazo que un anexo posterior dejó indefinido, ni por contratos terminados", async () => {
    await contract("c-ana", "ana", { endsOn: "2027-01-10" })
    await contract("a-ana", "ana", { kind: "anexo", contractType: "indefinido", startsOn: "2026-06-01" })
    await contract("c-pedro", "pedro", { status: "terminado", endsOn: "2027-01-10" })
    expect(await run("2027-01-01")).toMatchObject({ contractEndings: 0 })
    expect(await sent("hr_contract_ending")).toHaveLength(0)
  })

  it("las vacaciones acumuladas avisan una vez al mes con cuántas personas, y nada si son cero", async () => {
    await run("2027-01-04")
    expect(await sent("hr_vacation_accumulated")).toHaveLength(0)
    balances.overTwoPeriods.add(hrWorkerId("ana")).add(hrWorkerId("luis"))
    expect(await run("2027-01-05")).toMatchObject({ accumulated: 2 })
    await run("2027-01-25")
    const notices = await sent("hr_vacation_accumulated")
    expect(notices).toHaveLength(1)
    expect(notices[0]!.body).toMatch(/^2 personas tienen/)
    await run("2027-02-01")
    expect(await sent("hr_vacation_accumulated")).toHaveLength(2)
  })
})
