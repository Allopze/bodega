import { beforeEach, describe, expect, it, vi } from "vitest"

const guardPermission = vi.hoisted(() => vi.fn())
const resolveWorksiteScope = vi.hoisted(() => vi.fn())
const revalidatePath = vi.hoisted(() => vi.fn())
const resolveTrainingOccurrenceYear = vi.hoisted(() => vi.fn())
const createTrainingCourse = vi.hoisted(() => vi.fn())
const setTrainingCourseActive = vi.hoisted(() => vi.fn())
const listTrainingCourses = vi.hoisted(() => vi.fn())
const annulCourseAttendee = vi.hoisted(() => vi.fn())
const annulCourseSessionRecord = vi.hoisted(() => vi.fn())

vi.mock("@/lib/auth/can", () => ({ guardPermission }))
vi.mock("@/lib/auth/scope", () => ({ resolveWorksiteScope }))
vi.mock("next/cache", () => ({ revalidatePath }))
vi.mock("@/lib/logger", () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }))
vi.mock("@/lib/audit", () => ({ recordAudit: vi.fn() }))
vi.mock("@/lib/services/prevention-training-occurrences", () => ({
  recordTrainingOccurrenceStatus: vi.fn(),
  resolveTrainingOccurrenceYear,
}))
vi.mock("@/lib/services/prevention-courses", () => ({
  annulCourseAttendee,
  annulCourseSessionRecord,
  completeOccurrenceWithCourse: vi.fn(),
  createCourseSession: vi.fn(),
  listCourseGaps: vi.fn(),
  listWorksiteWorkers: vi.fn(),
}))
vi.mock("@/lib/services/prevention-training-catalog", () => ({ createTrainingCourse, setTrainingCourseActive, listTrainingCourses }))

import {
  annulCourseAttendeeAction,
  annulCourseSessionAction,
  createTrainingCourseAction,
  listTrainingCoursesAction,
  setTrainingCourseActiveAction,
} from "./actions"

const session = { user: { id: "u1", permissions: ["prevention:training:record", "prevention:training:view"] } }
const scope = { mode: "all", ids: [] }

beforeEach(() => {
  vi.clearAllMocks()
  guardPermission.mockResolvedValue({ session, error: null })
  resolveWorksiteScope.mockReturnValue(scope)
  resolveTrainingOccurrenceYear.mockResolvedValue(2026)
})

describe("cursos de Capacitación: acciones", () => {
  it("crear usa el año operativo si no se indica, devuelve id y código y revalida Capacitación y los programas PDTP", async () => {
    createTrainingCourse.mockResolvedValue({ id: "ptci-1", code: "CUR-001", catalogVersion: "programa-capacitacion-2026-v1" })
    const result = await createTrainingCourseAction({ title: "Manejo defensivo", audience: "Conductores", active: true })
    expect(result).toEqual({ ok: true, message: "Curso CUR-001 creado.", data: { id: "ptci-1", code: "CUR-001" } })
    expect(createTrainingCourse).toHaveBeenCalledWith(
      { title: "Manejo defensivo", audience: "Conductores", active: true, year: 2026 },
      { userId: "u1", scope, permissions: session.user.permissions },
    )
    expect(revalidatePath).toHaveBeenCalledWith("/prevencion/capacitacion")
    expect(revalidatePath).toHaveBeenCalledWith("/prevencion/pdtp/[programId]", "layout")
  })

  it("crear con año explícito no lo pisa, y un rechazo del servicio llega como mensaje", async () => {
    createTrainingCourse.mockRejectedValue(new Error("Ya existe un curso con ese nombre en el catálogo de 2027."))
    const result = await createTrainingCourseAction({ title: "Manejo defensivo", audience: "Conductores", year: 2027, active: true })
    expect(result).toMatchObject({ ok: false })
    expect(createTrainingCourse).toHaveBeenCalledWith(expect.objectContaining({ year: 2027 }), expect.anything())
    expect(resolveTrainingOccurrenceYear).not.toHaveBeenCalled()
    expect(result.message).toContain("Ya existe un curso")
  })

  it("sin el permiso de registrar, ninguna acción llega al servicio", async () => {
    guardPermission.mockResolvedValue({ session: null, error: { ok: false, message: "No tienes permisos para realizar esta acción" } })
    expect(await createTrainingCourseAction({ title: "x", audience: "y", active: true })).toMatchObject({ ok: false })
    expect(await setTrainingCourseActiveAction({ id: "a", active: true })).toMatchObject({ ok: false })
    expect(await annulCourseAttendeeAction({ sessionId: "s", workerId: "w", reason: "motivo suficiente" })).toMatchObject({ ok: false })
    expect(await annulCourseSessionAction({ sessionId: "s", reason: "motivo suficiente" })).toMatchObject({ ok: false })
    expect(await listTrainingCoursesAction({ year: 2026 })).toEqual({ ok: false, message: "No tienes permisos para realizar esta acción" })
    expect(createTrainingCourse).not.toHaveBeenCalled()
    expect(setTrainingCourseActive).not.toHaveBeenCalled()
    expect(annulCourseAttendee).not.toHaveBeenCalled()
    expect(annulCourseSessionRecord).not.toHaveBeenCalled()
    expect(listTrainingCourses).not.toHaveBeenCalled()
  })

  it("activar y desactivar avisan lo que pasó, también cuando ya estaba así", async () => {
    setTrainingCourseActive.mockResolvedValueOnce({ changed: true }).mockResolvedValueOnce({ changed: false })
    expect(await setTrainingCourseActiveAction({ id: "a", active: false })).toEqual({ ok: true, message: "Curso desactivado." })
    expect(await setTrainingCourseActiveAction({ id: "a", active: false })).toEqual({ ok: true, unchanged: true, message: "El curso ya estaba inactivo." })
    expect(revalidatePath).toHaveBeenCalledWith("/prevencion/pdtp/[programId]", "layout")
  })

  it("listar pagina con el permiso de ver y devuelve items y hasMore", async () => {
    listTrainingCourses.mockResolvedValue({ items: [{ id: "a", code: "CUR-001" }], page: 2, hasMore: true })
    const result = await listTrainingCoursesAction({ year: 2026, query: "mane", page: 2 })
    expect(result).toEqual({ ok: true, data: { items: [{ id: "a", code: "CUR-001" }], page: 2, hasMore: true } })
    expect(guardPermission).toHaveBeenCalledWith("prevention:training:view")
    expect(listTrainingCourses).toHaveBeenCalledWith({ year: 2026, query: "mane", page: 2 }, expect.objectContaining({ userId: "u1" }))
    listTrainingCourses.mockRejectedValue(new Error("Curso no encontrado o fuera de alcance."))
    expect(await listTrainingCoursesAction({ year: 2026 })).toEqual({ ok: false, message: "Curso no encontrado o fuera de alcance." })
  })

  it("anular una asistencia o una sesión revalida el PDTP y avisa si ya no contaba", async () => {
    annulCourseAttendee.mockResolvedValueOnce({ changed: true }).mockResolvedValueOnce({ changed: false })
    annulCourseSessionRecord.mockResolvedValue({ changed: true })
    const input = { sessionId: "s", workerId: "w", reason: "La persona no estuvo en la sala" }
    expect(await annulCourseAttendeeAction(input)).toMatchObject({ ok: true, message: expect.stringContaining("Asistencia anulada") })
    expect(await annulCourseAttendeeAction(input)).toMatchObject({ ok: true, unchanged: true })
    expect(await annulCourseSessionAction({ sessionId: "s", reason: "La sesión se registró por error" })).toMatchObject({ ok: true })
    expect(revalidatePath).toHaveBeenCalledWith("/prevencion/pdtp/[programId]", "layout")
    expect(revalidatePath).toHaveBeenCalledWith("/prevencion/capacitacion")
    annulCourseAttendee.mockRejectedValue(new Error("Sólo se anula la asistencia de una sesión cerrada."))
    expect(await annulCourseAttendeeAction(input)).toMatchObject({ ok: false, message: "Sólo se anula la asistencia de una sesión cerrada." })
  })
})
