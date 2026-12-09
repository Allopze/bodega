import { describe, expect, it } from "vitest"
import { computeEppCoverageGaps, eppDeliveryDetails, requirementApplies, type EppDeliveryRow, type EppRequirementRow, type EppWorkerRow } from "@/lib/prevention/epp"

const worker = (over: Partial<EppWorkerRow> = {}): EppWorkerRow => ({
  id: "w1", firstName: "Ana", lastName: "Pérez", position: "operador", worksiteId: "ws-a", isActive: true, ...over,
})

const requirement = (over: Partial<EppRequirementRow> = {}): EppRequirementRow => ({
  id: "req1", eppTypeId: "casco", eppTypeLabel: "Protección de cabeza", scopeType: "global",
  scopeValue: null, worksiteId: null, enforcement: "blocking", reason: "DS 594 art. 53: EPP obligatorio por riesgo de golpe en la cabeza.",
  isActive: true, ...over,
})

describe("alcance del requisito de EPP", () => {
  it("un requisito global aplica a cualquier trabajador", () => {
    expect(requirementApplies(requirement({ scopeType: "global" }), worker())).toBe(true)
  })

  it("un requisito por faena sólo aplica a la faena declarada", () => {
    const req = requirement({ scopeType: "worksite", worksiteId: "ws-a" })
    expect(requirementApplies(req, worker({ worksiteId: "ws-a" }))).toBe(true)
    expect(requirementApplies(req, worker({ worksiteId: "ws-b" }))).toBe(false)
  })

  it("un requisito por cargo compara normalizado", () => {
    const req = requirement({ scopeType: "position", scopeValue: "Operador" })
    expect(requirementApplies(req, worker({ position: "operador" }))).toBe(true)
    expect(requirementApplies(req, worker({ position: "supervisor" }))).toBe(false)
  })

  it("un requisito por tarea nunca aplica por dotación estática", () => {
    expect(requirementApplies(requirement({ scopeType: "task", scopeValue: "izaje" }), worker())).toBe(false)
  })

  it("un requisito inactivo nunca aplica", () => {
    expect(requirementApplies(requirement({ isActive: false }), worker())).toBe(false)
  })
})

describe("cobertura de EPP", () => {
  it("sin ninguna entrega, reporta brecha 'nunca entregado'", () => {
    const gaps = computeEppCoverageGaps({ workers: [worker()], requirements: [requirement()], deliveries: [], asOf: "2026-07-20" })
    expect(gaps).toHaveLength(1)
    expect(gaps[0]).toMatchObject({ workerId: "w1", eppTypeId: "casco", gapType: "missing" })
  })

  it("una entrega vigente sin vencer no genera brecha", () => {
    const deliveries: EppDeliveryRow[] = [{ workerId: "w1", eppTypeId: "casco", deliveredAt: "2026-06-01", lifespanMonths: 12 }]
    expect(computeEppCoverageGaps({ workers: [worker()], requirements: [requirement()], deliveries, asOf: "2026-07-20" })).toEqual([])
  })

  it("una entrega cuya vida útil ya pasó genera brecha 'vencido'", () => {
    const deliveries: EppDeliveryRow[] = [{ workerId: "w1", eppTypeId: "casco", deliveredAt: "2024-01-01", lifespanMonths: 12 }]
    const gaps = computeEppCoverageGaps({ workers: [worker()], requirements: [requirement()], deliveries, asOf: "2026-07-20" })
    expect(gaps).toHaveLength(1)
    expect(gaps[0]).toMatchObject({ gapType: "expired", lastDeliveredAt: "2024-01-01" })
  })

  it("una familia sin vida útil declarada nunca vence, aunque la entrega sea antigua", () => {
    const deliveries: EppDeliveryRow[] = [{ workerId: "w1", eppTypeId: "casco", deliveredAt: "2020-01-01", lifespanMonths: null }]
    expect(computeEppCoverageGaps({ workers: [worker()], requirements: [requirement()], deliveries, asOf: "2026-07-20" })).toEqual([])
  })

  it("usa la entrega más reciente cuando hay varias del mismo tipo", () => {
    const deliveries: EppDeliveryRow[] = [
      { workerId: "w1", eppTypeId: "casco", deliveredAt: "2020-01-01", lifespanMonths: 12 },
      { workerId: "w1", eppTypeId: "casco", deliveredAt: "2026-06-01", lifespanMonths: 12 },
    ]
    expect(computeEppCoverageGaps({ workers: [worker()], requirements: [requirement()], deliveries, asOf: "2026-07-20" })).toEqual([])
  })

  it("un trabajador inactivo no genera brechas", () => {
    expect(computeEppCoverageGaps({ workers: [worker({ isActive: false })], requirements: [requirement()], deliveries: [], asOf: "2026-07-20" })).toEqual([])
  })

  it("un requisito por tarea nunca produce brecha estática, aunque no haya entrega", () => {
    const req = requirement({ scopeType: "task", scopeValue: "izaje" })
    expect(computeEppCoverageGaps({ workers: [worker()], requirements: [req], deliveries: [], asOf: "2026-07-20" })).toEqual([])
  })
})

describe("requisito por cargo del catálogo y brechas (PER-08, PER-20, PER-21)", () => {
  it("calza por positionId aunque el texto del cargo sea distinto", async () => {
    const req = requirement({ scopeType: "position", scopeValue: "Mecánico de taller", positionId: "wp-1" })
    expect(requirementApplies(req, worker({ position: "Mecánico", positionId: "wp-1" }))).toBe(true)
    expect(requirementApplies(req, worker({ position: "Mecánico de taller", positionId: "wp-2" }))).toBe(false)
  })

  it("el requisito antiguo por texto sigue funcionando", () => {
    const req = requirement({ scopeType: "position", scopeValue: "Soldador" })
    expect(requirementApplies(req, worker({ position: "soldador" }))).toBe(true)
    expect(requirementApplies(req, worker({ position: "operador" }))).toBe(false)
  })

  it("un requisito por cargo con faena no aplica en otra faena", () => {
    const req = requirement({ scopeType: "position", scopeValue: "Soldador", positionId: "wp-1", worksiteId: "ws-a" })
    expect(requirementApplies(req, worker({ positionId: "wp-1", worksiteId: "ws-a" }))).toBe(true)
    expect(requirementApplies(req, worker({ positionId: "wp-1", worksiteId: "ws-b" }))).toBe(false)
  })

  it("rotula el rigor y sugiere un plazo de 15 días", async () => {
    const m = await import("@/lib/prevention/epp")
    expect(m.eppEnforcementLabel("blocking")).toBe("Exige regularizar")
    expect(m.eppEnforcementLabel("warning")).toBe("Advertencia")
    expect(m.suggestedEppCapaDate("2026-12-09")).toBe("2026-12-24")
  })

  it("sugiere el cargo del catálogo para un texto antiguo", async () => {
    const m = await import("@/lib/prevention/epp")
    const positions = [{ id: "wp-1", name: "Mecánico de taller", aliases: [] }, { id: "wp-2", name: "Soldador", aliases: [] }] as never
    expect(m.suggestPositionsForText("Mecánico", positions)[0]?.id).toBe("wp-1")
    expect(m.suggestPositionsForText("x", positions)).toEqual([])
  })
})

describe("eppDeliveryDetails (PER-09 / PER-10)", () => {
  it("redacta marca, modelo y certificación de los EPP y no repite familias iguales", () => {
    const helmet = { isEpp: true, brand: "MSA", model: "V-Gard", certification: "ISP 123" }
    expect(eppDeliveryDetails([helmet, helmet])).toEqual({ details: "Marca MSA · Modelo V-Gard · Cert. ISP 123", missingCertification: false })
  })

  it("avisa el EPP sin certificación e ignora lo que no es EPP", () => {
    expect(eppDeliveryDetails([
      { isEpp: true, brand: "3M", model: null, certification: "  " },
      { isEpp: false, brand: "Acme", model: "X", certification: null },
    ])).toEqual({ details: "Marca 3M", missingCertification: true })
    expect(eppDeliveryDetails([{ isEpp: false, brand: null, model: null, certification: null }])).toEqual({ details: null, missingCertification: false })
  })
})
