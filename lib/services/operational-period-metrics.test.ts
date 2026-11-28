import { describe, expect, it } from "vitest"
import { buildOperationalPeriodComparison, getOperationalCalendarBounds, ISSUED_ORDER_STATUSES, issuedOrderPredicate } from "./operational-period-metrics"

describe("operational period metrics", () => {
  it("uses the Chile calendar month at a UTC month boundary", () => {
    const bounds = getOperationalCalendarBounds(new Date("2026-07-01T02:30:00.000Z"))

    // Junio chileno: UTC-4 (horario de invierno), así que el día 1 empieza a las 04:00Z.
    expect(bounds.currentStart).toBe("2026-06-01T04:00:00.000Z")
    expect(bounds.currentEnd).toBe("2026-07-01T04:00:00.000Z")
    expect(bounds.previousStart).toBe("2026-05-01T04:00:00.000Z")
    expect(bounds.currentStartDay).toBe("2026-06-01")
    expect(bounds.currentEndDay).toBe("2026-07-01")
  })

  // PAN-1: la frontera es el inicio del día civil chileno, no la medianoche UTC.
  describe("PAN-1: fronteras en hora de Chile", () => {
    const now = new Date("2026-11-30T23:30:00-03:00")
    const bounds = getOperationalCalendarBounds(now)
    const inCurrent = (iso: string) => iso >= bounds.currentStart && iso < bounds.currentEnd
    const inPrevious = (iso: string) => iso >= bounds.previousStart && iso < bounds.previousEnd

    it("noviembre empieza y termina a la medianoche chilena (UTC-3 en verano)", () => {
      expect(bounds.currentStart).toBe("2026-11-01T03:00:00.000Z")
      expect(bounds.currentEnd).toBe("2026-12-01T03:00:00.000Z")
      expect(bounds.previousStart).toBe("2026-10-01T03:00:00.000Z")
      expect(bounds.previousEnd).toBe(bounds.currentStart)
    })

    it("los registros de las 22:00 y 23:59 de ambos meses caen en su mes", () => {
      const at = (day: string, time: string) => new Date(`${day}T${time}-03:00`).toISOString()
      // 30-11 22:00 y 23:59 -> noviembre (período en curso)
      expect(inCurrent(at("2026-11-30", "22:00:00"))).toBe(true)
      expect(inCurrent(at("2026-11-30", "23:59:00"))).toBe(true)
      // 31-10 22:00 y 23:59 -> octubre (período anterior), no noviembre
      expect(inCurrent(at("2026-10-31", "22:00:00"))).toBe(false)
      expect(inPrevious(at("2026-10-31", "22:00:00"))).toBe(true)
      expect(inPrevious(at("2026-10-31", "23:59:00"))).toBe(true)
      // 1-12 00:00 ya es diciembre
      expect(inCurrent(at("2026-12-01", "00:00:00"))).toBe(false)
    })
  })

  it("does not manufacture a comparison before there is historical coverage", () => {
    expect(buildOperationalPeriodComparison(4, 0, 0)).toEqual({ current: 4, previous: null })
    expect(buildOperationalPeriodComparison(4, 0, 2)).toEqual({ current: 4, previous: 0 })
  })

  // El alcance global del dashboard permite comparar trimestre y año, no sólo mes.
  describe("ventanas por período", () => {
    it("encuadra el trimestre que contiene al mes, no los últimos 3 meses", () => {
      // Mayo (mes 5) cae en el segundo trimestre: abril–junio.
      const bounds = getOperationalCalendarBounds(new Date("2026-05-20T12:00:00.000Z"), "trimestre")

      expect(bounds.currentStart).toBe("2026-04-01T03:00:00.000Z")
      expect(bounds.currentEnd).toBe("2026-07-01T04:00:00.000Z")
      expect(bounds.previousStart).toBe("2026-01-01T03:00:00.000Z")
      expect(bounds.previousEnd).toBe("2026-04-01T03:00:00.000Z")
    })

    it("cruza el año hacia atrás en el primer trimestre", () => {
      const bounds = getOperationalCalendarBounds(new Date("2026-02-10T12:00:00.000Z"), "trimestre")

      expect(bounds.currentStart).toBe("2026-01-01T03:00:00.000Z")
      expect(bounds.previousStart).toBe("2025-10-01T03:00:00.000Z")
      expect(bounds.previousEnd).toBe("2026-01-01T03:00:00.000Z")
    })

    it("encuadra el año calendario y lo compara con el anterior", () => {
      const bounds = getOperationalCalendarBounds(new Date("2026-09-15T12:00:00.000Z"), "anio")

      expect(bounds.currentStart).toBe("2026-01-01T03:00:00.000Z")
      expect(bounds.currentEnd).toBe("2027-01-01T03:00:00.000Z")
      expect(bounds.previousStart).toBe("2025-01-01T03:00:00.000Z")
      expect(bounds.previousEnd).toBe("2026-01-01T03:00:00.000Z")
    })

    it("resuelve el período en hora de Chile, igual que el mes", () => {
      // 1 de enero 02:30 UTC = 31 de diciembre en Chile: el año en curso es el
      // anterior. Es el mismo error de UTC que arregló D-06 para el mes.
      const bounds = getOperationalCalendarBounds(new Date("2027-01-01T02:30:00.000Z"), "anio")

      expect(bounds.currentStart).toBe("2026-01-01T03:00:00.000Z")
      expect(bounds.currentEnd).toBe("2027-01-01T03:00:00.000Z")
    })

    it("por defecto sigue siendo el mes", () => {
      const explicit = getOperationalCalendarBounds(new Date("2026-05-20T12:00:00.000Z"), "mes")
      const implicit = getOperationalCalendarBounds(new Date("2026-05-20T12:00:00.000Z"))

      expect(implicit).toEqual(explicit)
      expect(implicit.currentStart).toBe("2026-05-01T04:00:00.000Z")
    })
  })
})

// INI-01 (auditoría 2026-10-05): una sola definición de "OC emitida" para el
// Resumen, Adquisiciones, Finanzas y el gráfico de tendencia.
describe("definición única de OC emitida", () => {
  it("cuenta lo que salió de borrador y excluye anuladas", () => {
    expect(ISSUED_ORDER_STATUSES).toEqual(
      expect.arrayContaining(["sent", "partially_office_received", "office_received", "partially_received", "received", "closed"]),
    )
    expect(ISSUED_ORDER_STATUSES).not.toContain("draft")
    expect(ISSUED_ORDER_STATUSES).not.toContain("cancelled")
  })

  it("el predicado existe y es reutilizable en cualquier consulta de OC", () => {
    expect(issuedOrderPredicate()).toBeDefined()
  })
})
