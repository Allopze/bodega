import { describe, expect, it } from "vitest"
import { summarizeLinkedWork, type WorkOrderLinkedWork } from "./linked-work"

function record(overrides: Partial<WorkOrderLinkedWork> = {}): WorkOrderLinkedWork {
  return {
    id: "r1", folio: "MC-TST-0001", kind: "C", workDate: "2026-11-03", executorName: "Persona de prueba", voided: false,
    work: "Frenos", hours: 2, description: "Cambio de pastillas delanteras", parts: [], ...overrides,
  }
}

describe("summarizeLinkedWork (SIM-OT-5)", () => {
  it("une las descripciones de los registros vigentes y suma sus horas", () => {
    const summary = summarizeLinkedWork([
      record(),
      record({ id: "r2", description: "Ajuste de frenos traseros", hours: 3.5 }),
    ])
    expect(summary).toEqual({ workPerformed: "Cambio de pastillas delanteras\nAjuste de frenos traseros", laborHours: 5.5 })
  })

  it("ignora los registros anulados: ni su texto ni sus horas cuentan", () => {
    const summary = summarizeLinkedWork([
      record(),
      record({ id: "r2", voided: true, description: "Trabajo anulado", hours: 10 }),
    ])
    expect(summary).toEqual({ workPerformed: "Cambio de pastillas delanteras", laborHours: 2 })
  })

  it("suma decimales sin arrastrar error de punto flotante", () => {
    const summary = summarizeLinkedWork([record({ hours: 0.1 }), record({ id: "r2", hours: 0.2, description: "Otra tarea" })])
    expect(summary.laborHours).toBe(0.3)
  })

  it("una preventiva sin descripción aporta su pauta y no suma horas", () => {
    const summary = summarizeLinkedWork([record({ kind: "P", description: null, work: "Pauta A · 250 h", hours: null })])
    expect(summary).toEqual({ workPerformed: "Pauta A · 250 h", laborHours: null })
  })

  it("no repite un mismo texto escrito en dos registros", () => {
    const summary = summarizeLinkedWork([record(), record({ id: "r2", hours: 1 })])
    expect(summary.workPerformed).toBe("Cambio de pastillas delanteras")
    expect(summary.laborHours).toBe(3)
  })

  it("sin registros vigentes no propone nada", () => {
    expect(summarizeLinkedWork([])).toEqual({ workPerformed: null, laborHours: null })
    expect(summarizeLinkedWork([record({ voided: true })])).toEqual({ workPerformed: null, laborHours: null })
  })

  it("recorta a los 4.000 caracteres que acepta la salida", () => {
    const summary = summarizeLinkedWork([record({ description: "x".repeat(5000) })])
    expect(summary.workPerformed).toHaveLength(4000)
  })
})
