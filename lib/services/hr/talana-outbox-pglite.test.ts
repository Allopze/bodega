import { asc, eq } from "drizzle-orm"
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import * as schema from "@/db/schema"
import { FakeTalana, rawAbsence, rawVacation } from "@/lib/integrations/talana/hr/__tests__/fake-talana"
import { openHrDb, talanaLike } from "@/lib/integrations/talana/hr/__tests__/hr-db"
import { addBusinessDays } from "@/lib/prevention/miper/business-days"
import { computeRutDv } from "@/lib/rut"
import { hrActor, hrUserId, hrWorkerId } from "@/lib/testing/hr-fixture"
import { todayInChile } from "@/lib/utils"

vi.mock("@/lib/email/smtp", () => ({
  sendEmail: vi.fn().mockResolvedValue(undefined), sendBatchEmails: vi.fn().mockResolvedValue(undefined), getAppBaseUrl: () => "http://localhost",
}))

const base = openHrDb()
const { db } = base
const outbox = await import("./talana-outbox")
const { cancelAbsence, registerAbsence } = await import("./absences")
const { runHrTransfer } = await import("@/lib/integrations/talana/hr/hr-transfer")

beforeAll(() => base.seed())
beforeEach(() => base.reset())
afterAll(() => base.close())

const paula = hrActor("paula")
const ANA = { workerId: hrWorkerId("ana"), id: 9000, rut: `91000001-${computeRutDv("91000001")}` }
/** Un día hábil dentro de dos meses, y el siguiente. */
const FROM = addBusinessDays(todayInChile(), 40)
const TO = addBusinessDays(FROM, 1)

const run = (talana: FakeTalana) => runHrTransfer({ trigger: "cron", mode: "apply", client: talana.client(), contacts: "real" })
const sends = () => db.select().from(schema.hrTalanaOutbox).orderBy(asc(schema.hrTalanaOutbox.createdAt), asc(schema.hrTalanaOutbox.operation))
const register = (extra: Partial<Parameters<typeof registerAbsence>[1]> = {}) =>
  registerAbsence(paula, { workerId: ANA.workerId, type: "vacaciones", startsOn: FROM, endsOn: TO, ...extra })
const cancel = (absence: { id: string; version: number }) =>
  cancelAbsence(paula, { absenceId: absence.id, expectedVersion: absence.version, reason: "Fue un error" })
const absence = async (id: string) => (await db.select().from(schema.hrAbsences).where(eq(schema.hrAbsences.id, id)))[0]!

describe("ausencias que faltan anotar en Talana", () => {
  it("ciclo completo: se registra, RR. HH. la anota, la revisión la encuentra; se anula, la borra allá y se confirma", async () => {
    const talana = await talanaLike(db)
    const { id } = await register()
    const [pending] = await outbox.listOpenOutbox(paula)
    expect(pending).toMatchObject({ absenceId: id, operation: "crear", status: "pendiente", workerName: "Ana Soto", label: "Vacaciones", businessDays: 2 })

    await expect(outbox.listOpenOutbox(hrActor("marta"))).rejects.toMatchObject({ code: "forbidden" })
    await expect(outbox.markOutboxHandled(hrActor("marta"), pending!.id)).rejects.toMatchObject({ code: "forbidden" })
    await outbox.markOutboxHandled(paula, pending!.id)
    await expect(outbox.markOutboxHandled(paula, pending!.id)).rejects.toMatchObject({ code: "conflict" })
    // Hoy mismo puede no verse todavía: sigue esperando.
    await run(talana)
    expect(await sends()).toMatchObject([{ status: "manual", handledByUserId: hrUserId("paula") }])

    talana.vacations = [rawVacation(5, ANA.id, ANA.rut, FROM, TO, 2)]
    expect((await run(talana)).summary.comparison.confirmed).toBe(1)
    expect(await sends()).toMatchObject([{ status: "confirmado", externalId: "vac:5", confirmedAt: expect.any(String) }])
    const confirmed = await absence(id)
    expect(confirmed).toMatchObject({ externalId: "vac:5", source: "chome", status: "aprobada" })
    expect(await outbox.listOpenOutbox(paula)).toEqual([])

    await cancel(confirmed)
    expect(await sends()).toMatchObject([{ operation: "crear" }, { operation: "anular", status: "pendiente", externalId: "vac:5" }])
    await run(talana)
    expect((await outbox.listOpenOutbox(paula)).map((item) => item.operation)).toEqual(["anular"])
    talana.vacations = []
    await run(talana)
    expect((await sends()).map((send) => send.status)).toEqual(["confirmado", "confirmado"])
    expect(await outbox.listOpenOutbox(paula)).toEqual([])
  })

  it("marcar una como anotada no toca las demás, y queda quién la marcó", async () => {
    await register()
    await register({ workerId: hrWorkerId("pedro") })
    const [first, second] = await outbox.listOpenOutbox(paula)
    await outbox.markOutboxHandled(paula, first!.id)
    expect((await sends()).map((send) => [send.id, send.status]).sort()).toEqual([[first!.id, "manual"], [second!.id, "pendiente"]].sort())
    const logged = await db.select().from(schema.auditLog).where(eq(schema.auditLog.entityType, "hr_talana_outbox"))
    expect(logged.map((entry) => [entry.entityId, entry.userId, JSON.parse(entry.newState!)]))
      .toEqual([[first!.id, hrUserId("paula"), { operation: "crear", status: "manual" }]])
    await expect(outbox.markOutboxHandled(paula, "no-existe")).rejects.toMatchObject({ code: "not_found" })
  })

  it("anular lo que nunca salió de Chome no pide nada; si ya se dijo que estaba anotada, pide también anularla", async () => {
    await cancel(await register())
    expect(await sends()).toMatchObject([{ operation: "crear", status: "descartado" }])

    const second = await register()
    const [pending] = await outbox.listOpenOutbox(paula)
    await outbox.markOutboxHandled(paula, pending!.id)
    await cancel(second)
    expect((await outbox.listOpenOutbox(paula)).map((item) => [item.operation, item.status])).toEqual(expect.arrayContaining([["crear", "manual"], ["anular", "pendiente"]]))
  })

  it("lo que vino de Talana siempre se anula también allá, y de quien sigue en Talana no se anota nada", async () => {
    const row = { type: "permiso_con_goce", legalKind: "otro", startsOn: FROM, endsOn: FROM, businessDays: 1, calendarDays: 1, status: "aprobada", source: "talana" }
    await db.insert(schema.hrAbsences).values([
      { ...row, id: "de-ana", workerId: ANA.workerId, externalId: "aus:1" }, { ...row, id: "de-tomas", workerId: hrWorkerId("tomas"), externalId: "aus:2" },
      // Nunca se pidió anotarla allá: anularla tampoco pide nada.
      { ...row, id: "sin-envio", workerId: hrWorkerId("pedro"), source: "chome" },
    ])
    await cancel(await absence("de-ana"))
    await cancel(await absence("sin-envio"))
    await db.transaction((tx) => outbox.enqueueTalanaOutbox(tx as never, { absenceId: "de-tomas", operation: "anular" }))
    expect(await sends()).toMatchObject([{ absenceId: "de-ana", operation: "anular", externalId: "aus:1" }])
  })

  it("una licencia se lista sin decir qué es a quien no puede saberlo", async () => {
    await register({ type: "licencia_medica" })
    const withoutHealth = { ...paula, permissions: paula.permissions.filter((name) => name !== "rrhh:health:view") }
    expect((await outbox.listOpenOutbox(paula))[0]!.label).toBe("Licencia médica")
    expect((await outbox.listOpenOutbox(withoutHealth))[0]!.label).toBe("Ausente")
    // Talana la cuenta en días corridos: igual es la misma.
    const talana = await talanaLike(db)
    talana.absences = [rawAbsence(3, ANA.id, ANA.rut, FROM, TO, 2)]
    await run(talana)
    expect(await sends()).toMatchObject([{ status: "confirmado", externalId: "aus:3" }])
  })
})
