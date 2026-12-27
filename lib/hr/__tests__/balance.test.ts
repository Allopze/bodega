import { describe, expect, it } from "vitest"
import {
  accruedVacationDays, completedYears, computeVacationBalance, days360, progressiveDaysPerYear,
  type BalanceAbsenceInput, type BalanceEntryInput,
} from "../balance"

const opening = (days: number, effectiveOn = "2026-12-01", bucket: "normal" | "progresivo" = "normal"): BalanceEntryInput =>
  ({ bucket, kind: "apertura", days, effectiveOn })
const taken = (businessDays: number, extra: Partial<BalanceAbsenceInput> = {}): BalanceAbsenceInput =>
  ({ bucket: "normal", status: "aprobada", businessDays, inOpening: false, ...extra })
const balance = (entries: BalanceEntryInput[], absences: BalanceAbsenceInput[] = [], asOf = "2026-12-01") =>
  computeVacationBalance({ workerId: "w1", asOf, source: "chome", entries, absences })

describe("devengo", () => {
  it("cuenta meses de 30 días sin recortar el 31, como Talana", () => {
    expect(days360("2026-03-31", "2026-09-30")).toBe(179)
    expect(accruedVacationDays("2026-03-31", "2026-09-30")).toBeCloseTo(7.458, 3)
  })
  it("un año completo son 15 días", () => {
    expect(accruedVacationDays("2025-12-26", "2026-12-26")).toBe(15)
  })
  it("nunca es negativo", () => {
    expect(accruedVacationDays("2026-12-26", "2026-01-01")).toBe(0)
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
    expect(progressiveDaysPerYear({ seniorityOn: "2023-01-01", priorYears: null, asOf: "2026-01-01" })).toBe(0)
  })
  it("los años se cumplen en el aniversario, también el 29 de febrero", () => {
    expect(completedYears("2024-02-29", "2025-02-28")).toBe(0)
    expect(completedYears("2024-02-29", "2025-03-01")).toBe(1)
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
  it("sin saldo inicial no inventa uno", () => {
    expect(balance([]).known).toBe(false)
  })
})
