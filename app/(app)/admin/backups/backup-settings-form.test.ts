/**
 * Respaldos (revisión UI/UX 2026-12-08, Baja): la «hora de Chile» de la corrida
 * se calculaba siempre sobre el 15 de enero (UTC−3), así que en invierno
 * (UTC−4) mostraba una hora de más.
 */
import { describe, expect, it } from "vitest"
import { chileHourOf } from "./backup-settings-form"

describe("chileHourOf: la hora de Chile de la próxima corrida", () => {
  it("en invierno (UTC−4) las 03:00 UTC son las 23:00 en Chile", () => {
    expect(chileHourOf(3, Date.parse("2026-07-10T12:00:00Z"))).toBe("23:00")
  })

  it("en verano (UTC−3) las 03:00 UTC son las 00:00 en Chile", () => {
    expect(chileHourOf(3, Date.parse("2026-01-10T12:00:00Z"))).toBe("00:00")
  })

  it("mide la corrida de hoy si aún no pasó", () => {
    expect(chileHourOf(3, Date.parse("2026-07-10T01:00:00Z"))).toBe("23:00")
  })

  it("la noche del cambio de horario usa el desfase que rige en el instante de la corrida", () => {
    // 2026-09-06 04:00Z Chile pasa de UTC−4 a UTC−3.
    const vispera = Date.parse("2026-09-05T12:00:00Z")
    expect(chileHourOf(3, vispera)).toBe("23:00")
    expect(chileHourOf(5, vispera)).toBe("02:00")
  })
})
