/**
 * Respaldos: la hora del respaldo diario se guarda en UTC pero se pide y se
 * muestra en hora de Chile (revisión visual 2026-12-19). La conversión se mide
 * en el instante real de la próxima corrida, con el horario de verano de Chile.
 *
 * (Antes, revisión UI/UX 2026-12-08: la «hora de Chile» se calculaba siempre
 * sobre el 15 de enero, UTC−3, y en invierno mostraba una hora de más.)
 */
import { describe, expect, it } from "vitest"
import { chileHourLabel, chileHourToUtcHour, utcHourToChileHour } from "./backup-hour"

const INVIERNO = Date.parse("2026-07-10T12:00:00Z") // UTC−4
const VERANO = Date.parse("2026-01-10T12:00:00Z")   // UTC−3

describe("utcHourToChileHour / chileHourLabel: de lo guardado a lo que se muestra", () => {
  it("en invierno (UTC−4) las 03:00 UTC son las 23:00 en Chile", () => {
    expect(utcHourToChileHour(3, INVIERNO)).toBe(23)
    expect(chileHourLabel(3, INVIERNO)).toBe("23:00")
  })

  it("en verano (UTC−3) las 03:00 UTC son las 00:00 en Chile", () => {
    expect(utcHourToChileHour(3, VERANO)).toBe(0)
    expect(chileHourLabel(3, VERANO)).toBe("00:00")
  })

  it("mide la corrida de hoy si aún no pasó", () => {
    expect(utcHourToChileHour(3, Date.parse("2026-07-10T01:00:00Z"))).toBe(23)
  })

  it("la noche del cambio de horario usa el desfase que rige en el instante de la corrida", () => {
    // 2026-09-06 04:00Z Chile pasa de UTC−4 a UTC−3.
    const vispera = Date.parse("2026-09-05T12:00:00Z")
    expect(utcHourToChileHour(3, vispera)).toBe(23)
    expect(utcHourToChileHour(5, vispera)).toBe(2)
  })
})

describe("chileHourToUtcHour: de lo que escribe la persona a lo que se guarda", () => {
  it("en invierno, las 23:00 de Chile se guardan como las 03:00 UTC", () => {
    expect(chileHourToUtcHour(23, INVIERNO)).toBe(3)
  })

  it("en verano, las 00:00 de Chile se guardan como las 03:00 UTC", () => {
    expect(chileHourToUtcHour(0, VERANO)).toBe(3)
  })

  it("las mismas 23:00 de Chile se guardan distinto en verano y en invierno", () => {
    expect(chileHourToUtcHour(23, VERANO)).toBe(2)
    expect(chileHourToUtcHour(23, INVIERNO)).toBe(3)
  })

  it("ida y vuelta: lo guardado vuelve a mostrarse como lo escribió, las 24 horas", () => {
    for (const now of [INVIERNO, VERANO]) {
      for (let hour = 0; hour < 24; hour += 1) {
        const utc = chileHourToUtcHour(hour, now)
        expect(utc).toBeGreaterThanOrEqual(0)
        expect(utc).toBeLessThanOrEqual(23)
        expect(utcHourToChileHour(utc, now)).toBe(hour)
      }
    }
  })

  it("el día del salto de horario siempre devuelve una hora UTC válida", () => {
    // 2026-09-05 12:00Z: la próxima noche Chile pasa de UTC−4 a UTC−3 y una hora local no existe.
    const vispera = Date.parse("2026-09-05T12:00:00Z")
    for (let hour = 0; hour < 24; hour += 1) {
      const utc = chileHourToUtcHour(hour, vispera)
      expect(Number.isInteger(utc) && utc >= 0 && utc <= 23).toBe(true)
    }
  })
})
