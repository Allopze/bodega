import { describe, expect, it } from "vitest"
import {
  KARIN_DERIVATION_DAYS,
  KARIN_INVESTIGATION_DAYS,
  currentKarinSemester,
  daysBetween,
  karinCaseStage,
  karinCountdown,
  karinDeadlineInstants,
  karinAwaitsDerivation,
  karinDeadlines,
  karinDerivationOverdue,
  karinListCountdown,
  karinNextAction,
  karinSemesterOf,
  previousKarinSemester,
} from "./karin"

const open = { status: "abierto", derivedToDtAt: null, reportSentToDtAt: null, closedAt: null }

describe("F102: «Derivar a la IT hasta» solo mientras el caso espera esa decisión", () => {
  it("un caso recién recibido espera derivar o investigar", () => {
    expect(karinAwaitsDerivation(open)).toBe(true)
  })

  it("derivado, en investigación, con informe enviado a la DT o cerrado ya no tiene esa fecha pendiente", () => {
    expect(karinAwaitsDerivation({ ...open, derivedToDtAt: "2026-06-12T03:00:00.000Z" })).toBe(false)
    expect(karinAwaitsDerivation({ ...open, status: "en_investigacion" })).toBe(false)
    expect(karinAwaitsDerivation({ ...open, status: "en_investigacion", reportSentToDtAt: "2026-06-20T03:00:00.000Z" })).toBe(false)
    expect(karinAwaitsDerivation({ ...open, status: "cerrado", closedAt: "2026-06-25T03:00:00.000Z", reportSentToDtAt: "2026-06-20T03:00:00.000Z" })).toBe(false)
    expect(karinAwaitsDerivation({ ...open, status: "archivado" })).toBe(false)
  })
})

describe("plazos de Ley Karin", () => {
  it("fija 30 días de investigación y 3 de derivación", () => {
    expect(KARIN_INVESTIGATION_DAYS).toBe(30)
    expect(KARIN_DERIVATION_DAYS).toBe(3)
  })

  it("cuenta desde la recepción, con borde de mes", () => {
    expect(karinDeadlines("2026-01-15")).toEqual({ derivationDueOn: "2026-01-18", investigationDueOn: "2026-02-14" })
    expect(karinDeadlines("2026-02-27").derivationDueOn).toBe("2026-03-02")
  })

  it("cruza el fin de año y respeta el año bisiesto", () => {
    expect(karinDeadlines("2026-12-30")).toEqual({ derivationDueOn: "2027-01-02", investigationDueOn: "2027-01-29" })
    expect(karinDeadlines("2028-02-28").derivationDueOn).toBe("2028-03-02")
  })

  it("usa el día de Chile de un instante: 23:30 en Chile ya es el día siguiente en UTC", () => {
    // 31 dic 2026 23:30 hora de verano de Chile (UTC-3) = 1 ene 2027 02:30 UTC.
    expect(karinDeadlines("2027-01-01T02:30:00.000Z").investigationDueOn).toBe("2027-01-30")
    // El timestamptz que devuelve la base también.
    expect(karinDeadlines("2027-01-01 02:30:00+00").investigationDueOn).toBe("2027-01-30")
  })

  it("guarda los plazos como el inicio del día de vencimiento en Chile", () => {
    const { investigationDueAt, derivationDueAt } = karinDeadlineInstants("2026-06-10")
    expect(derivationDueAt).toBe("2026-06-13T04:00:00.000Z")
    expect(investigationDueAt).toBe("2026-07-10T04:00:00.000Z")
  })

  it("calcula días entre fechas planas", () => {
    expect(daysBetween("2026-02-28", "2026-03-01")).toBe(1)
    expect(daysBetween("2026-03-05", "2026-03-01")).toBe(-4)
  })
})

describe("cuenta regresiva", () => {
  it("dice cuántos días quedan, hoy y cuántos van vencidos", () => {
    expect(karinCountdown("2026-03-10", "2026-03-01")).toEqual({ days: 9, overdue: false, label: "Quedan 9 días" })
    expect(karinCountdown("2026-03-02", "2026-03-01").label).toBe("Quedan 1 día")
    expect(karinCountdown("2026-03-01", "2026-03-01")).toMatchObject({ days: 0, overdue: false, label: "Vence hoy" })
    expect(karinCountdown("2026-02-27", "2026-03-01")).toMatchObject({ days: -2, overdue: true, label: "Vencido hace 2 días" })
  })

  it("la lista sólo cuenta los 30 días de un caso Ley Karin que sigue en curso", () => {
    const base = { ...open, category: "ley_karin", investigationDueAt: "2026-07-10T04:00:00.000Z" }
    expect(karinListCountdown(base, "2026-07-01")?.label).toBe("Quedan 9 días")
    expect(karinListCountdown({ ...base, status: "en_investigacion" }, "2026-07-11")?.overdue).toBe(true)
    expect(karinListCountdown({ ...base, derivedToDtAt: "2026-06-12T04:00:00.000Z" }, "2026-07-01")).toBeNull()
    expect(karinListCountdown({ ...base, closedAt: "2026-06-20T04:00:00.000Z" }, "2026-07-01")).toBeNull()
    expect(karinListCountdown({ ...base, category: "investigacion_interna" }, "2026-07-01")).toBeNull()
    expect(karinListCountdown({ ...base, investigationDueAt: null }, "2026-07-01")).toBeNull()
  })

  it("avisa que la derivación venció sólo mientras el caso sigue recibido", () => {
    const row = { ...open, derivationDueAt: "2026-06-13T04:00:00.000Z" }
    expect(karinDerivationOverdue(row, "2026-06-13")).toBe(false)
    expect(karinDerivationOverdue(row, "2026-06-14")).toBe(true)
    expect(karinDerivationOverdue({ ...row, status: "en_investigacion" }, "2026-06-14")).toBe(false)
  })
})

describe("etapas", () => {
  it("recorre las cinco etapas según lo registrado", () => {
    expect(karinCaseStage(open)).toBe("recibida")
    expect(karinCaseStage({ ...open, derivedToDtAt: "x" })).toBe("derivada_it")
    expect(karinCaseStage({ ...open, status: "en_investigacion" })).toBe("investigacion_interna")
    expect(karinCaseStage({ ...open, status: "en_investigacion", reportSentToDtAt: "x" })).toBe("informe_dt")
    expect(karinCaseStage({ ...open, status: "en_investigacion", reportSentToDtAt: "x", closedAt: "x" })).toBe("cerrada")
    expect(karinCaseStage({ ...open, status: "cerrado" })).toBe("cerrada")
  })

  it("dice qué falta con un verbo en infinitivo", () => {
    expect(karinNextAction("recibida")).toBe("Derivar a la IT o iniciar la investigación")
    expect(karinNextAction("investigacion_interna")).toBe("Enviar el informe a la DT")
    expect(karinNextAction("informe_dt")).toBe("Cerrar el caso")
    expect(karinNextAction("cerrada")).toBeNull()
  })
})

describe("semestres de la difusión de canales", () => {
  it("S1 es enero a junio y S2 julio a diciembre, con los bordes", () => {
    expect(karinSemesterOf("2026-01-01")).toMatchObject({ period: "2026-S1", startsOn: "2026-01-01", endsOn: "2026-06-30" })
    expect(karinSemesterOf("2026-06-30").period).toBe("2026-S1")
    expect(karinSemesterOf("2026-07-01")).toMatchObject({ period: "2026-S2", startsOn: "2026-07-01", endsOn: "2026-12-31" })
    expect(karinSemesterOf("2026-12-31").period).toBe("2026-S2")
  })

  it("el semestre actual sale del día de Chile y el anterior cruza el año", () => {
    expect(currentKarinSemester("2027-01-05").period).toBe("2027-S1")
    expect(previousKarinSemester(currentKarinSemester("2027-01-05")).period).toBe("2026-S2")
    expect(previousKarinSemester(currentKarinSemester("2026-09-01")).period).toBe("2026-S1")
  })
})
