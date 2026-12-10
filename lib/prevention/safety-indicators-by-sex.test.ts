import { describe, expect, it } from "vitest"
import { activeDaysInMonth, buildSexRates, computeDenominatorsBySex } from "./safety-indicators-by-sex"

describe("GOB-06: dotación y horas por sexo", () => {
  it("cuenta la unión de contratos del mes, no la suma", () => {
    const days = activeDaysInMonth([
      { startsOn: "2026-12-01", endsOn: "2026-12-20", listedActive: false, finiquitado: true },
      { startsOn: "2026-12-15", endsOn: null, listedActive: true, finiquitado: false },
    ], 2026, 12)
    expect(days).toBe(31)
  })

  it("ignora un contrato finiquitado sin fecha de término fuera del listado de activos", () => {
    expect(activeDaysInMonth([{ startsOn: "2025-01-01", endsOn: null, listedActive: false, finiquitado: true }], 2026, 12)).toBe(0)
  })

  it("usa el sexo del contrato cuando el padrón no lo tiene y deja aparte a quien no tiene ninguno", () => {
    const open = { startsOn: "2025-01-01", endsOn: null, listedActive: true, finiquitado: false }
    const result = computeDenominatorsBySex([
      { workerId: "a", sex: null, contracts: [{ ...open, sex: "F" }] },
      { workerId: "b", sex: "male", contracts: [open] },
      { workerId: "c", sex: null, contracts: [open] },
    ], 2026, 12, 930)
    expect(result.female.workerCount).toBe(1)
    expect(result.male.workerCount).toBe(1)
    expect(result.unspecifiedCount).toBe(1)
    expect(result.female.workedHours).toBe(310)
  })

  it("con menos de 5 personas no publica la tasa y sin dato no inventa dotación", () => {
    const rates = buildSexRates([{ workerCountFemale: null, workerCountMale: 4, workedHoursFemale: null, workedHoursMale: 800 }], [])
    expect(rates.find((row) => row.sex === "female")).toMatchObject({ workerAverage: null, accidentabilityRate: null, smallGroup: false })
    expect(rates.find((row) => row.sex === "male")).toMatchObject({ smallGroup: true, frequencyRate: null })
  })
})
