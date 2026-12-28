import { describe, expect, it } from "vitest"
import { absenceLength, absencePeriod, daysText, partOfDay } from "../format"

describe("fechas y días en palabras", () => {
  it("dice el período según cómo se toma", () => {
    expect(absencePeriod({ startsOn: "2027-01-04", endsOn: "2027-01-08", unit: "dias" })).toBe("04-01-2027 al 08-01-2027")
    expect(absencePeriod({ startsOn: "2027-01-04", endsOn: "2027-01-04", unit: "dias" })).toBe("04-01-2027")
    expect(absencePeriod({ startsOn: "2027-01-04", endsOn: "2027-01-04", unit: "medio_dia", halfDayPart: "tarde" })).toBe("04-01-2027 en la tarde")
    expect(absencePeriod({ startsOn: "2027-01-04", endsOn: "2027-01-04", unit: "horas", startTime: "09:00", endTime: "11:30" })).toBe("04-01-2027 de 09:00 a 11:30")
    // Los permisos por horas que venían de Talana no dicen cuáles.
    expect(absencePeriod({ startsOn: "2027-01-04", endsOn: "2027-01-04", unit: "horas" })).toBe("04-01-2027")
  })
  it("dice a qué hora falta quien vuelve el mismo día, si se sabe", () => {
    const day = { startsOn: "2027-01-04", endsOn: "2027-01-04" }
    expect(partOfDay({ ...day, unit: "medio_dia", halfDayPart: "manana" })).toBe("en la mañana")
    expect(partOfDay({ ...day, unit: "horas", startTime: "09:00", endTime: "11:30" })).toBe("de 09:00 a 11:30")
    expect(partOfDay({ ...day, unit: "horas" })).toBeNull()
    expect(partOfDay({ ...day, unit: "medio_dia" })).toBeNull()
    expect(partOfDay({ ...day, unit: "dias" })).toBeNull()
  })
  it("cuenta en hábiles, y las licencias en corridos", () => {
    expect(absenceLength({ unit: "dias", businessDays: 5, calendarDays: 5 })).toBe("5 días hábiles")
    expect(absenceLength({ unit: "dias", businessDays: 1, calendarDays: 1 })).toBe("1 día hábil")
    expect(absenceLength({ unit: "dias", businessDays: 5, calendarDays: 7, type: "licencia_medica" })).toBe("7 días corridos")
    expect(absenceLength({ unit: "dias", businessDays: 5, calendarDays: 7, type: "permiso_con_goce", legalKind: "muerte_conyuge" })).toBe("7 días corridos")
    expect(absenceLength({ unit: "medio_dia", businessDays: 0.5, calendarDays: 1 })).toBe("Medio día")
    expect(absenceLength({ unit: "horas", businessDays: 0, calendarDays: 1 })).toBe("Por horas")
    expect(daysText(12.46)).toBe("12,46 días")
    expect(daysText(-1)).toBe("-1 días")
  })
})
