/**
 * Dos personas haciendo a la vez algo sobre la misma ficha de Recursos Humanos: pedir, resolver, anular, abrir o devolver
 * una faena, y el traslado desde Talana.
 *
 * Contra Postgres real y no PGlite: lo que se prueba es que `SELECT ... FOR UPDATE` sobre `hr_people` haga esperar a la
 * segunda y que, al pasar, vea lo que dejó la primera. PGlite tiene una sola sesión y nunca hay dos.
 *
 * Gate: RRHH_CONCURRENCY_DATABASE_URL + RRHH_CONCURRENCY_ALLOW_DESTRUCTIVE_RESET=true
 */
import path from "node:path"
import { and, eq } from "drizzle-orm"
import { drizzle } from "drizzle-orm/postgres-js"
import { migrate } from "drizzle-orm/postgres-js/migrator"
import postgres from "postgres"
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import * as schema from "@/db/schema"
import type { AbsenceView } from "@/lib/hr/types"
import { rawBalance, rawVacation, type FakeTalana } from "@/lib/integrations/talana/hr/__tests__/fake-talana"
import { readHrSeed, resetHrSeed, talanaLike, type HrSeed } from "@/lib/integrations/talana/hr/__tests__/hr-db"
import { computeRutDv } from "@/lib/rut"
import {
  assertSafeDestructiveDatabase, getDatabaseNameFromUrl, getMaintenanceDatabaseUrl, quotePostgresIdentifier,
} from "@/lib/testing/destructive-database-guard"
import { HR_CLOSED_WORKSITE, HR_OPEN_WORKSITE, hrActor, hrWorkerId, seedHrFixture, type HrCastKey } from "@/lib/testing/hr-fixture"

const databaseUrl = process.env.RRHH_CONCURRENCY_DATABASE_URL
const canResetDatabase = process.env.RRHH_CONCURRENCY_ALLOW_DESTRUCTIVE_RESET === "true"
const describeIf = databaseUrl && canResetDatabase ? describe : describe.skip

/** Lunes. Fijo para que las fechas de las pruebas no venzan. */
vi.mock("@/lib/utils", async (original) => ({ ...await original<typeof import("@/lib/utils")>(), todayInChile: () => "2026-12-14" }))
vi.mock("@/lib/email/smtp", () => ({
  sendEmail: vi.fn().mockResolvedValue(undefined), sendBatchEmails: vi.fn().mockResolvedValue(undefined), getAppBaseUrl: () => "http://localhost",
}))

const testGlobal = globalThis as typeof globalThis & { __db?: unknown }
const connect = (url: string, max: number) => postgres(url, { max, onnotice: () => {} })
type Database = ReturnType<typeof drizzle<typeof schema>>

let client: postgres.Sql
/** Conexiones aparte: la que retiene la fila y la que mira quién espera. */
let watcher: postgres.Sql
let db: Database
let seed: HrSeed
let absences: typeof import("@/lib/services/hr/absences")
let worksites: typeof import("@/lib/services/hr/worksites")
let outbox: typeof import("@/lib/services/hr/talana-outbox")
let people: typeof import("@/lib/services/hr/people")
let transfer: typeof import("@/lib/integrations/talana/hr/hr-transfer")
let balances: typeof import("@/lib/services/hr/balances")

const luis = hrActor("luis")
const paula = hrActor("paula")
const ana = hrActor("ana")
const ANA = hrWorkerId("ana")
const TOMAS = hrWorkerId("tomas")
const TOMAS_RUT = `91000006-${computeRutDv("91000006")}`

type Outcome = { ok: true; value: unknown } | { ok: false; error: string }
const failedWith = (outcome: Outcome) => (outcome.ok ? null : outcome.error)

async function waitForBlocked(count: number) {
  await vi.waitFor(async () => {
    const [row] = await watcher<{ blocked: number }[]>`
      SELECT count(*)::int AS blocked FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'`
    expect(row!.blocked).toBe(count)
  }, { timeout: 10_000, interval: 10 })
}

/** Retiene la fila de la persona hasta que las dos esperan por ella y la suelta: se cruzan siempre, y pasa primero la que llegó primero. */
async function cross(key: HrCastKey, ...operations: Array<() => Promise<unknown>>): Promise<Outcome[]> {
  let release = () => {}
  const running: Array<Promise<Outcome>> = []
  const released = new Promise<void>((resolve) => { release = resolve })
  await watcher.begin(async (tx) => {
    await tx`SELECT 1 FROM hr_people WHERE worker_id = ${hrWorkerId(key)} FOR UPDATE`
    try {
      for (const operation of operations) {
        running.push(operation().then((value) => ({ ok: true, value }), (error: Error) => ({ ok: false, error: error.message })))
        await waitForBlocked(running.length)
      }
    } finally {
      release()
    }
    await released
  })
  return Promise.all(running)
}

/** Las dos operaciones, en el orden que pide el caso. */
const ordered = <T>(firstGoesFirst: boolean, first: T, second: T) => (firstGoesFirst ? [first, second] : [second, first])
const run = (talana: FakeTalana) => transfer.runHrTransfer({ trigger: "manual", mode: "apply", client: talana.client(), contacts: "real" })
const decide = (actor: typeof luis, view: AbsenceView, decision: "aprobar" | "rechazar" = "aprobar") => () =>
  absences.decideAbsence(actor, { absenceId: view.id, expectedVersion: view.version, decision, reason: decision === "rechazar" ? "Falta gente" : undefined })
const askVacation = (startsOn = "2027-01-04", endsOn = "2027-01-08") => absences.requestAbsence(ana, { type: "vacaciones", startsOn, endsOn })
const statusOf = async (id: string) => (await db.select().from(schema.hrAbsences).where(eq(schema.hrAbsences.id, id)))[0]!.status
const absencesOf = (workerId: string) => db.select().from(schema.hrAbsences).where(eq(schema.hrAbsences.workerId, workerId))
const sends = () => db.select({ operation: schema.hrTalanaOutbox.operation, status: schema.hrTalanaOutbox.status }).from(schema.hrTalanaOutbox)
const personOf = async (workerId: string) => (await db.select().from(schema.hrPeople).where(eq(schema.hrPeople.workerId, workerId)))[0]!
const differences = (runId: string) => db.select({ reason: schema.hrTransferItems.reasonCode, workerId: schema.hrTransferItems.workerId })
  .from(schema.hrTransferItems).where(and(eq(schema.hrTransferItems.runId, runId), eq(schema.hrTransferItems.outcome, "diferencia")))

describeIf("Recursos Humanos con dos personas a la vez, sobre Postgres real", () => {
  beforeAll(async () => {
    assertSafeDestructiveDatabase({ databaseUrl: databaseUrl!, allowDestructiveReset: canResetDatabase, context: "RRHH_CONCURRENCY" })
    await ensureDatabaseExists(databaseUrl!)
    const migrationClient = connect(databaseUrl!, 1)
    await migrationClient.unsafe("DROP SCHEMA IF EXISTS public CASCADE; DROP SCHEMA IF EXISTS drizzle CASCADE; CREATE SCHEMA public")
    await migrate(drizzle(migrationClient), { migrationsFolder: path.resolve(process.cwd(), "db/migrations") })
    await migrationClient.end()

    client = connect(databaseUrl!, 10)
    watcher = connect(databaseUrl!, 2)
    db = drizzle(client, { schema })
    await seedHrFixture(db as never)
    seed = await readHrSeed(db as never)
    testGlobal.__db = db
    vi.resetModules()
    absences = await import("@/lib/services/hr/absences")
    worksites = await import("@/lib/services/hr/worksites")
    outbox = await import("@/lib/services/hr/talana-outbox")
    people = await import("@/lib/services/hr/people")
    transfer = await import("@/lib/integrations/talana/hr/hr-transfer")
    balances = await import("@/lib/services/hr/balances")
  }, 300_000)
  beforeEach(() => resetHrSeed(db as never, seed, (statements) => client.unsafe(statements)))
  afterAll(async () => {
    delete testGlobal.__db
    await client?.end()
    await watcher?.end()
  })

  it("dos toques en «Pedir» dejan una sola solicitud, un solo aviso y la misma respuesta", async () => {
    const [first, second] = await cross("ana", () => askVacation(), () => askVacation())
    const [saved, ...others] = await absencesOf(ANA)
    expect(others).toEqual([])
    expect([first, second]).toMatchObject([{ ok: true, value: { id: saved!.id } }, { ok: true, value: { id: saved!.id } }])
    const notices = await db.select().from(schema.notifications).where(eq(schema.notifications.type, "hr_absence_requested"))
    expect(notices).toHaveLength(1)
  })

  it("dos solicitudes distintas que se cruzan: entra la que llegó antes", async () => {
    const [first, second] = await cross("ana", () => askVacation(), () => askVacation("2027-01-08", "2027-01-12"))
    expect(first!.ok).toBe(true)
    expect(failedWith(second!)).toContain("Ya tienes una ausencia sin resolver en esas fechas")
    expect(await absencesOf(ANA)).toHaveLength(1)
  })

  it.each([["la jefatura primero", "aprobada"], ["Recursos Humanos primero", "rechazada"]])(
    "la jefatura aprueba y Recursos Humanos rechaza a la vez: vale lo que llegó antes (%s)", async (_order, status) => {
      const view = await askVacation()
      const [first, second] = await cross("ana", ...ordered(status === "aprobada", decide(luis, view), decide(paula, view, "rechazar")))
      expect(first!.ok).toBe(true)
      expect(failedWith(second!)).toContain("Esta ausencia cambió")
      expect(await statusOf(view.id)).toBe(status)
      expect(await sends()).toEqual(status === "aprobada" ? [{ operation: "crear", status: "pendiente" }] : [])
    })

  it.each([["la aprobación primero", "aprobada"], ["el retiro primero", "anulada"]])(
    "quien pidió se arrepiente mientras le aprueban (%s)", async (_order, status) => {
      const view = await askVacation()
      const withdraw = () => absences.cancelAbsence(ana, { absenceId: view.id, expectedVersion: view.version })
      const [first, second] = await cross("ana", ...ordered(status === "aprobada", decide(luis, view), withdraw))
      expect(first!.ok).toBe(true)
      expect(failedWith(second!)).toContain("Esta ausencia cambió")
      expect(await statusOf(view.id)).toBe(status)
      expect(await sends()).toHaveLength(status === "aprobada" ? 1 : 0)
    })

  it.each(["el traslado primero", "la aprobación primero"])("aprobar durante el traslado no pierde nada ni aparece como diferencia (%s)", async (order) => {
    const talana = await talanaLike(db as never)
    await run(talana)
    const view = await askVacation()
    const before = (await balances.getVacationBalance(ANA, { asOf: "2027-01-04" })).normal.available
    const outcomes = await cross("ana", ...ordered<() => Promise<unknown>>(order === "el traslado primero", () => run(talana), decide(luis, view)))
    expect(outcomes.map(failedWith)).toEqual([null, null])
    expect(await statusOf(view.id)).toBe("aprobada")
    expect(await sends()).toEqual([{ operation: "crear", status: "pendiente" }])
    expect((await balances.getVacationBalance(ANA, { asOf: "2027-01-04" })).normal.available).toBe(before - 5)
    expect(await differences((await run(talana)).runId)).toEqual([])
  })

  it.each(["el traslado primero", "la ficha primero"])(
    "corregir la ficha mientras el traslado trae otro celular: ninguno se pisa sin avisar (%s)", async (order) => {
      const talana = await talanaLike(db as never)
      await run(talana)
      const person = await personOf(TOMAS)
      const withPhone = talana.people.find((row) => row.id === 9005) as { detalles: Array<{ celular: string }> }
      withPhone.detalles.at(-1)!.celular = "+56955556666"
      const edit = () => people.updatePerson(paula, {
        workerId: TOMAS, expectedVersion: person.version, mobile: "+56933334444", phone: person.phone, address: person.address, commune: person.commune,
        personalEmail: person.personalEmail, birthDate: person.birthDate, nationality: person.nationality, seniorityOn: person.seniorityOn,
        priorYears: person.priorYears, manager: `worker:${person.managerWorkerId}`,
      })
      const outcomes = await cross("tomas", ...ordered<() => Promise<unknown>>(order === "el traslado primero", () => run(talana), edit))
      const conflicts = await db.select().from(schema.hrTransferItems).where(eq(schema.hrTransferItems.reasonCode, "cambio_manual_en_chome"))
      if (order === "el traslado primero") {
        expect(outcomes.map(failedWith)).toEqual([null, expect.stringContaining("Alguien cambió estos datos")])
        expect((await personOf(TOMAS)).mobile).toBe("+56955556666")
        expect(conflicts).toEqual([])
      } else {
        expect(outcomes.map(failedWith)).toEqual([null, null])
        expect((await personOf(TOMAS)).mobile).toBe("+56933334444")
        expect(conflicts).toMatchObject([{ workerId: TOMAS, detail: { campos: ["mobile"] } }])
      }
    })

  it("abrir dos veces la misma faena la abre una sola vez", async () => {
    await run(await talanaLike(db as never))
    const open = () => worksites.openHrWorksite(paula, HR_CLOSED_WORKSITE)
    const [first, second] = await cross("tomas", open, open)
    expect(first).toEqual({ ok: true, value: { switched: 1, waiting: 0 } })
    expect(failedWith(second!)).toBe("Esta faena ya está abierta.")
    const audits = await db.select().from(schema.auditLog).where(eq(schema.auditLog.entityType, "hr_worksite"))
    expect(audits).toHaveLength(1)
  })

  it.each(["el traslado primero", "la apertura primero"])("abrir la faena durante el traslado (%s)", async (order) => {
    const talana = await talanaLike(db as never)
    await run(talana)
    // Unas vacaciones que se aprobaron allá después del último traslado.
    talana.vacations.push(rawVacation(1, 9005, TOMAS_RUT, "2027-01-04", "2027-01-08", 5, { fechaAprobacion: new Date().toISOString() }))
    talana.balances = [...talana.balances.filter((row) => row.empleado_id !== 9005), rawBalance(9005, TOMAS_RUT, 15)]
    const open = () => worksites.openHrWorksite(paula, HR_CLOSED_WORKSITE)
    const outcomes = await cross("tomas", ...ordered<() => Promise<unknown>>(order === "el traslado primero", () => run(talana), open))
    expect(outcomes.map(failedWith)).toEqual([null, null])
    expect((await personOf(TOMAS)).absencesSource).toBe("chome")

    const last = await differences((await run(talana)).runId)
    const balance = (await balances.getVacationBalance(TOMAS, { asOf: "2026-12-01" })).normal.available
    if (order === "el traslado primero") {
      // Alcanzó a traerlas: el saldo queda fijo con ellas descontadas.
      expect({ last, balance, brought: await absencesOf(TOMAS) }).toMatchObject({ last: [], balance: 15, brought: [{ status: "aprobada", inOpening: true }] })
    } else {
      // Ya manda Chome: no se las trae solo, las muestra para que RR. HH. decida.
      expect({ last, balance, brought: await absencesOf(TOMAS) }).toEqual({ last: [{ reason: "solo_en_talana", workerId: TOMAS }], balance: 20, brought: [] })
    }
  })

  it.each(["la solicitud primero", "la devolución primero"])("devolver la faena mientras alguien pide: nadie queda con una solicitud sin dueño (%s)", async (order) => {
    const giveBack = () => worksites.returnHrWorksite(paula, { worksiteId: HR_OPEN_WORKSITE, reason: "Vuelve a Talana" })
    const [first, second] = await cross("ana", ...ordered<() => Promise<unknown>>(order === "la solicitud primero", () => askVacation(), giveBack))
    expect(first!.ok).toBe(true)
    const [person, requested] = [await personOf(ANA), await absencesOf(ANA)]
    if (order === "la solicitud primero") {
      expect(failedWith(second!)).toContain("Hay 1 solicitud por resolver")
      expect([person.absencesSource, requested.length]).toEqual(["chome", 1])
    } else {
      expect(failedWith(second!)).toContain("todavía se registran en Talana")
      expect([person.absencesSource, requested.length]).toEqual(["talana", 0])
    }
  })

  it("dos «Ya la anoté» sobre lo mismo se registran una vez", async () => {
    await decide(luis, await askVacation())()
    const [send] = await outbox.listOpenOutbox(paula)
    const mark = () => outbox.markOutboxHandled(paula, send!.id)
    const [first, second] = await cross("ana", mark, mark)
    expect(first!.ok).toBe(true)
    expect(failedWith(second!)).toContain("Ya no está pendiente")
    expect(await sends()).toEqual([{ operation: "crear", status: "manual" }])
    expect(await db.select().from(schema.auditLog).where(eq(schema.auditLog.entityType, "hr_talana_outbox"))).toHaveLength(1)
  })
})

async function ensureDatabaseExists(url: string) {
  const name = getDatabaseNameFromUrl(url)
  const maintenance = connect(getMaintenanceDatabaseUrl(url), 1)
  try {
    const [row] = await maintenance<{ found: boolean }[]>`SELECT EXISTS (SELECT 1 FROM pg_database WHERE datname = ${name}) AS found`
    if (!row!.found) await maintenance.unsafe(`CREATE DATABASE ${quotePostgresIdentifier(name)}`)
  } finally {
    await maintenance.end()
  }
}
