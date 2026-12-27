import path from "node:path"
import { PGlite } from "@electric-sql/pglite"
import { and, eq } from "drizzle-orm"
import { drizzle } from "drizzle-orm/pglite"
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import * as schema from "@/db/schema"
import { HR_OPEN_WORKSITE, hrActor, hrUserId, hrWorkerId, seedHrFixture } from "@/lib/testing/hr-fixture"
import { migratePGlite } from "@/lib/testing/pglite-migrate"

const pg = new PGlite()
const testDb = drizzle(pg, { schema })
const testGlobal = globalThis as typeof globalThis & { __db?: typeof testDb }
// @ts-expect-error PGlite es compatible en tiempo de ejecución
testGlobal.__db = testDb

const TODAY = "2026-12-14"
vi.mock("@/lib/utils", async (original) => {
  const utils = await original<typeof import("@/lib/utils")>()
  return { ...utils, todayInChile: (at?: Parameters<typeof utils.todayInChile>[0]) => at ? utils.todayInChile(at) : TODAY }
})
vi.mock("@/lib/email/smtp", () => ({
  sendEmail: vi.fn().mockResolvedValue(undefined),
  sendBatchEmails: vi.fn().mockResolvedValue(undefined),
  getAppBaseUrl: () => "http://localhost",
}))

const approvals = await import("./approvals")
const db = testDb as unknown as Parameters<typeof approvals.reroutePendingAbsences>[0]

beforeAll(async () => {
  await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))
  await seedHrFixture(testDb)
})
beforeEach(async () => {
  await testDb.update(schema.users).set({ workerId: hrWorkerId("marta") }).where(eq(schema.users.id, hrUserId("marta")))
  await testDb.delete(schema.worksiteUsers).where(and(eq(schema.worksiteUsers.userId, hrUserId("bruno")), eq(schema.worksiteUsers.worksiteId, HR_OPEN_WORKSITE)))
  await testDb.delete(schema.notifications)
  await testDb.delete(schema.hrAbsences)
  await testDb.update(schema.workers).set({ isActive: true })
  await setManager("ana", "luis")
})
afterAll(async () => {
  delete testGlobal.__db
  await pg.close()
})

function setManager(key: "ana" | "pedro", manager: "luis" | "paula" | null) {
  return testDb.update(schema.hrPeople).set({ managerWorkerId: manager ? hrWorkerId(manager) : null })
    .where(eq(schema.hrPeople.workerId, hrWorkerId(key)))
}

async function pending(
  id: string, key: "ana" | "pedro" | "marta", level: "jefatura" | "faena" | "rrhh", approver: "luis" | "marta" | null, values: object = {},
) {
  await testDb.insert(schema.hrAbsences).values({
    id, workerId: hrWorkerId(key), type: "vacaciones", vacationBucket: "normal", startsOn: "2027-01-04", endsOn: "2027-01-08",
    businessDays: 5, calendarDays: 5, status: "solicitada", approverLevel: level, approverUserId: approver ? hrUserId(approver) : null,
    requestedAt: "2026-12-10T12:00:00Z", source: "chome", ...values,
  })
}

/** Hoy está afuera todo el día. */
async function away(key: "luis" | "marta" | "paula", values: object = {}) {
  await testDb.insert(schema.hrAbsences).values({
    id: `away-${key}`, workerId: hrWorkerId(key), type: "vacaciones", vacationBucket: "normal", startsOn: TODAY, endsOn: TODAY,
    businessDays: 1, calendarDays: 1, status: "aprobada", source: "chome", ...values,
  })
}

const row = async (id: string) => (await testDb.select().from(schema.hrAbsences).where(eq(schema.hrAbsences.id, id)))[0]!
const assignToFaena = (key: "bruno") => testDb.insert(schema.worksiteUsers).values({ userId: hrUserId(key), worksiteId: HR_OPEN_WORKSITE })
const notified = async () => (await testDb.select().from(schema.notifications)).map((sent) => sent.userId).sort()
const route = (key: "ana" | "luis" | "marta") => approvals.resolveApprover(db!, {
  workerId: hrWorkerId(key), legalKind: null, balanceAfter: 5, requesterUserIds: [],
})

describe("a quién le toca", () => {
  it("la jefatura directa; si falta o está ausente, quien aprueba en la faena", async () => {
    expect(await route("ana")).toEqual({ level: "jefatura", userId: hrUserId("luis"), name: "Luis Rojas" })
    expect(await route("luis")).toEqual({ level: "faena", userId: hrUserId("marta"), name: "Marta Díaz" })
    await away("luis")
    expect(await route("ana")).toMatchObject({ level: "faena", userId: hrUserId("marta") })
  })

  it("si en la faena tampoco está quien aprueba, otra persona de la faena o Recursos Humanos", async () => {
    await away("luis")
    await away("marta")
    expect(await route("ana")).toMatchObject({ level: "rrhh", userId: null })
    await assignToFaena("bruno")
    expect(await route("ana")).toMatchObject({ level: "faena", userId: hrUserId("bruno") })
  })

  it("con medio día o unas horas afuera, la jefatura igual está", async () => {
    await away("luis", { unit: "medio_dia", halfDayPart: "tarde", businessDays: 0.5 })
    expect(await route("ana")).toMatchObject({ level: "jefatura" })
  })

  it("si hoy no hay nadie de Recursos Humanos, también le llega al administrador", async () => {
    await pending("a1", "ana", "rrhh", null)
    await approvals.notifyAbsenceRequested("a1")
    expect(await notified()).toEqual([hrUserId("paula")])
    await away("paula")
    await approvals.notifyAbsenceRequested("a1")
    expect(await notified()).toEqual([hrUserId("admin"), hrUserId("paula")])
  })

  it("la jefatura que ya no trabaja no recibe nada, aunque su cuenta siga activa", async () => {
    await pending("a1", "ana", "jefatura", "luis")
    await testDb.update(schema.workers).set({ isActive: false }).where(eq(schema.workers.id, hrWorkerId("luis")))
    expect(await route("ana")).toMatchObject({ level: "faena", userId: hrUserId("marta") })
    expect(await approvals.managerAccount(db!, { managerWorkerId: hrWorkerId("luis"), managerUserId: null })).toBeNull()
    expect((await approvals.reroutePendingAbsences(db)).moved).toBe(1)
    expect(await row("a1")).toMatchObject({ approverLevel: "faena", approverUserId: hrUserId("marta") })
    expect(await approvals.isDirectManager({ ...hrActor("luis"), retired: true }, hrWorkerId("ana"))).toBe(false)
  })

  it("a nadie se le manda lo suyo por una cuenta que quedó sin vincular", async () => {
    // Marta tiene ficha en la faena, y la cuenta con que la administra no está vinculada a ella.
    await testDb.update(schema.users).set({ workerId: null }).where(eq(schema.users.id, hrUserId("marta")))
    expect(await route("marta")).toMatchObject({ level: "rrhh", userId: null })
    await assignToFaena("bruno")
    expect(await route("marta")).toMatchObject({ level: "faena", userId: hrUserId("bruno") })
    await pending("m1", "marta", "faena", null)
    await approvals.notifyAbsenceRequested("m1")
    expect(await notified()).toEqual([hrUserId("bruno")])
  })

  it("quien se suma a la faena recibe lo que sigue pendiente, y nadie lo recibe dos veces", async () => {
    await pending("a1", "ana", "faena", null)
    const morning = async () => (await approvals.reroutePendingAbsences(db)).notify()
    await morning()
    expect(await notified()).toEqual([hrUserId("marta")])
    await assignToFaena("bruno")
    await morning()
    await morning()
    expect(await notified()).toEqual([hrUserId("bruno"), hrUserId("marta")])
  })

  it("al cambiar la jefatura se reasigna y se avisa a quien la recibe", async () => {
    await pending("a1", "ana", "jefatura", "luis")
    await setManager("ana", "paula")
    const result = await approvals.reroutePendingAbsences(db, [hrWorkerId("ana")])
    expect(result.moved).toBe(1)
    expect(await row("a1")).toMatchObject({ approverLevel: "jefatura", approverUserId: hrUserId("paula"), version: 2 })
    expect(await testDb.select().from(schema.notifications)).toEqual([])
    await result.notify()
    expect((await testDb.select().from(schema.notifications)).map((sent) => [sent.userId, sent.entityHref]))
      .toEqual([[hrUserId("paula"), "/mi/equipo/a1"]])
  })

  it("cada mañana sólo mueve lo que quien lo tiene ya no puede resolver, y no se lo devuelve", async () => {
    await pending("a1", "ana", "jefatura", "luis")
    expect((await approvals.reroutePendingAbsences(db)).moved).toBe(0)
    await away("luis")
    expect((await approvals.reroutePendingAbsences(db)).moved).toBe(1)
    expect(await row("a1")).toMatchObject({ approverLevel: "faena", approverUserId: hrUserId("marta") })
    await testDb.delete(schema.hrAbsences).where(eq(schema.hrAbsences.id, "away-luis"))
    expect((await approvals.reroutePendingAbsences(db)).moved).toBe(0)
    expect((await row("a1")).approverLevel).toBe("faena")
  })

  it("si con una persona falla, las demás quedan reasignadas y avisadas igual", async () => {
    await pending("a1", "ana", "jefatura", "luis")
    await pending("p1", "pedro", "jefatura", "luis")
    await away("luis")
    await pg.exec(`CREATE FUNCTION falla() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'falla'; END $$;
      CREATE TRIGGER falla BEFORE UPDATE ON hr_absences FOR EACH ROW WHEN (OLD.id = 'a1') EXECUTE FUNCTION falla()`)
    try {
      const result = await approvals.reroutePendingAbsences(db)
      expect(result).toMatchObject({ moved: 1, failed: 1 })
      await result.notify()
    } finally {
      await pg.exec("DROP TRIGGER falla ON hr_absences; DROP FUNCTION falla")
    }
    expect((await row("a1")).approverLevel).toBe("jefatura")
    expect((await row("p1")).approverLevel).toBe("faena")
    expect(await notified()).toEqual([hrUserId("marta")])
  })

  it("anula las solicitudes de quien ya no trabaja", async () => {
    await pending("p1", "pedro", "jefatura", "luis")
    await testDb.update(schema.workers).set({ isActive: false }).where(eq(schema.workers.id, hrWorkerId("pedro")))
    expect((await approvals.reroutePendingAbsences(db)).moved).toBe(1)
    expect(await row("p1")).toMatchObject({ status: "anulada", cancelReason: "La persona ya no trabaja en la empresa." })
  })

  it("insiste una sola vez con lo que parte en tres días y nadie ha resuelto", async () => {
    const reminders = async () => (await testDb.select().from(schema.notifications)).map((sent) => [sent.userId, sent.title, sent.entityHref]).sort()
    await pending("lejos", "ana", "jefatura", "luis", { startsOn: "2026-12-18", endsOn: "2026-12-18" })
    // Pedida hoy: el primer aviso acaba de salir.
    await pending("recien", "marta", "rrhh", null, { startsOn: "2026-12-15", endsOn: "2026-12-15", requestedAt: `${TODAY}T15:00:00Z` })
    expect(await approvals.remindUnresolvedAbsences(TODAY)).toEqual({ unresolved: 0 })
    expect(await reminders()).toEqual([])

    await pending("cerca", "pedro", "jefatura", "luis", { startsOn: "2026-12-17", endsOn: "2026-12-18" })
    expect(await approvals.remindUnresolvedAbsences(TODAY)).toEqual({ unresolved: 1 })
    const first = [
      [hrUserId("luis"), "Sin respuesta: Pedro Lagos pide vacaciones", "/mi/equipo/cerca"],
      [hrUserId("paula"), "Sin respuesta: Pedro Lagos pide vacaciones", "/rrhh/ausencias/cerca"],
    ]
    expect(await reminders()).toEqual(first)
    // Que pase a otras manos no lo repite.
    await testDb.update(schema.hrAbsences).set({ approverLevel: "faena", approverUserId: hrUserId("marta"), version: 2 }).where(eq(schema.hrAbsences.id, "cerca"))
    expect(await approvals.remindUnresolvedAbsences(TODAY)).toEqual({ unresolved: 1 })
    expect(await reminders()).toEqual(first)
  })

  it("reconoce la jefatura directa, y a nadie como jefatura de sí mismo", async () => {
    expect(await approvals.isDirectManager(hrActor("luis"), hrWorkerId("ana"))).toBe(true)
    expect(await approvals.isDirectManager(hrActor("marta"), hrWorkerId("ana"))).toBe(false)
    expect(await approvals.isDirectManager(hrActor("luis"), hrWorkerId("luis"))).toBe(false)
  })
})
