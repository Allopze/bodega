import path from "node:path"
import { PGlite } from "@electric-sql/pglite"
import { and, eq } from "drizzle-orm"
import { drizzle } from "drizzle-orm/pglite"
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import * as schema from "@/db/schema"
import type { HrActor } from "@/lib/hr/types"
import { HR_OPEN_WORKSITE, hrActor, hrUserId, hrWorkerId, seedHrFixture } from "@/lib/testing/hr-fixture"
import { migratePGlite } from "@/lib/testing/pglite-migrate"

const pg = new PGlite()
const testDb = drizzle(pg, { schema })
const testGlobal = globalThis as typeof globalThis & { __db?: typeof testDb }
// @ts-expect-error PGlite es compatible en tiempo de ejecución
testGlobal.__db = testDb

/** Lunes. Fijo para que las fechas de las pruebas no venzan. */
const TODAY = "2026-12-14"
vi.mock("@/lib/utils", async (original) => ({ ...await original<typeof import("@/lib/utils")>(), todayInChile: () => TODAY }))
vi.mock("@/lib/email/smtp", () => ({
  sendEmail: vi.fn().mockResolvedValue(undefined),
  sendBatchEmails: vi.fn().mockResolvedValue(undefined),
  getAppBaseUrl: () => "http://localhost",
}))
const outbox = vi.hoisted(() => vi.fn(async (_tx: unknown, _input: { absenceId: string; operation: string }) => undefined))
vi.mock("./talana-outbox", () => ({ enqueueTalanaOutbox: outbox }))

const service = await import("./absences")

beforeAll(async () => {
  await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))
  await seedHrFixture(testDb)
})
beforeEach(async () => {
  await testDb.delete(schema.notifications)
  await testDb.delete(schema.auditLog)
  await testDb.delete(schema.hrDocuments)
  await pg.exec("DELETE FROM hr_vacation_entries WHERE kind <> 'apertura'")
  await pg.exec("UPDATE hr_absences SET replaces_absence_id = NULL; DELETE FROM hr_absences")
  outbox.mockClear()
})
afterAll(async () => {
  delete testGlobal.__db
  await pg.close()
})

const vacation = (startsOn: string, endsOn: string) => ({ type: "vacaciones" as const, startsOn, endsOn })
const license = { workerId: hrWorkerId("ana"), type: "licencia_medica" as const, startsOn: "2027-01-04", endsOn: "2027-01-15" }
const approve = (actor: Parameters<typeof service.decideAbsence>[0], view: { id: string; version: number }) =>
  service.decideAbsence(actor, { absenceId: view.id, expectedVersion: view.version, decision: "aprobar" })
const filters = { view: "todas" as const, page: 1, pageSize: 50 }
/** La cuenta de Bruno tiene permisos de Recursos Humanos y se llama igual que Ana, sin estar vinculada a su ficha. */
const lookalike = { ...hrActor("paula"), userId: hrUserId("bruno"), workerId: null, lookalikeWorkerIds: [hrWorkerId("ana")] }
/** Certificado vigente de una ausencia, sin pasar por el almacén cifrado. */
async function certificate(absenceId: string) {
  const id = `doc-${absenceId}`
  await testDb.insert(schema.preventionSensitiveFiles).values({
    id: `file-${absenceId}`, domain: "hr", entityId: id, subjectWorkerId: hrWorkerId("ana"), worksiteId: HR_OPEN_WORKSITE,
    fileName: "certificado.pdf", mimeType: "application/pdf", fileSize: 10, encryptedFilePath: `${id}.bin`, sourceChecksum: "a".repeat(64),
    encryptedChecksum: "b".repeat(64), iv: "iv", authTag: "tag", keyVersion: "v1", createdByUserId: hrUserId("ana"), createdAt: "2026-12-14T12:00:00Z",
  })
  await testDb.insert(schema.hrDocuments).values({
    id, workerId: hrWorkerId("ana"), kind: "certificado", title: "Certificado", absenceId, fileId: `file-${absenceId}`, source: "chome",
  })
  return id
}
const entries = () => testDb.select().from(schema.hrVacationEntries)
  .where(and(eq(schema.hrVacationEntries.workerId, hrWorkerId("ana")), eq(schema.hrVacationEntries.kind, "ajuste")))

describe("quién puede qué con una ausencia", () => {
  it("nadie resuelve ni registra lo suyo, tampoco Recursos Humanos", async () => {
    const mine = await service.requestAbsence(hrActor("paula"), vacation("2027-01-04", "2027-01-08"))
    expect(mine.can).toMatchObject({ approve: false, reject: false, cancel: true })
    await expect(approve(hrActor("paula"), mine)).rejects.toThrow("tu propia solicitud")
    await expect(service.registerAbsence(hrActor("paula"), { ...license, workerId: hrWorkerId("paula") })).rejects.toThrow("tus propias")
    expect((await service.listAbsences(hrActor("paula"), { ...filters, view: "por_resolver" })).rows).toEqual([])
    expect((await service.getAbsence(hrActor("admin"), mine.id)).can.approve).toBe(true)
  })

  it("tampoco desde otra cuenta suya: ni la que la pidió ni una sin vincular con su mismo nombre", async () => {
    const ana = await service.requestAbsence(hrActor("ana"), vacation("2027-01-04", "2027-01-08"))
    expect((await service.getAbsence(lookalike, ana.id)).can).toMatchObject({ approve: false, reject: false })
    await expect(approve(lookalike, ana)).rejects.toThrow("se llama igual que esta persona")
    await expect(service.registerAbsence(lookalike, license)).rejects.toThrow("se llama igual que esta persona")
    expect((await service.listAbsences(lookalike, { ...filters, view: "por_resolver" })).rows).toEqual([])
    // La cuenta de Ana quedó sin ficha y con permisos de Recursos Humanos: la pidió ella.
    const same = { ...hrActor("paula"), userId: hrUserId("ana"), workerId: null }
    expect((await service.getAbsence(same, ana.id)).can.approve).toBe(false)
    await expect(approve(same, ana)).rejects.toThrow("No te toca")
    expect((await service.listAbsences(same, { ...filters, view: "por_resolver" })).rows).toEqual([])

    // Lo aprobado tampoco se lo anula ni se lo cambia.
    const approved = await approve(hrActor("luis"), ana)
    await expect(service.cancelAbsence(lookalike, { absenceId: ana.id, expectedVersion: approved.version, reason: "No corresponde" }))
      .rejects.toThrow("se llama igual que esta persona")
    await expect(service.changeAbsenceDates(lookalike, {
      absenceId: ana.id, expectedVersion: approved.version, startsOn: "2027-01-11", endsOn: "2027-01-15", reason: "Cambio",
    })).rejects.toThrow("se llama igual que esta persona")
  })

  it("la jefatura que ya no trabaja no ve ni resuelve a su equipo", async () => {
    const ana = await service.requestAbsence(hrActor("ana"), vacation("2027-01-04", "2027-01-08"))
    const gone: HrActor = { ...hrActor("luis"), retired: true, scope: { mode: "none", ids: [] } }
    await expect(service.getAbsence(gone, ana.id)).rejects.toMatchObject({ code: "not_found" })
    await expect(approve(gone, ana)).rejects.toMatchObject({ code: "not_found" })
    expect(await service.getMyTeam(gone)).toEqual({ members: [], pending: [] })
  })

  it("la jefatura directa resuelve lo de su equipo sin permisos de RR. HH., y nada más", async () => {
    const ana = await service.requestAbsence(hrActor("ana"), vacation("2027-01-04", "2027-01-08"))
    expect(ana).toMatchObject({ status: "solicitada", approverLevel: "jefatura", approverName: "Luis Rojas", businessDays: 5 })
    const marta = await service.requestAbsence(hrActor("marta"), vacation("2027-01-04", "2027-01-08"))
    await expect(service.getAbsence(hrActor("luis"), marta.id)).rejects.toMatchObject({ code: "not_found" })
    await expect(approve(hrActor("luis"), marta)).rejects.toMatchObject({ code: "not_found" })
    await expect(service.listAbsences(hrActor("luis"), filters)).rejects.toMatchObject({ code: "forbidden" })
    expect((await service.getMyTeam(hrActor("luis"))).pending.map((view) => view.id)).toEqual([ana.id])

    expect((await approve(hrActor("luis"), ana)).status).toBe("aprobada")
    expect(outbox).toHaveBeenCalledWith(expect.anything(), { absenceId: ana.id, operation: "crear" })
  })

  it("quien aprueba en otra faena no la ve ni la toca", async () => {
    const ana = await service.requestAbsence(hrActor("ana"), vacation("2027-01-04", "2027-01-08"))
    await expect(service.getAbsence(hrActor("bruno"), ana.id)).rejects.toMatchObject({ code: "not_found" })
    await expect(approve(hrActor("bruno"), ana)).rejects.toMatchObject({ code: "not_found" })
    await expect(service.cancelAbsence(hrActor("bruno"), { absenceId: ana.id, expectedVersion: 1, reason: "No corresponde" }))
      .rejects.toMatchObject({ code: "not_found" })
    expect((await service.listAbsences(hrActor("bruno"), filters)).rows).toEqual([])
    expect((await service.listAbsences(hrActor("marta"), filters)).rows.map((row) => row.id)).toEqual([ana.id])
  })

  it("una versión vieja se rechaza", async () => {
    const ana = await service.requestAbsence(hrActor("ana"), vacation("2027-01-04", "2027-01-08"))
    await expect(approve(hrActor("luis"), { id: ana.id, version: ana.version + 1 })).rejects.toThrow("Alguien cambió este registro")
  })

  it("quien sigue en Talana no pide, y nadie le registra ni le resuelve", async () => {
    const input = vacation("2027-01-04", "2027-01-08")
    expect((await service.previewAbsence(hrActor("tomas"), input)).errors[0]).toContain("Talana")
    await expect(service.requestAbsence(hrActor("tomas"), input)).rejects.toMatchObject({ code: "conflict" })
    await expect(service.registerAbsence(hrActor("paula"), { ...input, workerId: hrWorkerId("tomas") })).rejects.toThrow("Talana")
    await testDb.insert(schema.hrAbsences).values({
      id: "hrabs-talana", workerId: hrWorkerId("tomas"), type: "vacaciones", vacationBucket: "normal", startsOn: "2027-01-04",
      endsOn: "2027-01-08", businessDays: 5, calendarDays: 5, status: "solicitada", approverLevel: "jefatura", source: "chome",
    })
    const view = await service.getAbsence(hrActor("paula"), "hrabs-talana")
    expect(Object.values(view.can)).toEqual([false, false, false, false, false])
    await expect(approve(hrActor("paula"), view)).rejects.toThrow("Talana")
    expect((await service.getMyTeam(hrActor("luis"))).pending).toEqual([])
  })
})

describe("una licencia no se le cuenta a quien no puede saberlo", () => {
  it("la jefatura y la faena ven «Ausente» en todas partes", async () => {
    const registered = await service.registerAbsence(hrActor("paula"), license)
    expect(registered).toMatchObject({ status: "aprobada", type: "licencia_medica", label: "Licencia médica" })

    const hidden = { label: "Ausente", type: null, legalKind: null, comment: null, approverLevel: null, certificateDocumentId: null }
    expect(await service.getAbsence(hrActor("luis"), registered.id)).toMatchObject(hidden)
    expect((await service.listAbsences(hrActor("marta"), filters)).rows[0]).toMatchObject(hidden)
    const byType = { ...filters, type: "licencia_medica" as const }
    expect((await service.listAbsences(hrActor("marta"), byType)).total).toBe(0)
    expect((await service.listAbsences(hrActor("paula"), byType)).total).toBe(1)
    const calendar = await service.getAbsenceCalendar(hrActor("marta"), { from: "2027-01-01", to: "2027-01-31" })
    expect(calendar.rows[0]!.absences[0]).toMatchObject(hidden)
    expect(calendar.holidays).toContain("2027-01-01")
    const team = await service.getMyTeam(hrActor("luis"))
    expect(team.members.find((member) => member.workerId === hrWorkerId("ana"))!.next).toMatchObject(hidden)
    // La propia persona sí la ve con su nombre.
    expect((await service.listMyAbsences(hrActor("ana")))[0]!.label).toBe("Licencia médica")

    const sent = await testDb.select().from(schema.notifications)
    expect(sent.map((row) => row.userId).sort()).toEqual([hrUserId("ana"), hrUserId("luis")].sort())
    const logged = await testDb.select().from(schema.auditLog)
    expect(JSON.stringify([sent, logged]).toLowerCase()).not.toContain("licencia")
    expect(JSON.stringify([sent, logged]).toLowerCase()).not.toContain("corrido")
  })

  it("un permiso de ley también se ve «Ausente»: si no, «Ausente» querría decir «salud»", async () => {
    const wedding = await service.registerAbsence(hrActor("paula"), {
      workerId: hrWorkerId("ana"), type: "permiso_con_goce", legalKind: "matrimonio", startsOn: "2027-02-01", endsOn: "2027-02-05",
    })
    const errand = await service.registerAbsence(hrActor("paula"), {
      workerId: hrWorkerId("ana"), type: "permiso_con_goce", legalKind: "otro", startsOn: "2027-03-01", endsOn: "2027-03-01", comment: "Trámite notarial",
    })
    const hidden = { label: "Ausente", type: null, legalKind: null }
    for (const key of ["luis", "marta"] as const) {
      expect(await service.getAbsence(hrActor(key), wedding.id)).toMatchObject(hidden)
      expect(await service.getAbsence(hrActor(key), errand.id)).toMatchObject({ legalKind: "otro", comment: "Trámite notarial" })
    }
    const paid = { ...filters, type: "permiso_con_goce" as const }
    expect((await service.listAbsences(hrActor("marta"), paid)).rows.map((row) => row.id)).toEqual([errand.id])
    expect((await service.listAbsences(hrActor("paula"), paid)).total).toBe(2)
    const [clash] = (await service.previewRegisteredAbsence(
      { ...hrActor("paula"), permissions: hrActor("paula").permissions.filter((name) => name !== "rrhh:health:view") },
      { ...vacation("2027-02-01", "2027-02-02"), workerId: hrWorkerId("ana") },
    )).errors
    expect(clash).toBe("Ya tiene una ausencia aprobada en esas fechas (01-02-2027 al 05-02-2027).")
    const trail = JSON.stringify([
      await testDb.select().from(schema.auditLog).where(eq(schema.auditLog.entityId, wedding.id)), await testDb.select().from(schema.notifications),
    ])
    expect(trail).not.toMatch(/matrimonio|permiso_con_goce/)
  })

  it("un motivo de salud va directo a Recursos Humanos, sin texto, y se puede rechazar", async () => {
    const doctor = { type: "permiso_con_goce" as const, legalKind: "salud" as const, startsOn: "2027-01-04", endsOn: "2027-01-04", unit: "horas" as const, startTime: "09:00", endTime: "11:00" }
    await expect(service.requestAbsence(hrActor("ana"), { ...doctor, comment: "Lumbago" })).rejects.toMatchObject({ code: "invalid" })
    const view = await service.requestAbsence(hrActor("ana"), doctor)
    expect(view).toMatchObject({ approverLevel: "rrhh", status: "solicitada", label: "Permiso: motivo de salud" })
    expect(await service.getAbsence(hrActor("luis"), view.id)).toMatchObject({ label: "Ausente", can: { approve: false, reject: false } })
    expect((await service.getMyTeam(hrActor("luis"))).pending).toEqual([])
    expect((await testDb.select().from(schema.notifications)).map((sent) => [sent.userId, sent.title]))
      .toEqual([[hrUserId("paula"), "Ana Soto pide una ausencia"]])
    const rejected = await service.decideAbsence(hrActor("paula"), {
      absenceId: view.id, expectedVersion: view.version, decision: "rechazar", reason: "Sin cobertura ese día",
    })
    expect(rejected).toMatchObject({ status: "rechazada" })
    const [toAna] = await testDb.select().from(schema.notifications).where(eq(schema.notifications.userId, hrUserId("ana")))
    expect(toAna).toMatchObject({ title: "Rechazaron tu solicitud" })
    expect(toAna!.body).not.toContain("cobertura")
  })

  it("no se registra sobre vacaciones aprobadas, y sobre las pedidas sólo se avisa", async () => {
    const ana = await service.requestAbsence(hrActor("ana"), vacation("2027-01-04", "2027-01-08"))
    const preview = await service.previewRegisteredAbsence(hrActor("paula"), license)
    expect(preview.errors).toEqual([])
    expect(preview.notices[0]).toContain("pedidas sin resolver")
    await approve(hrActor("luis"), ana)
    await expect(service.registerAbsence(hrActor("paula"), license)).rejects.toThrow("suspende las vacaciones")
  })
})

describe("pedir", () => {
  it("con saldo para una sola, la segunda descuenta la primera y va a Recursos Humanos", async () => {
    const first = await service.requestAbsence(hrActor("ana"), vacation("2027-01-04", "2027-01-22"))
    const second = vacation("2027-02-01", "2027-02-19")
    const preview = await service.previewAbsence(hrActor("ana"), second)
    expect(preview.balanceBefore).toBeLessThan(first.businessDays)
    expect(preview.balanceAfter).toBeLessThan(0)
    expect((await service.requestAbsence(hrActor("ana"), second)).approverLevel).toBe("rrhh")
    expect(first.approverLevel).toBe("jefatura")
  })

  it("las fechas que chocan no pasan, pero la mañana y la tarde de un día no chocan", async () => {
    const half = (halfDayPart: "manana" | "tarde") => ({ ...vacation("2027-01-04", "2027-01-04"), unit: "medio_dia" as const, halfDayPart })
    await service.requestAbsence(hrActor("ana"), half("manana"))
    await expect(service.requestAbsence(hrActor("ana"), half("tarde"))).resolves.toMatchObject({ businessDays: 0.5 })
    await expect(service.requestAbsence(hrActor("ana"), vacation("2027-01-04", "2027-01-08"))).rejects.toMatchObject({ code: "conflict" })
    expect((await service.previewAbsence(hrActor("ana"), vacation("2027-01-09", "2027-01-10"))).errors[0]).toContain("día hábil")
    expect((await service.previewAbsence(hrActor("ana"), vacation("2027-01-09", "no"))).errors).not.toEqual([])
  })

  it("en un permiso de ley el servidor fija goce y último día, va a RR. HH. y no se rechaza", async () => {
    const view = await service.requestAbsence(hrActor("ana"), {
      type: "permiso_sin_goce", legalKind: "muerte_padre_madre_hermano", startsOn: "2026-12-07", endsOn: "2027-03-01",
    })
    expect(view).toMatchObject({
      type: "permiso_con_goce", startsOn: "2026-12-07", endsOn: "2026-12-11", businessDays: 4, approverLevel: "rrhh", needsCertificate: true,
    })
    expect((await service.getAbsence(hrActor("paula"), view.id)).can).toMatchObject({ approve: true, reject: false })
    await expect(service.decideAbsence(hrActor("paula"), {
      absenceId: view.id, expectedVersion: view.version, decision: "rechazar", reason: "No corresponde",
    })).rejects.toThrow("no se rechaza")
    await approve(hrActor("paula"), view)
    const [toManager] = await testDb.select().from(schema.notifications).where(eq(schema.notifications.userId, hrUserId("luis")))
    expect(toManager!.title).toBe("Ana Soto estará ausente")
  })

  it("el permiso por nacimiento se parte, sin pasar de 5 días hábiles", async () => {
    const birth = (startsOn: string, endsOn: string) => ({ type: "permiso_con_goce" as const, legalKind: "nacimiento" as const, startsOn, endsOn })
    await service.requestAbsence(hrActor("ana"), birth("2027-01-04", "2027-01-06"))
    await expect(service.requestAbsence(hrActor("ana"), birth("2027-01-18", "2027-01-20"))).rejects.toThrow("5 días hábiles")
    await expect(service.requestAbsence(hrActor("ana"), birth("2027-01-18", "2027-01-19"))).resolves.toMatchObject({ businessDays: 2 })
  })
})

describe("resolver, anular y cambiar fechas", () => {
  it("si aprobar dejaría el saldo negativo, pasa a RR. HH. y queda así", async () => {
    const ana = await service.requestAbsence(hrActor("ana"), vacation("2027-02-01", "2027-02-19"))
    await service.registerAbsence(hrActor("paula"), { ...vacation("2027-01-04", "2027-01-15"), workerId: hrWorkerId("ana") })
    outbox.mockClear()
    await expect(approve(hrActor("luis"), ana)).rejects.toThrow("pasó a Recursos Humanos")
    const now = await service.getAbsence(hrActor("paula"), ana.id)
    expect(now).toMatchObject({ status: "solicitada", approverLevel: "rrhh", version: ana.version + 1 })
    expect((await service.getAbsence(hrActor("luis"), ana.id)).can.approve).toBe(false)
    expect(outbox).not.toHaveBeenCalled()
    expect((await approve(hrActor("paula"), now)).status).toBe("aprobada")
  })

  it("anular vacaciones que ya venían descontadas en el saldo inicial devuelve los días una sola vez", async () => {
    await testDb.insert(schema.hrAbsences).values({
      id: "hrabs-open", workerId: hrWorkerId("ana"), type: "vacaciones", vacationBucket: "normal", startsOn: "2027-01-04",
      endsOn: "2027-01-08", businessDays: 5, calendarDays: 5, status: "aprobada", inOpening: true, source: "chome",
    })
    const cancel = { absenceId: "hrabs-open", expectedVersion: 1, reason: "Se suspende" }
    await service.cancelAbsence(hrActor("paula"), cancel)
    await expect(service.cancelAbsence(hrActor("paula"), { ...cancel, expectedVersion: 2 })).rejects.toThrow("ya no se puede anular")
    expect(await entries()).toEqual([expect.objectContaining({ days: 5, absenceId: "hrabs-open" })])
    expect(outbox.mock.calls.map((call) => call[1])).toEqual([{ absenceId: "hrabs-open", operation: "anular" }])
  })

  it("cambiar fechas anula la anterior y crea otra, con sus dos envíos", async () => {
    const old = await service.registerAbsence(hrActor("paula"), { ...vacation("2027-01-04", "2027-01-08"), workerId: hrWorkerId("ana") })
    outbox.mockClear()
    await expect(service.changeAbsenceDates(hrActor("luis"), {
      absenceId: old.id, expectedVersion: old.version, startsOn: "2027-01-11", endsOn: "2027-01-15", reason: "Cambio de turno",
    })).rejects.toMatchObject({ code: "forbidden" })
    const next = await service.changeAbsenceDates(hrActor("paula"), {
      absenceId: old.id, expectedVersion: old.version, startsOn: "2027-01-06", endsOn: "2027-01-12", reason: "Cambio de turno",
    })
    expect(next).toMatchObject({ status: "aprobada", startsOn: "2027-01-06", businessDays: 5 })
    expect((await service.getAbsence(hrActor("paula"), old.id)).status).toBe("anulada")
    expect(outbox.mock.calls.map((call) => call[1])).toEqual([
      { absenceId: old.id, operation: "anular" }, { absenceId: next.id, operation: "crear" },
    ])
  })

  it("al cambiar las fechas el certificado pasa a la ausencia nueva, y no se vuelve a pedir", async () => {
    const old = await service.registerAbsence(hrActor("paula"), {
      workerId: hrWorkerId("ana"), type: "permiso_con_goce", legalKind: "matrimonio", startsOn: "2027-02-01", endsOn: "2027-02-05",
    })
    const document = await certificate(old.id)
    const change = (id: string, version: number, startsOn: string, endsOn: string) =>
      service.changeAbsenceDates(hrActor("paula"), { absenceId: id, expectedVersion: version, startsOn, endsOn, reason: "Cambió la fecha" })
    const second = await change(old.id, old.version, "2027-02-08", "2027-02-12")
    expect(second).toMatchObject({ needsCertificate: false, certificateDocumentId: document })
    // Dos cambios seguidos: también en el segundo.
    const third = await change(second.id, second.version, "2027-02-15", "2027-02-19")
    expect(third).toMatchObject({ needsCertificate: false, certificateDocumentId: document })
    expect(await service.getAbsence(hrActor("paula"), old.id)).toMatchObject({ status: "anulada", certificateDocumentId: null })
  })

  it("la jefatura anula lo aprobado que no parte; lo que da la ley, sólo RR. HH.", async () => {
    const vac = await service.registerAbsence(hrActor("paula"), { ...vacation("2027-01-04", "2027-01-08"), workerId: hrWorkerId("ana") })
    const law = await service.registerAbsence(hrActor("paula"), {
      workerId: hrWorkerId("ana"), type: "permiso_con_goce", legalKind: "matrimonio", startsOn: "2027-02-01", endsOn: "2027-02-05",
    })
    await expect(service.cancelAbsence(hrActor("luis"), { absenceId: law.id, expectedVersion: 1, reason: "Error" }))
      .rejects.toThrow("sólo la puede anular Recursos Humanos")
    await expect(service.cancelAbsence(hrActor("ana"), { absenceId: vac.id, expectedVersion: 1 })).rejects.toMatchObject({ code: "forbidden" })
    await expect(service.cancelAbsence(hrActor("luis"), { absenceId: vac.id, expectedVersion: 1 })).rejects.toThrow("Escribe el motivo")
    await expect(service.cancelAbsence(hrActor("luis"), { absenceId: vac.id, expectedVersion: 1, reason: "Parada de planta" }))
      .resolves.toMatchObject({ status: "anulada" })
  })

  it("el inicio de `/mi` trae saldo y pendientes propios y del equipo", async () => {
    await service.requestAbsence(hrActor("ana"), vacation("2027-01-04", "2027-01-08"))
    expect(await service.getMyHrHome(hrActor("ana"))).toMatchObject({ state: "abierto", pendingMine: 1, isManager: false })
    expect(await service.getMyHrHome(hrActor("luis"))).toMatchObject({ isManager: true, pendingTeam: 1 })
    expect(await service.getMyHrHome(hrActor("tomas"))).toMatchObject({ state: "faena_no_abierta", balance: null })
    expect(await service.getMyHrHome(hrActor("bruno"))).toMatchObject({ state: "sin_ficha", isManager: false })
    expect((await service.searchAbsenceWorkers(hrActor("paula"), "tomas"))[0]).toMatchObject({ source: "talana" })
    expect(await service.searchAbsenceWorkers(hrActor("paula"), "paula")).toEqual([])
    const counts = (await service.listAbsences(hrActor("marta"), { ...filters, worksiteId: HR_OPEN_WORKSITE })).counts
    expect(counts).toEqual({ porResolver: 1, ausentesHoy: 0, ausentesProximos7: 0 })
  })
})
