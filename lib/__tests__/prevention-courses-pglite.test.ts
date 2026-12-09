/**
 * Curso del art. 16 y capacitación por persona (línea 1-B).
 *
 * Lo que se afirma: la sesión y su nómina quedan por persona y faena, el estado
 * del curso sale de las reglas puras, «Marcar hecha» acredita la ocurrencia por
 * el camino de siempre sin duplicarla, y nada cruza el alcance por faena.
 */
import path from "node:path"
import { PGlite } from "@electric-sql/pglite"
import { eq } from "drizzle-orm"
import { drizzle } from "drizzle-orm/pglite"
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest"
import { migratePGlite } from "@/lib/testing/pglite-migrate"
import * as schema from "@/db/schema"
import type { DB } from "@/db"
import type { WorksiteScope } from "@/lib/auth/scope"

const pg = new PGlite()
const inMemoryDb = drizzle(pg, { schema }) as unknown as DB
const testGlobal = globalThis as typeof globalThis & { __db?: DB }
testGlobal.__db = inMemoryDb

vi.mock("@/db", () => ({ get db() { return testGlobal.__db } }))
vi.mock("@/lib/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }))

await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))

const {
  completeOccurrenceWithCourse,
  createCourseSession,
  getWorkerTrainingStatus,
  listCourseGaps,
  listWorksiteWorkers,
  courseEvidenceVisibleTo,
  reconcileOccurrenceCourseSessions,
} = await import("@/lib/services/prevention-courses")
const { ensurePreventionTrainingOccurrencesForWorksiteTx } = await import("@/lib/services/prevention-training-occurrences")

const USER_ID = "course-user"
const WS_A = "course-ws-a"
const WS_B = "course-ws-b"
const PERMS = ["prevention:training:view", "prevention:training:record", "prevention:training:export"]
const ALL: WorksiteScope = { mode: "all", ids: [] }
const only = (...ids: string[]): WorksiteScope => ({ mode: "some", ids })
const access = (scope: WorksiteScope = ALL, permissions: readonly string[] = PERMS) => ({ userId: USER_ID, scope, permissions })

const TODAY = "2026-12-09"
vi.useFakeTimers({ toFake: ["Date"] })
vi.setSystemTime(new Date("2026-12-09T15:00:00Z"))

afterAll(async () => {
  vi.useRealTimers()
  delete testGlobal.__db
  await pg.close()
})

const base = {
  startsOn: "2026-12-01",
  durationMinutes: 480,
  modality: "presencial",
  executorType: "empresa",
  facilitatorName: "Ana Prevención",
  facilitatorRut: "11.111.111-1",
  facilitatorTitle: "Ingeniera en prevención de riesgos",
}

beforeEach(async () => {
  await inMemoryDb.delete(schema.preventionCourseAttendees)
  await inMemoryDb.delete(schema.preventionCourseSessions)
  await inMemoryDb.delete(schema.preventionEvidenceUploads)
  await inMemoryDb.delete(schema.preventionTrainingOccurrenceEvidence)
  await inMemoryDb.delete(schema.preventionTrainingOccurrences)
  await inMemoryDb.delete(schema.preventionTrainingCatalogItems)
  await inMemoryDb.delete(schema.auditLog)
  await inMemoryDb.delete(schema.pdtpFulfillmentEvents)
  await inMemoryDb.delete(schema.workers)
  await inMemoryDb.delete(schema.worksites)
  await inMemoryDb.delete(schema.users)
  await inMemoryDb.insert(schema.users).values({ id: USER_ID, name: "Prevencionista", email: "course@example.test", hashedPassword: "x" })
  await inMemoryDb.insert(schema.worksites).values([
    { id: WS_A, name: "Faena A", code: "CRS-A", isActive: true },
    { id: WS_B, name: "Faena B", code: "CRS-B", isActive: true },
  ])
  await inMemoryDb.insert(schema.workers).values([
    { id: "w-a1", firstName: "Ana", lastName: "Uno", worksiteId: WS_A, isActive: true, rut: "1-9" },
    { id: "w-a2", firstName: "Beto", lastName: "Dos", worksiteId: WS_A, isActive: true, rut: "2-7" },
    { id: "w-a3", firstName: "Cata", lastName: "Tres", worksiteId: WS_A, isActive: true, rut: "3-5" },
    { id: "w-a-baja", firstName: "Dani", lastName: "Baja", worksiteId: WS_A, isActive: false, rut: "4-3" },
    { id: "w-b1", firstName: "Eva", lastName: "Otra", worksiteId: WS_B, isActive: true, rut: "5-1" },
  ])
})

describe("sesiones del curso del art. 16", () => {
  it("guarda la sesión con su nómina y calcula el estado por persona", async () => {
    await createCourseSession({
      ...base,
      worksiteId: WS_A,
      kind: "curso_art16",
      title: "Curso de prevención, módulos 1 a 7",
      attendees: [{ workerId: "w-a1", evaluationResult: "aprobado" }, { workerId: "w-a2", attended: false }],
    }, access())

    const [session] = await inMemoryDb.select().from(schema.preventionCourseSessions)
    expect(session).toMatchObject({ kind: "curso_art16", status: "cerrada", facilitatorRut: "11111111-1", worksiteId: WS_A })
    const attendees = await inMemoryDb.select().from(schema.preventionCourseAttendees)
    expect(attendees).toHaveLength(2)

    const ana = await getWorkerTrainingStatus("w-a1", access(), { today: TODAY })
    expect(ana?.art16).toMatchObject({ status: "vigente", totalMinutes: 480, expiresOn: "2028-12-01" })
    const beto = await getWorkerTrainingStatus("w-a2", access(), { today: TODAY })
    expect(beto?.art16.status).toBe("sin_curso")
    const cata = await getWorkerTrainingStatus("w-a3", access(), { today: TODAY })
    expect(cata?.art16.status).toBe("sin_curso")
  })

  it("suma módulos de 4 h dentro de 3 meses y deja «En curso» al que lleva uno", async () => {
    const addModule = (startsOn: string, workerIds: string[]) => createCourseSession({
      ...base, startsOn, durationMinutes: 240, worksiteId: WS_A, kind: "curso_art16", title: "Módulo",
      attendees: workerIds.map((workerId) => ({ workerId })),
    }, access())
    await addModule("2026-11-05", ["w-a1", "w-a2"])
    await addModule("2026-11-20", ["w-a1"])

    expect((await getWorkerTrainingStatus("w-a1", access(), { today: TODAY }))?.art16).toMatchObject({ status: "vigente", totalMinutes: 480 })
    expect((await getWorkerTrainingStatus("w-a2", access(), { today: TODAY }))?.art16).toMatchObject({ status: "en_curso", missingMinutes: 240 })
    expect((await getWorkerTrainingStatus("w-a2", access(), { today: "2027-02-10" }))?.art16.status).toBe("no_completado_a_tiempo")
  })

  it("rechaza fechas futuras, RUN inválido, personas ajenas a la faena y curso previo sin certificado", async () => {
    const make = (patch: Record<string, unknown>) => createCourseSession({
      ...base, worksiteId: WS_A, kind: "curso_art16", title: "Curso", attendees: [{ workerId: "w-a1" }], ...patch,
    }, access())
    await expect(make({ startsOn: "2026-12-10" })).rejects.toThrow(/futura/)
    await expect(make({ facilitatorRut: "11.111.111-2" })).rejects.toThrow(/RUN/)
    await expect(make({ attendees: [{ workerId: "w-b1" }] })).rejects.toThrow(/dotación activa/)
    await expect(make({ attendees: [{ workerId: "w-a-baja" }] })).rejects.toThrow(/dotación activa/)
    await expect(make({ attendees: [{ workerId: "w-a1" }, { workerId: "w-a1" }] })).rejects.toThrow(/más de una vez/)
    await expect(make({ isPriorRecord: true })).rejects.toThrow(/certificado/)
    await expect(make({ durationMinutes: 0 })).rejects.toThrow()
    expect(await inMemoryDb.select().from(schema.preventionCourseSessions)).toHaveLength(0)
  })

  it("un curso previo con certificado subido vale según su fecha, y el archivo se sirve sólo dentro del alcance", async () => {
    const certificate = "storage/course-evidence/prev-cert.pdf"
    await inMemoryDb.insert(schema.preventionEvidenceUploads).values({
      path: certificate, domain: "course", uploadedByUserId: USER_ID, sha256: "b".repeat(64), sizeBytes: 10, mimeType: "application/pdf", createdAt: new Date().toISOString(),
    })
    await createCourseSession({
      ...base, startsOn: "2025-03-10", durationMinutes: 480, worksiteId: WS_A, kind: "curso_art16", title: "Curso previo del organismo administrador",
      isPriorRecord: true, executorType: "organismo_administrador", certificatePath: certificate, attendees: [{ workerId: "w-a1" }],
    }, access())
    expect((await getWorkerTrainingStatus("w-a1", access(), { today: TODAY }))?.art16).toMatchObject({ status: "vigente", isPriorRecord: true, expiresOn: "2027-03-10" })
    expect(await courseEvidenceVisibleTo(certificate, access())).toBe(true)
    expect(await courseEvidenceVisibleTo(certificate, access(only(WS_B)))).toBe(false)
    expect(await courseEvidenceVisibleTo(certificate, access(ALL, ["prevention:training:record"]))).toBe(false)
  })
})

describe("curso previo del organismo administrador (revisión T1 #6)", () => {
  const certificate = "storage/course-evidence/prev-cert-2.pdf"
  const make = (patch: Record<string, unknown>) => createCourseSession({
    ...base, worksiteId: WS_A, kind: "curso_art16", title: "Curso previo", isPriorRecord: true, executorType: "organismo_administrador",
    certificatePath: certificate, attendees: [{ workerId: "w-a1" }], ...patch,
  }, access())
  beforeEach(async () => {
    await inMemoryDb.insert(schema.preventionEvidenceUploads).values({
      path: certificate, domain: "course", uploadedByUserId: USER_ID, sha256: "d".repeat(64), sizeBytes: 10, mimeType: "application/pdf", createdAt: new Date().toISOString(),
    })
  })

  it("exige 8 horas y una fecha desde el 01-02-2025", async () => {
    await expect(make({ startsOn: "2025-03-10", durationMinutes: 120 })).rejects.toThrow(/8 horas/)
    await expect(make({ startsOn: "2025-01-31", durationMinutes: 480 })).rejects.toThrow(/01-02-2025/)
    expect(await inMemoryDb.select().from(schema.preventionCourseSessions)).toHaveLength(0)
    await make({ startsOn: "2025-02-01", durationMinutes: 480 })
    expect(await inMemoryDb.select().from(schema.preventionCourseSessions)).toHaveLength(1)
  })
})

describe("alcance y permisos", () => {
  it("no registra ni lee fuera de la faena del alcance ni sin permiso", async () => {
    const input = { ...base, worksiteId: WS_A, kind: "curso_art16", title: "Curso", attendees: [{ workerId: "w-a1" }] }
    await expect(createCourseSession(input, access(only(WS_B)))).rejects.toThrow(/fuera de alcance/)
    await expect(createCourseSession(input, access(ALL, ["prevention:training:view"]))).rejects.toThrow(/fuera de alcance/)
    await createCourseSession(input, access())
    expect(await getWorkerTrainingStatus("w-a1", access(only(WS_B)))).toBeNull()
    await expect(getWorkerTrainingStatus("w-a1", access(ALL, []))).rejects.toThrow()
    await expect(listWorksiteWorkers(WS_A, access(only(WS_B)))).rejects.toThrow()
    expect((await listWorksiteWorkers(WS_A, access())).map((row) => row.id)).toEqual(["w-a2", "w-a3", "w-a1"])
  })
})

describe("tabla de personas sin curso o con curso vencido", () => {
  it("lista la dotación activa del alcance con el estado, pagina y cuenta por estado", async () => {
    await createCourseSession({
      ...base, startsOn: "2026-12-01", worksiteId: WS_A, kind: "curso_art16", title: "Curso", attendees: [{ workerId: "w-a1" }],
    }, access())
    await createCourseSession({
      ...base, startsOn: "2024-06-01", worksiteId: WS_A, kind: "curso_art16", title: "Curso viejo", attendees: [{ workerId: "w-a2" }],
    }, access())

    const page = await listCourseGaps(access(), { today: TODAY })
    expect(page.rows.map((row) => [row.workerId, row.status]).sort()).toEqual([
      ["w-a2", "vencido"], ["w-a3", "sin_curso"], ["w-b1", "sin_curso"],
    ])
    expect(page.counts).toMatchObject({ vigente: 1, vencido: 1, sin_curso: 2 })
    expect(page.rows.some((row) => row.workerId === "w-a-baja")).toBe(false)

    const scoped = await listCourseGaps(access(only(WS_A)), { today: TODAY, limit: 1, offset: 1 })
    expect(scoped.total).toBe(2)
    expect(scoped.rows).toHaveLength(1)
    expect((await listCourseGaps(access(only(WS_B)), { today: TODAY, worksiteId: WS_A })).rows).toEqual([])
    const withExpiring = await listCourseGaps(access(), { today: TODAY, statuses: ["vigente"] })
    expect(withExpiring.rows.map((row) => row.workerId)).toEqual(["w-a1"])
  })
})

describe("«Marcar hecha» de una capacitación del PDTP", () => {
  async function seedOccurrence(code = "CAP-02") {
    await ensurePreventionTrainingOccurrencesForWorksiteTx(inMemoryDb, WS_A, 2026)
    const rows = await inMemoryDb.select({
      occ: schema.preventionTrainingOccurrences,
      code: schema.preventionTrainingCatalogItems.code,
    }).from(schema.preventionTrainingOccurrences)
      .innerJoin(schema.preventionTrainingCatalogItems, eq(schema.preventionTrainingOccurrences.catalogItemId, schema.preventionTrainingCatalogItems.id))
    const target = rows.find((row) => row.code === code)!.occ
    await inMemoryDb.insert(schema.preventionTrainingOccurrenceEvidence).values({
      id: `ev-${target.id}`, occurrenceId: target.id, fileName: "acta.pdf", storagePath: `storage/prevention-training-evidence/${target.id}.pdf`,
      mimeType: "application/pdf", fileSizeBytes: 10, sha256: "c".repeat(64), state: "active", uploadedByUserId: USER_ID,
    })
    return target
  }

  it("crea la sesión, acredita la ocurrencia una sola vez y deja la nómina por persona", async () => {
    const target = await seedOccurrence()
    const result = await completeOccurrenceWithCourse({
      ...base, startsOn: "2026-12-02", durationMinutes: 60, occurrenceId: target.id, expectedVersion: target.version,
      attendees: [{ workerId: "w-a1", evaluationResult: "aprobado" }, { workerId: "w-a2", evaluationResult: "aprobado" }],
    }, access())
    expect(result.status).toBe("completed")

    const [occ] = await inMemoryDb.select().from(schema.preventionTrainingOccurrences).where(eq(schema.preventionTrainingOccurrences.id, target.id))
    expect(occ).toMatchObject({ status: "completed", version: target.version + 1 })
    const sessions = await inMemoryDb.select().from(schema.preventionCourseSessions)
    expect(sessions).toHaveLength(1)
    expect(sessions[0]).toMatchObject({ trainingOccurrenceId: target.id, kind: "especifica", status: "cerrada", worksiteId: WS_A, durationMinutes: 60 })
    const events = await inMemoryDb.select().from(schema.pdtpFulfillmentEvents)
      .where(eq(schema.pdtpFulfillmentEvents.sourceId, target.id))
    expect(events.filter((event) => event.eventType === "completed")).toHaveLength(1)

    // Repetirlo no duplica la acreditación ni la sesión.
    await expect(completeOccurrenceWithCourse({
      ...base, startsOn: "2026-12-02", occurrenceId: target.id, expectedVersion: target.version, attendees: [{ workerId: "w-a1" }],
    }, access())).rejects.toThrow()
    expect(await inMemoryDb.select().from(schema.preventionCourseSessions)).toHaveLength(1)
  })

  it("la de EPP (CAP-03) queda como capacitación de EPP en la ficha de cada asistente", async () => {
    const target = await seedOccurrence("CAP-03")
    await completeOccurrenceWithCourse({
      ...base, startsOn: "2026-11-15", durationMinutes: 90, occurrenceId: target.id, expectedVersion: target.version,
      attendees: [{ workerId: "w-a3" }],
    }, access())
    const status = await getWorkerTrainingStatus("w-a3", access(), { today: TODAY })
    expect(status?.epp).toMatchObject({ status: "vigente", lastOn: "2026-11-15" })
    expect(status?.recent).toHaveLength(1)
  })

  it("si la acreditación falla (sin evidencia) la sesión se anula y no cuenta", async () => {
    await ensurePreventionTrainingOccurrencesForWorksiteTx(inMemoryDb, WS_A, 2026)
    const [target] = await inMemoryDb.select().from(schema.preventionTrainingOccurrences).limit(1)
    await expect(completeOccurrenceWithCourse({
      ...base, occurrenceId: target!.id, expectedVersion: target!.version, attendees: [{ workerId: "w-a1" }],
    }, access())).rejects.toThrow(/evidencia/i)
    const [session] = await inMemoryDb.select().from(schema.preventionCourseSessions)
    expect(session?.status).toBe("anulada")
    expect((await getWorkerTrainingStatus("w-a1", access(), { today: TODAY }))?.recent).toEqual([])
  })

  it("la sesión nace en borrador y no cuenta hasta que la ocurrencia se acredita; una caída entre pasos se regulariza", async () => {
    const target = await seedOccurrence("CAP-03")
    // Simula la caída: sesión en borrador (como la deja el primer paso) y ocurrencia ya acreditada.
    await inMemoryDb.insert(schema.preventionCourseSessions).values({
      id: "pcs-huerfana", worksiteId: WS_A, kind: "epp_art13", title: "EPP", startsOn: "2026-11-15", durationMinutes: 90, facilitatorName: "Ana Prevención",
      trainingOccurrenceId: target.id, status: "borrador", createdByUserId: USER_ID, createdAt: "2026-12-09T10:00:00.000Z", updatedAt: "2026-12-09T10:00:00.000Z",
    })
    await inMemoryDb.insert(schema.preventionCourseAttendees).values({ id: "pca-huerfana", sessionId: "pcs-huerfana", workerId: "w-a3", attended: true, minutes: 90, createdAt: "2026-12-09T10:00:00.000Z" })
    expect((await getWorkerTrainingStatus("w-a3", access(), { today: TODAY }))?.epp.status).toBe("sin_capacitacion")

    // Ocurrencia sin acreditar: se anula; acreditada: se cierra.
    expect(await reconcileOccurrenceCourseSessions({ olderThanMinutes: 30 })).toEqual({ closed: 0, annulled: 1 })
    await inMemoryDb.update(schema.preventionCourseSessions).set({ status: "borrador" }).where(eq(schema.preventionCourseSessions.id, "pcs-huerfana"))
    await inMemoryDb.update(schema.preventionTrainingOccurrences).set({ status: "completed", completedAt: "2026-12-09T10:30:00.000Z", completedByUserId: USER_ID }).where(eq(schema.preventionTrainingOccurrences.id, target.id))
    expect(await reconcileOccurrenceCourseSessions({ olderThanMinutes: 30 })).toEqual({ closed: 1, annulled: 0 })
    expect((await getWorkerTrainingStatus("w-a3", access(), { today: TODAY }))?.epp.status).toBe("vigente")
  })

  it("no permite marcar una ocurrencia de otra faena", async () => {
    const target = await seedOccurrence()
    await expect(completeOccurrenceWithCourse({
      ...base, occurrenceId: target.id, expectedVersion: target.version, attendees: [{ workerId: "w-a1" }],
    }, access(only(WS_B)))).rejects.toThrow(/fuera de alcance/)
  })
})
