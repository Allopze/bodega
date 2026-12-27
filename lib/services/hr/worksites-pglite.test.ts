import { and, eq, inArray } from "drizzle-orm"
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import * as schema from "@/db/schema"
import { accruedVacationDays } from "@/lib/hr/balance"
import { FakeTalana, rawBalance, rawVacation } from "@/lib/integrations/talana/hr/__tests__/fake-talana"
import { openHrDb, talanaLike } from "@/lib/integrations/talana/hr/__tests__/hr-db"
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
const openings = (workerId: string) => db.select().from(schema.hrVacationEntries)
  .where(and(eq(schema.hrVacationEntries.workerId, workerId), eq(schema.hrVacationEntries.kind, "apertura"))).orderBy(schema.hrVacationEntries.bucket)
const sourceOf = async (workerId: string) =>
  (await db.select().from(schema.hrPeople).where(eq(schema.hrPeople.workerId, workerId)))[0]!.absencesSource

describe("abrir una faena", () => {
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
    expect(await openHrWorksite(paula, HR_CLOSED_WORKSITE)).toEqual({ switched: 1 })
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
    expect(await openHrWorksite(paula, HR_CLOSED_WORKSITE)).toEqual({ switched: 2 })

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
    await expect(returnHrWorksite(hrActor("marta"), back)).rejects.toMatchObject({ code: "forbidden" })
    expect(await returnHrWorksite(paula, back)).toEqual({ returned: 5 })
    expect(await view(HR_OPEN_WORKSITE)).toMatchObject({ source: "talana" })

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

  it("quien ya no trabaja y tiene algo por anotar en Talana sigue en Chome", async () => {
    const day = addBusinessDays(TODAY, 40)
    await registerAbsence(paula, { workerId: ANA.workerId, type: "vacaciones", startsOn: day, endsOn: day })
    await db.update(schema.workers).set({ isActive: false }).where(inArray(schema.workers.id, [ANA.workerId, hrWorkerId("pedro")]))
    expect(await returnHrWorksite(paula, { worksiteId: HR_OPEN_WORKSITE, reason: "Termina el piloto" })).toEqual({ returned: 3 })
    expect(await Promise.all([ANA.workerId, hrWorkerId("pedro"), hrWorkerId("luis")].map(sourceOf))).toEqual(["chome", "talana", "talana"])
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
