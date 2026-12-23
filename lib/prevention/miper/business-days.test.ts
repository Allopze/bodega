/**
 * Días hábiles chilenos (§9.1): fines de semana y feriados.
 *
 * El caso que originó el helper: la firma pendiente de una MIPER se mide en
 * días **hábiles**, y el único helper que existía en el repo
 * (`subtractBusinessDays`) cuenta un feriado como día hábil.
 */
import { describe, expect, it } from "vitest"
import { addBusinessDays, businessDaysBetween, chileHolidays, isBusinessDay, MAX_BUSINESS_DAY_SPAN } from "./business-days"

describe("días hábiles chilenos", () => {
  it("salta el fin de semana", () => {
    // 2030-10-04 es viernes; 10-05 y 10-06 caen sábado y domingo.
    expect(addBusinessDays("2030-10-04", 1)).toBe("2030-10-07")
    expect(businessDaysBetween("2030-10-04", "2030-10-07")).toBe(2)
  })

  /* El plan de la F3 ilustra este caso con "2030-10-03" → "2030-10-07", pero
   * 2030-10-03 es jueves y el viernes 10-04 no es feriado: el día hábil
   * siguiente es el 10-04. Se deja el valor correcto y la nota, porque un
   * feriado inventado para cuadrar un ejemplo mueve avisos reales. */
  it("el día hábil siguiente a un jueves es el viernes", () => {
    expect(isBusinessDay("2030-10-03")).toBe(true)
    expect(addBusinessDays("2030-10-03", 1)).toBe("2030-10-04")
    expect(businessDaysBetween("2030-09-20", "2030-10-04")).toBeGreaterThan(5)
  })

  it("salta los feriados de Chile", () => {
    // 2026-09-18 (Independencia) y 2026-04-03 (Viernes Santo) son feriados.
    expect(isBusinessDay("2026-09-18")).toBe(false)
    expect(isBusinessDay("2026-04-03")).toBe(false)
    expect(addBusinessDays("2026-09-17", 1)).toBe("2026-09-21")
    expect(chileHolidays(2026)).toContain("2026-09-18")
    expect(chileHolidays(2026)).toContain("2026-04-03")
  })

  it("mueve al lunes los feriados trasladables (Ley 19.668)", () => {
    // 2027-10-12 es martes: el feriado se celebra el lunes 11.
    expect(chileHolidays(2027)).toContain("2027-10-11")
    expect(chileHolidays(2027)).not.toContain("2027-10-12")
    expect(isBusinessDay("2027-10-11")).toBe(false)
    // 2027-06-29 es martes: se celebra el lunes 28.
    expect(chileHolidays(2027)).toContain("2027-06-28")
  })

  it("mueve al viernes el 31 de octubre sólo si cae martes o miércoles (Ley 20.299)", () => {
    // 2023: cayó martes y fue feriado el viernes 27.
    expect(chileHolidays(2023)).toContain("2023-10-27")
    expect(chileHolidays(2023)).not.toContain("2023-10-31")
    expect(chileHolidays(2029)).toContain("2029-11-02")
    // 2030: cae jueves y no se mueve.
    expect(chileHolidays(2030)).toContain("2030-10-31")
    expect(chileHolidays(2030)).not.toContain("2030-10-28")
  })

  it("suma los puentes de Fiestas Patrias y de Año Nuevo", () => {
    for (const day of ["2018-09-17", "2019-09-20", "2021-09-17", "2024-09-20", "2027-09-17", "2017-01-02", "2023-01-02"])
      expect(chileHolidays(Number(day.slice(0, 4))), day).toContain(day)
    for (const year of [2025, 2026]) expect(chileHolidays(year).filter((day) => /-09-(17|20)|-01-02/.test(day))).toEqual([])
    // El calendario de 2027 tiene 17 feriados nacionales.
    expect(chileHolidays(2027)).toHaveLength(17)
  })

  it("cuenta el intervalo cerrado [from, to] y no cuenta los días no hábiles", () => {
    expect(businessDaysBetween("2026-09-21", "2026-09-21")).toBe(1)
    expect(businessDaysBetween("2026-09-19", "2026-09-20")).toBe(0)
    // Mismo lunes a lunes siguiente: cinco hábiles.
    expect(businessDaysBetween("2026-09-21", "2026-09-28")).toBe(6)
    // Simétrico hacia atrás.
    expect(businessDaysBetween("2026-09-28", "2026-09-21")).toBe(-6)
  })

  it("rechaza un avance negativo o fraccionario", () => {
    expect(() => addBusinessDays("2026-09-21", -1)).toThrow(/entero no negativo/)
    expect(() => addBusinessDays("2026-09-21", 1.5)).toThrow(/entero no negativo/)
    expect(addBusinessDays("2026-09-21", 0)).toBe("2026-09-21")
  })

  /* Regresión: una elección de comité con fecha de dev "demo-1" colgó el
   * servidor, porque "demo-1" > "2026-…" y el bucle `date <= to` no terminaba.
   * Si esto vuelve a colgarse, no hay timeout de vitest que lo salve: el bucle
   * es síncrono. Por eso se verifica que LANCE antes de recorrer. */
  it("lanza con un error claro ante una fecha que no es AAAA-MM-DD, sin recorrer", () => {
    expect(() => businessDaysBetween("2026-12-15", "demo-1")).toThrow(/Fecha inválida.*hasta.*demo-1/)
    expect(() => businessDaysBetween("demo-1", "2026-12-15")).toThrow(/Fecha inválida.*desde.*demo-1/)
    expect(() => businessDaysBetween("", "2026-12-15")).toThrow(/Fecha inválida/)
    expect(() => addBusinessDays("demo-1", 3)).toThrow(/Fecha inválida/)
    expect(() => isBusinessDay("demo-1")).toThrow(/Fecha inválida/)
  })

  it("rechaza fechas con forma correcta pero que no existen en el calendario", () => {
    expect(() => businessDaysBetween("2026-02-31", "2026-03-05")).toThrow(/Fecha inválida/)
    expect(() => addBusinessDays("2026-13-01", 1)).toThrow(/Fecha inválida/)
  })

  it("pone un tope al intervalo y al avance para que un dato torcido no sea una espera larga", () => {
    expect(() => businessDaysBetween("0001-01-01", "9999-12-31")).toThrow(/supera el tope/)
    expect(() => businessDaysBetween("9999-12-31", "0001-01-01")).toThrow(/supera el tope/)
    expect(() => addBusinessDays("2026-09-21", MAX_BUSINESS_DAY_SPAN + 1)).toThrow(/supera el tope/)
    // Un lapso largo pero razonable (cinco años) sigue contando.
    expect(businessDaysBetween("2021-01-01", "2026-01-01")).toBeGreaterThan(1_000)
  })

  it("el Día de los Pueblos Indígenas sigue el solsticio: 20-06 en 2024 y 2025, 21-06 en 2026 (Ley 21.357)", () => {
    expect(chileHolidays(2024)).toContain("2024-06-20")
    expect(chileHolidays(2024)).not.toContain("2024-06-21")
    expect(chileHolidays(2025)).toContain("2025-06-20")
    expect(chileHolidays(2025)).not.toContain("2025-06-21")
    expect(chileHolidays(2026)).toContain("2026-06-21")
    expect(isBusinessDay("2025-06-20")).toBe(false)
  })
})
