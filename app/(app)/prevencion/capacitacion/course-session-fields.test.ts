import { describe, expect, it, vi } from "vitest"

vi.mock("./actions", () => ({ listWorksiteWorkersAction: vi.fn() }))

const { courseSessionDraftProblem, courseSessionPayload, emptyCourseSessionDraft } = await import("./course-session-fields")

const complete = () => ({
  ...emptyCourseSessionDraft(),
  startsOn: "2026-12-01",
  durationMinutes: "480",
  facilitatorName: " Ana Prevención ",
  facilitatorRut: "11.111.111-1",
  attendees: { "w-1": "aprobado" as const, "w-2": "reprobado" as const },
})

describe("sesión de capacitación: borrador del formulario", () => {
  it("avisa el primer dato que falta, en el orden en que se llena", () => {
    expect(courseSessionDraftProblem(emptyCourseSessionDraft())).toBe("Indica la fecha en que se realizó.")
    expect(courseSessionDraftProblem({ ...emptyCourseSessionDraft(), startsOn: "2026-12-01" })).toBe("Indica la duración en minutos.")
    expect(courseSessionDraftProblem({ ...emptyCourseSessionDraft(), startsOn: "2026-12-01", durationMinutes: "60" })).toBe("Indica quién dictó la capacitación.")
    expect(courseSessionDraftProblem({ ...emptyCourseSessionDraft(), startsOn: "2026-12-01", durationMinutes: "60", facilitatorName: "Ana" })).toBe("Selecciona al menos una persona asistente.")
    expect(courseSessionDraftProblem(complete())).toBeNull()
  })

  it("arma la carga para la acción: números, textos recortados y asistentes con su resultado", () => {
    expect(courseSessionPayload(complete())).toEqual({
      startsOn: "2026-12-01",
      endsOn: null,
      durationMinutes: 480,
      modality: "presencial",
      executorType: "empresa",
      executorName: null,
      facilitatorName: "Ana Prevención",
      facilitatorRut: "11.111.111-1",
      facilitatorTitle: null,
      certificatePath: null,
      attendees: [
        { workerId: "w-1", attended: true, evaluationResult: "aprobado" },
        { workerId: "w-2", attended: true, evaluationResult: "reprobado" },
      ],
    })
  })
})
