import { describe, expect, it } from "vitest"
import { defaultOtTab } from "./ot-filters"
import type { WorkOrderTab } from "@/lib/services/mantencion/work-orders/query"

const counts = (overrides: Partial<Record<WorkOrderTab, number>> = {}): Record<WorkOrderTab, number> => ({
  abiertas: 0, solicitada: 0, asignada: 0, en_ejecucion: 0, trabajo_terminado: 0, recepcionada: 0, cerrada: 0, anulada: 0, ...overrides,
})

/**
 * La pestaña por defecto de la lista (crítica 2026-12-01, P11): quien asigna abre en «Por asignar»; quien sólo tiene
 * acciones en otra etapa (la administradora de contrato, por conformidad) abre donde le toca actuar.
 */
describe("defaultOtTab", () => {
  it("quien asigna abre en «Por asignar» si hay algo por asignar", () => {
    expect(defaultOtTab(counts({ solicitada: 3, recepcionada: 2 }))).toBe("solicitada")
  })

  it("sin acciones propias, la persona abre en su primera etapa pendiente, no en «Por asignar»", () => {
    const team = counts({ solicitada: 3, recepcionada: 2 })
    expect(defaultOtTab(team, [], { recepcionada: 2 })).toBe("recepcionada")
  })

  it("con varias etapas propias, abre en la primera del flujo", () => {
    expect(defaultOtTab(counts(), [], { en_ejecucion: 1, recepcionada: 2 })).toBe("en_ejecucion")
  })

  it("sin ninguna acción propia cae a la regla del equipo", () => {
    expect(defaultOtTab(counts({ asignada: 4 }), [], { recepcionada: 0 })).toBe("asignada")
  })

  it("respeta las pestañas ocultas (quien sólo ejecuta no ve «Por asignar»)", () => {
    expect(defaultOtTab(counts({ solicitada: 3, asignada: 1 }), ["solicitada"])).toBe("asignada")
  })
})
