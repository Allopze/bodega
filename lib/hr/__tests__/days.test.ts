import { describe, expect, it } from "vitest"
import { absencesOverlap, countAbsenceDays, legalKindEndsOn } from "../days"
import type { AbsenceSpan } from "../types"

const span = (startsOn: string, endsOn = startsOn, extra: Partial<AbsenceSpan> = {}): AbsenceSpan => ({ startsOn, endsOn, unit: "dias", ...extra })

describe("días de una ausencia", () => {
  it("no cuenta fines de semana ni feriados y dice cuándo vuelve", () => {
    // 18 y 19 de septiembre de 2026 caen viernes y sábado.
    expect(countAbsenceDays(span("2026-09-14", "2026-09-25"))).toEqual({ businessDays: 9, calendarDays: 12, returnsOn: "2026-09-28" })
  })
  it("un sábado solo no gasta vacaciones", () => {
    expect(countAbsenceDays(span("2026-12-26")).businessDays).toBe(0)
  })
  it("medio día gasta 0,5 y vuelve el mismo día; por horas no gasta", () => {
    expect(countAbsenceDays(span("2026-12-28", "2026-12-28", { unit: "medio_dia", halfDayPart: "tarde" }))).toEqual({ businessDays: 0.5, calendarDays: 1, returnsOn: "2026-12-28" })
    expect(countAbsenceDays(span("2026-12-28", "2026-12-28", { unit: "horas", startTime: "09:00", endTime: "11:00" })).businessDays).toBe(0)
  })
})

describe("largo de los permisos legales", () => {
  it("los corridos cuentan el día en que parten", () => {
    expect(legalKindEndsOn("muerte_hijo", "2026-12-01")).toBe("2026-12-10")
    expect(legalKindEndsOn("muerte_conyuge", "2026-12-01")).toBe("2026-12-07")
  })
  it("los hábiles saltan fines de semana y feriados", () => {
    // Viernes 4: hábiles 4, 7, 9 y 10 (el 8 es feriado).
    expect(legalKindEndsOn("muerte_padre_madre_hermano", "2026-12-04")).toBe("2026-12-10")
    // Parte un sábado: el primer hábil es el lunes 14.
    expect(legalKindEndsOn("muerte_padre_madre_hermano", "2026-12-12")).toBe("2026-12-17")
  })
  it("los de medio día terminan el mismo día y «otro» no tiene largo", () => {
    expect(legalKindEndsOn("examenes_preventivos", "2026-12-14")).toBe("2026-12-14")
    expect(legalKindEndsOn("otro", "2026-12-14")).toBeNull()
  })
})

describe("choque de fechas", () => {
  it("compara rangos cerrados", () => {
    expect(absencesOverlap(span("2026-12-01", "2026-12-04"), span("2026-12-04", "2026-12-06"))).toBe(true)
    expect(absencesOverlap(span("2026-12-01", "2026-12-03"), span("2026-12-04"))).toBe(false)
  })
  it("mañana y tarde del mismo día caben juntas", () => {
    const morning = span("2026-12-01", "2026-12-01", { unit: "medio_dia", halfDayPart: "manana" })
    expect(absencesOverlap(morning, { ...morning, halfDayPart: "tarde" })).toBe(false)
    expect(absencesOverlap(morning, morning)).toBe(true)
  })
  it("los permisos por horas chocan sólo si se cruzan", () => {
    const hours = (startTime: string, endTime: string) => span("2026-12-01", "2026-12-01", { unit: "horas", startTime, endTime })
    expect(absencesOverlap(hours("09:00", "11:00"), hours("11:00", "12:00"))).toBe(false)
    expect(absencesOverlap(hours("11:00", "12:00"), hours("09:00", "11:00"))).toBe(false)
    expect(absencesOverlap(hours("09:00", "11:30"), hours("11:00", "12:00"))).toBe(true)
    // Media jornada: la mañana llega hasta las 14:00 y la tarde parte a las 12:00.
    const half = (halfDayPart: "manana" | "tarde") => span("2026-12-01", "2026-12-01", { unit: "medio_dia", halfDayPart })
    expect(absencesOverlap(half("tarde"), hours("09:00", "10:00"))).toBe(false)
    expect(absencesOverlap(half("manana"), hours("14:00", "15:00"))).toBe(false)
    for (const part of ["manana", "tarde"] as const) expect(absencesOverlap(half(part), hours("12:30", "13:30"))).toBe(true)
  })
  it("si no se sabe qué parte del día ocupa, ocupa el día", () => {
    const day = { startsOn: "2026-12-01", endsOn: "2026-12-01" }
    const early = span("2026-12-01", "2026-12-01", { unit: "horas", startTime: "07:00", endTime: "08:00" })
    for (const unknown of [{ ...day, unit: "medio_dia" as const }, { ...day, unit: "horas" as const }]) {
      expect(absencesOverlap(unknown, early)).toBe(true)
      expect(absencesOverlap(unknown, { ...day, unit: "medio_dia", halfDayPart: "tarde" })).toBe(true)
    }
  })
})
