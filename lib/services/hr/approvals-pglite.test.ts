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
  await testDb.delete(schema.auditLog)
  await testDb.delete(schema.hrAbsences)
  await testDb.update(schema.workers).set({ isActive: true })
  await testDb.update(schema.users).set({ isActive: true })
  await setManager("ana", "luis")
})
afterAll(async () => {
  delete testGlobal.__db
  await pg.close()
})

function setManager(key: "ana" | "pedro", manager: "luis" | "paula" | null) {
  return testDb.update(schema.hrPeople).set({ managerWorkerId: manager ? hrWorkerId(manager) : null, managerUserId: null })
    .where(eq(schema.hrPeople.workerId, hrWorkerId(key)))
}

async function pending(
  id: string, key: "ana" | "pedro" | "marta" | "tomas", level: "jefatura" | "faena" | "rrhh", approver: "luis" | "marta" | null, values: object = {},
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
const holders = async () => Object.fromEntries((await testDb.select().from(schema.hrAbsences).where(eq(schema.hrAbsences.status, "solicitada")))
  .map((absence) => [absence.id, absence.approverLevel]))
const logged = async () => (await testDb.select().from(schema.auditLog)).map((entry) => [entry.action, entry.entityId, JSON.parse(entry.newState!)])
/** Falla al guardar la ausencia «a1». */
async function whileFailing(run: () => Promise<void>) {
  await pg.exec(`CREATE FUNCTION falla() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'falla'; END $$;
    CREATE TRIGGER falla BEFORE UPDATE ON hr_absences FOR EACH ROW WHEN (OLD.id = 'a1') EXECUTE FUNCTION falla()`)
  try { await run() } finally { await pg.exec("DROP TRIGGER falla ON hr_absences; DROP FUNCTION falla") }
}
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
    expect(await route("ana")).toEqual({ level: "rrhh", userId: null, name: "Recursos Humanos" })
    await assignToFaena("bruno")
    expect(await route("ana")).toMatchObject({ level: "faena", userId: hrUserId("bruno") })
  })

  it.each([
    ["con medio día afuera", { unit: "medio_dia", halfDayPart: "tarde", businessDays: 0.5 }],
    ["si volvió hoy", { startsOn: "2026-12-07", endsOn: "2026-12-13" }],
    ["si parte mañana", { startsOn: "2026-12-15", endsOn: "2026-12-18" }],
    ["si sólo lo pidió", { status: "solicitada", approverLevel: "rrhh" }],
  ])("%s, la jefatura igual está", async (_when, values) => {
    await away("luis", values)
    expect(await route("ana")).toMatchObject({ level: "jefatura" })
  })

  it("la cuenta de la jefatura se encuentra por su ficha o es una cuenta sin ficha, y tiene que estar activa", async () => {
    const account = (ref: object) => approvals.managerAccount(db!, { managerWorkerId: null, managerUserId: null, ...ref })
    expect(await account({})).toBeNull()
    expect(await account({ managerWorkerId: hrWorkerId("luis") })).toEqual({ userId: hrUserId("luis"), name: "Luis Rojas" })
    expect(await account({ managerUserId: hrUserId("bruno") })).toEqual({ userId: hrUserId("bruno"), name: "Bruno Mora" })
    await testDb.update(schema.users).set({ isActive: false })
    expect(await account({ managerWorkerId: hrWorkerId("luis") })).toBeNull()
  })

  it("si hoy no hay nadie de Recursos Humanos, también le llega al administrador", async () => {
    await pending("a1", "ana", "rrhh", null)
    await away("luis")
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
    // La de Pedro pasó a la faena cuando Luis faltó: que cambie la jefatura de Ana no se la devuelve.
    await pending("p1", "pedro", "faena", "marta")
    await setManager("ana", "paula")
    expect((await approvals.reroutePendingAbsences(db, [])).moved).toBe(0)
    const result = await approvals.reroutePendingAbsences(db, [hrWorkerId("ana")])
    expect(result.moved).toBe(1)
    expect(await holders()).toEqual({ a1: "jefatura", p1: "faena" })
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
    await whileFailing(async () => {
      const result = await approvals.reroutePendingAbsences(db)
      expect(result).toMatchObject({ moved: 1, failed: 1 })
      await result.notify()
    })
    expect(await holders()).toEqual({ a1: "jefatura", p1: "faena" })
    expect(await notified()).toEqual([hrUserId("marta")])
  })

  it("al cambiar una jefatura, si algo falla se deshace todo", async () => {
    await pending("a1", "ana", "jefatura", "luis")
    await setManager("ana", null)
    await whileFailing(() => expect(approvals.reroutePendingAbsences(db, [hrWorkerId("ana")])).rejects.toThrow())
  })

  it("anula las solicitudes de quien ya no trabaja, y lo aprobado queda como estaba", async () => {
    await pending("p1", "pedro", "jefatura", "luis")
    await pending("p2", "pedro", "jefatura", null, { status: "aprobada" })
    await testDb.update(schema.workers).set({ isActive: false }).where(eq(schema.workers.id, hrWorkerId("pedro")))
    expect((await approvals.reroutePendingAbsences(db)).moved).toBe(1)
    expect(await row("p1")).toMatchObject({ status: "anulada", cancelReason: "La persona ya no trabaja en la empresa.", version: 2 })
    expect(await row("p2")).toMatchObject({ status: "aprobada", version: 1 })
    expect(await logged()).toEqual([["cancel", "p1", { status: "anulada", startsOn: "2027-01-04", endsOn: "2027-01-08" }]])
  })

  it("al reasignar decide el saldo, igual que al pedir: primero lo que se pidió antes, y cada saldo por su lado", async () => {
    const day = (date: string) => ({ requestedAt: `2026-12-${date}T12:00:00Z` })
    await pending("aprobadas", "ana", "jefatura", null, { status: "aprobada", ...day("01") })
    await pending("de-pedro", "pedro", "jefatura", "luis", { businessDays: 15, ...day("02") })
    await pending("primera", "ana", "jefatura", "luis", { businessDays: 15, ...day("03") })
    await pending("segunda", "ana", "jefatura", "luis", { businessDays: 10, ...day("04") })
    await pending("progresivos", "ana", "jefatura", "luis", { vacationBucket: "progresivo", businessDays: 2, ...day("05") })
    await pending("progresivos-de-mas", "ana", "jefatura", "luis", { vacationBucket: "progresivo", businessDays: 1, ...day("06") })
    await pending("sin-goce", "ana", "jefatura", "luis", { type: "permiso_sin_goce", legalKind: "otro", vacationBucket: null, businessDays: 30, ...day("07") })
    // Cada mañana no se recalcula lo que está en manos de quien sí puede resolverlo.
    expect((await approvals.reroutePendingAbsences(db)).moved).toBe(0)
    await setManager("ana", null)
    expect((await approvals.reroutePendingAbsences(db, [hrWorkerId("ana")])).moved).toBe(5)
    expect(await holders()).toEqual({
      "de-pedro": "jefatura", primera: "faena", segunda: "rrhh", progresivos: "faena", "progresivos-de-mas": "rrhh", "sin-goce": "faena",
    })
    expect((await logged()).find(([, id]) => id === "segunda")).toEqual(["update", "segunda", { approverLevel: "rrhh" }])
    // Si nada cambia, no se toca.
    expect((await approvals.reroutePendingAbsences(db, [hrWorkerId("ana")])).moved).toBe(0)
    expect((await row("primera")).version).toBe(2)
  })

  it("las vacaciones de quien no tiene saldo inicial van a Recursos Humanos", async () => {
    const workerId = "w-sin-saldo"
    await testDb.insert(schema.workers).values({ id: workerId, firstName: "Nora", lastName: "Paz", worksiteId: HR_OPEN_WORKSITE })
    await testDb.insert(schema.hrPeople).values({ workerId, absencesSource: "chome", absencesSwitchedAt: "2026-12-01T12:00:00Z" })
    await pending("n1", "ana", "faena", null, { workerId })
    expect((await approvals.reroutePendingAbsences(db, [workerId])).moved).toBe(1)
    expect(await row("n1")).toMatchObject({ approverLevel: "rrhh" })
  })

  it("cada mañana deja quieto lo de Recursos Humanos y lo de quien sigue en Talana, y releva a quien la tenía en la faena", async () => {
    await pending("en-rrhh", "ana", "rrhh", null)
    await pending("en-talana", "tomas", "jefatura", "luis")
    await pending("de-marta", "pedro", "faena", "marta")
    await away("luis")
    await away("marta")
    await assignToFaena("bruno")
    expect((await approvals.reroutePendingAbsences(db)).moved).toBe(1)
    expect(await holders()).toEqual({ "en-rrhh": "rrhh", "en-talana": "jefatura", "de-marta": "faena" })
    expect((await row("de-marta")).approverUserId).toBe(hrUserId("bruno"))
  })

  it("el aviso dice quién, qué y cuándo; de lo reservado no dice qué es, y de lo resuelto no hay aviso", async () => {
    const hours = { type: "permiso_con_goce", vacationBucket: null, unit: "horas", endsOn: "2027-01-04", startTime: "09:00", endTime: "11:30" }
    await pending("a1", "ana", "jefatura", "luis")
    await pending("a2", "ana", "jefatura", "luis", { ...hours, legalKind: "otro" })
    await pending("a3", "ana", "rrhh", null, { ...hours, legalKind: "salud" })
    await pending("a4", "ana", "jefatura", "luis", { status: "aprobada" })
    for (const id of ["a1", "a2", "a3", "a4"]) await approvals.notifyAbsenceRequested(id)
    expect((await testDb.select().from(schema.notifications)).map((sent) => [sent.entityId, sent.title, sent.body]).sort()).toEqual([
      ["a1", "Ana Soto pide vacaciones", "04-01-2027 al 08-01-2027, 5 días hábiles"],
      ["a2", "Ana Soto pide un permiso", "04-01-2027 de 09:00 a 11:30"],
      ["a3", "Ana Soto pide una ausencia", "04-01-2027 de 09:00 a 11:30"],
    ])
  })

  it("insiste una sola vez con lo que parte en tres días y nadie ha resuelto", async () => {
    const reminders = async () => (await testDb.select().from(schema.notifications)).map((sent) => [sent.userId, sent.title, sent.entityHref]).sort()
    await pending("lejos", "ana", "jefatura", "luis", { startsOn: "2026-12-18", endsOn: "2026-12-18" })
    // Pedida hoy: el primer aviso acaba de salir.
    await pending("recien", "marta", "rrhh", null, { startsOn: "2026-12-15", endsOn: "2026-12-15", requestedAt: `${TODAY}T15:00:00Z` })
    await pending("resuelta", "ana", "jefatura", "luis", { startsOn: "2026-12-15", endsOn: "2026-12-15", status: "aprobada" })
    await pending("en-talana", "tomas", "jefatura", "luis", { startsOn: "2026-12-15", endsOn: "2026-12-15" })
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
    // Bruno figura como jefatura de Ana desde una cuenta que se llama igual que ella: puede ser la misma persona.
    await testDb.update(schema.hrPeople).set({ managerWorkerId: null, managerUserId: hrUserId("bruno") }).where(eq(schema.hrPeople.workerId, hrWorkerId("ana")))
    expect(await approvals.isDirectManager(hrActor("bruno"), hrWorkerId("ana"))).toBe(true)
    expect(await approvals.isDirectManager({ ...hrActor("bruno"), lookalikeWorkerIds: [hrWorkerId("ana")] }, hrWorkerId("ana"))).toBe(false)
  })
})
