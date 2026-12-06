import { describe, expect, it } from "vitest"
import type { PpaStats } from "@/lib/services/ppa"
import { ppaFlowCounts, ppaFlowState } from "./ppa-flow"

function stats(overrides: Partial<PpaStats> = {}): PpaStats {
  return {
    total: 0, detenidos: 0, aprobadosAuto: 0, autorizados: 0, rechazados: 0, pendientes: 0,
    porcentajeDesviaciones: 0, avgResponseMinutes: null, topReasons: [], topTareas: [], topFaenas: [],
    ...overrides,
  }
}

describe("ppaFlowCounts", () => {
  it("los contadores de la tira suman el total", () => {
    const counts = ppaFlowCounts(stats({
      total: 211, pendientes: 5, aprobadosAuto: 191, autorizados: 3, rechazados: 2, detenidos: 20,
    }))
    expect(counts.abiertos! + counts.autorizado! + counts.rechazado! + counts.cerrado!).toBe(211)
    expect(counts.todos).toBe(211)
  })
  it("no cuenta los detenidos aparte: es un resultado, no un estado del flujo", () => {
    const counts = ppaFlowCounts(stats({ total: 10, pendientes: 2, aprobadosAuto: 6, autorizados: 1, rechazados: 1, detenidos: 4 }))
    expect(counts.abiertos).toBe(2)
    expect(counts.cerrado).toBe(0)
  })
  it("sin estadísticas no inventa contadores", () => {
    expect(ppaFlowCounts(undefined).todos).toBeNull()
  })
})

describe("ppaFlowState", () => {
  it("mapea el parámetro de URL a la pestaña vigente", () => {
    expect(ppaFlowState("")).toBe("todos")
    expect(ppaFlowState("pendientes")).toBe("abiertos")
    expect(ppaFlowState("autorizado")).toBe("autorizado")
    expect(ppaFlowState("rechazado")).toBe("rechazado")
    expect(ppaFlowState("cerrados")).toBe("cerrado")
    expect(ppaFlowState("detenido")).toBe("abiertos")
  })
})
