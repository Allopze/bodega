/**
 * Ficha de un curso de Capacitación (panel «Cursos»).
 *
 * Lo que se afirma: una sesión es del curso por su columna propia o, en las
 * anteriores a ella, por la ocurrencia que acreditó; el alcance por faena se
 * aplica a las sesiones; las sesiones anuladas no se listan; una asistencia
 * anulada se distingue de una que nunca se marcó y trae su motivo; quien no puede
 * ver Capacitación no recibe nada.
 */
import path from "node:path"
import { PGlite } from "@electric-sql/pglite"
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

const { COURSE_DETAIL_SESSION_LIMIT, getTrainingCourseDetail, yearOfCatalogVersion } = await import("@/lib/services/prevention-training-course-detail")

const USER_ID = "detail-user"
const WS_A = "detail-ws-a"
const WS_B = "detail-ws-b"
const COURSE = "ptci-detail-1"
const OTHER_COURSE = "ptci-detail-2"
const ALL: WorksiteScope = { mode: "all", ids: [] }
const only = (...ids: string[]): WorksiteScope => ({ mode: "some", ids })
const access = (scope: WorksiteScope = ALL, permissions: readonly string[] = ["prevention:training:view"]) => ({ userId: USER_ID, scope, permissions })

afterAll(async () => {
  delete testGlobal.__db
  await pg.close()
})

const NOW = "2026-12-01T12:00:00.000Z"

function session(id: string, over: Partial<typeof schema.preventionCourseSessions.$inferInsert> = {}): typeof schema.preventionCourseSessions.$inferInsert {
  return {
    id,
    worksiteId: WS_A,
    kind: "especifica",
    title: "Primeros auxilios",
    startsOn: "2026-11-10",
    durationMinutes: 120,
    facilitatorName: "Ana Prevención",
    status: "cerrada",
    trainingCatalogItemId: COURSE,
    createdByUserId: USER_ID,
    createdAt: NOW,
    updatedAt: NOW,
    ...over,
  }
}

function attendee(sessionId: string, workerId: string, over: Partial<typeof schema.preventionCourseAttendees.$inferInsert> = {}): typeof schema.preventionCourseAttendees.$inferInsert {
  return { id: `pca-${sessionId}-${workerId}`, sessionId, workerId, attended: true, minutes: 120, evaluationResult: "aprobado", createdAt: NOW, ...over }
}

beforeEach(async () => {
  await inMemoryDb.delete(schema.preventionCourseAttendees)
  await inMemoryDb.delete(schema.preventionCourseSessions)
  await inMemoryDb.delete(schema.preventionTrainingOccurrences)
  await inMemoryDb.delete(schema.preventionTrainingCatalogItems)
  await inMemoryDb.delete(schema.workers)
  await inMemoryDb.delete(schema.worksites)
  await inMemoryDb.delete(schema.users)
  await inMemoryDb.insert(schema.users).values({ id: USER_ID, name: "Prevencionista", email: "detail@example.test", hashedPassword: "x" })
  await inMemoryDb.insert(schema.worksites).values([
    { id: WS_A, name: "Faena A", code: "DET-A", isActive: true },
    { id: WS_B, name: "Faena B", code: "DET-B", isActive: true },
  ])
  await inMemoryDb.insert(schema.workers).values([
    { id: "w-1", firstName: "Beto", lastName: "Perez", worksiteId: WS_A, isActive: true, rut: "1-9" },
    { id: "w-2", firstName: "Ana", lastName: "Alvarez", worksiteId: WS_A, isActive: true, rut: "2-7" },
    { id: "w-3", firstName: "Carla", lastName: "Soto", worksiteId: WS_B, isActive: true, rut: null },
  ])
  const item = (id: string, code: string, title: string, over: Partial<typeof schema.preventionTrainingCatalogItems.$inferInsert> = {}) => ({
    id, code, title, itemType: "course", audience: "Todo el personal", catalogVersion: "programa-capacitacion-2026-v1",
    sourceRow: 1, sortOrder: 1, origin: "user", createdByUserId: USER_ID, ...over,
  })
  await inMemoryDb.insert(schema.preventionTrainingCatalogItems).values([
    item(COURSE, "CUR-001", "Primeros auxilios"),
    item(OTHER_COURSE, "CUR-002", "Manejo defensivo", { sourceRow: 2, sortOrder: 2 }),
  ])
})

describe("yearOfCatalogVersion", () => {
  it("lee el año de la versión del catálogo", () => {
    expect(yearOfCatalogVersion("programa-capacitacion-2026-v1")).toBe(2026)
    expect(yearOfCatalogVersion("programa-capacitacion-2027-v12")).toBe(2027)
    expect(yearOfCatalogVersion("otro")).toBeNull()
  })
})

describe("getTrainingCourseDetail", () => {
  it("devuelve los datos del curso, con su origen, estado y año", async () => {
    const detail = await getTrainingCourseDetail(COURSE, access())
    expect(detail).toMatchObject({
      id: COURSE, code: "CUR-001", title: "Primeros auxilios", itemType: "course", audience: "Todo el personal",
      origin: "user", isActive: true, year: 2026, sessions: [], sessionsTruncated: false,
    })
  })

  it("un curso que no existe no es un error: es nulo", async () => {
    expect(await getTrainingCourseDetail("no-existe", access())).toBeNull()
    expect(await getTrainingCourseDetail("   ", access())).toBeNull()
  })

  it("sin permiso de ver Capacitación no entrega nada", async () => {
    await expect(getTrainingCourseDetail(COURSE, access(ALL, []))).rejects.toThrow(/fuera de alcance/)
  })

  it("lista las sesiones del curso, las más recientes primero, con sus asistentes por apellido", async () => {
    await inMemoryDb.insert(schema.preventionCourseSessions).values([
      session("s-old", { startsOn: "2026-05-02" }),
      session("s-new", { startsOn: "2026-11-10" }),
      session("s-other", { trainingCatalogItemId: OTHER_COURSE }),
    ])
    await inMemoryDb.insert(schema.preventionCourseAttendees).values([attendee("s-new", "w-1"), attendee("s-new", "w-2"), attendee("s-old", "w-1")])

    const detail = await getTrainingCourseDetail(COURSE, access())
    expect(detail!.sessions.map((s) => s.id)).toEqual(["s-new", "s-old"])
    const latest = detail!.sessions[0]!
    expect(latest).toMatchObject({ worksiteName: "Faena A", kind: "especifica", durationMinutes: 120, facilitatorName: "Ana Prevención", status: "cerrada", attendeeCount: 2 })
    expect(latest.attendees.map((a) => a.name)).toEqual(["Ana Alvarez", "Beto Perez"])
    expect(latest.attendees[0]).toMatchObject({ workerId: "w-2", rut: "2-7", attended: true, evaluationResult: "aprobado", annulmentReason: null })
  })

  it("una sesión anterior a la columna del curso cuenta por la ocurrencia del programa anual que acreditó", async () => {
    await inMemoryDb.insert(schema.preventionTrainingOccurrences).values({ id: "occ-1", catalogItemId: COURSE, worksiteId: WS_A, year: 2026, slotKey: "m03-w2" })
    await inMemoryDb.insert(schema.preventionCourseSessions).values([
      session("s-legacy", { trainingCatalogItemId: null, trainingOccurrenceId: "occ-1" }),
      // Con columna propia gana la columna: esta es de otro curso aunque su ocurrencia sea del primero.
      session("s-reassigned", { trainingCatalogItemId: OTHER_COURSE, trainingOccurrenceId: "occ-1" }),
      session("s-orphan", { trainingCatalogItemId: null, trainingOccurrenceId: null }),
    ])
    const detail = await getTrainingCourseDetail(COURSE, access())
    expect(detail!.sessions.map((s) => s.id)).toEqual(["s-legacy"])
  })

  it("las sesiones anuladas no se listan; las en borrador sí, con su estado", async () => {
    await inMemoryDb.insert(schema.preventionCourseSessions).values([
      session("s-ok"),
      session("s-annulled", { status: "anulada" }),
      session("s-draft", { status: "borrador", startsOn: "2026-10-01" }),
    ])
    const detail = await getTrainingCourseDetail(COURSE, access())
    expect(detail!.sessions.map((s) => [s.id, s.status])).toEqual([["s-ok", "cerrada"], ["s-draft", "borrador"]])
  })

  it("el alcance por faena se aplica a las sesiones: no se ven las de faenas ajenas", async () => {
    await inMemoryDb.insert(schema.preventionCourseSessions).values([
      session("s-a"),
      session("s-b", { worksiteId: WS_B, startsOn: "2026-11-11" }),
    ])
    await inMemoryDb.insert(schema.preventionCourseAttendees).values([attendee("s-a", "w-1"), attendee("s-b", "w-3")])

    expect((await getTrainingCourseDetail(COURSE, access(ALL)))!.sessions.map((s) => s.id)).toEqual(["s-b", "s-a"])
    expect((await getTrainingCourseDetail(COURSE, access(only(WS_A))))!.sessions.map((s) => s.id)).toEqual(["s-a"])
    expect((await getTrainingCourseDetail(COURSE, access({ mode: "none", ids: [] })))!.sessions).toEqual([])
    expect((await getTrainingCourseDetail(COURSE, access(only())))!.sessions).toEqual([])
  })

  it("distingue una asistencia anulada (con su motivo) de una que nunca se marcó", async () => {
    await inMemoryDb.insert(schema.preventionCourseSessions).values(session("s-1"))
    await inMemoryDb.insert(schema.preventionCourseAttendees).values([
      attendee("s-1", "w-1", { attended: false, minutes: null, evaluationNote: "Asistencia anulada: Se registró por error." }),
      attendee("s-1", "w-2", { attended: false, minutes: null, evaluationResult: null }),
    ])
    const [row] = (await getTrainingCourseDetail(COURSE, access()))!.sessions
    const byName = Object.fromEntries(row!.attendees.map((a) => [a.name, a]))
    expect(byName["Beto Perez"]).toMatchObject({ attended: false, annulmentReason: "Se registró por error." })
    expect(byName["Ana Alvarez"]).toMatchObject({ attended: false, annulmentReason: null })
    // La cuenta de la sesión incluye a quien ya no asiste: es la nómina, no el aporte.
    expect(row!.attendeeCount).toBe(2)
  })

  it("trae las últimas sesiones y avisa que hay más", async () => {
    const many = Array.from({ length: COURSE_DETAIL_SESSION_LIMIT + 3 }, (_, index) => session(`s-${String(index).padStart(2, "0")}`, {
      startsOn: `2026-${String(1 + Math.floor(index / 28)).padStart(2, "0")}-${String(1 + (index % 28)).padStart(2, "0")}`,
    }))
    await inMemoryDb.insert(schema.preventionCourseSessions).values(many)
    const detail = await getTrainingCourseDetail(COURSE, access())
    expect(detail!.sessions).toHaveLength(COURSE_DETAIL_SESSION_LIMIT)
    expect(detail!.sessionsTruncated).toBe(true)
    // Las más recientes: la mayor fecha primero.
    const dates = detail!.sessions.map((s) => s.startsOn)
    expect([...dates].sort().reverse()).toEqual(dates)
  })
})
