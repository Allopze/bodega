import { describe, expect, it } from "vitest"
import {
  assessMissingScenarios,
  EMERGENCY_SCENARIO_TYPES,
  MINIMUM_EMERGENCY_SCENARIOS,
  minimumScenarioCoverage,
  resolveParticipantsCount,
  vepFromRisk,
} from "./emergency"

const ALL_CODES = MINIMUM_EMERGENCY_SCENARIOS.map((item) => item.code)

describe("escenarios mínimos de Chome (RIE-12)", () => {
  it("son siete y todos existen en el catálogo de tipos", () => {
    expect(MINIMUM_EMERGENCY_SCENARIOS).toHaveLength(7)
    for (const code of ALL_CODES) expect(EMERGENCY_SCENARIO_TYPES as readonly string[]).toContain(code)
  })

  it("marca cuáles cubre el plan", () => {
    const coverage = minimumScenarioCoverage(["sismo", "derrame", "otra_amenaza"])
    expect(coverage.filter((item) => item.covered).map((item) => item.code)).toEqual(["sismo", "derrame"])
    expect(coverage.filter((item) => !item.covered)).toHaveLength(5)
  })

  it("con todos cubiertos no bloquea ni pide justificación", () => {
    expect(assessMissingScenarios(ALL_CODES, null)).toEqual({ missing: [], blocker: null })
  })

  it("si falta alguno bloquea hasta que haya una justificación de 15 caracteres", () => {
    const types = ALL_CODES.filter((code) => code !== "calor_extremo")
    const withoutText = assessMissingScenarios(types, "")
    expect(withoutText.missing.map((item) => item.code)).toEqual(["calor_extremo"])
    expect(withoutText.blocker).toContain("calor extremo")
    expect(assessMissingScenarios(types, "no aplica").blocker).not.toBeNull()
    expect(assessMissingScenarios(types, "   no aplica   ").blocker).not.toBeNull()
    expect(assessMissingScenarios(types, "La faena es subterránea y no hay exposición solar.").blocker).toBeNull()
  })
})

describe("VEP = P × C", () => {
  it("el producto de probabilidad y consecuencia (1, 2 o 4) vale 1, 2, 4, 8 o 16", () => {
    expect(vepFromRisk(1, 1)).toBe(1)
    expect(vepFromRisk(2, 4)).toBe(8)
    expect(vepFromRisk(4, 4)).toBe(16)
  })
  it("sin P o sin C, o con un producto fuera de la escala, no hay VEP", () => {
    expect(vepFromRisk(null, 4)).toBeNull()
    expect(vepFromRisk(2, undefined)).toBeNull()
    expect(vepFromRisk(3, 3)).toBeNull()
  })
})

describe("participantes del simulacro (RIE-14)", () => {
  it("con nómina, la cantidad no baja de las personas nombradas", () => {
    const people = [{ workerId: "a", name: "A" }, { workerId: null, name: "Bombero" }]
    expect(resolveParticipantsCount(people, 1)).toBe(2)
    expect(resolveParticipantsCount(people, 10)).toBe(10)
    expect(resolveParticipantsCount(people, null)).toBe(2)
  })
  it("sin nómina queda lo declarado, o nada", () => {
    expect(resolveParticipantsCount([], 25)).toBe(25)
    expect(resolveParticipantsCount([], undefined)).toBeNull()
  })
})
