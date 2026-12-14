/**
 * IR-10 (F53): el acta de una sesión extraordinaria por un accidente alimenta la reunión post accidente del expediente RE-20
 * («Registrar también como reunión post accidente»). Escritura quirúrgica: sólo el bloque de la reunión y su tarea; nunca
 * bloquea el acta, que ya está cerrada cuando se registra.
 */
import path from "node:path"
import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import { eq } from "drizzle-orm"
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest"
import { migratePGlite } from "@/lib/testing/pglite-migrate"
import * as schema from "@/db/schema"
import { readModuleHistory } from "@/lib/testing/audit-history"

const pg = new PGlite()
const inMemoryDb = drizzle(pg, { schema })
const testGlobal = globalThis as typeof globalThis & { __db?: typeof inMemoryDb }
// @ts-expect-error PGlite is compatible at runtime.
testGlobal.__db = inMemoryDb

vi.mock("@/db", () => ({ get db() { return testGlobal.__db } }))
vi.mock("@/lib/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }))

const mocks = vi.hoisted(() => ({ createNotifications: vi.fn(async (..._args: unknown[]) => {}) }))
vi.mock("@/lib/services/notifications", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/services/notifications")>()),
  createNotifications: mocks.createNotifications,
}))

await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))
const cphs = await import("@/lib/services/prevention-cphs")
afterAll(async () => { delete testGlobal.__db; await pg.close() })

const MANAGER = { userId: "u-pam", scope: { mode: "all" as const, ids: [] as [] }, permissions: ["prevention:cphs:view", "prevention:cphs:manage"] }
const OTHER_SITE = { ...MANAGER, scope: { mode: "some" as const, ids: ["ws-pam-2"] } }
const HELD_AT = "2026-08-10T14:00:00.000Z"
const MINUTES = "Se revisó el accidente del 7 de agosto y se acordó reforzar el resguardo de la transmisión."
const NOW = new Date().toISOString()

const POST_ACCIDENT = {
  reintegrationDate: "2026-08-24",
  causesReviewed: "La persona entendió que el resguardo retirado permitió el contacto con la transmisión.",
  newMeasures: "Instalar resguardo fijo con enclavamiento y revisarlo cada turno.",
  reinstruction: "Reinstruida por la jefatura de terreno el 24 de agosto sobre bloqueo de energía.",
}

async function seed(opts: { eventType?: string; status?: string; workspace?: Record<string, unknown> | null } = {}) {
  await pg.exec("TRUNCATE TABLE users, worksites, workers, prevention_evidence_uploads CASCADE")
  mocks.createNotifications.mockClear()
  await inMemoryDb.insert(schema.users).values({ id: "u-pam", name: "Prevencionista", email: "pam@example.test", hashedPassword: "x" })
  await inMemoryDb.insert(schema.preventionEvidenceUploads).values([1, 2, 3].map((n) => ({
    path: `storage/cphs-evidence/acta-firmada-${n}.pdf`, domain: "cphs", uploadedByUserId: "u-pam", worksiteId: null,
    sha256: "a".repeat(64), sizeBytes: 10, mimeType: "application/pdf", createdAt: NOW,
  })))
  await inMemoryDb.insert(schema.worksites).values([
    { id: "ws-pam", name: "Faena PAM", code: "PAM", isActive: true },
    { id: "ws-pam-2", name: "Faena ajena", code: "AJE", isActive: true },
  ])
  await inMemoryDb.insert(schema.workers).values([
    { id: "wk-1", firstName: "Ana", lastName: "Rojas", worksiteId: "ws-pam", isActive: true, createdAt: NOW },
    { id: "wk-2", firstName: "Luis", lastName: "Soto", worksiteId: "ws-pam", isActive: true, createdAt: NOW },
  ])
  await inMemoryDb.insert(schema.preventionCommittees).values({
    id: "cphs-pam", worksiteId: "ws-pam", name: "CPHS PAM", constitutedOn: "2026-01-15", mandateEndsOn: "2028-01-15", createdByUserId: "u-pam",
  })
  await inMemoryDb.insert(schema.preventionCommitteeMembers).values([
    { id: "m-workers", committeeId: "cphs-pam", workerId: "wk-1", representation: "workers", seat: "titular", status: "active" },
    { id: "m-company", committeeId: "cphs-pam", workerId: "wk-2", representation: "company", seat: "titular", status: "active" },
  ])
  await inMemoryDb.insert(schema.preventionIncidents).values({
    id: "inc-pam", code: "EV-2026-0042", clientSubmissionId: "sub-pam", worksiteId: "ws-pam", companyName: "Empresa Test",
    eventType: opts.eventType ?? "work_accident", occurredAt: "2026-08-07T12:00:00.000Z", knownAt: "2026-08-07T12:30:00.000Z",
    location: "Planta", initialNarrative: "Corte en la mano al limpiar la transmisión.", reportedByUserId: "u-pam",
    actualSeverity: "lost_time", potentialSeverity: "high", status: opts.status ?? "under_investigation", createdAt: NOW, updatedAt: NOW,
  })
  if (opts.workspace !== null) {
    await inMemoryDb.insert(schema.preventionIncidentRe20Workspaces).values({
      id: "re20-pam", incidentId: "inc-pam", version: 3,
      data: opts.workspace ?? { tasks: [{ id: "definitive_report", sheet: "INV.DEF.ACC", label: "Informe definitivo", status: "completed", completedAt: NOW }] },
      createdByUserId: "u-pam", updatedByUserId: "u-pam", createdAt: NOW, updatedAt: NOW,
    })
  }
}

/** Una sesión extraordinaria por el incidente, cerrada con la reunión post accidente pedida. */
async function closeWith(post: unknown = POST_ACCIDENT, extra: { triggerRef?: string | null; path?: string } = {}) {
  const meeting = await cphs.scheduleCommitteeMeeting({
    committeeId: "cphs-pam", meetingType: "extraordinary", scheduledFor: HELD_AT, agenda: "Accidente grave del 7 de agosto",
    extraordinaryReason: "accidente_grave", triggerRef: extra.triggerRef === undefined ? "incident:inc-pam" : extra.triggerRef,
  }, MANAGER)
  return cphs.closeCommitteeMeeting({
    meetingId: meeting.id, expectedVersion: meeting.version, heldAt: HELD_AT, minutes: MINUTES,
    minutesPath: extra.path ?? "storage/cphs-evidence/acta-firmada-1.pdf", attendedMemberIds: ["m-workers", "m-company"],
    postAccidentMeeting: post,
  }, MANAGER)
}
const workspace = async () => (await inMemoryDb.select().from(schema.preventionIncidentRe20Workspaces).where(eq(schema.preventionIncidentRe20Workspaces.incidentId, "inc-pam")))[0]!

beforeEach(async () => { await seed() })

describe("el acta alimenta la reunión post accidente (IR-10)", () => {
  it("deja el bloque de la reunión y la tarea completada, con el día de reintegro como vencimiento", async () => {
    const result = await closeWith()
    expect(result.meeting.status).toBe("closed")
    expect(result.postAccident).toEqual({ recorded: true })

    const stored = await workspace()
    expect(stored.version).toBe(4)
    // La escritura es quirúrgica: no cambia quién figura como autor del expediente.
    expect(stored.updatedByUserId).toBe("u-pam")
    const data = stored.data as { postAccidentMeeting: unknown; tasks: Array<Record<string, unknown>> }
    expect(data.postAccidentMeeting).toEqual({ causesReviewed: POST_ACCIDENT.causesReviewed, newMeasures: POST_ACCIDENT.newMeasures, reinstruction: POST_ACCIDENT.reinstruction })
    expect(data.tasks.find((task) => task.id === "definitive_report")).toMatchObject({ status: "completed" })
    expect(data.tasks.find((task) => task.id === "post_accident_meeting")).toMatchObject({
      status: "completed", dueAt: "2026-08-24T12:00:00.000Z", completedByUserId: "u-pam", label: "Reunión post accidente al reintegro",
    })
    const history = await inMemoryDb.select().from(schema.preventionIncidentHistory).where(eq(schema.preventionIncidentHistory.incidentId, "inc-pam"))
    expect(history.map((row) => row.reason)).toContain(`Reunión post accidente registrada desde el acta ${result.meeting.code}`)

    // Como al guardar el expediente, la entrega le avisa a quien sigue: el seguimiento de las medidas.
    await vi.waitFor(() => expect(mocks.createNotifications.mock.calls.some(([, payload]) => (payload as { dedupeKey?: string }).dedupeKey?.startsWith("re20:inc-pam:post_accident_meeting:"))).toBe(true))
  })

  it("sin pedirlo no toca el expediente", async () => {
    const result = await closeWith(null)
    expect(result.postAccident).toBeNull()
    expect((await workspace()).version).toBe(3)
  })

  it("el incidente sale de la sesión, no del cliente: una sesión sin incidente no registra nada", async () => {
    const result = await closeWith(POST_ACCIDENT, { triggerRef: null })
    expect(result.meeting.status).toBe("closed")
    expect(result.postAccident).toMatchObject({ recorded: false, message: expect.stringMatching(/no nace de un incidente/) })
    expect((await workspace()).version).toBe(3)
  })

  const cases: Array<[string, NonNullable<Parameters<typeof seed>[0]>, RegExp]> = [
    ["el caso ya está cerrado", { status: "closed" }, /está cerrado/],
    ["el expediente RE-20 aún no se abrió", { workspace: null }, /aún no se abre/],
    ["no es un accidente del trabajo", { eventType: "dangerous_incident" }, /accidentes del trabajo/],
    ["ya estaba registrada", { workspace: { tasks: [{ id: "post_accident_meeting", sheet: "PASO A PASO", label: "Reunión post accidente al reintegro", status: "completed" }] } }, /ya estaba registrada/],
    // IR-10 (revisión): no se pisa en silencio lo que otra persona dejó en la etapa 7.
    ["la etapa 7 tiene un bloque de la reunión a medias", { workspace: { tasks: [], postAccidentMeeting: { causesReviewed: "Revisión que alguien dejó a medias", newMeasures: "", reinstruction: "" } } }, /La etapa 7 ya tiene datos de la reunión: revísala en el expediente/],
    ["la tarea de la reunión tiene una nota (expedientes anteriores al bloque propio)", { workspace: { tasks: [{ id: "post_accident_meeting", sheet: "PASO A PASO", label: "Reunión post accidente al reintegro", status: "in_progress", note: "Causas: se habló con la persona" }] } }, /La etapa 7 ya tiene datos de la reunión/],
  ]
  it.each(cases)("si %s, el acta igual se cierra y se dice por qué no se registró", async (_label, opts, message) => {
    await seed(opts)
    const result = await closeWith()
    expect(result.meeting.status).toBe("closed")
    expect(result.postAccident).toMatchObject({ recorded: false, message: expect.stringMatching(message) })
    if (opts.workspace !== null) expect((await workspace()).version).toBe(3)
    // Lo que había en el expediente queda exactamente igual.
    if (opts.workspace) expect((await workspace()).data).toEqual(opts.workspace)
  })

  it("un bloque idéntico al del acta se puede registrar de nuevo; uno vacío, también, y lo previo queda en el historial", async () => {
    await seed({ workspace: { tasks: [{ id: "post_accident_meeting", sheet: "PASO A PASO", label: "Reunión post accidente al reintegro", status: "in_progress", note: "", dueAt: "2026-08-20T12:00:00.000Z" }], postAccidentMeeting: { causesReviewed: "", newMeasures: "  ", reinstruction: "" } } })
    expect((await closeWith()).postAccident).toEqual({ recorded: true })
    const [entry] = (await readModuleHistory(inMemoryDb, { module: "prevention_incident", entityType: "re20_workspace", entityId: "inc-pam" })).filter((row) => /Reunión post accidente registrada/.test(row.reason ?? ""))
    expect(entry!.beforeState).toMatchObject({ version: 3, postAccidentMeeting: { causesReviewed: "", newMeasures: "  ", reinstruction: "" }, task: { status: "in_progress", dueAt: "2026-08-20T12:00:00.000Z" } })
    const [history] = (await inMemoryDb.select().from(schema.preventionIncidentHistory).where(eq(schema.preventionIncidentHistory.incidentId, "inc-pam")))
    expect(history!.changeSet).toMatchObject({ previous: { postAccidentMeeting: { newMeasures: "  " }, dueAt: "2026-08-20T12:00:00.000Z", status: "in_progress" } })

    // Con un bloque idéntico al del acta no hay nada que perder.
    const { causesReviewed, newMeasures, reinstruction } = POST_ACCIDENT
    await seed({ workspace: { tasks: [], postAccidentMeeting: { causesReviewed, newMeasures, reinstruction } } })
    expect((await closeWith()).postAccident).toEqual({ recorded: true })
    expect(((await workspace()).data as { postAccidentMeeting: unknown }).postAccidentMeeting).toEqual({ causesReviewed, newMeasures, reinstruction })
  })

  it("quien no tiene alcance sobre la faena del incidente no la escribe (y el acta, que sí pudo cerrar, queda cerrada)", async () => {
    const outcome = await (await import("@/lib/services/prevention-incident-post-accident-meeting")).recordPostAccidentMeetingFromCommittee({
      incidentId: "inc-pam", meeting: { id: "mt-x", code: "CPHS-2026-0001", committeeId: "cphs-pam" }, input: POST_ACCIDENT, access: OTHER_SITE,
    }).catch((error: unknown) => (error as Error).message)
    expect(outcome).toMatch(/fuera de alcance|no encontrado/i)
    expect((await workspace()).version).toBe(3)
  })

  it("el gatillo de la sesión es texto libre: un incidente de otra faena que la del comité no se toca", async () => {
    await inMemoryDb.insert(schema.preventionIncidents).values({
      id: "inc-ajeno", code: "EV-2026-0099", clientSubmissionId: "sub-ajeno", worksiteId: "ws-pam-2", companyName: "Empresa Test",
      eventType: "work_accident", occurredAt: "2026-08-07T12:00:00.000Z", knownAt: "2026-08-07T12:30:00.000Z", location: "Planta",
      initialNarrative: "Corte en la mano al limpiar la transmisión.", reportedByUserId: "u-pam", actualSeverity: "lost_time",
      potentialSeverity: "high", status: "under_investigation", createdAt: NOW, updatedAt: NOW,
    })
    await inMemoryDb.insert(schema.preventionIncidentRe20Workspaces).values({
      id: "re20-ajeno", incidentId: "inc-ajeno", version: 1, data: { tasks: [] }, createdByUserId: "u-pam", updatedByUserId: "u-pam", createdAt: NOW, updatedAt: NOW,
    })
    // Quien tiene alcance sobre las dos faenas igual no puede alimentar el expediente de una faena desde el comité de la otra.
    const result = await closeWith(POST_ACCIDENT, { triggerRef: "incident:inc-ajeno" })
    expect(result.meeting.status).toBe("closed")
    expect(result.postAccident).toMatchObject({ recorded: false, message: expect.stringMatching(/otra faena/) })
    const [other] = await inMemoryDb.select().from(schema.preventionIncidentRe20Workspaces).where(eq(schema.preventionIncidentRe20Workspaces.incidentId, "inc-ajeno"))
    expect(other!.version).toBe(1)
  })

  it("las partes de la reunión tienen tope y la fecha debe existir: se rechaza antes de cerrar nada", async () => {
    const meeting = await cphs.scheduleCommitteeMeeting({
      committeeId: "cphs-pam", meetingType: "extraordinary", scheduledFor: HELD_AT, agenda: "Accidente grave del 7 de agosto",
      extraordinaryReason: "accidente_grave", triggerRef: "incident:inc-pam",
    }, MANAGER)
    const base = { meetingId: meeting.id, expectedVersion: meeting.version, heldAt: HELD_AT, minutes: MINUTES, minutesPath: "storage/cphs-evidence/acta-firmada-2.pdf", attendedMemberIds: ["m-workers", "m-company"] }
    await expect(cphs.closeCommitteeMeeting({ ...base, postAccidentMeeting: { ...POST_ACCIDENT, reintegrationDate: "" } }, MANAGER)).rejects.toThrow(/fecha de reintegro/)
    await expect(cphs.closeCommitteeMeeting({ ...base, postAccidentMeeting: { ...POST_ACCIDENT, newMeasures: "x".repeat(621) } }, MANAGER)).rejects.toThrow()
    await expect(cphs.closeCommitteeMeeting({ ...base, postAccidentMeeting: { ...POST_ACCIDENT, reinstruction: "" } }, MANAGER)).rejects.toThrow(/reinstrucción/)
    const [row] = await inMemoryDb.select().from(schema.preventionCommitteeMeetings).where(eq(schema.preventionCommitteeMeetings.id, meeting.id))
    expect(row!.status).toBe("scheduled")
  })

  it("«Registrar sesión realizada» también la alimenta", async () => {
    const result = await cphs.recordHeldCommitteeMeeting({
      committeeId: "cphs-pam", meetingType: "extraordinary", extraordinaryReason: "accidente_grave", triggerRef: "incident:inc-pam",
      heldAt: HELD_AT, minutes: MINUTES, minutesPath: "storage/cphs-evidence/acta-firmada-3.pdf", attendedMemberIds: ["m-workers", "m-company"],
      postAccidentMeeting: POST_ACCIDENT,
    }, MANAGER)
    expect(result.meeting.status).toBe("closed")
    expect(result.postAccident).toEqual({ recorded: true })
    expect((await workspace()).version).toBe(4)
  })
})
