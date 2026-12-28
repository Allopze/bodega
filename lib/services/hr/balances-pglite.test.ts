import path from "node:path"
import { PGlite } from "@electric-sql/pglite"
import { and, eq } from "drizzle-orm"
import { drizzle } from "drizzle-orm/pglite"
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest"
import * as schema from "@/db/schema"
import { HR_OPENING_ON, hrActor, hrUserId, hrWorkerId, seedHrFixture } from "@/lib/testing/hr-fixture"
import { migratePGlite } from "@/lib/testing/pglite-migrate"

const pg = new PGlite()
const testDb = drizzle(pg, { schema })
const testGlobal = globalThis as typeof globalThis & { __db?: typeof testDb }
// @ts-expect-error PGlite es compatible en tiempo de ejecución
testGlobal.__db = testDb

const balances = await import("./balances")

beforeAll(async () => {
  await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))
  await seedHrFixture(testDb)
})
beforeEach(async () => {
  await pg.exec("DELETE FROM hr_vacation_entries WHERE kind <> 'apertura'")
})
afterAll(async () => {
  delete testGlobal.__db
  await pg.close()
})

const grants = (key: "luis" | "tomas" | "ana") => testDb.select().from(schema.hrVacationEntries).where(and(
  eq(schema.hrVacationEntries.workerId, hrWorkerId(key)), eq(schema.hrVacationEntries.kind, "progresivo_anual"),
))
const seniority = (key: "luis" | "tomas" | "ana", seniorityOn: string, priorYears: number) => testDb.update(schema.hrPeople)
  .set({ seniorityOn, priorYears }).where(eq(schema.hrPeople.workerId, hrWorkerId(key)))

/** Lo que quedó en la auditoría de un movimiento: qué y quién. */
const trail = async (id: string) => (await testDb.select().from(schema.auditLog).where(eq(schema.auditLog.entityId, id)).orderBy(schema.auditLog.createdAt))
  .map((logged) => [logged.action, logged.userId])

describe("días progresivos", () => {
  it("abona cada aniversario una sola vez, aunque la tarea se salte días o se repita", async () => {
    await seniority("luis", "2010-05-15", 0)
    await seniority("tomas", "2010-05-15", 0)
    expect(await balances.grantProgressiveDays("2027-05-14")).toEqual({ granted: 0, corrected: 0, failed: 0 })
    expect(await balances.grantProgressiveDays("2028-07-01")).toEqual({ granted: 2, corrected: 0, failed: 0 })
    expect(await balances.grantProgressiveDays("2028-07-02")).toEqual({ granted: 0, corrected: 0, failed: 0 })
    // 17 y 18 años cumplidos en 2027 y 2028: 2 días cada vez.
    expect((await grants("luis")).map((entry) => [entry.effectiveOn, entry.days]).sort())
      .toEqual([["2027-05-15", 2], ["2028-05-15", 2]])
    // Tomás sigue en Talana: allá se le calculan.
    expect(await grants("tomas")).toEqual([])
  })

  it("quien entró un 29 de febrero cumple el 1 de marzo en los años comunes", async () => {
    await seniority("ana", "2012-02-29", 0)
    await balances.grantProgressiveDays("2027-02-28")
    expect(await grants("ana")).toEqual([])
    await balances.grantProgressiveDays("2027-03-01")
    expect((await grants("ana")).map((entry) => entry.effectiveOn)).toEqual(["2027-03-01"])
  })

  it("si con una persona falla, a las demás se les abona igual", async () => {
    await seniority("luis", "2010-05-15", 0)
    await seniority("ana", "2010-05-15", 0)
    await pg.exec(`CREATE FUNCTION falla() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'falla'; END $$;
      CREATE TRIGGER falla BEFORE INSERT ON hr_vacation_entries FOR EACH ROW WHEN (NEW.worker_id = '${hrWorkerId("ana")}') EXECUTE FUNCTION falla()`)
    try {
      expect(await balances.grantProgressiveDays("2027-06-01")).toEqual({ granted: 1, corrected: 0, failed: 1 })
    } finally {
      await pg.exec("DROP TRIGGER falla ON hr_vacation_entries; DROP FUNCTION falla")
    }
    expect(await grants("ana")).toEqual([])
    expect(await balances.grantProgressiveDays("2027-06-01")).toEqual({ granted: 1, corrected: 0, failed: 0 })
  })
})

describe("corregir la antigüedad", () => {
  const reconcile = (today: string, key: "luis" | "tomas" = "luis") => testDb.transaction((tx) => balances.reconcileProgressiveDays(
    tx as unknown as Parameters<typeof balances.reconcileProgressiveDays>[0], hrWorkerId(key), { today, actorUserId: hrUserId("paula") },
  ))
  const rows = async () => (await grants("luis")).map((entry) => [entry.effectiveOn, entry.days]).sort()

  it("mueve el abono de ese año en vez de sumar otro, y queda en la auditoría", async () => {
    await seniority("luis", "2010-05-15", 0)
    await balances.grantProgressiveDays("2027-06-01")
    await seniority("luis", "2010-03-01", 0)
    expect(await reconcile("2027-06-01")).toEqual({ granted: 0, corrected: 1 })
    expect(await rows()).toEqual([["2027-03-01", 2]])
    const [entry] = await grants("luis")
    const [logged] = await testDb.select().from(schema.auditLog)
      .where(and(eq(schema.auditLog.entityId, entry!.id), eq(schema.auditLog.action, "update")))
    expect(logged).toMatchObject({ userId: hrUserId("paula"), entityType: "hr_vacation_entry" })
  })

  it("al acreditar años ajusta los días ya abonados y agrega los que faltaban", async () => {
    await seniority("luis", "2012-05-15", 0)
    await balances.grantProgressiveDays("2028-06-01")
    expect(await rows()).toEqual([["2027-05-15", 1], ["2028-05-15", 2]])
    await seniority("luis", "2012-05-15", 10)
    expect(await reconcile("2028-06-01")).toEqual({ granted: 0, corrected: 2 })
    expect(await rows()).toEqual([["2027-05-15", 5], ["2028-05-15", 5]])
  })

  it("quita los que ya no corresponden, y queda quién los abonó y quién los quitó", async () => {
    await seniority("luis", "2012-05-15", 0)
    await balances.grantProgressiveDays("2027-06-01")
    const [granted] = await grants("luis")
    await seniority("luis", "2020-05-15", 0)
    expect(await reconcile("2027-06-01")).toEqual({ granted: 0, corrected: 1 })
    expect(await rows()).toEqual([])
    // El abono lo hizo la tarea de la mañana.
    expect(await trail(granted!.id)).toEqual([["create", null], ["delete", hrUserId("paula")]])
  })

  it("no toca los de quien sigue en Talana ni los de quien ya no trabaja", async () => {
    await seniority("tomas", "2010-05-15", 0)
    await seniority("luis", "2010-05-15", 0)
    await testDb.update(schema.workers).set({ isActive: false }).where(eq(schema.workers.id, hrWorkerId("luis")))
    expect([await reconcile("2027-06-01", "tomas"), await reconcile("2027-06-01")]).toEqual(Array(2).fill({ granted: 0, corrected: 0 }))
    await testDb.update(schema.workers).set({ isActive: true }).where(eq(schema.workers.id, hrWorkerId("luis")))
  })
})

describe("saldo", () => {
  it("se proyecta a la fecha pedida, con el mes de cada persona, para varias de una vez", async () => {
    await seniority("ana", "2020-03-01", 0)
    await seniority("tomas", "2022-02-15", 0)
    const result = await balances.getVacationBalances([hrWorkerId("ana"), hrWorkerId("tomas")], { asOf: "2027-01-01" })
    expect(result.get(hrWorkerId("ana"))).toMatchObject({ known: true, source: "chome", total: 23.25, normal: { openingOn: HR_OPENING_ON } })
    expect(result.get(hrWorkerId("tomas"))).toMatchObject({ source: "talana", total: 21.29 })
  })

  it("sólo RR. HH. ajusta, nunca lo propio, a quien sigue en Talana ni a quien ya no trabaja", async () => {
    const input = { workerId: hrWorkerId("ana"), bucket: "normal" as const, days: 2, effectiveOn: HR_OPENING_ON, reason: "Acuerdo" }
    await expect(balances.adjustVacationBalance(hrActor("marta"), input)).rejects.toMatchObject({ code: "forbidden" })
    await expect(balances.adjustVacationBalance(hrActor("paula"), { ...input, workerId: hrWorkerId("paula") }))
      .rejects.toThrow("tu propio saldo")
    await expect(balances.adjustVacationBalance(hrActor("paula"), { ...input, workerId: hrWorkerId("tomas") }))
      .rejects.toThrow("Talana")
    await expect(balances.adjustVacationBalance(hrActor("paula"), { ...input, workerId: "sin-ficha" })).rejects.toMatchObject({ code: "not_found" })
    const setActive = (isActive: boolean) => testDb.update(schema.workers).set({ isActive }).where(eq(schema.workers.id, hrWorkerId("ana")))
    await setActive(false)
    await expect(balances.adjustVacationBalance(hrActor("paula"), input)).rejects.toThrow("ya no trabaja")
    await setActive(true)
    expect((await balances.adjustVacationBalance(hrActor("paula"), input)).normal.adjustments).toBe(2)
    expect((await balances.listVacationEntries(hrActor("ana"), hrWorkerId("ana")))
      .find((entry) => entry.kind === "ajuste")).toMatchObject({ days: 2, createdByName: "Paula Vera" })
    await expect(balances.listVacationEntries(hrActor("luis"), hrWorkerId("ana"))).rejects.toMatchObject({ code: "not_found" })
  })

  it("enviar dos veces el mismo ajuste lo suma una sola", async () => {
    const paula = hrActor("paula")
    const input = {
      entryId: "hrvac-0123456789abcdefghijk", workerId: hrWorkerId("ana"), bucket: "normal" as const, days: 2, effectiveOn: HR_OPENING_ON, reason: "Acuerdo",
    }
    await balances.adjustVacationBalance(paula, input)
    expect((await balances.adjustVacationBalance(paula, input)).normal.adjustments).toBe(2)
    expect(await testDb.select().from(schema.auditLog).where(eq(schema.auditLog.entityId, input.entryId))).toHaveLength(1)
    // Con otros datos no se pierde en silencio.
    await expect(balances.adjustVacationBalance(paula, { ...input, days: 3 })).rejects.toThrow("con otros datos")
    await expect(balances.adjustVacationBalance(paula, { ...input, workerId: hrWorkerId("luis") })).rejects.toThrow("con otros datos")
    // Dos iguales a propósito son dos formularios.
    expect((await balances.adjustVacationBalance(paula, { ...input, entryId: "hrvac-zyxwvutsrqponmlkjihgf" })).normal.adjustments).toBe(4)
    await expect(balances.adjustVacationBalance(paula, { ...input, entryId: "open-n-ana" })).rejects.toThrow("Vuelve a abrir")
  })
})
