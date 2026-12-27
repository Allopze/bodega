import { and, eq, inArray } from "drizzle-orm"
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import * as schema from "@/db/schema"
import { accruedVacationDays } from "@/lib/hr/balance"
import { FakeTalana, rawBalance, rawContract, rawPerson, rawVacation } from "@/lib/integrations/talana/hr/__tests__/fake-talana"
import { openHrDb, talanaLike } from "@/lib/integrations/talana/hr/__tests__/hr-db"
import { logger } from "@/lib/logger"
import { addBusinessDays } from "@/lib/prevention/miper/business-days"
import { computeRutDv } from "@/lib/rut"
import { HR_CLOSED_WORKSITE, HR_OPENING_ON, HR_OPEN_WORKSITE, hrActor, hrWorkerId } from "@/lib/testing/hr-fixture"
import { todayInChile } from "@/lib/utils"

vi.mock("@/lib/email/smtp", () => ({
  sendEmail: vi.fn().mockResolvedValue(undefined), sendBatchEmails: vi.fn().mockResolvedValue(undefined), getAppBaseUrl: () => "http://localhost",
}))

const base = openHrDb()
const { db } = base
const { listHrWorksites, openHrWorksite, returnHrWorksite } = await import("./worksites")
const { runHrTransfer } = await import("@/lib/integrations/talana/hr/hr-transfer")
const { explainTransferItem } = await import("@/lib/integrations/talana/hr/hr-review")
const { cancelAbsence, getAbsence, registerAbsence, requestAbsence } = await import("./absences")
const { adjustVacationBalance, getVacationBalance, grantProgressiveDays } = await import("./balances")
const { listOpenOutbox } = await import("./talana-outbox")

beforeAll(() => base.seed())
beforeEach(() => base.reset())
afterAll(() => base.close())

const paula = hrActor("paula")
const TODAY = todayInChile()
const run = (talana: FakeTalana, mode: "apply" | "simulate" = "apply") => runHrTransfer({ trigger: "cron", mode, client: talana.client(), contacts: "real" })
const rut = (body: number) => `${body}-${computeRutDv(String(body))}`
const ANA = { workerId: hrWorkerId("ana"), id: 9000, rut: rut(91000001), since: "2020-03-01" }
const TOMAS = { workerId: hrWorkerId("tomas"), id: 9005, rut: rut(91000006), since: "2022-02-01" }

/** El saldo que Talana tendría hoy si partió con esos días el 1 de diciembre. */
function setBalance(talana: FakeTalana, who: typeof ANA, days: number, progressive = 0) {
  const accrued = accruedVacationDays({ since: who.since, from: HR_OPENING_ON, to: TODAY })
  talana.balances = [...talana.balances.filter((row) => row.empleado_id !== who.id), rawBalance(who.id, who.rut, days + accrued, progressive, TODAY)]
}
const view = async (worksiteId: string) => (await listHrWorksites(paula)).find((row) => row.worksiteId === worksiteId)!
/** Alguien más en la faena que sigue en Talana, contratado en 2022. */
async function newWorker(talana: FakeTalana) {
  const who = { workerId: "w-extra-1", id: 1, rut: rut(92000001) }
  await db.insert(schema.workers).values({ id: who.workerId, rut: who.rut, firstName: "Otra", lastName: "Persona", position: "Cargo", worksiteId: HR_CLOSED_WORKSITE })
  talana.people.push(rawPerson(who))
  talana.contracts.push(rawContract(who.id, who.id, who.rut))
  return who
}
const itemOf = async (runId: string, workerId: string, reason: string) => (await db.select().from(schema.hrTransferItems).where(and(
  eq(schema.hrTransferItems.runId, runId), eq(schema.hrTransferItems.workerId, workerId), eq(schema.hrTransferItems.reasonCode, reason),
)))[0]!
const openings = (workerId: string) => db.select().from(schema.hrVacationEntries)
  .where(and(eq(schema.hrVacationEntries.workerId, workerId), eq(schema.hrVacationEntries.kind, "apertura"))).orderBy(schema.hrVacationEntries.bucket)
const sourceOf = async (workerId: string) =>
  (await db.select().from(schema.hrPeople).where(eq(schema.hrPeople.workerId, workerId)))[0]!.absencesSource

/** Una corrida puesta a mano: por defecto, un traslado de datos aplicado que terminó bien. */
const insertRun = (startedAt: string, values: Partial<typeof schema.hrTransferRuns.$inferInsert> = {}) => db.insert(schema.hrTransferRuns)
  .values({ id: `run-${startedAt}`, trigger: "cron", mode: "apply", status: "success", startedAt, ...values })
/** Quién cambió la faena, por qué y a qué. */
const trail = async (worksiteId: string) => (await db.select().from(schema.auditLog)
  .where(and(eq(schema.auditLog.entityType, "hr_worksite"), eq(schema.auditLog.entityId, worksiteId))).orderBy(schema.auditLog.createdAt))
  .map((entry) => [entry.userId, entry.reason, JSON.parse(entry.newState!)])

describe("abrir una faena", () => {
  it("no basta con simular, bajar comprobantes, una corrida que falló ni una de anteayer", async () => {
    const ago = (hours: number) => new Date(Date.now() - hours * 3_600_000).toISOString()
    await insertRun(ago(37))
    await insertRun(ago(4), { mode: "simulate" })
    await insertRun(ago(3), { scope: "comprobantes" })
    await insertRun(ago(2), { status: "failed", errorCode: "TALANA_HTTP" })
    await expect(openHrWorksite(paula, HR_CLOSED_WORKSITE)).rejects.toThrow("36 horas")
    await insertRun(ago(35))
    expect(await openHrWorksite(paula, HR_CLOSED_WORKSITE)).toEqual({ switched: 1, waiting: 0 })
    expect(await trail(HR_CLOSED_WORKSITE)).toEqual([[paula.userId, null, { absencesSource: "chome", personas: 1 }]])
  })

  it("lista las faenas con gente; una que no existe no se abre ni se devuelve", async () => {
    await db.insert(schema.worksites).values({ id: "ws-vacia", name: "Faena vacía", code: "HR-V", isActive: true })
    try {
      expect((await listHrWorksites(paula)).map((row) => row.worksiteId)).toEqual([HR_OPEN_WORKSITE, HR_CLOSED_WORKSITE])
      for (const worksiteId of ["ws-vacia", "no-existe"]) {
        await expect(openHrWorksite(paula, worksiteId)).rejects.toMatchObject({ code: "not_found" })
        await expect(returnHrWorksite(paula, { worksiteId, reason: "Un error" })).rejects.toMatchObject({ code: "not_found" })
      }
    } finally {
      await db.delete(schema.worksites).where(eq(schema.worksites.id, "ws-vacia"))
    }
  })

  it("cuenta los días hábiles seguidos sin diferencias: salta el fin de semana y los corta uno sin traslado o con diferencias", async () => {
    const difference = (day: string) => db.insert(schema.hrTransferItems).values({
      id: `item-${day}`, runId: `run-${day}T12:30:00Z`, entity: "saldo", outcome: "diferencia", reasonCode: "saldo_distinto", workerId: TOMAS.workerId,
    })
    const ran = (...days: string[]) => Promise.all(days.map((day) => insertRun(`${day}T12:30:00Z`)))
    const cleanDays = async (now: string) => {
      vi.setSystemTime(now)
      return (await view(HR_CLOSED_WORKSITE)).cleanDays
    }
    vi.useFakeTimers({ toFake: ["Date"] })
    try {
      const FRIDAY = "2026-12-18T11:00:00Z"
      expect(await cleanDays(FRIDAY)).toBe(0)
      await ran("2026-12-14", "2026-12-15", "2026-12-16", "2026-12-17")
      expect(await cleanDays(FRIDAY)).toBe(4) // la de hoy todavía no corre
      await ran("2026-12-18", "2026-12-11", "2026-12-09")
      expect(await cleanDays(FRIDAY)).toBe(6) // el jueves 10 no corrió: el miércoles 9 ya no cuenta
      await difference("2026-12-16")
      expect(await cleanDays(FRIDAY)).toBe(2)
      await ran("2026-12-19")
      expect(await cleanDays("2026-12-21T11:00:00Z")).toBe(2)
      await difference("2026-12-19")
      expect(await cleanDays("2026-12-21T11:00:00Z")).toBe(0)
      expect((await view(HR_OPEN_WORKSITE)).cleanDays).toBe(6)
    } finally {
      vi.useRealTimers()
    }
  })

  it("pide un traslado reciente y sus diferencias explicadas, y sólo a quien tiene el permiso", async () => {
    await expect(openHrWorksite(hrActor("marta"), HR_CLOSED_WORKSITE)).rejects.toMatchObject({ code: "forbidden" })
    await expect(listHrWorksites(hrActor("marta"))).rejects.toMatchObject({ code: "forbidden" })
    await expect(openHrWorksite(paula, HR_CLOSED_WORKSITE)).rejects.toThrow("36 horas")

    const talana = await talanaLike(db)
    await run(talana)
    setBalance(talana, TOMAS, 23)
    await run(talana)
    // Repetirlo no hace desaparecer la diferencia: sigue faltando explicarla.
    const { runId } = await run(talana)
    // Una simulación posterior no cuenta: el saldo que quedaría fijo es el de la última aplicada.
    await run(await talanaLike(db), "simulate")
    expect(await view(HR_CLOSED_WORKSITE)).toMatchObject({ source: "talana", people: 1, withAccount: 1, unexplainedDifferences: 1 })
    await expect(openHrWorksite(paula, HR_CLOSED_WORKSITE)).rejects.toThrow("1 diferencia sin explicar")
    expect(await sourceOf(TOMAS.workerId)).toBe("talana")

    const [item] = await db.select().from(schema.hrTransferItems)
      .where(and(eq(schema.hrTransferItems.runId, runId), eq(schema.hrTransferItems.outcome, "diferencia")))
    await explainTransferItem(paula, { itemId: item!.id, explanation: "Días que se le debían" })
    expect((await view(HR_CLOSED_WORKSITE)).openBlockers).toEqual([])
    expect(await openHrWorksite(paula, HR_CLOSED_WORKSITE)).toEqual({ switched: 1, waiting: 0 })
    await expect(openHrWorksite(paula, HR_CLOSED_WORKSITE)).rejects.toThrow("ya está abierta")
  })

  it("fija el saldo inicial, y la corrida siguiente no lo toca", async () => {
    await db.insert(schema.workers).values([
      { id: "w-extra-1", rut: rut(92000001), firstName: "Sin", lastName: "Saldo", position: "Cargo", worksiteId: HR_CLOSED_WORKSITE },
      { id: "w-extra-2", rut: rut(92000002), firstName: "Ya", lastName: "Salió", position: "Cargo", worksiteId: HR_CLOSED_WORKSITE, isActive: false },
    ])
    await db.insert(schema.hrPeople).values([
      { workerId: "w-extra-1", talanaPersonId: 1, seniorityOn: "2026-12-07", managerWorkerId: hrWorkerId("luis") }, { workerId: "w-extra-2", talanaPersonId: 2 },
    ])
    const talana = await talanaLike(db)
    talana.vacations = [rawVacation(1, TOMAS.id, TOMAS.rut, "2027-01-04", "2027-01-08", 5)]
    setBalance(talana, TOMAS, 15)
    await run(talana)
    expect(await openHrWorksite(paula, HR_CLOSED_WORKSITE)).toEqual({ switched: 2, waiting: 0 })

    const fixed = await openings(TOMAS.workerId)
    expect(fixed).toMatchObject([{ bucket: "normal", effectiveOn: TODAY }, { bucket: "progresivo", days: 0 }])
    expect(await openings("w-extra-1")).toMatchObject([{ days: 0, effectiveOn: "2026-12-07" }, { days: 0 }])
    expect(await Promise.all([TOMAS.workerId, "w-extra-1", "w-extra-2"].map(sourceOf))).toEqual(["chome", "chome", "talana"])

    // Días que alguien le suma en Talana después de abrir.
    setBalance(talana, TOMAS, 18)
    const { runId } = await run(talana)
    expect(await openings(TOMAS.workerId)).toEqual(fixed)
    const items = await db.select().from(schema.hrTransferItems).where(and(eq(schema.hrTransferItems.runId, runId), eq(schema.hrTransferItems.workerId, TOMAS.workerId)))
    expect(items).toMatchObject([{ reasonCode: "saldo_distinto", detail: { diferencia: { normal: expect.closeTo(3, 1), progresivo: 0 } } }])
  })
})

describe("quien no tiene con qué saldo partir", () => {
  it("si el de Talana no se pudo leer sigue allá, aunque se explique, y pasa con él el día en que se lee", async () => {
    const talana = await talanaLike(db)
    const who = await newWorker(talana)
    talana.balances.push(rawBalance(who.id, who.rut, 12, 0, TODAY, { saldo: { diasNormales: 12, diasProgresivos: 0, diasZonaExtrema: 3 } }))
    const { runId } = await run(talana)
    await explainTransferItem(paula, { itemId: (await itemOf(runId, who.workerId, "dato_ilegible")).id, explanation: "En Talana sí se ve" })
    expect(await view(HR_CLOSED_WORKSITE)).toMatchObject({ people: 2, withoutBalance: 0, unreadableBalance: 1, openBlockers: [] })
    expect(await openHrWorksite(paula, HR_CLOSED_WORKSITE)).toEqual({ switched: 1, waiting: 1 })
    await run(talana)
    expect([await sourceOf(who.workerId), await openings(who.workerId)]).toEqual(["talana", []])

    talana.balances = [...talana.balances.filter((row) => row.empleado_id !== who.id), rawBalance(who.id, who.rut, 12, 0, TODAY)]
    await run(talana)
    expect(await sourceOf(who.workerId)).toBe("chome")
    expect((await getVacationBalance(who.workerId, { asOf: TODAY })).normal.available).toBe(12)
  })

  it("si lleva años y Talana no le tiene ninguno, primero alguien explica por qué; después parte en cero", async () => {
    const talana = await talanaLike(db)
    const who = await newWorker(talana)
    // Ayer el suyo no se pudo leer, y hoy ya no viene: cuenta lo de hoy.
    talana.balances.push(rawBalance(who.id, who.rut, 12, 0, TODAY, { saldo: { diasNormales: 12, diasProgresivos: 0, diasZonaExtrema: 3 } }))
    await run(talana)
    expect(await view(HR_CLOSED_WORKSITE)).toMatchObject({ withoutBalance: 0, unreadableBalance: 1 })
    talana.balances = talana.balances.filter((row) => row.empleado_id !== who.id)
    const { runId } = await run(talana)
    // Que no se pueda leer otro dato suyo no dice nada de su saldo.
    await db.insert(schema.hrTransferItems).values({
      id: "otro-dato", runId, entity: "vacaciones", outcome: "rechazado", reasonCode: "dato_ilegible", workerId: who.workerId, explanation: "Está bien allá", explainedAt: "2026-12-14T12:00:00Z",
    })
    expect(await view(HR_CLOSED_WORKSITE)).toMatchObject({ withoutBalance: 1, unreadableBalance: 0, openBlockers: ["Hay 1 diferencia sin explicar en su gente."] })
    await explainTransferItem(paula, { itemId: (await itemOf(runId, who.workerId, "saldo_ausente")).id, explanation: "Nunca se le cargó" })
    expect(await openHrWorksite(paula, HR_CLOSED_WORKSITE)).toEqual({ switched: 2, waiting: 0 })
    expect(await openings(who.workerId)).toMatchObject([{ days: 0, effectiveOn: "2022-02-01" }, { days: 0 }])
  })

  it("quien no se pudo guardar no es una diferencia que explicar: hay que aplicar el traslado otra vez", async () => {
    // Su contrato lo tiene tomado otra ficha.
    await db.insert(schema.hrContracts).values({
      id: "ajeno", workerId: hrWorkerId("pedro"), contractType: "otro", status: "terminado", source: "talana", externalId: `con:${TOMAS.id}`,
    })
    const errors = vi.spyOn(logger, "error").mockImplementation(() => undefined)
    await run(await talanaLike(db))
    errors.mockRestore()
    expect(await view(HR_CLOSED_WORKSITE)).toMatchObject({
      unexplainedDifferences: 0, cleanDays: 0, openBlockers: ["1 persona no se pudo guardar en el último traslado: aplícalo otra vez."],
    })
  })
})

describe("devolver una faena a Talana", () => {
  it("sólo sin solicitudes por resolver ni envíos sin confirmar, y al renovar el saldo no cuenta dos veces lo ajustado en Chome", async () => {
    // Ana tenía cinco días aprobados en Talana cuando se abrió la faena: su saldo de 20 ya los descuenta.
    await db.insert(schema.hrAbsences).values({
      id: "vieja", workerId: ANA.workerId, type: "vacaciones", vacationBucket: "normal", startsOn: "2027-01-04", endsOn: "2027-01-08",
      businessDays: 5, calendarDays: 5, status: "aprobada", source: "talana", externalId: "vac:1", inOpening: true,
    })
    const talana = await talanaLike(db)
    talana.vacations = [rawVacation(1, ANA.id, ANA.rut, "2027-01-04", "2027-01-08", 5)]
    const back = { worksiteId: HR_OPEN_WORKSITE, reason: "Vuelve a Talana mientras se corrige" }

    const day = addBusinessDays(TODAY, 40)
    const asked = await requestAbsence(hrActor("ana"), { type: "vacaciones", startsOn: day, endsOn: day })
    await expect(returnHrWorksite(paula, back)).rejects.toThrow("1 solicitud por resolver")
    await cancelAbsence(hrActor("ana"), { absenceId: asked.id, expectedVersion: asked.version })

    await cancelAbsence(paula, { absenceId: "vieja", expectedVersion: (await getAbsence(paula, "vieja")).version, reason: "Se arrepintió" })
    await adjustVacationBalance(paula, { workerId: ANA.workerId, bucket: "normal", days: 2, effectiveOn: TODAY, reason: "Días que se le debían" })
    await expect(returnHrWorksite(paula, back)).rejects.toThrow("Falta ver en Talana 1 ausencia")

    // RR. HH. la anula en Talana, que devuelve los cinco días. Los dos del ajuste no los tiene.
    talana.vacations = []
    setBalance(talana, ANA, 25, 2)
    const seen = await run(talana)
    expect(seen.summary.comparison.confirmed).toBe(1)
    await expect(returnHrWorksite(paula, { ...back, reason: " " })).rejects.toThrow("Escribe por qué")
    await expect(returnHrWorksite(paula, { ...back, reason: "a".repeat(501) })).rejects.toThrow("hasta 500 caracteres")
    await expect(returnHrWorksite(hrActor("marta"), back)).rejects.toMatchObject({ code: "forbidden" })
    expect(await returnHrWorksite(paula, back)).toEqual({ returned: 5 })
    expect(await view(HR_OPEN_WORKSITE)).toMatchObject({ source: "talana" })
    expect(await trail(HR_OPEN_WORKSITE)).toEqual([[paula.userId, back.reason, { absencesSource: "talana", personas: 5 }]])

    const { runId } = await run(talana)
    const accrued = accruedVacationDays({ since: ANA.since, from: HR_OPENING_ON, to: TODAY })
    expect((await getVacationBalance(ANA.workerId, { asOf: TODAY })).normal.available).toBeCloseTo(25 + accrued, 1)
    // Los dos días que Talana no tiene quedan en la lista hasta que alguien los explique; el saldo es el de allá.
    const differences = (id: string) => db.select({ id: schema.hrTransferItems.id, reason: schema.hrTransferItems.reasonCode }).from(schema.hrTransferItems)
      .where(and(eq(schema.hrTransferItems.runId, id), eq(schema.hrTransferItems.workerId, ANA.workerId), eq(schema.hrTransferItems.outcome, "diferencia")))
    expect(await differences(runId)).toMatchObject([{ reason: "saldo_distinto" }])
    const [listed] = await differences((await run(talana)).runId)
    expect((await getVacationBalance(ANA.workerId, { asOf: TODAY })).normal.available).toBeCloseTo(25 + accrued, 1)
    await explainTransferItem(paula, { itemId: listed!.id, explanation: "Se le deben y falta sumarlos en Talana" })
    expect(await differences((await run(talana)).runId)).toEqual([])

    // La reponen en Talana, la faena se abre otra vez y se vuelve a anular: devuelve los días de nuevo.
    talana.vacations = [rawVacation(1, ANA.id, ANA.rut, "2027-01-04", "2027-01-08", 5)]
    setBalance(talana, ANA, 20, 2)
    await run(talana)
    await openHrWorksite(paula, HR_OPEN_WORKSITE)
    await cancelAbsence(paula, { absenceId: "vieja", expectedVersion: (await getAbsence(paula, "vieja")).version, reason: "Ahora sí" })
    expect((await getVacationBalance(ANA.workerId, { asOf: TODAY })).normal.available).toBeCloseTo(25 + accrued, 1)
    // Y hay que anularla otra vez en Talana, aunque ya se hubiera confirmado una.
    expect(await listOpenOutbox(paula)).toMatchObject([{ absenceId: "vieja", operation: "anular", status: "pendiente" }])
  })

  it("quien llegó a una faena que sigue en Talana pidiendo ya en Chome se ve ahí, y se puede devolver", async () => {
    await db.update(schema.workers).set({ worksiteId: HR_CLOSED_WORKSITE }).where(eq(schema.workers.id, ANA.workerId))
    await run(await talanaLike(db))
    const day = addBusinessDays(TODAY, 40)
    const asked = await requestAbsence(hrActor("ana"), { type: "vacaciones", startsOn: day, endsOn: day })
    expect(await view(HR_CLOSED_WORKSITE)).toMatchObject({ source: "talana", people: 2, inChome: 1, openBlockers: [], returnBlockers: ["Hay 1 solicitud por resolver."] })
    const back = { worksiteId: HR_CLOSED_WORKSITE, reason: "Sigue con el resto de su faena" }
    await expect(returnHrWorksite(paula, back)).rejects.toThrow("1 solicitud por resolver")
    await cancelAbsence(hrActor("ana"), { absenceId: asked.id, expectedVersion: asked.version })
    expect(await returnHrWorksite(paula, back)).toEqual({ returned: 1 })
    expect(await sourceOf(ANA.workerId)).toBe("talana")
    await expect(returnHrWorksite(paula, back)).rejects.toThrow("ya se registran en Talana")
    // La faena nunca estuvo abierta: no queda como cerrada.
    expect(await db.select().from(schema.hrWorksites).where(eq(schema.hrWorksites.worksiteId, HR_CLOSED_WORKSITE))).toMatchObject([{ closedAt: null, closeReason: null }])
    // La de origen conserva a los suyos.
    expect(await view(HR_OPEN_WORKSITE)).toMatchObject({ source: "chome", people: 4, inChome: 4 })
  })

  it("quien ya no trabaja y tiene algo por anotar en Talana, o por resolver, sigue en Chome", async () => {
    const day = addBusinessDays(TODAY, 40)
    await registerAbsence(paula, { workerId: ANA.workerId, type: "vacaciones", startsOn: day, endsOn: day })
    await requestAbsence(hrActor("marta"), { type: "vacaciones", startsOn: day, endsOn: day })
    const gone = [ANA.workerId, hrWorkerId("marta"), hrWorkerId("pedro")]
    await db.update(schema.workers).set({ isActive: false }).where(inArray(schema.workers.id, gone))
    expect(await returnHrWorksite(paula, { worksiteId: HR_OPEN_WORKSITE, reason: "Termina el piloto" })).toEqual({ returned: 2 })
    expect(await Promise.all([...gone, hrWorkerId("luis")].map(sourceOf))).toEqual(["chome", "chome", "talana", "talana"])
  })

  it("los días progresivos abonados en Chome no se pierden ni se repiten si después se vuelve a abrir", async () => {
    // Hoy cumple los años con que gana un día más.
    const since = `2012${TODAY.slice(4)}`
    await db.update(schema.hrPeople).set({ seniorityOn: since }).where(eq(schema.hrPeople.workerId, ANA.workerId))
    const talana = await talanaLike(db)
    const progressive = async () => (await getVacationBalance(ANA.workerId, { asOf: TODAY })).progressive.available
    await grantProgressiveDays(TODAY)
    const granted = await progressive()
    expect(granted).toBeGreaterThan(2)
    setBalance(talana, { ...ANA, since }, 20, granted)

    await returnHrWorksite(paula, { worksiteId: HR_OPEN_WORKSITE, reason: "Vuelve a Talana mientras se corrige" })
    const renewed = await run(talana)
    expect(renewed.summary.balanceCheck.different).toBe(0)
    expect(await progressive()).toBe(granted)
    // Los abonos que se quitaron, porque el saldo de Talana ya los trae, quedan en la auditoría.
    const [trail, ...others] = await db.select({ state: schema.auditLog.newState }).from(schema.auditLog)
      .where(and(eq(schema.auditLog.entityType, "hr_person"), eq(schema.auditLog.entityId, ANA.workerId)))
    expect(others).toEqual([])
    const removed: Array<{ dias: number }> = JSON.parse(String(trail!.state)).movimientosDeSaldoQuitados
    expect(removed.at(-1)).toMatchObject({ tipo: "progresivo_anual", bolsa: "progresivo", fecha: TODAY })
    expect(removed.reduce((sum, { dias }) => sum + dias, 0)).toBe(granted - 2)
    await openHrWorksite(paula, HR_OPEN_WORKSITE)
    await grantProgressiveDays(TODAY)
    expect(await progressive()).toBe(granted)
  })
})
