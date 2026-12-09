import { describe, expect, it } from "vitest"
import { DIFFERENTIATED_MEASURE_MIN, hasDifferentiatedMeasure, requiresResidual, residualColumns, residualOf, SENSITIVE_GROUP_LABEL, SENSITIVE_GROUPS } from "./entry-extras"
import { isManualLoadRisk, MANUAL_LOAD_HELPER, MANUAL_LOAD_LIMITS } from "./manual-load"

describe("riesgo residual", () => {
  it("se clasifica con la misma metodología que el inicial y se traduce al nivel que lee el mapa", () => {
    expect(residualOf(1, 2)).toEqual({ classification: "tolerable", magnitude: 2, level: "low" })
    expect(residualOf(2, 2)).toMatchObject({ classification: "moderate", level: "medium" })
    expect(residualOf(4, 2)).toMatchObject({ classification: "important", level: "high" })
    expect(residualOf(4, 4)).toMatchObject({ classification: "intolerable", level: "critical" })
    expect(residualOf(3, 2)).toBeNull()
    expect(residualOf(null, 2)).toBeNull()
  })
  it("las columnas guardan dimensiones, magnitud y nivel; sin P o C se vacían", () => {
    expect(residualColumns(1, 2)).toEqual({ residualDimensions: { probability: 1, consequence: 2, classification: "tolerable" }, residualScore: 2, residualLevel: "low" })
    expect(residualColumns(null, null)).toEqual({ residualDimensions: null, residualScore: null, residualLevel: null })
    expect(residualColumns(1, null).residualLevel).toBeNull()
  })
  it("sólo Importante e Intolerable lo exigen", () => {
    expect(["tolerable", "moderate", "important", "intolerable", null].map((value) => requiresResidual(value as never))).toEqual([false, false, true, true, false])
  })
})

describe("grupos sensibles", () => {
  it("cada grupo tiene su etiqueta en español", () => {
    expect(SENSITIVE_GROUPS.map((group) => SENSITIVE_GROUP_LABEL[group])).toEqual(["Embarazo o lactancia", "Menores de 18 años", "Personas con discapacidad", "Personas adultas mayores", "Otro grupo especialmente sensible"])
  })
  it("la medida diferenciada se exige sólo si hay grupos y tiene el mínimo de caracteres", () => {
    expect(hasDifferentiatedMeasure([], null)).toBe(true)
    expect(hasDifferentiatedMeasure(undefined, null)).toBe(true)
    expect(hasDifferentiatedMeasure(["otro"], null)).toBe(false)
    expect(hasDifferentiatedMeasure(["otro"], " ".repeat(10))).toBe(false)
    expect(hasDifferentiatedMeasure(["otro"], "a".repeat(DIFFERENTIATED_MEASURE_MIN))).toBe(true)
  })
})

describe("carga manual (§6.4 de la skill)", () => {
  it("los topes citan los artículos 211-H, 211-J y 211-I", () => {
    expect(MANUAL_LOAD_LIMITS.map((limit) => limit.article)).toEqual(["art. 211-H del Código del Trabajo", "art. 211-J del Código del Trabajo", "art. 211-I del Código del Trabajo"])
    expect(MANUAL_LOAD_HELPER).toContain("Máximo 25 kg")
    expect(MANUAL_LOAD_HELPER).toContain("20 kg para menores de 18 años y mujeres")
    expect(MANUAL_LOAD_HELPER).toContain("Prohibida la carga y descarga manual para la mujer embarazada")
  })
  it("se sugiere sólo para el factor Ergonómico con texto de manejo manual", () => {
    const base = { riskFactor: "Ergonómico", hazard: "Levantamiento de sacos", risk: null, probableDamage: null, task: null }
    expect(isManualLoadRisk(base)).toBe(true)
    expect(isManualLoadRisk({ ...base, riskFactor: "Mecánico" })).toBe(false)
    expect(isManualLoadRisk({ ...base, hazard: "Postura sostenida" })).toBe(false)
    expect(isManualLoadRisk({ ...base, riskFactor: null })).toBe(false)
  })
})
