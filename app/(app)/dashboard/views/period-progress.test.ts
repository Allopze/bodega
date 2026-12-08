/**
 * UIUX-09 (ADQ-21) · el período en curso no se compara contra uno cerrado.
 *
 * El 3 de diciembre Inicio mostraba «Tendencia operativa: 0 solicitudes en
 * diciembre ↓20 vs. nov» y «Flujo del mes · 0 ↓20 vs. nov». Noviembre estaba
 * completo y diciembre llevaba tres días: la caída del 100 % era calendario, no
 * operación, y era la primera pantalla de la plataforma para todos los roles.
 *
 * Esta suite fija las dos piezas que la vista Resumen aplica ahora:
 *  - `isPeriodInProgress` / `periodInProgressLabel`, que reemplazan la variación
 *    por «mes en curso · día N de M» mientras el período no cierra;
 *  - `withPeriodProgress`, que la cablea sobre las filas del flujo sin tocar el
 *    armado de las cifras.
 */
import { describe, expect, it } from "vitest"
import {
  isCurrentMonthInProgress,
  markPartialTail,
  isPeriodInProgress,
  periodInProgressLabel,
  periodProgress,
  withPeriodProgress,
} from "./period-progress"
import type { OperationalPeriodSummaryEntry } from "../dashboard-control-center"

const ENTRIES: OperationalPeriodSummaryEntry[] = [
  { key: "orders", label: "OC emitidas", value: 0, comparison: "-20 vs. mes anterior", href: "/compras?estado=emitidas", delta: { value: -20, polarity: "neutral", format: "number", label: "vs. nov" } },
  { key: "receipts", label: "Recepciones", value: 0, comparison: "Sin período comparable", href: "/recepcion", delta: { value: null, polarity: "neutral", format: "number" } },
]

describe("isPeriodInProgress", () => {
  it("el mes en curso está en curso hasta su anteúltimo día", () => {
    // 3 de diciembre en Chile (03:00 UTC del 4 en el servidor).
    expect(isPeriodInProgress("mes", new Date("2026-12-03T15:00:00Z"))).toBe(true)
    expect(isPeriodInProgress("mes", new Date("2026-11-29T15:00:00Z"))).toBe(true)
    // El último día ya cuenta como cerrado: es la convención de
    // `buildMonthlyTrend` (`partial` es falso el 30 de noviembre), y la vista no
    // puede marcar parcial un mes que Analítica da por completo.
    expect(isPeriodInProgress("mes", new Date("2026-11-30T15:00:00Z"))).toBe(false)
    expect(isPeriodInProgress("mes", new Date("2026-12-31T15:00:00Z"))).toBe(false)
  })

  it("trimestre y año también: el 3 de diciembre el trimestre y el año están en curso", () => {
    expect(isPeriodInProgress("trimestre", new Date("2026-12-03T15:00:00Z"))).toBe(true)
    expect(isPeriodInProgress("anio", new Date("2026-12-03T15:00:00Z"))).toBe(true)
    // El 30 de diciembre el año sigue abierto; el 30 de septiembre el tercer
    // trimestre ya cerró (octubre empieza otro).
    expect(isPeriodInProgress("anio", new Date("2026-12-30T15:00:00Z"))).toBe(true)
    expect(isPeriodInProgress("trimestre", new Date("2026-09-30T15:00:00Z"))).toBe(false)
  })

  it("cruza bien el borde del día chileno: a las 22:00 del 2 de diciembre sigue siendo el día 2", () => {
    // 2026-12-03T01:00Z = 2 de diciembre, 22:00 en Chile.
    const { day } = periodProgress("mes", new Date("2026-12-03T01:00:00Z"))
    expect(day).toBe(2)
  })
})

describe("periodProgress", () => {
  it("cuenta el día en curso y el largo del período", () => {
    expect(periodProgress("mes", new Date("2026-12-03T15:00:00Z"))).toEqual({ day: 3, days: 31 })
    expect(periodProgress("mes", new Date("2026-11-03T15:00:00Z"))).toEqual({ day: 3, days: 30 })
    expect(periodProgress("mes", new Date("2028-02-03T15:00:00Z"))).toEqual({ day: 3, days: 29 })
  })
})

describe("periodInProgressLabel", () => {
  it("nombra el período, el día en curso y por qué no hay comparación", () => {
    const label = periodInProgressLabel("mes", new Date("2026-12-03T15:00:00Z"))

    expect(label).toBe("Mes en curso · día 3 de 31; la comparación aparece al cerrarlo")
    expect(label).not.toMatch(/vs\./)
  })

  it("el nombre sigue al período elegido", () => {
    expect(periodInProgressLabel("trimestre", new Date("2026-12-03T15:00:00Z"))).toContain("Trimestre en curso")
    expect(periodInProgressLabel("anio", new Date("2026-12-03T15:00:00Z"))).toContain("Año en curso")
  })
})

describe("withPeriodProgress — «Flujo del mes»", () => {
  it("con el período en curso suprime la variación y la explica con palabras", () => {
    const result = withPeriodProgress(ENTRIES, "mes", new Date("2026-12-03T15:00:00Z"))
    const orders = result.find((entry) => entry.key === "orders")!

    // Antes: `delta.value = -20` y «Baja 20 vs. nov» junto a una cifra de 3 días.
    expect(orders.delta?.value).toBeNull()
    expect(orders.comparison).toBe("Mes en curso · día 3 de 31; la comparación aparece al cerrarlo")
    // La cifra y el enlace no se tocan: lo único que cambia es la lectura del
    // período, no lo que se cuenta ni a dónde lleva.
    expect(orders.value).toBe(0)
    expect(orders.href).toBe("/compras?estado=emitidas")
    // Y no pierde la polaridad ni el formato de la fila.
    expect(orders.delta).toMatchObject({ polarity: "neutral", format: "number" })
  })

  it("con el período cerrado devuelve las filas intactas: la comparación vuelve sola", () => {
    const result = withPeriodProgress(ENTRIES, "mes", new Date("2026-12-31T15:00:00Z"))

    expect(result).toEqual(ENTRIES)
    expect(result[0]?.delta?.value).toBe(-20)
  })

  it("no muta las filas originales", () => {
    withPeriodProgress(ENTRIES, "mes", new Date("2026-12-03T15:00:00Z"))

    expect(ENTRIES[0]?.delta?.value).toBe(-20)
    expect(ENTRIES[0]?.comparison).toBe("-20 vs. mes anterior")
  })
})

describe("isCurrentMonthInProgress — el tramo parcial de la tendencia", () => {
  it("es la misma regla del mes, aplicada al último punto de la serie", () => {
    expect(isCurrentMonthInProgress(new Date("2026-12-03T15:00:00Z"))).toBe(true)
    expect(isCurrentMonthInProgress(new Date("2026-12-31T15:00:00Z"))).toBe(false)
  })
})

describe("markPartialTail — una sola fuente de «parcial» (M26)", () => {
  const points = [{ month: "Oct" }, { month: "Nov" }, { month: "Dic" }]

  it("con el mes en curso marca sólo el último punto", () => {
    expect(markPartialTail(points, new Date("2026-12-03T15:00:00Z")).map((point) => point.partial)).toEqual([false, false, true])
  })

  it("el último día del mes coincide con el titular: ni el gráfico ni el flujo lo tratan como parcial", () => {
    // 31 de diciembre en Chile. Antes el gráfico decidía con la etiqueta («Dic» = mes de hoy → parcial) y el flujo
    // con `isPeriodInProgress` (cerrado → compara): uno decía «el último mes es parcial» y el otro mostraba la variación.
    const lastDay = new Date("2026-12-31T15:00:00Z")
    expect(markPartialTail(points, lastDay).map((point) => point.partial)).toEqual([false, false, false])
    expect(isPeriodInProgress("mes", lastDay)).toBe(false)
    // A las 22:00 del 30 de diciembre en Chile (01:00 UTC del 31) todavía es el anteúltimo día: sigue parcial.
    expect(markPartialTail(points, new Date("2026-12-31T01:00:00Z")).at(-1)?.partial).toBe(true)
  })

  it("no muta los puntos y conserva sus campos", () => {
    const marked = markPartialTail(points, new Date("2026-12-03T15:00:00Z"))
    expect(marked[2]).toEqual({ month: "Dic", partial: true })
    expect(points[2]).toEqual({ month: "Dic" })
  })
})
