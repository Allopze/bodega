import { describe, expect, it } from "vitest"
import {
  accruedVacationDays, completedYears, computeVacationBalance, isBeforeContract, progressiveCredits, progressiveDaysPerYear, roundDays,
  type BalanceAbsenceInput, type BalanceEntryInput,
} from "../balance"

const opening = (days: number, effectiveOn = "2026-12-01", bucket: "normal" | "progresivo" = "normal"): BalanceEntryInput =>
  ({ bucket, kind: "apertura", days, effectiveOn })
const taken = (businessDays: number, extra: Partial<BalanceAbsenceInput> = {}): BalanceAbsenceInput =>
  ({ bucket: "normal", status: "aprobada", businessDays, inOpening: false, ...extra })
const balance = (entries: BalanceEntryInput[], absences: BalanceAbsenceInput[] = [], asOf = "2026-12-01") =>
  computeVacationBalance({ workerId: "w1", asOf, source: "chome", seniorityOn: "2020-03-01", entries, absences })

describe("devengo", () => {
  /** En treintavos de mes, que es como se comparan con Talana. */
  const units = (since: string | null, from: string, to: string) => Math.round(accruedVacationDays({ since, from, to }) / 1.25 * 30)

  it("cuenta como Talana: el mes de cada persona parte el día en que entró", () => {
    // Lo que sumó Talana entre el 27-12-2026 y cada fecha, según el día del mes de la contratación.
    const from = "2026-12-27"
    expect(units("2019-06-10", from, "2027-01-15")).toBe(18)
    expect(units("2019-06-20", from, "2027-01-15")).toBe(19)
    expect(units("2019-06-02", from, "2027-03-05")).toBe(68)
    expect(units("2019-06-10", from, "2027-03-05")).toBe(66)
    expect(units("2019-06-29", from, "2027-03-05")).toBe(67)
    for (const since of ["2019-06-02", "2019-06-10", "2019-06-20", "2019-06-29"]) {
      expect(units(since, from, "2027-01-31")).toBe(34)
      expect(units(since, from, "2027-06-30")).toBe(183)
    }
    expect(accruedVacationDays({ since: "2019-06-10", from: "2026-03-31", to: "2026-09-30" })).toBeCloseTo(7.458, 3)
  })
  it("un año completo son 15 días", () => {
    expect(accruedVacationDays({ since: "2019-06-10", from: "2025-12-26", to: "2026-12-26" })).toBeCloseTo(15, 9)
    expect(accruedVacationDays({ since: null, from: "2025-12-26", to: "2026-12-26" })).toBe(15)
  })
  it("de un día al siguiente nunca baja, ni en los fines de mes", () => {
    for (const since of ["2020-02-29", "2021-01-30", "2021-01-31", "2021-05-15"]) {
      let previous = 0
      for (let day = Date.UTC(2026, 11, 27); day <= Date.UTC(2028, 2, 5); day += 86_400_000) {
        const accrued = accruedVacationDays({ since, from: "2026-12-27", to: new Date(day).toISOString().slice(0, 10) })
        expect(accrued).toBeGreaterThanOrEqual(previous - 1e-9)
        previous = accrued
      }
    }
  })
  it("no gana días antes de entrar ni hacia atrás", () => {
    expect(units("2026-12-26", "2026-12-26", "2026-01-01")).toBe(0)
    expect(units("2027-01-01", "2026-12-01", "2027-02-01")).toBe(30)
    // Unas vacaciones de antes del saldo inicial no le restan el tiempo que pasó hasta él.
    expect(units("2020-03-01", "2026-12-26", "2026-11-01")).toBe(0)
  })
})

describe("días progresivos (art. 68)", () => {
  it("parten a los 13 años de trabajo y suman uno cada tres", () => {
    const at = (asOf: string, priorYears: number | null = 0) => progressiveDaysPerYear({ seniorityOn: "2010-05-10", priorYears, asOf })
    expect(at("2023-05-09")).toBe(0)
    expect(at("2023-05-10")).toBe(1)
    expect(at("2026-05-10")).toBe(2)
  })
  it("acredita a lo más diez años de otros empleadores", () => {
    expect(progressiveDaysPerYear({ seniorityOn: "2023-01-01", priorYears: 25, asOf: "2026-01-01" })).toBe(1)
    expect(progressiveDaysPerYear({ seniorityOn: "2023-01-02", priorYears: 11, asOf: "2026-01-01" })).toBe(0)
    expect(progressiveDaysPerYear({ seniorityOn: "2023-01-01", priorYears: null, asOf: "2026-01-01" })).toBe(0)
  })
  it("los años se cumplen en el aniversario, también el 29 de febrero", () => {
    expect(completedYears("2024-02-29", "2025-02-28")).toBe(0)
    expect(completedYears("2024-02-29", "2025-03-01")).toBe(1)
  })
})

describe("abonos progresivos", () => {
  const credits = (seniorityOn: string | null, from: string, to: string, priorYears = 0) =>
    progressiveCredits({ seniorityOn, priorYears, from, to }).map((credit) => [credit.effectiveOn, credit.days])

  it("uno por año, el día del aniversario, después del saldo inicial y hasta hoy", () => {
    expect(credits("2010-05-15", "2026-12-01", "2028-05-15")).toEqual([["2027-05-15", 2], ["2028-05-15", 2]])
    // El del mismo día del saldo inicial ya venía en él, y el que todavía no llega no se abona.
    expect(credits("2010-05-15", "2027-05-15", "2028-05-14")).toEqual([])
  })
  it("no abona ceros ni a quien no tiene antigüedad anotada", () => {
    expect(credits("2020-05-15", "2026-12-01", "2030-01-01")).toEqual([])
    expect(credits(null, "2026-12-01", "2030-01-01")).toEqual([])
  })
  it("quien entró un 29 de febrero cumple el 1 de marzo, salvo en los bisiestos", () => {
    expect(credits("2012-02-29", "2026-12-01", "2028-12-31")).toEqual([["2027-03-01", 1], ["2028-02-29", 2]])
  })
})

describe("saldo de vacaciones", () => {
  it("suma el devengo desde el saldo inicial y descuenta lo aprobado", () => {
    const result = balance([opening(10)], [taken(5)], "2027-01-01")
    expect(result.normal).toMatchObject({ opening: 10, accrued: 1.25, taken: 5, available: 6.25 })
    expect(result.known).toBe(true)
  })
  it("no vuelve a restar lo que el saldo inicial ya traía descontado", () => {
    expect(balance([opening(10)], [taken(5, { inOpening: true })]).total).toBe(10)
  })
  it("una solicitud sin resolver no descuenta: se informa aparte", () => {
    const result = balance([opening(10)], [taken(3, { status: "solicitada" }), taken(4, { status: "rechazada" }), taken(2, { status: "anulada" })])
    expect(result.total).toBe(10)
    expect(result.pending).toBe(3)
  })
  it("los días progresivos llevan su propio saldo y no devengan", () => {
    const result = balance(
      [opening(10), opening(2, "2026-12-01", "progresivo"), { bucket: "progresivo", kind: "progresivo_anual", days: 1, effectiveOn: "2027-03-01" }],
      [taken(1, { bucket: "progresivo" })], "2027-03-01",
    )
    expect(result.progressive.available).toBe(2)
    expect(result.normal.available).toBe(13.75)
    expect(result.total).toBe(15.75)
  })
  it("un ajuste cuenta desde su fecha", () => {
    const entries: BalanceEntryInput[] = [opening(10), { bucket: "normal", kind: "ajuste", days: -2, effectiveOn: "2026-12-15" }]
    expect(balance(entries, [], "2026-12-01").total).toBe(10)
    expect(balance(entries, [], "2026-12-15").normal.adjustments).toBe(-2)
  })
  it("avisa cuando hay más de dos períodos acumulados", () => {
    expect(balance([opening(30)]).overTwoPeriods).toBe(false)
    expect(balance([opening(30.5)]).overTwoPeriods).toBe(true)
  })
  it("unas vacaciones son de un contrato anterior sólo si el saldo de éste partió en cero y son de antes", () => {
    const from = (reason: string | null) => [{ bucket: "normal", kind: "apertura", effectiveOn: "2026-06-01", reason }]
    const before = (reason: string | null, startsOn: string, vacationBucket = "normal") => isBeforeContract(from(reason), { vacationBucket, startsOn })
    expect(before("Contrato nuevo", "2026-05-31")).toBe(true)
    expect(before("Contrato nuevo", "2026-06-01")).toBe(false)
    expect(before("Contrato nuevo", "2026-05-31", "progresivo")).toBe(false)
    // El saldo que da Talana ya cuenta las de antes.
    expect(before(null, "2026-05-31")).toBe(false)
  })
  it("un saldo que redondea a cero no se muestra como «-0»", () => {
    expect(Object.is(roundDays(-0.001), 0)).toBe(true)
  })
  it("sin saldo inicial no inventa uno", () => {
    expect(balance([]).known).toBe(false)
  })
})
