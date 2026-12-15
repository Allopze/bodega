import { describe, expect, it } from "vitest"
import {
  addMonthsToPlainDate,
  assessDtRegistration,
  assessOrientationCourse,
  dtRegistrationDueOn,
  orientationCourseDueOn,
  validateElectionResults,
} from "@/lib/prevention/cphs-election"
import { formatNegligenceAgreement, isNegligenceAgreement } from "@/lib/prevention/cphs"

describe("registro del acta en la DT (15 días hábiles)", () => {
  it("salta fines de semana: elección un lunes sin feriados", () => {
    // 2026-03-02 es lunes; 15 hábiles después = viernes 2026-03-20 (3 semanas exactas).
    expect(dtRegistrationDueOn("2026-03-02")).toBe("2026-03-23")
  })

  it("cruza feriados: Viernes Santo 2026 (3 de abril; el Sábado Santo ya es no hábil)", () => {
    // Elección lunes 2026-03-30: sin feriados serían 2026-04-20; con el Viernes Santo, 2026-04-21.
    expect(dtRegistrationDueOn("2026-03-30")).toBe("2026-04-21")
  })

  it("elección en fin de semana cuenta desde el siguiente hábil", () => {
    expect(dtRegistrationDueOn("2026-03-07")).toBe(dtRegistrationDueOn("2026-03-06"))
  })

  it("pendiente, vencido y registrado dentro o fuera de plazo", () => {
    const dueOn = "2026-03-23"
    expect(assessDtRegistration({ dueOn, registeredOn: null, today: "2026-03-23" })).toMatchObject({ status: "pendiente", businessDaysLeft: 0, tone: "info" })
    expect(assessDtRegistration({ dueOn, registeredOn: null, today: "2026-03-20" })).toMatchObject({ status: "pendiente", businessDaysLeft: 1 })
    expect(assessDtRegistration({ dueOn, registeredOn: null, today: "2026-03-24" })).toMatchObject({ status: "vencido", businessDaysLeft: -1, tone: "danger" })
    expect(assessDtRegistration({ dueOn, registeredOn: "2026-03-23", today: "2026-04-01" }).status).toBe("en_plazo")
    expect(assessDtRegistration({ dueOn, registeredOn: "2026-03-24", today: "2026-04-01" }).status).toBe("fuera_de_plazo")
  })
})

describe("plazo de la DT con una fecha que no se puede leer", () => {
  // Regresión: una elección de dev con vencimiento "demo-1" colgaba el servidor
  // al abrir el comité ("demo-1" ordena después de "2026-…" y el conteo de días
  // hábiles no terminaba). Ahora la evaluación se degrada sin días contables.
  const sinPlazo = { status: "sin_plazo", label: "Plazo sin fecha válida", businessDaysLeft: null, tone: "warning" }

  it("degrada a sin_plazo cuando el vencimiento no es una fecha válida", () => {
    expect(assessDtRegistration({ dueOn: "demo-1", registeredOn: null, today: "2026-12-14" })).toEqual(sinPlazo)
    expect(assessDtRegistration({ dueOn: "2026-02-31", registeredOn: null, today: "2026-12-14" })).toEqual(sinPlazo)
    expect(assessDtRegistration({ dueOn: "", registeredOn: null, today: "2026-12-14" })).toEqual(sinPlazo)
  })

  it("no afirma «en plazo» ni «fuera de plazo» si el vencimiento es ilegible, aunque ya esté registrada", () => {
    expect(assessDtRegistration({ dueOn: "demo-1", registeredOn: "2026-03-20", today: "2026-12-14" })).toEqual(sinPlazo)
  })

  it("degrada también cuando el hoy recibido no es válido", () => {
    expect(assessDtRegistration({ dueOn: "2026-03-23", registeredOn: null, today: "mañana" })).toEqual(sinPlazo)
  })

  it("degrada si un vencimiento real queda más lejos del tope de conteo", () => {
    expect(assessDtRegistration({ dueOn: "1800-01-05", registeredOn: null, today: "2026-12-14" })).toEqual(sinPlazo)
  })

  it("al registrar, una fecha de elección inválida lanza en vez de guardar un plazo", () => {
    expect(() => dtRegistrationDueOn("demo-1")).toThrow(/Fecha inválida/)
    expect(() => dtRegistrationDueOn("2026-02-31")).toThrow(/Fecha inválida/)
  })
})

describe("curso de orientación (primer semestre del mandato)", () => {
  it("suma seis meses calendario y respeta el fin de mes", () => {
    expect(orientationCourseDueOn("2026-01-15")).toBe("2026-07-15")
    expect(addMonthsToPlainDate("2026-08-31", 6)).toBe("2027-02-28")
    expect(addMonthsToPlainDate("2026-11-30", 3)).toBe("2027-02-28")
  })

  it("sin archivo no se cumple aunque haya fecha", () => {
    expect(assessOrientationCourse({ startOn: "2026-01-15", courseOn: "2026-02-01", hasEvidence: false, today: "2026-02-10" }).status).toBe("pendiente")
    expect(assessOrientationCourse({ startOn: "2026-01-15", courseOn: "2026-02-01", hasEvidence: false, today: "2026-09-01" }).status).toBe("atrasado")
  })

  it("estados: pendiente, vence, atrasado y cumplido", () => {
    expect(assessOrientationCourse({ startOn: "2026-01-15", courseOn: null, hasEvidence: false, today: "2026-03-01" }).status).toBe("pendiente")
    expect(assessOrientationCourse({ startOn: "2026-01-15", courseOn: null, hasEvidence: false, today: "2026-06-20" })).toMatchObject({ status: "vence", dueOn: "2026-07-15" })
    expect(assessOrientationCourse({ startOn: "2026-01-15", courseOn: null, hasEvidence: false, today: "2026-07-16" }).status).toBe("atrasado")
    expect(assessOrientationCourse({ startOn: "2026-01-15", courseOn: "2026-03-01", hasEvidence: true, today: "2026-09-01" })).toMatchObject({ status: "cumplido", late: false })
    expect(assessOrientationCourse({ startOn: "2026-01-15", courseOn: "2026-08-01", hasEvidence: true, today: "2026-09-01" })).toMatchObject({ status: "cumplido", late: true })
  })
})

describe("resultados de la elección", () => {
  const ok = [{ workerId: "w1", name: "Ana", votes: 5, seat: "titular" as const }, { workerId: "w2", name: "Luis", votes: 3, seat: "suplente" as const }]
  it("acepta un resultado coherente", () => {
    expect(validateElectionResults({ eligibleVoters: 30, votesCast: 20, results: ok })).toBeNull()
  })
  it("rechaza más votos que votantes, repetidos y sumas imposibles", () => {
    expect(validateElectionResults({ eligibleVoters: 10, votesCast: 11, results: ok })).toMatch(/superar/)
    expect(validateElectionResults({ eligibleVoters: 30, votesCast: 20, results: [ok[0]!, ok[0]!] })).toMatch(/dos veces/)
    expect(validateElectionResults({ eligibleVoters: 30, votesCast: 6, results: ok })).toMatch(/suma de votos/)
    expect(validateElectionResults({ eligibleVoters: 30, votesCast: 6, results: [] })).toMatch(/al menos una/)
  })
})

describe("pronunciamiento sobre negligencia inexcusable", () => {
  it("se tipifica como acuerdo del acta y se reconoce", () => {
    const text = formatNegligenceAgreement({ decision: "no_hubo", subject: "Incidente INC-2026-0007", note: "Falla del equipo" })
    expect(isNegligenceAgreement(text)).toBe(true)
    expect(text).toContain("No hubo negligencia inexcusable")
    expect(isNegligenceAgreement("Revisar extintores")).toBe(false)
  })

  it("desde un sábado, con vencimiento el martes, quedan 2 días hábiles y no 1 (B3)", () => {
    // 2026-03-21 es sábado; lunes 23 y martes 24 son los días que quedan.
    expect(assessDtRegistration({ dueOn: "2026-03-24", registeredOn: null, today: "2026-03-21" })).toMatchObject({ status: "pendiente", businessDaysLeft: 2 })
    // Venció el lunes 23; visto el sábado 28 han corrido 4 días hábiles (24 a 27).
    expect(assessDtRegistration({ dueOn: "2026-03-23", registeredOn: null, today: "2026-03-28" })).toMatchObject({ status: "vencido", businessDaysLeft: -4 })
  })
})
