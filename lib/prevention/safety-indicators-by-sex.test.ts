import { describe, expect, it } from "vitest"
import { calculateCanonicalIndicatorPeriod, type ControlledIndicatorDenominator } from "./safety-indicators-calc"
import { activeDaysInMonth, buildSexRates, computeDenominatorsBySex, type SexCaseRow, type SexDenominatorMonth } from "./safety-indicators-by-sex"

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
    const rates = buildSexRates([{ month: 12, status: "approved", workerCountFemale: null, workerCountMale: 4, workedHoursFemale: null, workedHoursMale: 800 }], [])
    expect(rates.find((row) => row.sex === "female")).toMatchObject({ workerAverage: null, accidentabilityRate: null, smallGroup: false })
    expect(rates.find((row) => row.sex === "male")).toMatchObject({ smallGroup: true, frequencyRate: null })
  })
})

/** Una faena en un mes: por omisión aprobado y sin cifras. */
function denominator(over: Partial<SexDenominatorMonth> & Pick<SexDenominatorMonth, "month">): SexDenominatorMonth {
  return { status: "approved", workerCountFemale: null, workerCountMale: null, workedHoursFemale: null, workedHoursMale: null, ...over }
}

function accident(sex: "female" | "male", over: Partial<SexCaseRow> = {}): SexCaseRow {
  return { sex, eventType: "work_accident", inclusionStatus: "included", sexApplies: true, ...over }
}

function ratesOf(rows: SexDenominatorMonth[], cases: SexCaseRow[] = []) {
  const rates = buildSexRates(rows, cases)
  const female = rates.find((row) => row.sex === "female")
  const male = rates.find((row) => row.sex === "male")
  if (!female || !male) throw new Error("buildSexRates debe devolver una fila por sexo")
  return { female, male }
}

describe("GOB-06: la dotación por sexo suma las faenas de cada mes", () => {
  // Dos faenas (A y B), dos meses. Dotación mensual por sexo = A + B del mes.
  const twoFaenas: SexDenominatorMonth[] = [
    denominator({ month: 1, workerCountFemale: 3, workerCountMale: 20, workedHoursFemale: 500, workedHoursMale: 3000 }), // A, enero
    denominator({ month: 1, workerCountFemale: 5, workerCountMale: 30, workedHoursFemale: 800, workedHoursMale: 4500 }), // B, enero
    denominator({ month: 2, workerCountFemale: 4, workerCountMale: 20, workedHoursFemale: 600, workedHoursMale: 3200 }), // A, febrero
    denominator({ month: 2, workerCountFemale: 6, workerCountMale: 30, workedHoursFemale: 700, workedHoursMale: 4300 }), // B, febrero
  ]

  it("promedia los MESES, no las filas faena-mes: enero 8 y febrero 10 mujeres dan 9, no 4,5", () => {
    const { female, male } = ratesOf(twoFaenas)
    expect(female.workerAverage).toBe(9)
    expect(female.monthsWithData).toBe(2)
    expect(female.workedHours).toBe(2600)
    expect(male.workerAverage).toBe(50)
    expect(male.monthsWithData).toBe(2)
    expect(male.workedHours).toBe(15000)
  })

  it("las tasas salen de la dotación sumada: la accidentabilidad no se duplica", () => {
    const { female, male } = ratesOf(twoFaenas, [accident("female"), accident("female"), accident("male")])
    expect(female.cases).toBe(2)
    expect(female.accidentabilityRate).toBeCloseTo((2 / 9) * 100, 6)
    expect(female.frequencyRate).toBeCloseTo((2 / 2600) * 1_000_000, 6)
    expect(male.accidentabilityRate).toBeCloseTo((1 / 50) * 100, 6)
    expect(male.frequencyRate).toBeCloseTo((1 / 15000) * 1_000_000, 6)
  })

  it("un grupo de seis mujeres repartido en dos faenas de tres no se rotula «grupo pequeño»", () => {
    const { female } = ratesOf([
      denominator({ month: 3, workerCountFemale: 3, workedHoursFemale: 400 }),
      denominator({ month: 3, workerCountFemale: 3, workedHoursFemale: 400 }),
    ], [accident("female")])
    expect(female.workerAverage).toBe(6)
    expect(female.smallGroup).toBe(false)
    expect(female.accidentabilityRate).toBeCloseTo((1 / 6) * 100, 6)
  })

  it("el umbral de grupo pequeño se mide sobre la suma de las faenas: dos faenas de dos personas siguen siendo cuatro", () => {
    const { female } = ratesOf([
      denominator({ month: 3, workerCountFemale: 2, workedHoursFemale: 300 }),
      denominator({ month: 3, workerCountFemale: 2, workedHoursFemale: 300 }),
    ], [accident("female")])
    expect(female.workerAverage).toBe(4)
    expect(female).toMatchObject({ smallGroup: true, accidentabilityRate: null, frequencyRate: null })
  })

  it("una faena que no cubre todos los meses suma sólo en los meses que tiene: 8 + 4 dan 6", () => {
    const { female } = ratesOf([
      denominator({ month: 1, workerCountFemale: 4, workedHoursFemale: 100 }), // A
      denominator({ month: 1, workerCountFemale: 4, workedHoursFemale: 100 }), // B
      denominator({ month: 2, workerCountFemale: 4, workedHoursFemale: 100 }), // sólo A
    ])
    expect(female.workerAverage).toBe(6)
    expect(female.monthsWithData).toBe(2)
    expect(female.workedHours).toBe(300)
  })

  it("coincide con el motor canónico: mujeres + hombres suman su dotación promedio y sus horas", () => {
    const rows = [
      ...twoFaenas,
      denominator({ month: 3, status: "draft", workerCountFemale: 2, workerCountMale: 10, workedHoursFemale: 250, workedHoursMale: 1250 }),
      denominator({ month: 3, status: "rejected", workerCountFemale: 90, workerCountMale: 90, workedHoursFemale: 9000, workedHoursMale: 9000 }),
    ]
    const canonicalRows: ControlledIndicatorDenominator[] = rows.map((row, index) => ({
      id: `den-${index}`,
      worksiteId: index % 2 === 0 ? "ws-a" : "ws-b",
      year: 2026,
      month: row.month,
      workerCount: (row.workerCountFemale ?? 0) + (row.workerCountMale ?? 0),
      workedHours: (row.workedHoursFemale ?? 0) + (row.workedHoursMale ?? 0),
      status: row.status as ControlledIndicatorDenominator["status"],
      reconciliationStatus: "matched",
      version: 1,
    }))
    const canonical = calculateCanonicalIndicatorPeriod({ year: 2026, startMonth: 1, endMonth: 12, events: [], cases: [], denominators: canonicalRows })
    const { female, male } = ratesOf(rows)
    expect(canonical.workerAverage).not.toBeNull()
    expect((female.workerAverage ?? 0) + (male.workerAverage ?? 0)).toBeCloseTo(canonical.workerAverage ?? 0, 9)
    expect(female.workedHours + male.workedHours).toBeCloseTo(canonical.workedHours, 6)
  })
})

describe("GOB-06: un denominador rechazado no es dato", () => {
  it("no suma dotación ni horas, y un mes con sólo filas rechazadas no cuenta como mes con dato", () => {
    const { female, male } = ratesOf([
      denominator({ month: 1, workerCountFemale: 6, workerCountMale: 10, workedHoursFemale: 900, workedHoursMale: 1500 }),
      denominator({ month: 1, status: "rejected", workerCountFemale: 20, workerCountMale: 40, workedHoursFemale: 3000, workedHoursMale: 6000 }),
      denominator({ month: 2, status: "rejected", workerCountFemale: 999, workerCountMale: 999, workedHoursFemale: 99_999, workedHoursMale: 99_999 }),
    ])
    expect(female).toMatchObject({ workerAverage: 6, workedHours: 900, monthsWithData: 1 })
    expect(male).toMatchObject({ workerAverage: 10, workedHours: 1500, monthsWithData: 1 })
  })

  it("si todos los denominadores están rechazados no hay dotación: sin dato, no un cero", () => {
    const { female, male } = ratesOf([
      denominator({ month: 1, status: "rejected", workerCountFemale: 8, workerCountMale: 30, workedHoursFemale: 700, workedHoursMale: 4000 }),
    ], [accident("female"), accident("male")])
    for (const row of [female, male]) {
      expect(row).toMatchObject({ workerAverage: null, workedHours: 0, monthsWithData: 0, smallGroup: false, accidentabilityRate: null, frequencyRate: null })
    }
  })

  it("el borrador y el pendiente de revisión sí cuentan: el motor canónico sólo avisa que no están aprobados", () => {
    const { female } = ratesOf([
      denominator({ month: 1, status: "draft", workerCountFemale: 6, workedHoursFemale: 500 }),
      denominator({ month: 2, status: "pending_review", workerCountFemale: 8, workedHoursFemale: 600 }),
      denominator({ month: 3, status: "approved", workerCountFemale: 10, workedHoursFemale: 700 }),
    ])
    expect(female).toMatchObject({ workerAverage: 8, workedHours: 1800, monthsWithData: 3 })
  })
})

describe("GOB-06: datos incompletos, sin inventar ni descartar en silencio", () => {
  it("una faena sin cifras por sexo no aporta un cero: el mes cuenta por las faenas que sí las tienen", () => {
    const { female, male } = ratesOf([
      denominator({ month: 1 }), // A, sin cifras por sexo
      denominator({ month: 1, workerCountFemale: 6, workerCountMale: 20, workedHoursFemale: 500, workedHoursMale: 2000 }), // B
      denominator({ month: 2 }), // A y nadie más: el mes no tiene dato
    ])
    expect(female).toMatchObject({ workerAverage: 6, monthsWithData: 1, workedHours: 500 })
    expect(male).toMatchObject({ workerAverage: 20, monthsWithData: 1, workedHours: 2000 })
  })

  it("un denominador sin mes válido aborta con un mensaje en vez de juntarse con los demás", () => {
    const valid = denominator({ month: 1, workerCountFemale: 6, workedHoursFemale: 500 })
    expect(() => buildSexRates([valid, denominator({ month: 13, workerCountFemale: 6 })], [])).toThrow(/sin un mes válido \(13\)/)
    expect(() => buildSexRates([valid, denominator({ month: Number.NaN, workerCountFemale: 6 })], [])).toThrow(/sin un mes válido/)
  })

  it("sólo cuentan los accidentes del trabajo incluidos en tasas, del sexo que corresponde", () => {
    const { female, male } = ratesOf(
      [denominator({ month: 1, workerCountFemale: 10, workerCountMale: 10, workedHoursFemale: 1000, workedHoursMale: 1000 })],
      [
        accident("female"),
        accident("female", { inclusionStatus: "pending" }),
        accident("female", { inclusionStatus: "excluded" }),
        accident("female", { eventType: "dangerous_incident" }),
        accident("female", { sexApplies: false }),
        accident("male", { inclusionStatus: null }),
        { sex: null, eventType: "work_accident", inclusionStatus: "included", sexApplies: true },
        { sex: "other", eventType: "work_accident", inclusionStatus: "included", sexApplies: true },
      ],
    )
    expect(female.cases).toBe(1)
    expect(male.cases).toBe(0)
  })
})
