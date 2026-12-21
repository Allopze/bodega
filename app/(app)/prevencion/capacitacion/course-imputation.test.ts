import { describe, expect, it } from "vitest"
import { describeCourseImputation, linkCoversWorksite, linkIsInForce, UNLINKED_COURSE_TEXT } from "./course-imputation"

const link = (over: Partial<Parameters<typeof describeCourseImputation>[0][number]> = {}) => ({
  linkId: "l-1",
  activityId: "a-12",
  activityN: 12,
  activityTitle: "Capacitar en trabajo en altura",
  programId: "p-1",
  programYear: 2026,
  worksiteId: null,
  validFrom: "2026-01-01",
  validUntil: null,
  ...over,
})

describe("a qué actividades cuenta una sesión de un curso", () => {
  it("un curso sin vínculos lo dice con las palabras de la pantalla", () => {
    expect(describeCourseImputation([], { worksiteId: "ws-1", onDate: "2026-12-01" })).toEqual({
      state: "unlinked",
      activities: [],
      text: UNLINKED_COURSE_TEXT,
    })
    expect(UNLINKED_COURSE_TEXT).toBe("Este curso todavía no está vinculado al programa preventivo.")
  })

  it("lista las actividades vinculadas que cubren la faena, con su número y título", () => {
    const result = describeCourseImputation([link(), link({ linkId: "l-2", activityId: "a-14", activityN: 14, activityTitle: "Revisar arneses", worksiteId: "ws-1" })], { worksiteId: "ws-1", onDate: "2026-12-01" })
    expect(result.state).toBe("linked")
    expect(result.text).toBe("Se imputará a: N° 12 Capacitar en trabajo en altura; N° 14 Revisar arneses.")
  })

  it("un vínculo de otra faena no cuenta; si ninguno cubre, lo dice sin afirmar que no está vinculado", () => {
    const result = describeCourseImputation([link({ worksiteId: "ws-9" })], { worksiteId: "ws-1", onDate: "2026-12-01" })
    expect(result.state).toBe("not_covered")
    expect(result.activities).toEqual([])
    expect(result.text).toContain("Ninguna de las actividades vinculadas")
  })

  it("respeta la vigencia en la fecha de la sesión: el día en que se cierra ya no cubre", () => {
    expect(linkIsInForce({ validFrom: "2026-03-01", validUntil: null }, "2026-02-28")).toBe(false)
    expect(linkIsInForce({ validFrom: "2026-03-01", validUntil: null }, "2026-03-01")).toBe(true)
    expect(linkIsInForce({ validFrom: "2026-03-01", validUntil: "2026-06-01" }, "2026-05-31")).toBe(true)
    expect(linkIsInForce({ validFrom: "2026-03-01", validUntil: "2026-06-01" }, "2026-06-01")).toBe(false)
    expect(linkCoversWorksite({ worksiteId: null }, "ws-1")).toBe(true)
    expect(linkCoversWorksite({ worksiteId: "ws-1" }, "ws-2")).toBe(false)
  })

  it("una actividad vinculada por dos faenas o dos filas se nombra una sola vez", () => {
    const result = describeCourseImputation([link(), link({ linkId: "l-2", worksiteId: "ws-1" })], { worksiteId: "ws-1", onDate: "2026-12-01" })
    expect(result.activities).toHaveLength(1)
  })

  it("nombra hasta tres y cuenta el resto; con programas de años distintos el año desambigua", () => {
    const many = [1, 2, 3, 4, 5].map((n) => link({ linkId: `l-${n}`, activityId: `a-${n}`, activityN: n, activityTitle: `Actividad ${n}`, programYear: n === 5 ? 2027 : 2026 }))
    const text = describeCourseImputation(many, { worksiteId: "ws-1", onDate: "2027-02-01" }).text
    expect(text).toBe("Se imputará a: N° 1 Actividad 1 (2026); N° 2 Actividad 2 (2026); N° 3 Actividad 3 (2026) y 2 más.")
  })
})
