import { describe, expect, it } from "vitest"
import { feedbackSlaLabel } from "./sla-label"

const format = (value: string) => `fmt(${value})`
const NOW = Date.parse("2026-12-03T12:00:00.000Z")

describe("feedbackSlaLabel (UIUX-07)", () => {
  it("no marca «Vencido» un ticket resuelto aunque su SLA ya haya pasado", () => {
    const label = feedbackSlaLabel({
      estado: "resuelto",
      dueAt: "2026-11-05T12:00:00.000Z",
      resolvedAt: "2026-11-09T12:00:00.000Z",
    }, format, NOW)

    expect(label.label).toBe("Resuelto con atraso · fmt(2026-11-05T12:00:00.000Z)")
    expect(label.tone).toBe("warning")
    expect(label.label).not.toContain("Vencido")
  })
  it("dice «Resuelto en plazo» cuando el cierre no superó el compromiso", () => {
    const label = feedbackSlaLabel({
      estado: "resuelto",
      dueAt: "2026-11-10T12:00:00.000Z",
      resolvedAt: "2026-11-08T12:00:00.000Z",
    }, format, NOW)

    expect(label).toEqual({ label: "Resuelto en plazo", tone: "success" })
  })
  it("describe un descartado sin llamarlo vencido", () => {
    const label = feedbackSlaLabel({
      estado: "descartado",
      dueAt: "2026-09-06T12:00:00.000Z",
      resolvedAt: "2026-09-10T12:00:00.000Z",
    }, format, NOW)

    expect(label.label).toBe("Descartado con atraso · fmt(2026-09-06T12:00:00.000Z)")
  })
  it("no inventa una comparación cuando el cerrado no tiene fechas", () => {
    expect(feedbackSlaLabel({ estado: "resuelto", dueAt: null, resolvedAt: null }, format, NOW))
      .toEqual({ label: "—", tone: "muted" })
  })
  it("conserva la lectura de plazo para los tickets abiertos", () => {
    expect(feedbackSlaLabel({ estado: "abierto", dueAt: "2026-12-01T12:00:00.000Z" }, format, NOW))
      .toEqual({ label: "Vencido · fmt(2026-12-01T12:00:00.000Z)", tone: "danger" })
    expect(feedbackSlaLabel({ estado: "en_progreso", dueAt: "2026-12-04T12:00:00.000Z" }, format, NOW))
      .toEqual({ label: "Vence pronto · fmt(2026-12-04T12:00:00.000Z)", tone: "warning" })
    expect(feedbackSlaLabel({ estado: "abierto", dueAt: "2026-12-20T12:00:00.000Z" }, format, NOW))
      .toEqual({ label: "fmt(2026-12-20T12:00:00.000Z)", tone: "muted" })
    expect(feedbackSlaLabel({ estado: "abierto", dueAt: null }, format, NOW))
      .toEqual({ label: "—", tone: "muted" })
  })
})
