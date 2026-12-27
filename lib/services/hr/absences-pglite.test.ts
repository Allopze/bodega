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
  await pg.exec("UPDATE hr_absences SET replaces_absence_id = NULL; DELETE FROM hr_absences; UPDATE workers SET is_active = true")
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
/** Una fila escrita a mano, para lo que el servicio no deja crear. */
const insertAbsence = (values: Partial<typeof schema.hrAbsences.$inferInsert> & { id: string }) => testDb.insert(schema.hrAbsences).values({
  workerId: hrWorkerId("ana"), type: "vacaciones", vacationBucket: values.type && values.type !== "vacaciones" ? null : "normal",
  startsOn: "2027-01-04", endsOn: "2027-01-08", businessDays: 5, calendarDays: 5, status: "aprobada", source: "chome", ...values,
})
const setActive = (key: "ana" | "pedro" | "luis", isActive: boolean) =>
  testDb.update(schema.workers).set({ isActive }).where(eq(schema.workers.id, hrWorkerId(key)))
const titlesFor = async (key: "ana" | "luis" | "marta" | "paula") =>
  (await testDb.select().from(schema.notifications).where(eq(schema.notifications.userId, hrUserId(key)))).map((sent) => sent.title)
const withoutHealth: HrActor = { ...hrActor("paula"), permissions: hrActor("paula").permissions.filter((name) => name !== "rrhh:health:view") }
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

    expect(await approve(hrActor("luis"), ana))
      .toMatchObject({ status: "aprobada", bucket: "normal", source: "chome", approverLevel: null, approverName: null, requestedAt: expect.any(String) })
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
    await expect(approve(hrActor("luis"), { id: ana.id, version: ana.version + 1 })).rejects.toThrow("Esta ausencia cambió")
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
    expect(view.source).toBe("talana")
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
    const [clash] = (await service.previewRegisteredAbsence(withoutHealth, { ...vacation("2027-02-01", "2027-02-02"), workerId: hrWorkerId("ana") })).errors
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
    expect(view).toMatchObject({ approverLevel: "rrhh", approverName: "Recursos Humanos", status: "solicitada", label: "Permiso: motivo de salud" })
    // Que la tenga Recursos Humanos también diría de qué es.
    expect(await service.getAbsence(hrActor("luis"), view.id))
      .toMatchObject({ label: "Ausente", approverLevel: null, approverName: null, requestedAt: expect.any(String), can: { approve: false, reject: false } })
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
    expect(await service.getAbsence(hrActor("luis"), view.id)).toMatchObject({ status: "rechazada", decisionReason: null })
    expect((await service.getAbsence(hrActor("ana"), view.id)).decisionReason).toBe("Sin cobertura ese día")
    expect(JSON.stringify(await testDb.select().from(schema.auditLog))).not.toContain("cobertura")
  })

  it("tampoco lo cuentan el motivo de la anulación, el comentario, el certificado ni quién la ingresó", async () => {
    const leave = await service.registerAbsence(hrActor("paula"), license)
    await service.cancelAbsence(hrActor("paula"), { absenceId: leave.id, expectedVersion: 1, reason: "Fractura mal digitada" })
    const wedding = await service.registerAbsence(hrActor("paula"), {
      workerId: hrWorkerId("ana"), type: "permiso_con_goce", legalKind: "matrimonio", startsOn: "2027-02-01", endsOn: "2027-02-05", comment: "Boda en Chillán",
    })
    const document = await certificate(wedding.id)
    for (const key of ["luis", "marta"] as const) {
      expect(await service.getAbsence(hrActor(key), leave.id)).toMatchObject({ status: "anulada", cancelReason: null, registeredByName: null, requestedAt: null })
      expect(await service.getAbsence(hrActor(key), wedding.id))
        .toMatchObject({ comment: null, certificateDocumentId: null, needsCertificate: false, registeredByName: null, requestedAt: null })
    }
    expect(await service.getAbsence(hrActor("paula"), leave.id)).toMatchObject({ cancelReason: "Fractura mal digitada", registeredByName: "Paula Vera" })
    expect(await service.getAbsence(hrActor("paula"), wedding.id)).toMatchObject({ comment: "Boda en Chillán", certificateDocumentId: document })
    // Sabe de qué es y que está el certificado, pero no abre documentos.
    const noDocuments: HrActor = { ...hrActor("paula"), permissions: hrActor("paula").permissions.filter((name) => name !== "rrhh:documents:view") }
    expect(await service.getAbsence(noDocuments, wedding.id)).toMatchObject({ comment: "Boda en Chillán", needsCertificate: false, certificateDocumentId: null })
    const trail = JSON.stringify([await testDb.select().from(schema.auditLog), await testDb.select().from(schema.notifications)])
    expect(trail).not.toMatch(/Fractura|Boda/)
  })

  it("sin ver salud no se registra nada de salud, tampoco un examen ni una vacuna", async () => {
    const half = { startsOn: "2027-01-04", endsOn: "2027-01-04", unit: "medio_dia" as const, halfDayPart: "manana" as const }
    for (const input of [license, ...(["examenes_preventivos", "vacunacion", "salud"] as const).map((legalKind) =>
      ({ workerId: hrWorkerId("ana"), type: "permiso_con_goce" as const, legalKind, ...half }))]) {
      await expect(service.registerAbsence(withoutHealth, input)).rejects.toMatchObject({ code: "forbidden" })
    }
    // Con el permiso, el motivo escrito tampoco se guarda en ninguno.
    await expect(service.registerAbsence(hrActor("paula"), {
      workerId: hrWorkerId("ana"), type: "permiso_con_goce", legalKind: "examenes_preventivos", ...half, comment: "Mamografía",
    })).rejects.toThrow("no se guarda el motivo")
    // Ni escribiéndolo directo en la base.
    await expect(insertAbsence({ id: "directa", type: "permiso_con_goce", legalKind: "vacunacion", comment: "Refuerzo" })).rejects.toThrow()
  })

  it("no se registra sobre vacaciones aprobadas, y sobre las pedidas sólo se avisa", async () => {
    const ana = await service.requestAbsence(hrActor("ana"), vacation("2027-01-04", "2027-01-08"))
    const preview = await service.previewRegisteredAbsence(hrActor("paula"), license)
    expect(preview.errors).toEqual([])
    expect(preview.notices[0]).toContain("pedidas sin resolver")
    await approve(hrActor("luis"), ana)
    await expect(service.registerAbsence(hrActor("paula"), license)).rejects.toThrow("suspende las vacaciones")
  })

  it("un duelo durante las vacaciones aprobadas dice cómo seguir, a la persona y a Recursos Humanos", async () => {
    const bereavement = { type: "permiso_con_goce" as const, legalKind: "muerte_hijo" as const, startsOn: "2027-01-06", endsOn: "2027-01-06" }
    await insertAbsence({ id: "hrabs-vac" })
    await expect(service.requestAbsence(hrActor("ana"), bereavement)).rejects.toThrow("Pídele a Recursos Humanos que las acorte")
    await expect(service.registerAbsence(hrActor("paula"), { ...bereavement, workerId: hrWorkerId("ana") })).rejects.toThrow("primero acórtalas o anúlalas")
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

  it("hasta cuándo hacia atrás y hacia adelante", async () => {
    const errorOf = async (input: Parameters<typeof service.previewAbsence>[1]) => (await service.previewAbsence(hrActor("ana"), input)).errors[0]
    const bereavement = (startsOn: string) => ({ type: "permiso_con_goce" as const, legalKind: "muerte_hijo" as const, startsOn, endsOn: startsOn })
    expect(await errorOf(vacation("2026-12-11", "2026-12-18"))).toBe("El primer día no puede ser anterior a hoy.")
    expect(await errorOf(vacation(TODAY, "2026-12-18"))).toBeUndefined()
    expect(await errorOf(bereavement("2026-11-14"))).toBeUndefined()
    expect(await errorOf(bereavement("2026-11-13"))).toContain("30 días después")
    expect(await errorOf(vacation("2028-06-12", "2028-06-14"))).toBeUndefined()
    expect(await errorOf(vacation("2028-06-12", "2028-06-15"))).toContain("18 meses")

    const registered = async (startsOn: string) =>
      (await service.previewRegisteredAbsence(hrActor("paula"), { ...vacation(startsOn, startsOn), workerId: hrWorkerId("ana") })).errors[0]
    expect(await registered("2025-12-15")).toBeUndefined()
    expect(await registered("2025-12-12")).toContain("un año atrás")
  })

  it("una licencia va por días completos, y medio día, en un día hábil", async () => {
    const half = { unit: "medio_dia" as const, halfDayPart: "manana" as const }
    const leave = await service.previewRegisteredAbsence(hrActor("paula"), { ...license, endsOn: license.startsOn, ...half })
    expect(leave.errors).toEqual(["Una licencia es por días completos."])
    // Sábado.
    expect((await service.previewAbsence(hrActor("ana"), { ...vacation("2027-01-09", "2027-01-09"), ...half })).errors).toEqual(["Ese día no es hábil: elige otro."])
  })

  it("un permiso por horas choca sólo con la mitad del día que ocupa", async () => {
    const day = "2027-01-04"
    await service.requestAbsence(hrActor("ana"), { ...vacation(day, day), unit: "medio_dia", halfDayPart: "tarde" })
    const errand = (startTime: string, endTime: string) =>
      ({ type: "permiso_con_goce" as const, legalKind: "otro" as const, comment: "Trámite", startsOn: day, endsOn: day, unit: "horas" as const, startTime, endTime })
    expect((await service.previewAbsence(hrActor("ana"), errand("15:00", "16:00"))).errors[0]).toContain("Ya tienes una ausencia")
    expect((await service.previewAbsence(hrActor("ana"), errand("09:00", "10:00"))).errors).toEqual([])
  })

  it("reenviar la misma solicitud devuelve la que ya entró, sin duplicarla ni avisar otra vez", async () => {
    const input = vacation("2027-01-04", "2027-01-08")
    const first = await service.requestAbsence(hrActor("ana"), input)
    expect(await service.requestAbsence(hrActor("ana"), input)).toEqual(first)
    expect(await titlesFor("luis")).toEqual(["Ana Soto pide vacaciones"])
    // Con otro saldo ya no es la misma: choca.
    await expect(service.requestAbsence(hrActor("ana"), { ...input, bucket: "progresivo" })).rejects.toMatchObject({ code: "conflict" })

    const registered = await service.registerAbsence(hrActor("paula"), { ...license, startsOn: "2027-03-01", endsOn: "2027-03-05" })
    outbox.mockClear()
    expect((await service.registerAbsence(hrActor("paula"), { ...license, startsOn: "2027-03-01", endsOn: "2027-03-05" })).id).toBe(registered.id)
    expect(outbox).not.toHaveBeenCalled()
  })
})

describe("resolver, anular y cambiar fechas", () => {
  it("no se aprueba encima de otra aprobada", async () => {
    const ana = await service.requestAbsence(hrActor("ana"), vacation("2027-01-04", "2027-01-08"))
    await service.registerAbsence(hrActor("paula"), license)
    await expect(approve(hrActor("luis"), ana)).rejects.toThrow("Ya tiene una ausencia aprobada en esas fechas (04-01-2027 al 15-01-2027).")
    expect((await service.getAbsence(hrActor("ana"), ana.id)).status).toBe("solicitada")
  })

  it("lo pedido por quien ya no trabaja no se resuelve; Recursos Humanos sí lo puede anular", async () => {
    const ana = await service.requestAbsence(hrActor("ana"), vacation("2027-01-04", "2027-01-08"))
    await setActive("ana", false)
    expect((await service.getAbsence(hrActor("paula"), ana.id)).can).toMatchObject({ approve: false, reject: false, cancel: true })
    await expect(approve(hrActor("paula"), ana)).rejects.toThrow("ya no trabaja en la empresa")
    for (const key of ["paula", "marta"] as const) {
      expect((await service.listAbsences(hrActor(key), { ...filters, view: "por_resolver" })).total).toBe(0)
      expect((await service.countAbsences(hrActor(key))).porResolver).toBe(0)
    }
    await expect(service.cancelAbsence(hrActor("paula"), { absenceId: ana.id, expectedVersion: ana.version, reason: "Se fue" }))
      .resolves.toMatchObject({ status: "anulada" })
  })

  it("la jefatura se entera de lo que otra persona aprobó, anuló o cambió; quien lo hizo, no", async () => {
    // Está en manos de Luis y la aprueba Recursos Humanos.
    const ana = await service.requestAbsence(hrActor("ana"), vacation("2027-01-04", "2027-01-08"))
    const approved = await approve(hrActor("paula"), ana)
    const moved = await service.changeAbsenceDates(hrActor("paula"), {
      absenceId: ana.id, expectedVersion: approved.version, startsOn: "2027-01-11", endsOn: "2027-01-15", reason: "Cambio de turno",
    })
    await service.cancelAbsence(hrActor("paula"), { absenceId: moved.id, expectedVersion: moved.version, reason: "Parada de planta" })
    expect((await titlesFor("luis")).sort()).toEqual([
      "Ana Soto estará ausente", "Ana Soto pide vacaciones", "Anularon las vacaciones de Ana Soto", "Cambiaron las fechas de las vacaciones de Ana Soto",
    ])
    expect((await titlesFor("ana")).sort()).toEqual(["Anularon tus vacaciones", "Aprobaron tus vacaciones", "Cambiaron las fechas de tus vacaciones"])
    expect(await titlesFor("paula")).toEqual([])
  })

  it("quien la aprobó en la faena también se entera si después se anula, y si la aprueba la jefatura no se le avisa a ella misma", async () => {
    // Luis no tiene jefatura: lo suyo lo resuelve Marta.
    const luis = await approve(hrActor("marta"), await service.requestAbsence(hrActor("luis"), vacation("2027-01-04", "2027-01-08")))
    await service.cancelAbsence(hrActor("paula"), { absenceId: luis.id, expectedVersion: luis.version, reason: "Parada de planta" })
    const sent = await testDb.select().from(schema.notifications).where(eq(schema.notifications.userId, hrUserId("marta")))
    expect(sent.map((row) => [row.title, row.entityHref])).toContainEqual(["Anularon las vacaciones de Luis Rojas", `/rrhh/ausencias/${luis.id}`])

    await approve(hrActor("luis"), await service.requestAbsence(hrActor("ana"), vacation("2027-02-01", "2027-02-05")))
    expect(await titlesFor("luis")).not.toContain("Ana Soto estará ausente")
  })

  it("anular vacaciones de un contrato anterior no suma días al saldo del actual", async () => {
    await insertAbsence({ id: "hrabs-old", startsOn: "2026-11-02", endsOn: "2026-11-06", inOpening: true })
    // Su contrato actual partió en cero el 1 de diciembre.
    await pg.exec("UPDATE hr_vacation_entries SET reason = 'Contrato nuevo' WHERE id = 'open-n-ana'")
    try {
      await service.cancelAbsence(hrActor("paula"), { absenceId: "hrabs-old", expectedVersion: 1, reason: "Mal registrada" })
      expect(await entries()).toEqual([])
    } finally {
      await pg.exec("UPDATE hr_vacation_entries SET reason = NULL WHERE id = 'open-n-ana'")
    }
  })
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
      endsOn: "2027-01-11", businessDays: 6, calendarDays: 8, status: "aprobada", inOpening: true, source: "chome",
    })
    const cancel = { absenceId: "hrabs-open", expectedVersion: 1, reason: "Se suspende" }
    await service.cancelAbsence(hrActor("paula"), cancel)
    await expect(service.cancelAbsence(hrActor("paula"), { ...cancel, expectedVersion: 2 })).rejects.toThrow("ya no se puede anular")
    expect(await entries()).toEqual([expect.objectContaining({ days: 6, absenceId: "hrabs-open" })])
    expect(outbox.mock.calls.map((call) => call[1])).toEqual([{ absenceId: "hrabs-open", operation: "anular" }])
  })

  it("cambiar fechas anula la anterior y crea otra, con sus dos envíos", async () => {
    const old = await service.registerAbsence(hrActor("paula"), { ...vacation("2027-01-04", "2027-01-08"), workerId: hrWorkerId("ana") })
    outbox.mockClear()
    await expect(service.changeAbsenceDates(hrActor("luis"), {
      absenceId: old.id, expectedVersion: old.version, startsOn: "2027-01-11", endsOn: "2027-01-15", reason: "Cambio de turno",
    })).rejects.toMatchObject({ code: "forbidden" })
    await expect(service.changeAbsenceDates(hrActor("paula"), {
      absenceId: old.id, expectedVersion: old.version, startsOn: old.startsOn, endsOn: old.endsOn, reason: "Cambio de turno",
    })).rejects.toThrow("Elige otras fechas")
    // Antes de guardar se ve cómo queda: los días de las fechas viejas ya vuelven al saldo.
    const dates = { absenceId: old.id, startsOn: "2027-01-06", endsOn: "2027-01-12" }
    const preview = await service.previewAbsenceDates(hrActor("paula"), dates)
    expect(preview).toMatchObject({ businessDays: 5, returnsOn: "2027-01-13", errors: [] })
    expect(preview.balanceBefore! - preview.balanceAfter!).toBe(5)
    expect((await service.previewAbsenceDates(hrActor("paula"), { ...dates, endsOn: "2027-01-05" })).errors[0]).toContain("anterior al primero")
    await expect(service.previewAbsenceDates(hrActor("luis"), dates)).rejects.toMatchObject({ code: "forbidden" })
    expect((await service.getAbsence(hrActor("paula"), old.id)).status).toBe("aprobada")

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
  })

  it("dice si la cuenta puede usar lo suyo, también a quien ya no trabaja", async () => {
    const states = async (...keys: Parameters<typeof hrActor>[0][]) => Promise.all(keys.map((key) => service.getMyHrState(hrActor(key))))
    expect(await states("ana", "tomas", "bruno")).toEqual(["abierto", "faena_no_abierta", "sin_ficha"])
    const gone: HrActor = { ...hrActor("ana"), retired: true }
    expect(await service.getMyHrState(gone)).toBe("ya_no_trabaja")
    expect(await service.getMyHrHome(gone)).toMatchObject({ state: "ya_no_trabaja", balance: null, next: null, pendingMine: 0 })
    // Vinculada a un trabajador al que Recursos Humanos todavía no le tiene ficha.
    expect(await service.getMyHrState({ ...hrActor("ana"), workerId: "w-sin-ficha" })).toBe("sin_ficha")
  })
})

describe("certificados que se piden", () => {
  const wedding = { type: "permiso_con_goce" as const, legalKind: "matrimonio" as const, startsOn: "2027-02-01", endsOn: "2027-02-05" }

  it("la persona lo cambia mientras nadie resuelve; después, sólo Recursos Humanos", async () => {
    const pending = await service.requestAbsence(hrActor("ana"), wedding)
    expect(pending).toMatchObject({ needsCertificate: true, can: { attachCertificate: true } })
    await certificate(pending.id)
    expect(await service.getAbsence(hrActor("ana"), pending.id)).toMatchObject({ needsCertificate: false, can: { attachCertificate: true } })
    await approve(hrActor("paula"), pending)
    expect((await service.getAbsence(hrActor("ana"), pending.id)).can.attachCertificate).toBe(false)
    expect((await service.getAbsence(hrActor("paula"), pending.id)).can.attachCertificate).toBe(true)
    expect((await service.getAbsence(withoutHealth, pending.id)).can.attachCertificate).toBe(false)
  })

  it("no se pide el de un permiso que vino de Talana: allá se presentó", async () => {
    await insertAbsence({ id: "hrabs-tal", ...wedding, source: "talana", externalId: "aus:1" })
    for (const key of ["ana", "paula"] as const) {
      expect(await service.getAbsence(hrActor(key), "hrabs-tal")).toMatchObject({ needsCertificate: false, can: { attachCertificate: false } })
    }
    await expect(service.askForCertificate(hrActor("paula"), "hrabs-tal")).rejects.toThrow("no tiene un certificado pendiente")
  })
})

describe("listas y cifras", () => {
  it("las cifras cuentan lo mismo que las listas a las que llevan, con la misma faena y la misma búsqueda", async () => {
    const pedro = { workerId: hrWorkerId("pedro") }
    await insertAbsence({ id: "hoy-1", startsOn: TODAY, endsOn: TODAY, businessDays: 1, calendarDays: 1 })
    await insertAbsence({ id: "hoy-2", ...pedro, startsOn: TODAY, endsOn: TODAY, unit: "medio_dia", halfDayPart: "tarde", businessDays: 0.5, calendarDays: 1 })
    await insertAbsence({ id: "semana", ...pedro, startsOn: "2026-12-21", endsOn: "2026-12-24", businessDays: 4, calendarDays: 4 })
    await insertAbsence({ id: "despues", startsOn: "2026-12-22", endsOn: "2026-12-23", businessDays: 2, calendarDays: 2 })
    await insertAbsence({ id: "pedida", status: "solicitada", approverLevel: "jefatura", approverUserId: hrUserId("luis"), requestedAt: "2026-12-10T12:00:00Z" })
    for (const shared of [{}, { worksiteId: HR_OPEN_WORKSITE }, { q: "pedro" }, { worksiteId: "ws-hr-b" }]) {
      const total = async (extra: object) => (await service.listAbsences(hrActor("marta"), { ...filters, ...shared, ...extra })).total
      expect(await service.countAbsences(hrActor("marta"), shared)).toEqual({
        porResolver: await total({ view: "por_resolver" }),
        hoy: await total({ status: "aprobada", from: TODAY, to: TODAY }),
        proximos7: await total({ status: "aprobada", from: "2026-12-15", to: "2026-12-21" }),
      })
    }
    expect(await service.countAbsences(hrActor("marta"))).toEqual({ porResolver: 1, hoy: 2, proximos7: 1 })
  })

  it("una página que no existe muestra la última, y no revienta con un número enorme", async () => {
    for (const day of ["04", "05", "06"]) await insertAbsence({ id: `p-${day}`, startsOn: `2027-01-${day}`, endsOn: `2027-01-${day}`, businessDays: 1, calendarDays: 1 })
    for (const page of [2, 3, 1e20]) {
      const { rows, total } = await service.listAbsences(hrActor("paula"), { ...filters, page, pageSize: 2 })
      expect([rows.map((row) => row.id), total]).toEqual([["p-04"], 3])
    }
  })

  it("de quien ya no trabaja queda lo que pasó, no lo que venía", async () => {
    await insertAbsence({ id: "paso", startsOn: "2026-12-07", endsOn: "2026-12-11" })
    await insertAbsence({ id: "venia", startsOn: "2026-12-11", endsOn: "2026-12-16" })
    await setActive("ana", false)
    expect((await service.listAbsences(hrActor("paula"), filters)).rows.map((row) => row.id)).toEqual(["paso"])
    expect((await service.countAbsences(hrActor("paula"))).hoy).toBe(0)
    const { rows } = await service.getAbsenceCalendar(hrActor("paula"), { from: "2026-12-01", to: "2026-12-31" })
    expect(rows.flatMap((row) => row.absences.map((absence) => absence.id))).toEqual(["paso"])
  })

  it("al resolver se ve quién más falta en esas fechas, sin decir por qué", async () => {
    const other = (id: string, key: "luis" | "pedro" | "tomas" | "marta", values: object = {}) =>
      insertAbsence({ id, workerId: hrWorkerId(key), startsOn: "2027-01-08", endsOn: "2027-01-12", ...values })
    await other("o-pedro", "pedro", { type: "licencia_medica" })
    await other("o-tomas", "tomas", { status: "solicitada", approverLevel: "jefatura", approverUserId: hrUserId("luis") })
    await other("o-marta", "marta")
    await other("o-antes", "pedro", { startsOn: "2027-01-01", endsOn: "2027-01-01" })
    await other("o-horas", "luis", { type: "permiso_con_goce", legalKind: "otro", unit: "horas", startsOn: "2027-01-05", endsOn: "2027-01-05", startTime: "09:00", endTime: "10:00" })
    const ana = await service.requestAbsence(hrActor("ana"), vacation("2027-01-04", "2027-01-08"))
    const seenBy = async (key: "ana" | "luis" | "marta") => service.listOthersAway(hrActor(key), await service.getAbsence(hrActor(key), ana.id))
    // La jefatura mira su equipo, aunque sea de otra faena; quien administra la faena, la faena.
    expect((await seenBy("luis")).map((row) => [row.absenceId, row.name, row.pending])).toEqual([["o-tomas", "Tomás Gil", true], ["o-pedro", "Pedro Lagos", false]])
    expect((await seenBy("marta")).map((row) => row.absenceId)).toEqual(["o-marta", "o-pedro"])
    expect(JSON.stringify(await seenBy("luis"))).not.toMatch(/licencia/i)
    expect(await seenBy("ana")).toEqual([])
    // La lista de «Mi equipo» lo dice en cada solicitud, igual que al abrirla.
    const { pending } = await service.getMyTeam(hrActor("luis"))
    expect(pending.find((view) => view.id === ana.id)!.othersAway).toEqual(await seenBy("luis"))
  })
})
