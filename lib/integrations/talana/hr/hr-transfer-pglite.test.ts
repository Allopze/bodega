import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { and, eq, inArray, isNotNull } from "drizzle-orm"
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import * as schema from "@/db/schema"
import type { HrActor } from "@/lib/hr/types"
import { logger } from "@/lib/logger"
import { addBusinessDays } from "@/lib/prevention/miper/business-days"
import { computeRutDv } from "@/lib/rut"
import { HR_CLOSED_WORKSITE, HR_OPEN_WORKSITE, hrActor, hrUserId, hrWorkerId } from "@/lib/testing/hr-fixture"
import { addDaysToPlainDate, todayInChile } from "@/lib/utils"
import { FakeTalana, rawAbsence, rawBalance, rawContract, rawPermit, rawPerson, rawVacation } from "./__tests__/fake-talana"
import { openHrDb, talanaLike } from "./__tests__/hr-db"
import { TRANSFER_KEYS } from "./hr-snapshot"
import type { RunHrTransferOptions } from "./hr-transfer"

vi.mock("@/lib/email/smtp", () => ({
  sendEmail: vi.fn().mockResolvedValue(undefined), sendBatchEmails: vi.fn().mockResolvedValue(undefined), getAppBaseUrl: () => "http://localhost",
}))

const base = openHrDb()
const { db } = base
const { runHrTransfer } = await import("./hr-transfer")
const { receiptProgress, runHrReceipts } = await import("./hr-receipts")
const { ISSUE_OUTCOMES, listTransferItems, loadTransferOverview } = await import("./hr-read")
const review = await import("./hr-review")
const { getVacationBalance } = await import("@/lib/services/hr/balances")
const { cancelAbsence, decideAbsence, getAbsence, previewRegisteredAbsence, registerAbsence, requestAbsence } = await import("@/lib/services/hr/absences")
const { uploadHrDocument } = await import("@/lib/services/hr/documents")

beforeAll(() => base.seed())
beforeEach(() => base.reset())
afterAll(() => base.close())

/** Cada corrida parte un minuto después de la anterior: cuál es la última lo dice la hora. */
let minutes = 0
const at = (day: string) => new Date(Date.parse(`${day}T13:00:00Z`) + 60_000 * minutes++)
const run = (talana: FakeTalana, options: Partial<RunHrTransferOptions> = {}) =>
  runHrTransfer({ trigger: "cron", mode: "apply", client: talana.client(), contacts: "real", now: at("2026-12-14"), ...options })

/* Tomás (B) sigue en Talana; Ana (A) ya está en Chome. */
const TOMAS = { workerId: hrWorkerId("tomas"), id: 9005, rut: `91000006-${computeRutDv("91000006")}` }
const ANA = { workerId: hrWorkerId("ana"), id: 9000, rut: `91000001-${computeRutDv("91000001")}` }
/** Lleva el traslado y no puede saber de qué es una ausencia reservada. */
const withoutHealth = { ...hrActor("paula"), permissions: hrActor("paula").permissions.filter((name) => name !== "rrhh:health:view") }
const extraRut = (n: number) => `${92000000 + n}-${computeRutDv(String(92000000 + n))}`

/** Alguien que entró a trabajar y todavía no tiene ficha de RR. HH. */
async function newWorker(talana: FakeTalana, n: number, worksiteId = HR_CLOSED_WORKSITE, contract: Record<string, unknown> = {}) {
  const workerId = `w-extra-${n}`
  await db.insert(schema.workers).values({ id: workerId, rut: extraRut(n), firstName: "Nueva", lastName: `Persona ${n}`, position: "Cargo", worksiteId })
  talana.people.push(rawPerson({ id: n, rut: extraRut(n) }))
  talana.contracts.push(rawContract(n, n, extraRut(n), contract))
  return { workerId, id: n, rut: extraRut(n) }
}
const person = async (workerId: string) => (await db.select().from(schema.hrPeople).where(eq(schema.hrPeople.workerId, workerId)))[0]!
const absences = (workerId: string) => db.select().from(schema.hrAbsences).where(eq(schema.hrAbsences.workerId, workerId)).orderBy(schema.hrAbsences.startsOn)
const itemsOf = (runId: string, workerId?: string) => db.select().from(schema.hrTransferItems)
  .where(and(eq(schema.hrTransferItems.runId, runId), workerId ? eq(schema.hrTransferItems.workerId, workerId) : undefined))
const differencesOf = async (runId: string, workerId: string) => (await itemsOf(runId, workerId)).filter((item) => item.outcome === "diferencia")
const reasonsOf = async (runId: string, workerId: string) =>
  (await itemsOf(runId, workerId)).flatMap((item) => (item.outcome === "por_resolver" ? [] : item.reasonCode ?? []))
/** Guarda a cada persona y muere antes de terminar. */
async function runCutOff(talana: FakeTalana, options: Partial<RunHrTransferOptions> = {}) {
  const errors = vi.spyOn(logger, "error").mockImplementation(() => undefined)
  await base.pg.exec(`
    CREATE FUNCTION cut_off() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'cortada'; END $$;
    CREATE TRIGGER cut_off BEFORE UPDATE ON hr_transfer_runs FOR EACH ROW WHEN (NEW.status = 'success') EXECUTE FUNCTION cut_off();
  `)
  await expect(run(talana, options)).rejects.toMatchObject({ code: "HR_TRANSFER_FAILED" })
  await base.pg.exec("DROP TRIGGER cut_off ON hr_transfer_runs; DROP FUNCTION cut_off()")
  errors.mockRestore()
}
const setTomasPhone = (talana: FakeTalana, phone: string) => {
  talana.people = talana.people.map((row) => (row.id === TOMAS.id ? rawPerson({ id: TOMAS.id, rut: TOMAS.rut, email: "tomas@correo.test", phone }) : row))
}
const setBalance = (talana: FakeTalana, who: { id: number; rut: string }, normal: number, asOf = "2026-12-01") => {
  talana.balances = [...talana.balances.filter((row) => row.empleado_id !== who.id), rawBalance(who.id, who.rut, normal, 0, asOf)]
}

describe("traslado desde Talana", () => {
  it("trae ficha, contratos, ausencias y saldo; repetirlo sin cambios allá no escribe nada, y nada sensible llega a la base", async () => {
    const talana = await talanaLike(db)
    const nueva = await newWorker(talana, 1, HR_CLOSED_WORKSITE, { centroCosto: { id: 1, nombre: "Faena B" }, jefe: { id: 9001, rut: `91000002-${computeRutDv("91000002")}` } })
    talana.contracts.push(rawContract(2, 1, nueva.rut, { documentoEsContratoOAnexo: "anexo", activo: false, tipoContratoDetails: undefined }))
    talana.vacations.push(rawVacation(1, 1, nueva.rut, "2027-01-04", "2027-01-08", 5))
    talana.absences.push(
      rawAbsence(1, 1, nueva.rut, "2026-11-02", "2026-11-12", 11), rawPermit(2, 1, nueva.rut, "2026-11-16", { motivo: "SENSIBLE", motivo__codigo: "postnatal" }),
      rawPermit(3, 1, nueva.rut, "2026-11-17", { estado: "Rechazada" }), rawAbsence(4, 1, nueva.rut, "2026-11-18", "SENSIBLE", 1),
    )
    setBalance(talana, nueva, 7.458)

    const first = await run(talana)
    expect(first).toMatchObject({ status: "success", summary: { contactMasked: false, requests: 6 } })
    expect(first.summary.personas).toMatchObject({ received: 7, current: 7, created: 1 })
    expect(first.summary.contratos).toMatchObject({ received: 8, current: 8, created: 8 })
    expect(first.summary.ausencias).toMatchObject({ received: 4, current: 3, rejected: 1, created: 3 })
    for (const key of TRANSFER_KEYS) {
      const { received, current, archived, rejected } = first.summary[key]
      expect(received).toBe(current + archived + rejected)
    }
    expect(await person(nueva.workerId)).toMatchObject({
      personalEmail: "persona1@correo.test", seniorityOn: "2022-02-01", managerWorkerId: hrWorkerId("luis"), absencesSource: "talana", version: 1,
    })
    expect(await absences(nueva.workerId)).toMatchObject([
      { type: "licencia_medica", sourceReason: null, status: "aprobada" }, { legalKind: "salud", sourceReason: null }, { status: "rechazada" },
      { type: "vacaciones", businessDays: 5, inOpening: true, externalId: "vac:1", source: "talana" },
    ])
    expect((await getVacationBalance(nueva.workerId, { asOf: "2026-12-01" })).normal.available).toBe(7.46)
    expect(await reasonsOf(first.runId, nueva.workerId)).toEqual(["dato_ilegible"])

    const before = await base.dump()
    const second = await run(talana, { now: at("2026-12-15") })
    expect(await base.dump()).toBe(before)
    for (const key of TRANSFER_KEYS) expect(second.summary[key]).toMatchObject({ created: 0, updated: 0, voided: 0 })
    expect(await base.everything()).not.toContain("SENSIBLE")
  })

  it("simular dice lo mismo que aplicar y no escribe nada fuera de la corrida", async () => {
    const talana = await talanaLike(db)
    talana.vacations.push(rawVacation(1, TOMAS.id, TOMAS.rut, "2027-01-04", "2027-01-08", 5))
    setBalance(talana, TOMAS, 15)
    await newWorker(talana, 1, HR_OPEN_WORKSITE)
    const before = await base.dump()
    const simulated = await run(talana, { mode: "simulate" })
    expect(await base.dump()).toBe(before)
    const applied = await run(talana)
    expect(applied.summary).toMatchObject({ ...simulated.summary, durationMs: expect.any(Number) })
    const seen = async (runId: string) => (await itemsOf(runId)).map((item) => [item.entity, item.outcome, item.reasonCode, item.externalId, item.fingerprint].join()).sort()
    expect(await seen(applied.runId)).toEqual(await seen(simulated.runId))
    expect(await base.dump()).not.toBe(before)
  })

  it("respeta lo corregido en Chome; si cambiaron los dos lados, queda lo de Chome y se avisa una vez", async () => {
    const talana = await talanaLike(db)
    await run(talana)
    await db.update(schema.hrPeople).set({ mobile: "+56933334444", version: 7 }).where(eq(schema.hrPeople.workerId, TOMAS.workerId))
    expect(await reasonsOf((await run(talana)).runId, TOMAS.workerId)).toEqual([])
    expect(await person(TOMAS.workerId)).toMatchObject({ mobile: "+56933334444", version: 7 })

    setTomasPhone(talana, "+56955556666")
    const both = await run(talana)
    expect(await itemsOf(both.runId, TOMAS.workerId)).toMatchObject([{ outcome: "conflicto", reasonCode: "cambio_manual_en_chome", detail: { campos: ["mobile"] } }])
    expect((await person(TOMAS.workerId)).mobile).toBe("+56933334444")
    expect(await reasonsOf((await run(talana, { now: at("2026-12-15") })).runId, TOMAS.workerId)).toEqual([])
    // Mañana ya no sale: el aviso lleva a la corrida que lo encontró.
    expect(await db.select().from(schema.notifications)).toMatchObject([
      { userId: hrUserId("paula"), title: "1 ficha cambió en Talana y en Chome", entityHref: `/rrhh/traslado?vista=historial&traslado=${both.runId}` },
    ])

    // Lo que nadie tocó en Chome sí se actualiza, y vence a quien tenía la ficha abierta.
    await db.update(schema.hrPeople).set({ mobile: "+56955556666" }).where(eq(schema.hrPeople.workerId, TOMAS.workerId))
    setTomasPhone(talana, "+56977778888")
    await run(talana)
    expect(await person(TOMAS.workerId)).toMatchObject({ mobile: "+56977778888", version: 8 })
  })

  it("cada choque se avisa: el mismo campo otro día, uno que ya se vio al simular o el de una corrida que se cortó", async () => {
    const talana = await talanaLike(db)
    await run(talana)
    await db.update(schema.hrPeople).set({ mobile: "+56933334444" }).where(eq(schema.hrPeople.workerId, TOMAS.workerId))
    const told = async () => {
      const sent = await db.select().from(schema.notifications)
      await db.delete(schema.notifications)
      return sent.map((notice) => notice.title)
    }
    const morning = (day: string) => run(talana, { now: at(day) })
    const news = ["1 ficha cambió en Talana y en Chome"]
    setTomasPhone(talana, "+56955550001")
    await morning("2026-12-15")
    expect(await told()).toEqual(news)
    setTomasPhone(talana, "+56955550002")
    await morning("2026-12-16")
    expect(await told()).toEqual(news)
    await morning("2026-12-17")
    expect(await told()).toEqual([])

    setTomasPhone(talana, "+56955550003")
    await run(talana, { trigger: "manual", mode: "simulate", actorUserId: hrUserId("paula"), now: at("2026-12-17") })
    expect(await told()).toEqual([])
    await morning("2026-12-18")
    expect(await told()).toEqual(news)

    // Dos cortadas seguidas, cada una con lo suyo: la que termina las trae todas.
    setTomasPhone(talana, "+56955550004")
    await runCutOff(talana, { now: at("2026-12-19") })
    setTomasPhone(talana, "+56955550005")
    await runCutOff(talana, { now: at("2026-12-20") })
    await db.delete(schema.notifications)
    const { runId } = await morning("2026-12-21")
    expect(await told()).toEqual(news)
    expect(await reasonsOf(runId, TOMAS.workerId)).toEqual(["cambio_manual_en_chome", "cambio_manual_en_chome"])
    await morning("2026-12-22")
    expect(await told()).toEqual([])
    expect((await person(TOMAS.workerId)).mobile).toBe("+56933334444")
  })

  it("si Talana nombra una jefatura que no está en Chome queda la anterior y se dice; si la eligió Recursos Humanos, no", async () => {
    const talana = await talanaLike(db)
    await run(talana)
    talana.contracts = talana.contracts.map((row) => (row.id === TOMAS.id ? { ...row, jefe: { id: 1, rut: extraRut(9) } } : row))
    const pending = async () => (await itemsOf((await run(talana)).runId, TOMAS.workerId)).filter((item) => item.outcome === "por_resolver").map((item) => item.reasonCode)
    expect(await pending()).toEqual(["jefatura_sin_contrato"])
    expect((await person(TOMAS.workerId)).managerWorkerId).toBe(hrWorkerId("luis"))
    await db.update(schema.hrPeople).set({ managerWorkerId: hrWorkerId("marta") }).where(eq(schema.hrPeople.workerId, TOMAS.workerId))
    expect(await pending()).toEqual([])
  })

  it("de enmascarado a real se reemplaza sin conflicto, y lo corregido entre medio se queda", async () => {
    const talana = await talanaLike(db)
    const nueva = await newWorker(talana, 1)
    const corregida = await newWorker(talana, 2)
    setBalance(talana, nueva, 10)
    setBalance(talana, corregida, 10)
    await run(talana, { contacts: "masked" })
    expect(await person(nueva.workerId)).toMatchObject({ personalEmail: "p•••@correo.test", mobile: "+569••••2222", address: "L•••", birthDate: "1985-01-01" })
    expect(await base.everything()).not.toMatch(/persona1@correo|11112222|Los Aromos|1985-06-20/)
    await db.update(schema.hrPeople).set({ mobile: "+56933334444" }).where(eq(schema.hrPeople.workerId, corregida.workerId))

    const real = await run(talana)
    expect(await person(nueva.workerId)).toMatchObject({ personalEmail: "persona1@correo.test", mobile: "+56911112222", address: "Los Aromos 120", birthDate: "1985-06-20" })
    expect(await person(corregida.workerId)).toMatchObject({ personalEmail: "persona2@correo.test", mobile: "+56933334444" })
    expect((await itemsOf(real.runId)).filter((item) => item.outcome === "conflicto" && item.workerId?.startsWith("w-extra"))).toEqual([])
  })

  it("una vacación que desaparece de Talana se anula y el saldo queda igual al de allá", async () => {
    const talana = await talanaLike(db)
    const other = rawVacation(2, TOMAS.id, TOMAS.rut, "2027-02-01", "2027-02-01", 1)
    talana.vacations = [rawVacation(1, TOMAS.id, TOMAS.rut, "2027-01-04", "2027-01-08", 5), other]
    setBalance(talana, TOMAS, 14)
    expect(await reasonsOf((await run(talana)).runId, TOMAS.workerId)).toEqual([])
    talana.vacations = [other]
    setBalance(talana, TOMAS, 19)
    const result = await run(talana)
    expect(result.summary).toMatchObject({ vacaciones: { voided: 1 }, balanceCheck: { different: 0 } })
    expect(await absences(TOMAS.workerId)).toMatchObject([
      { status: "anulada", cancelReason: "Ya no está en Talana", cancelledByUserId: null }, { status: "aprobada" },
    ])
    expect((await getVacationBalance(TOMAS.workerId, { asOf: "2026-12-01" })).normal.available).toBe(19)
  })

  it("lo que se aprueba en Talana después de abrir la faena sale como diferencia y, al traerlo, descuenta del saldo", async () => {
    const talana = await talanaLike(db)
    talana.vacations = [rawVacation(1, ANA.id, ANA.rut, "2027-01-04", "2027-01-08", 5, { fechaAprobacion: "2026-12-10T10:00:00-03:00" })]
    talana.balances = talana.balances.map((row) => (row.empleado_id === ANA.id ? rawBalance(ANA.id, ANA.rut, 15, 2) : row))
    const result = await run(talana)
    expect(await absences(ANA.workerId)).toEqual([])
    const [item] = await differencesOf(result.runId, ANA.workerId)
    // El saldo no sale además como distinto: la ausencia ya lo explica.
    expect(await reasonsOf(result.runId, ANA.workerId)).toEqual(["solo_en_talana"])

    await expect(review.bringAbsenceToChome(hrActor("marta"), item!.id)).rejects.toMatchObject({ code: "forbidden" })
    // Que el de hoy no haya terminado no impide resolver lo que encontró el anterior.
    talana.override = () => new Response("", { status: 500 })
    await expect(run(talana)).rejects.toThrow()
    talana.override = null
    await review.bringAbsenceToChome(hrActor("paula"), item!.id)
    expect(await absences(ANA.workerId)).toMatchObject([{ status: "aprobada", source: "talana", externalId: "vac:1", inOpening: false }])
    expect((await getVacationBalance(ANA.workerId, { asOf: "2026-12-01" })).normal.available).toBe(15)
    await expect(review.bringAbsenceToChome(hrActor("paula"), item!.id)).rejects.toThrow("ya está en Chome")
    expect(await reasonsOf((await run(talana)).runId, ANA.workerId)).toEqual([])
  })

  it("una que se aprobó antes de abrir y no se entendía ya venía descontada: al traerla no se descuenta otra vez", async () => {
    const talana = await talanaLike(db)
    talana.vacations = [rawVacation(1, ANA.id, ANA.rut, "2027-01-04", "2027-01-08", 5)]
    const { runId } = await run(talana)
    expect(await reasonsOf(runId, ANA.workerId)).toEqual(["solo_en_talana"])
    await review.bringAbsenceToChome(hrActor("paula"), (await differencesOf(runId, ANA.workerId))[0]!.id)
    expect(await absences(ANA.workerId)).toMatchObject([{ status: "aprobada", inOpening: true }])
    expect((await getVacationBalance(ANA.workerId, { asOf: "2026-12-01" })).normal.available).toBe(20)
    expect(await reasonsOf((await run(talana)).runId, ANA.workerId)).toEqual([])
  })

  it("a quien contratan de nuevo se le sigue descontando lo que pidió para el contrato nuevo, y queda qué saldo tenía", async () => {
    const talana = await talanaLike(db)
    await run(talana)
    const day = addBusinessDays(todayInChile(), 40)
    const asked = await requestAbsence(hrActor("ana"), { type: "vacaciones", startsOn: day, endsOn: day })
    talana.contracts = [
      ...talana.contracts.map((row) => (row.id === ANA.id ? { ...row, activo: false, finiquitado: true, hasta: "2026-12-09" } : row)),
      rawContract(9500, ANA.id, ANA.rut, { fechaContratacion: "2026-12-10", desde: "2026-12-10", centroCosto: { id: 1, nombre: "Faena A" } }),
    ]
    setBalance(talana, ANA, 0.1667, "2026-12-14")
    const back = await run(talana)
    expect(await reasonsOf(back.runId, ANA.workerId)).toEqual(["vuelve_a_entrar"])
    expect(back.summary.balanceCheck.different).toBe(0)
    await decideAbsence(hrActor("paula"), { absenceId: asked.id, decision: "aprobar", expectedVersion: asked.version })
    await run(talana)
    expect((await getVacationBalance(ANA.workerId, { asOf: "2026-12-14" })).normal).toMatchObject({ openingOn: "2026-12-10", available: -0.83 })
    const trail = await db.select({ state: schema.auditLog.newState }).from(schema.auditLog)
      .where(and(eq(schema.auditLog.entityType, "hr_person"), eq(schema.auditLog.entityId, ANA.workerId)))
    expect(trail.filter(({ state }) => String(state).includes('{"tipo":"apertura","bolsa":"normal","dias":20,"fecha":"2026-12-01"}'))).toHaveLength(1)
  })

  it("aprobar, registrar o anular vacaciones del contrato anterior no cambia el saldo del nuevo", async () => {
    const today = todayInChile()
    const since = addDaysToPlainDate(today, -3)
    const oneDay = (daysAgo: number) => {
      const day = addBusinessDays(addDaysToPlainDate(today, -daysAgo), 1)
      return { workerId: ANA.workerId, type: "vacaciones" as const, startsOn: day, endsOn: day }
    }
    const saved = { vacationBucket: "normal", businessDays: 1, calendarDays: 1, source: "chome" }
    await db.insert(schema.hrAbsences).values([
      { id: "tomada", ...oneDay(60), ...saved, status: "aprobada", inOpening: true }, { id: "pedida", ...oneDay(40), ...saved, status: "solicitada", approverLevel: "rrhh" },
    ])
    const talana = await talanaLike(db)
    talana.contracts = [
      ...talana.contracts.map((row) => (row.id === ANA.id ? { ...row, activo: false, hasta: addDaysToPlainDate(since, -1) } : row)),
      rawContract(9500, ANA.id, ANA.rut, { fechaContratacion: since, desde: since, centroCosto: { id: 1, nombre: "Faena A" } }),
    ]
    await db.update(schema.hrVacationEntries).set({ effectiveOn: addDaysToPlainDate(since, -90) }).where(eq(schema.hrVacationEntries.workerId, ANA.workerId))
    talana.balances = talana.balances.filter((row) => row.empleado_id !== ANA.id)
    expect(await reasonsOf((await run(talana, { now: new Date() })).runId, ANA.workerId)).toContain("vuelve_a_entrar")

    const paula = hrActor("paula")
    const available = async () => (await getVacationBalance(ANA.workerId, { asOf: today })).normal.available
    const before = await available()
    await decideAbsence(paula, { absenceId: "pedida", decision: "aprobar", expectedVersion: (await getAbsence(paula, "pedida")).version })
    expect(await previewRegisteredAbsence(paula, oneDay(20))).toMatchObject({
      balanceAfter: null, errors: [], notices: [expect.stringContaining("antes de su contrato actual")],
    })
    await registerAbsence(paula, oneDay(20))
    expect(await absences(ANA.workerId)).toMatchObject([{ inOpening: true }, { status: "aprobada", inOpening: true }, { status: "aprobada", inOpening: true }])
    await cancelAbsence(paula, { absenceId: "tomada", expectedVersion: (await getAbsence(paula, "tomada")).version, reason: "No la tomó" })
    expect(await available()).toBe(before)
  })

  it("si choca con otra de Chome lo dice y no la crea; de una licencia no se cuenta nada a quien no puede saberlo", async () => {
    const talana = await talanaLike(db)
    talana.absences = [rawAbsence(7, ANA.id, ANA.rut, "2027-01-06", "2027-01-07", 2)]
    await db.insert(schema.hrAbsences).values({
      id: "chome-1", workerId: ANA.workerId, type: "vacaciones", vacationBucket: "normal", startsOn: "2027-01-04", endsOn: "2027-01-08",
      businessDays: 5, calendarDays: 5, status: "aprobada", source: "chome",
    })
    const { runId } = await run(talana)
    const [item] = await differencesOf(runId, ANA.workerId)
    await expect(review.bringAbsenceToChome(hrActor("paula"), item!.id)).rejects.toThrow("Choca con otra aprobada en Chome: Vacaciones, 04-01-2027 al 08-01-2027")
    await expect(review.bringAbsenceToChome(withoutHealth, item!.id)).rejects.toMatchObject({ code: "forbidden" })
    expect(await absences(ANA.workerId)).toHaveLength(1)
  })

  it("la lista dice qué pasa en palabras; de una reservada no cuenta nada a quien no puede saberlo, y nadie resuelve lo suyo", async () => {
    const talana = await talanaLike(db)
    const paula = { id: 9004, rut: `91000005-${computeRutDv("91000005")}` }
    talana.absences = [
      rawAbsence(7, ANA.id, ANA.rut, "2027-01-06", "2027-01-07", 2), rawPermit(8, ANA.id, ANA.rut, "2027-01-11", { motivo__codigo: "matrimoniounioncivil" }),
      rawAbsence(9, paula.id, paula.rut, "2027-01-06", "2027-01-07", 2),
    ]
    const { runId } = await run(talana)
    const seenBy = async (actor: HrActor, workerId = ANA.workerId) =>
      (await listTransferItems(actor, runId, ISSUE_OUTCOMES)).filter((item) => item.workerId === workerId && item.outcome === "diferencia")
    const [license, wedding] = await seenBy(hrActor("paula"))
    expect(license).toMatchObject({ name: "Ana Soto", subject: "Licencia médica", detail: "06-01-2027 al 07-01-2027, 2 días", canBring: true, canExplain: true })
    expect(wedding).toMatchObject({ canBring: true })

    const hidden = await seenBy(withoutHealth)
    expect(hidden.map((item) => [item.subject, item.canBring])).toEqual([["Ausente", false], ["Ausente", false]])
    // Que sea de salud o de otro motivo reservado tampoco se nota.
    expect(hidden[0]!.help).toBe(hidden[1]!.help)
    await expect(review.bringAbsenceToChome(withoutHealth, wedding!.id)).rejects.toMatchObject({ code: "forbidden" })

    const [own] = await seenBy(hrActor("paula"), hrWorkerId("paula"))
    expect(own).toMatchObject({ canBring: false, canExplain: false, help: "Es tuyo: lo revisa otra persona de Recursos Humanos." })
    await expect(review.bringAbsenceToChome(hrActor("paula"), own!.id)).rejects.toMatchObject({ code: "forbidden" })
    await expect(review.explainTransferItem(hrActor("paula"), { itemId: own!.id, explanation: "Está bien" })).rejects.toMatchObject({ code: "forbidden" })
    // Tampoco desde una cuenta sin ficha que se llama igual.
    const namesake = { ...hrActor("admin"), lookalikeWorkerIds: [ANA.workerId] }
    expect((await seenBy(namesake)).map((item) => [item.canBring, item.canExplain])).toEqual([[false, false], [false, false]])
    await expect(review.bringAbsenceToChome(namesake, license!.id)).rejects.toMatchObject({ code: "forbidden" })
    await expect(listTransferItems(hrActor("marta"), runId, ISSUE_OUTCOMES)).rejects.toMatchObject({ code: "forbidden" })
  })

  it("quien llega a una faena abierta pasa a Chome con el saldo del día, y quien no tiene saldo parte en cero al ser contratado", async () => {
    const talana = await talanaLike(db)
    const sinSaldo = await newWorker(talana, 1, HR_OPEN_WORKSITE, { fechaContratacion: "2026-12-07", desde: "2026-12-07" })
    await db.update(schema.workers).set({ worksiteId: HR_OPEN_WORKSITE }).where(eq(schema.workers.id, TOMAS.workerId))
    talana.vacations = [rawVacation(1, TOMAS.id, TOMAS.rut, "2027-01-04", "2027-01-08", 5)]
    setBalance(talana, TOMAS, 15.5, "2026-12-14")
    await run(talana)
    for (const workerId of [TOMAS.workerId, sinSaldo.workerId]) {
      expect(await person(workerId)).toMatchObject({ absencesSource: "chome", absencesSwitchedByUserId: null, absencesSwitchedAt: expect.any(String) })
    }
    expect(await getVacationBalance(TOMAS.workerId, { asOf: "2026-12-14" })).toMatchObject({ source: "chome", normal: { available: 15.5, openingOn: "2026-12-14" } })
    expect(await getVacationBalance(sinSaldo.workerId, { asOf: "2027-01-07" })).toMatchObject({ known: true, normal: { opening: 0, openingOn: "2026-12-07", available: 1.25 } })

    // Desde ahí su saldo inicial queda fijo.
    setBalance(talana, TOMAS, 16.25, "2027-01-01")
    await run(talana, { now: at("2027-01-01") })
    expect((await getVacationBalance(TOMAS.workerId, { asOf: "2026-12-14" })).normal).toMatchObject({ opening: 15.5, openingOn: "2026-12-14" })
  })

  it("cambiar el correo desde Talana anula la invitación que salió al anterior", async () => {
    const talana = await talanaLike(db)
    await run(talana)
    await db.insert(schema.userInvitations).values(["tomas@correo.test", "pedro@correo.test"].map((email) => ({
      id: `inv-${email}`, email, workerId: hrWorkerId(email === "tomas@correo.test" ? "tomas" : "pedro"), tokenHash: email, expiresAt: "2099-01-01T00:00:00Z",
    })))
    talana.people = talana.people.map((row) => (row.id === TOMAS.id ? rawPerson({ id: TOMAS.id, rut: TOMAS.rut, email: "otro@correo.test" }) : row))
    await run(talana)
    expect((await person(TOMAS.workerId)).personalEmail).toBe("otro@correo.test")
    const cancelled = await db.select().from(schema.userInvitations).where(isNotNull(schema.userInvitations.cancelledAt))
    expect(cancelled).toMatchObject([{ email: "tomas@correo.test", cancelReason: "Cambió su correo personal", cancelledByUserId: null }])
    // Taparlo no es cambiarlo.
    await run(talana, { contacts: "masked" })
    expect((await person(hrWorkerId("pedro"))).personalEmail).toBe("p•••@correo.test")
    expect(await db.select().from(schema.userInvitations).where(isNotNull(schema.userInvitations.cancelledAt))).toHaveLength(1)
  })

  it("si la lista de personas llega sin alguien, lo suyo queda como estaba", async () => {
    await db.insert(schema.hrAbsences).values({
      id: "anulada", workerId: ANA.workerId, type: "vacaciones", vacationBucket: "normal", startsOn: "2027-01-04", endsOn: "2027-01-08",
      businessDays: 5, calendarDays: 5, status: "anulada", source: "talana", externalId: "vac:1", inOpening: true,
    })
    await db.insert(schema.hrTalanaOutbox).values({ id: "envio", absenceId: "anulada", operation: "anular", externalId: "vac:1" })
    const talana = await talanaLike(db)
    talana.vacations = [rawVacation(1, ANA.id, ANA.rut, "2027-01-04", "2027-01-08", 5)]
    await run(talana)
    const before = await base.dump()
    talana.people = talana.people.filter((row) => row.id !== ANA.id)
    const { runId } = await run(talana)
    expect(await itemsOf(runId, ANA.workerId)).toMatchObject([{ entity: "persona", outcome: "rechazado", reasonCode: "persona_desconocida" }])
    expect(await base.dump()).toBe(before)
  })
})

describe("cuando algo no anda bien", () => {
  it("una lista cortada, o vacía si en Chome hay de lo mismo, no escribe nada", async () => {
    const talana = await talanaLike(db)
    talana.vacations = [rawVacation(1, TOMAS.id, TOMAS.rut, "2027-01-04", "2027-01-08", 5)]
    setBalance(talana, TOMAS, 15)
    await run(talana)
    const before = await base.dump()
    talana.override = (path) => (path.startsWith("/contrato-paginado/")
      ? Response.json({ count: 6, next: null, results: talana.contracts.slice(0, 4) }) : undefined)
    expect(await run(talana)).toMatchObject({ status: "blocked", blockReason: "lista_incompleta" })
    for (const list of ["/persona/", "/vacations-resumed/", "/saldo-vacaciones-empresa/"]) {
      talana.override = (path) => (path.startsWith(list) ? Response.json([]) : undefined)
      const blocked = await run(talana)
      expect([list, blocked.blockReason]).toEqual([list, "lista_incompleta"])
      await expect(review.acceptTransferBlock(hrActor("paula"), blocked.runId)).rejects.toThrow("no se puede aceptar")
    }
    expect(await base.dump()).toBe(before)
  })

  it("una caída brusca se detiene sin escribir, y sólo pasa si alguien la acepta después de mirarla", async () => {
    const talana = await talanaLike(db)
    for (let n = 1; n <= 12; n++) setBalance(talana, await newWorker(talana, n), 10)
    talana.vacations = Array.from({ length: 14 }, (_, n) => rawVacation(n + 1, TOMAS.id, TOMAS.rut, `2026-06-${10 + n}`, `2026-06-${10 + n}`, 0))
    await run(talana)
    const before = await base.dump()

    const { contracts, vacations } = talana
    talana.contracts = contracts.slice(0, 12)
    const fewerPeople = await run(talana)
    expect(fewerPeople).toMatchObject({ status: "blocked", blockReason: "caida_de_personas" })
    await review.acceptTransferBlock(hrActor("paula"), fewerPeople.runId)
    // Se aceptó que falten personas, no que se borren ausencias.
    talana.contracts = contracts
    talana.vacations = vacations.slice(0, 11)
    const blocked = await run(talana)
    expect(blocked).toMatchObject({ status: "blocked", blockReason: "caida_de_vacaciones", summary: { block: { missing: 3, before: 14 } } })
    expect(await base.dump()).toBe(before)
    expect((await db.select().from(schema.notifications)).map((row) => [row.userId, row.type])).toEqual([[hrUserId("paula"), "hr_transfer_problem"]])

    await expect(review.acceptTransferBlock(hrActor("marta"), blocked.runId)).rejects.toMatchObject({ code: "forbidden" })
    await review.acceptTransferBlock(hrActor("paula"), blocked.runId)
    // Se aceptaron tres: que después falten más es otra cosa.
    talana.vacations = vacations.slice(0, 10)
    expect(await run(talana)).toMatchObject({ status: "blocked", summary: { block: { missing: 4 } } })
    talana.vacations = vacations.slice(0, 11)
    expect(await run(talana)).toMatchObject({ status: "success", summary: { vacaciones: { voided: 3 } } })
    // La aceptación vale una vez.
    talana.vacations = vacations.slice(0, 9)
    expect(await run(talana)).toMatchObject({ status: "blocked", blockReason: "caida_de_vacaciones" })
  })

  it("que falten muchas licencias se nota aunque las vacaciones sean muchas más", async () => {
    const talana = await talanaLike(db)
    const day = (n: number) => new Date(Date.UTC(2025, 0, 1 + n)).toISOString().slice(0, 10)
    talana.vacations = Array.from({ length: 60 }, (_, n) => rawVacation(n + 1, TOMAS.id, TOMAS.rut, day(n), day(n), 0))
    talana.absences = Array.from({ length: 10 }, (_, n) => rawAbsence(n + 1, TOMAS.id, TOMAS.rut, day(200 + n), day(200 + n), 1))
    await run(talana)
    talana.absences = talana.absences.slice(0, 8)
    expect(await run(talana)).toMatchObject({ status: "blocked", blockReason: "caida_de_ausencias", summary: { block: { missing: 2, before: 10 } } })
  })

  it("lo que ya se aceptó y Chome conserva no lo vuelve a detener al día siguiente", async () => {
    const day = (n: number) => `2026-06-${10 + n}`
    await db.insert(schema.hrAbsences).values(Array.from({ length: 14 }, (_, n) => ({
      id: `ana-${n}`, workerId: ANA.workerId, type: "vacaciones", vacationBucket: "normal", startsOn: day(n), endsOn: day(n), businessDays: 1, calendarDays: 1,
      status: "aprobada", source: "talana", externalId: `vac:${n + 1}`, inOpening: true,
    })))
    const talana = await talanaLike(db)
    for (let n = 1; n <= 12; n++) setBalance(talana, await newWorker(talana, n), 10)
    talana.vacations = Array.from({ length: 14 }, (_, n) => rawVacation(n + 1, ANA.id, ANA.rut, day(n), day(n), 1))
    await run(talana)
    const acceptAndRun = async (reason: string) => {
      const blocked = await run(talana)
      expect(blocked).toMatchObject({ status: "blocked", blockReason: reason })
      await review.acceptTransferBlock(hrActor("paula"), blocked.runId)
      expect(await run(talana)).toMatchObject({ status: "success" })
      expect(await run(talana)).toMatchObject({ status: "success" })
    }
    // Las de Ana, que está en Chome, siguen ahí como diferencia; a los demás se les mantiene el último saldo.
    talana.vacations = talana.vacations.slice(0, 11)
    await acceptAndRun("caida_de_vacaciones")
    talana.balances = talana.balances.filter((row) => Number(row.empleado_id) > 8)
    await acceptAndRun("caida_de_saldos")
  })

  it("si una persona no se puede guardar, queda rechazada, las demás pasan y el registro no dice quién", async () => {
    const errors = vi.spyOn(logger, "error").mockImplementation(() => undefined)
    const talana = await talanaLike(db)
    // Su contrato lo tiene tomado otra ficha.
    await db.insert(schema.hrContracts).values({
      id: "ajeno", workerId: hrWorkerId("pedro"), contractType: "otro", status: "terminado", source: "talana", externalId: `con:${TOMAS.id}`,
    })
    const result = await run(talana)
    expect(result).toMatchObject({ status: "partial", summary: { personas: { received: 6, current: 5, rejected: 1 } } })
    expect(await reasonsOf(result.runId, TOMAS.workerId)).toEqual(["error_al_guardar"])
    // Explicarlo lo callaría para siempre, y su ficha seguiría sin guardarse.
    const [unsaved] = await itemsOf(result.runId, TOMAS.workerId)
    await expect(review.explainTransferItem(hrActor("paula"), { itemId: unsaved!.id, explanation: "Lo vio TI" })).rejects.toMatchObject({ code: "conflict" })
    expect((await person(TOMAS.workerId)).talanaBase).toEqual({})
    expect((await person(ANA.workerId)).talanaBase).not.toEqual({})
    expect(JSON.stringify(errors.mock.calls)).not.toMatch(/tomas|Tomás|91000006|correo\.test/i)
    errors.mockRestore()
  })

  it("si le cambian el RUT en Talana, su ficha queda como estaba hasta que se corrija en Chome", async () => {
    const talana = await talanaLike(db)
    await run(talana)
    const before = await base.dump()
    const rut = extraRut(1)
    talana.people = talana.people.map((row) => (row.id === TOMAS.id ? rawPerson({ id: TOMAS.id, rut, email: "otro@correo.test" }) : row))
    const changed = await run(talana)
    expect(changed).toMatchObject({ status: "success", summary: { personas: { received: 6, current: 5, rejected: 1 } } })
    expect(await reasonsOf(changed.runId, TOMAS.workerId)).toEqual(["rut_cambiado"])
    expect(await base.dump()).toBe(before)
    await db.update(schema.workers).set({ rut }).where(eq(schema.workers.id, TOMAS.workerId))
    expect(await reasonsOf((await run(talana)).runId, TOMAS.workerId)).toEqual([])
    expect((await person(TOMAS.workerId)).personalEmail).toBe("otro@correo.test")
    await db.update(schema.workers).set({ rut: TOMAS.rut }).where(eq(schema.workers.id, TOMAS.workerId))
  })

  it("si el RUT de alguien queda en la ficha de otra persona que ya no trabaja, no recibe sus licencias", async () => {
    await db.update(schema.hrPeople).set({ absencesSource: "talana" })
    await db.update(schema.hrWorksites).set({ absencesSource: "talana" })
    const talana = await talanaLike(db)
    const left = { id: 1, rut: extraRut(1) }
    talana.people.push(rawPerson(left))
    talana.contracts.push(rawContract(1, 1, left.rut, { activo: false, finiquitado: true, hasta: "2026-10-31" }))
    talana.absences = [rawAbsence(3, 1, left.rut, "2026-09-01", "2026-09-03", 3), rawAbsence(4, TOMAS.id, TOMAS.rut, "2026-09-07", "2026-09-09", 3)]
    await run(talana)
    // Tomás también se fue, y a las dos fichas les escriben el RUT de Ana.
    talana.contracts = talana.contracts.map((row) => (row.id === TOMAS.id ? { ...row, activo: false, finiquitado: true, hasta: "2026-12-10" } : row))
    talana.people = talana.people.map((row) => (row.id === 1 || row.id === TOMAS.id ? { ...row, rut: ANA.rut } : row))
    const { status, runId } = await run(talana)
    expect(status).toBe("success")
    expect(await absences(ANA.workerId)).toEqual([])
    expect(await absences(TOMAS.workerId)).toMatchObject([{ externalId: "aus:4", status: "aprobada" }])
    expect((await itemsOf(runId)).filter((item) => item.outcome === "rechazado")).toMatchObject([{ reasonCode: "rut_repetido", workerId: null, externalId: "per:1" }])
  })

  it("si Talana responde mal, la corrida termina con su código y el aviso llega una vez al día", async () => {
    const talana = await talanaLike(db)
    talana.override = (path) => (path.startsWith("/absentism") ? new Response("SENSIBLE", { status: 500 }) : undefined)
    await expect(run(talana)).rejects.toMatchObject({ code: "TALANA_HTTP_ERROR" })
    await expect(run(talana)).rejects.toMatchObject({ code: "TALANA_HTTP_ERROR" })
    expect(await db.select().from(schema.hrTransferRuns)).toMatchObject([{ status: "failed", errorCode: "TALANA_HTTP_ERROR" }, { status: "failed" }])
    expect(await db.select().from(schema.notifications)).toHaveLength(1)
    expect(await base.everything()).not.toContain("SENSIBLE")
  })

  it("la explicación de una diferencia vale al día siguiente, y sólo lo nuevo avisa", async () => {
    const talana = await talanaLike(db)
    await run(talana)
    setBalance(talana, TOMAS, 23)
    // Mientras manda Talana, Chome copia su saldo; pero la diferencia sigue en la lista hasta que alguien la explique o allá la corrijan.
    const first = await run(talana)
    const [copied] = await differencesOf(first.runId, TOMAS.workerId)
    expect(copied).toMatchObject({ reasonCode: "saldo_distinto", detail: { diferencia: { normal: 3, progresivo: 0 } } })
    const second = await run(talana)
    expect(await differencesOf(second.runId, TOMAS.workerId)).toMatchObject([{ reasonCode: "saldo_distinto", fingerprint: copied!.fingerprint }])
    expect(second.summary.balanceCheck.different).toBe(1)
    setBalance(talana, TOMAS, 20)
    expect(await differencesOf((await run(talana)).runId, TOMAS.workerId)).toEqual([])
    talana.balances = talana.balances.map((row) => (row.empleado_id === ANA.id ? rawBalance(ANA.id, ANA.rut, 25, 2) : row))
    const [item] = await differencesOf((await run(talana)).runId, ANA.workerId)
    expect(item).toMatchObject({ reasonCode: "saldo_distinto", explanation: null })
    await expect(review.explainTransferItem(hrActor("paula"), { itemId: item!.id, explanation: " " })).rejects.toThrow("Escribe por qué")
    await review.explainTransferItem(hrActor("paula"), { itemId: item!.id, explanation: "Se pagaron cinco días en 2025" })
    await db.delete(schema.notifications)

    const next = await run(talana, { now: at("2026-12-15") })
    expect(await differencesOf(next.runId, ANA.workerId)).toMatchObject([{ reasonCode: "saldo_distinto", explanation: "Se pagaron cinco días en 2025", explainedByUserId: hrUserId("paula") }])
    expect(await db.select().from(schema.notifications)).toEqual([])
    // Si se explicó por error, se quita y vuelve a estar pendiente, también en las que vienen.
    const [explained] = await differencesOf(next.runId, ANA.workerId)
    await expect(review.withdrawExplanation(hrActor("marta"), explained!.id)).rejects.toMatchObject({ code: "forbidden" })
    await review.withdrawExplanation(hrActor("paula"), explained!.id)
    await expect(review.withdrawExplanation(hrActor("paula"), explained!.id)).rejects.toMatchObject({ code: "conflict" })
    const withdrawn = await run(talana, { now: at("2026-12-15") })
    expect(await differencesOf(withdrawn.runId, ANA.workerId)).toMatchObject([{ explanation: null, explainedAt: null, explainedByUserId: null }])
    // Otra diferencia del mismo saldo no queda explicada con lo de antes.
    talana.balances = talana.balances.map((row) => (row.empleado_id === ANA.id ? rawBalance(ANA.id, ANA.rut, 27, 2) : row))
    const later = await run(talana, { now: at("2026-12-16") })
    expect(await differencesOf(later.runId, ANA.workerId)).toMatchObject([{ reasonCode: "saldo_distinto", explanation: null }])
    expect(await db.select().from(schema.notifications)).toHaveLength(1)
  })
})

describe("una diferencia de saldo que nadie ha explicado", () => {
  const gaps = async (runId: string) => (await differencesOf(runId, TOMAS.workerId)).map((item) => [(item.detail.diferencia as { normal: number }).normal, item.explanation])
  const explain = async (runId: string) =>
    review.explainTransferItem(hrActor("paula"), { itemId: (await differencesOf(runId, TOMAS.workerId))[0]!.id, explanation: "Se pagó un día" })

  it("explicar una no explica la siguiente, aunque sea de los mismos días", async () => {
    const talana = await talanaLike(db)
    await run(talana)
    setBalance(talana, TOMAS, 19)
    await explain((await run(talana)).runId)
    expect(await gaps((await run(talana)).runId)).toEqual([])
    setBalance(talana, TOMAS, 18)
    const { runId } = await run(talana)
    expect(await gaps(runId)).toEqual([[-1, null]])
    await explain(runId)
    expect(await gaps((await run(talana)).runId)).toEqual([])
  })

  it("no se pierde si la corrida se corta después de copiar el saldo, ni vuelve si en ésa ya calzaba", async () => {
    const talana = await talanaLike(db)
    await run(talana)
    const available = async () => (await getVacationBalance(TOMAS.workerId, { asOf: "2026-12-01" })).normal.available
    setBalance(talana, TOMAS, 12)
    await runCutOff(talana)
    expect(await available()).toBe(12)
    expect(await gaps((await run(talana)).runId)).toEqual([[-8, null]])
    setBalance(talana, TOMAS, 20)
    await runCutOff(talana)
    expect(await available()).toBe(20)
    expect(await gaps((await run(talana)).runId)).toEqual([])
  })

  it("sigue en la lista si un día figura sin contrato, y deja de estarlo con el finiquito", async () => {
    const talana = await talanaLike(db)
    await run(talana)
    setBalance(talana, TOMAS, 12)
    await run(talana)
    const { contracts } = talana
    const without = (finiquitado: boolean) => contracts.map((row) => (row.id === TOMAS.id ? { ...row, activo: false, finiquitado } : row))
    talana.contracts = without(false)
    expect(await gaps((await run(talana)).runId)).toEqual([[-8, null]])
    talana.contracts = contracts
    expect(await gaps((await run(talana)).runId)).toEqual([[-8, null]])
    talana.contracts = without(true)
    expect(await gaps((await run(talana)).runId)).toEqual([])
  })
})

it("lo de hace más de seis meses se borra, salvo cuántas noches se pidió cada comprobante", async () => {
  const old = { trigger: "cron", mode: "apply", status: "success", startedAt: "2026-05-01T13:00:00Z" }
  await db.insert(schema.hrTransferRuns).values([{ id: "datos", scope: "datos", ...old }, { id: "comprobantes", scope: "comprobantes", ...old }])
  await db.insert(schema.hrTransferItems).values([
    { id: "dato", runId: "datos", entity: "persona", outcome: "creado" }, { id: "pedido", runId: "comprobantes", entity: "comprobante", outcome: "rechazado" },
  ])
  await run(await talanaLike(db))
  expect(await db.select({ id: schema.hrTransferItems.id }).from(schema.hrTransferItems).where(inArray(schema.hrTransferItems.id, ["dato", "pedido"]))).toEqual([{ id: "pedido" }])
})

describe("lo que ve quien lleva el traslado", () => {
  it("trabaja con el último que terminó, y uno que se cortó no figura corriendo", async () => {
    const talana = await talanaLike(db)
    talana.vacations = [rawVacation(1, TOMAS.id, TOMAS.rut, "2027-01-04", "2027-01-08", 5)]
    setBalance(talana, TOMAS, 15)
    const applied = await run(talana, { contacts: "masked", trigger: "manual", actorUserId: hrUserId("paula") })
    await run(talana, { mode: "simulate" }).catch(() => undefined)
    talana.override = () => new Response("", { status: 401 })
    await expect(run(talana)).rejects.toThrow()
    await db.insert(schema.hrTransferRuns).values({ id: "cortada", trigger: "cron", mode: "apply", startedAt: at("2026-12-14").toISOString() })

    const overview = await loadTransferOverview(hrActor("paula"))
    expect(overview).toMatchObject({ running: false, contactsMasked: true, completed: { mode: "simulate" } })
    expect(overview.runs.map((entry) => [entry.status, entry.errorCode])).toEqual([
      ["failed", "HR_RUN_ABANDONED"], ["failed", "TALANA_AUTH_FAILED"], ["success", null], ["success", null],
    ])
    const changed = await itemsOf(applied.runId)
    expect(overview.runs.at(-1)).toMatchObject({
      id: applied.runId, scheduled: false, requestedBy: "Paula Vera", changes: changed.filter((item) => ["creado", "actualizado", "anulado"].includes(item.outcome)).length,
    })
    await expect(loadTransferOverview(hrActor("marta"))).rejects.toMatchObject({ code: "forbidden" })
  })
})

describe("comprobantes de vacaciones", () => {
  const pdf = Buffer.from("%PDF-1.4 comprobante")
  let storage: string
  beforeAll(async () => {
    storage = await mkdtemp(path.join(tmpdir(), "hr-receipts-"))
    vi.stubEnv("STORAGE_PATH", storage)
    vi.stubEnv("PREVENTION_DATA_ENCRYPTION_KEY", Buffer.alloc(32, 7).toString("base64"))
    vi.stubEnv("PREVENTION_DATA_ENCRYPTION_KEY_VERSION", "hr-test")
  })
  afterAll(async () => {
    vi.unstubAllEnvs()
    await rm(storage, { recursive: true, force: true })
  })

  /** Tomás con vacaciones 1 a `count` en Chome, traídas a mano por `actor`. Se piden desde la última. */
  async function withVacations(count: number, actor: "admin" | "paula" = "paula") {
    const talana = await talanaLike(db)
    talana.vacations = Array.from({ length: count }, (_, n) => rawVacation(n + 1, TOMAS.id, TOMAS.rut, `2026-06-${10 + n}`, `2026-06-${10 + n}`, 0))
    await run(talana, { trigger: "manual", actorUserId: hrUserId(actor) })
    talana.fetch.mockClear()
    return talana
  }
  const asked = (talana: FakeTalana) => talana.fetch.mock.calls.map(([url]) => Number(/vacacionesSolicitud\/(\d+)/.exec(String(url))![1]))
  const download = (talana: FakeTalana) => runHrReceipts({ client: talana.client(), now: at("2026-12-15") })
  const documents = () => db.select().from(schema.hrDocuments).orderBy(schema.hrDocuments.externalId)

  it("baja los que faltan a nombre de quien aplicó el traslado, y los que fallan se piden otra noche sin detener a los demás", async () => {
    const talana = await withVacations(5, "admin")
    talana.receipts = new Map<number, Buffer | number>([[5, pdf], [4, 500], [3, 404], [2, Buffer.from("<html>")], [1, pdf]])
    expect(await download(talana)).toEqual({ pending: 5, saved: 2, rejected: 3 })
    expect(await documents()).toMatchObject([
      { externalId: "cvac:1", workerId: TOMAS.workerId, kind: "comprobante_vacaciones", title: "Comprobante de vacaciones, 10-06-2026", uploadedByUserId: hrUserId("admin") },
      { externalId: "cvac:5", source: "talana", visibleToWorker: true },
    ])
    expect((await db.select().from(schema.hrTransferItems).where(eq(schema.hrTransferItems.entity, "comprobante"))).map((item) => [item.externalId, item.reasonCode])).toEqual(
      expect.arrayContaining([["vac:4", "comprobante_no_disponible"], ["vac:3", "comprobante_no_disponible"], ["vac:2", "comprobante_invalido"]]))
    expect(await receiptProgress()).toEqual({ saved: 2, pending: 3, unavailable: [], errorCode: null })

    await db.update(schema.users).set({ isActive: false }).where(eq(schema.users.id, hrUserId("admin")))
    talana.fetch.mockClear()
    talana.receipts.set(4, pdf)
    expect(await download(talana)).toEqual({ pending: 3, saved: 1, rejected: 2 })
    expect(asked(talana)).toEqual([4, 3, 2])
    expect((await documents()).find((document) => document.externalId === "cvac:4")!.uploadedByUserId).toBe(hrUserId("paula"))
    expect(await base.everything()).not.toContain("SENSIBLE")
  })

  it("tres fallas seguidas de Talana lo detienen, y a la noche siguiente parte por los que no alcanzó a pedir", async () => {
    const talana = await withVacations(6)
    for (let id = 1; id <= 6; id++) talana.receipts.set(id, 500)
    await expect(download(talana)).rejects.toMatchObject({ code: "TALANA_HTTP_ERROR" })
    expect(asked(talana)).toEqual([6, 5, 4])
    expect(await db.select().from(schema.hrTransferRuns).where(eq(schema.hrTransferRuns.scope, "comprobantes")))
      .toMatchObject([{ status: "failed", errorCode: "TALANA_HTTP_ERROR", summary: { pending: 6, saved: 0, rejected: 3 } }])

    talana.fetch.mockClear()
    talana.receipts = new Map<number, Buffer | number>([[3, pdf], [2, 429]])
    await expect(download(talana)).rejects.toMatchObject({ code: "TALANA_RATE_LIMITED" })
    expect(asked(talana)).toEqual([3, 2])
    expect(await receiptProgress()).toEqual({ saved: 1, pending: 5, unavailable: [], errorCode: "TALANA_RATE_LIMITED" })
  })

  it("el que se sube a mano diciendo de qué vacaciones es deja de faltar", async () => {
    const talana = await withVacations(2)
    const [first] = await absences(TOMAS.workerId)
    await uploadHrDocument(
      hrActor("paula"), { workerId: TOMAS.workerId, kind: "comprobante_vacaciones", title: "Comprobante", absenceId: first!.id },
      { fileName: "comprobante.pdf", mimeType: "application/pdf", buffer: pdf }, { ip: null, userAgent: null },
    )
    expect(await receiptProgress()).toMatchObject({ saved: 1, pending: 1 })
    talana.receipts = new Map([[1, pdf], [2, pdf]])
    expect(await download(talana)).toEqual({ pending: 1, saved: 1, rejected: 0 })
    expect(asked(talana)).toEqual([2])
  })

  it("sin una cuenta a cuyo nombre guardarlos no baja nada", async () => {
    const talana = await withVacations(1)
    talana.receipts.set(1, pdf)
    await db.update(schema.users).set({ isActive: false }).where(inArray(schema.users.id, [hrUserId("paula"), hrUserId("admin")]))
    await expect(download(talana)).rejects.toMatchObject({ code: "HR_NO_SIGNER" })
    expect(talana.fetch).not.toHaveBeenCalled()
  })
})
