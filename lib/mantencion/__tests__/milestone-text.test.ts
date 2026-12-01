import { describe, expect, it } from "vitest"
import { milestonePrintLine, milestoneText, type MilestoneInfo } from "../milestone-text"

const info = (over: Partial<MilestoneInfo> = {}): MilestoneInfo => ({
  covered: 80_000, due: 80_000, basis: "pendiente", reviewCode: null, reason: null, decidedByName: null, decidedAt: null, ...over,
})

describe("texto del hito de una preventiva", () => {
  it("una pendiente dice su hito; sin fila no dice nada", () => {
    expect(milestoneText(info(), "km")).toBe("Hito de 80.000 km")
    expect(milestoneText(null, "km")).toBeNull()
    expect(milestoneText(undefined, "km")).toBeNull()
  })

  it("un salto dice lo que cubre, quién lo decidió, cuándo y por qué", () => {
    const jump = info({ covered: 120_000, due: 80_000, basis: "salto", reason: "Se adelantó por el contrato", decidedByName: "Ana Pérez", decidedAt: "2026-12-03T14:00:00.000Z" })
    expect(milestoneText(jump, "km")).toBe("Cubre la de 120.000 km y la de 80.000 km (que tocaba) · decidido por Ana Pérez el 03-12-2026 · Motivo: Se adelantó por el contrato")
    expect(milestonePrintLine(jump, "km")).toBe("Hito: tocaba 80.000 km · cubrió 120.000 km (salto decidido por Ana Pérez el 03-12-2026: Se adelantó por el contrato)")
  })

  it("por confirmar nombra la causa; confirmada dice quién y por qué", () => {
    expect(milestoneText(info({ covered: null, basis: "por_confirmar", reviewCode: "servicio_no_calza" }), "km")).toBe("Hito por confirmar: El servicio hecho no calza con ningún hito cercano a la lectura")
    expect(milestoneText(info({ covered: null, basis: "por_confirmar" }), "km")).toBe("Hito por confirmar")
    expect(milestonePrintLine(info({ covered: null, basis: "por_confirmar" }), "km")).toBe("Hito: por confirmar por jefatura")
    const confirmed = info({ basis: "confirmada", reason: "Revisado con la factura", decidedByName: "Ana Pérez", decidedAt: "2026-12-03T14:00:00.000Z" })
    expect(milestoneText(confirmed, "km")).toBe("Hito de 80.000 km confirmado por Ana Pérez el 03-12-2026 · Motivo: Revisado con la factura")
  })

  it("el impreso de una pendiente no repite lo que tocaba", () => {
    expect(milestonePrintLine(info(), "km")).toBe("Hito: cubrió 80.000 km")
    expect(milestonePrintLine(info({ covered: 40_000, due: 80_000, basis: "repetida" }), "km")).toBe("Hito: tocaba 80.000 km · cubrió 40.000 km")
  })
})
