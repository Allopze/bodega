import { describe, expect, it } from "vitest"
import { listPdtpExecutionConnectors } from "@/lib/services/pdtp/connectors"
import { describePdtpActivitySummary, describePdtpGoal, describePdtpWhen } from "./activity-summary"
import { proofLabel } from "./creator-copy"
import { frequencyPresetOf, repeatedPeopleGoalWarning, scheduleChoiceOf, scheduleChoicePatch, scheduleForPeopleGoal } from "./schedule-choice"

describe("una actividad en una frase", () => {
  it("quién responde, para cuándo y qué meta", () => {
    expect(describePdtpActivitySummary({
      responsible: "Equipo de Prevención",
      when: describePdtpWhen({ version: 1, kind: "one_time", date: "2027-09-30" }),
      goal: describePdtpGoal({ indicatorMode: "coverage", targetValue: 90, subjectSource: "trabajadores_capacidad", capabilityNames: ["Conduce vehículos"] }),
    })).toBe("Responde Equipo de Prevención · Hasta el 30-09-2027 · Meta 90 % de las personas con «Conduce vehículos»")
  })

  it("lo que falta no se nombra", () => {
    expect(describePdtpActivitySummary({ responsible: " ", when: null, goal: null })).toBe("")
    expect(describePdtpActivitySummary({ responsible: "Jefatura", when: null, goal: null })).toBe("Responde Jefatura")
  })

  it("dice cada calendario en palabras", () => {
    const base = { version: 1 as const, kind: "recurring" as const, startDate: "2027-01-01", endDate: "2027-12-31" }
    expect(describePdtpWhen({ ...base, every: 1, unit: "month" }, { occurrences: 12 })).toBe("Cada mes: 12 veces en el programa")
    expect(describePdtpWhen({ ...base, every: 3, unit: "month" })).toBe("Cada 3 meses")
    expect(describePdtpWhen({ ...base, every: 1, unit: "year" }, { occurrences: 1 })).toBe("Una vez al año: 1 vez en el programa")
    expect(describePdtpWhen({ ...base, every: 1, unit: "week", weekdays: [3, 1] })).toBe("Cada semana, lunes y miércoles")
    expect(describePdtpWhen({ version: 1, kind: "event", triggerConnectorKey: "worker", triggerEventKey: "worker_created", dueValue: 1, dueUnit: "day" }, { eventLabel: "Ingreso de trabajador" }))
      .toBe("Cuando ocurra «Ingreso de trabajador», en 1 día")
    expect(describePdtpWhen({ version: 1, kind: "on_demand", dueValue: 24, dueUnit: "hour" })).toBe("Cuando se necesite, en 24 horas")
    expect(describePdtpWhen({ version: 1, kind: "legacy_grid" })).toBeNull()
    expect(describePdtpWhen(null)).toBeNull()
  })

  it("sólo una cobertura tiene meta", () => {
    expect(describePdtpGoal({ indicatorMode: "planned_vs_completed", targetValue: null, subjectSource: null })).toBeNull()
    expect(describePdtpGoal({ indicatorMode: "coverage", targetValue: 87.5, subjectSource: "dotacion" })).toBe("Meta 87,5 % de la dotación")
  })
})

describe("«¿Para cuándo?»", () => {
  const untouched = { scheduleMode: "scheduled" as const, scheduleKind: "recurring" as const, scheduleTouched: false, oneTimeDate: "" }

  it("sin contestar no hay respuesta elegida; al elegir, se traduce a lo que se guarda y vuelve", () => {
    expect(scheduleChoiceOf(untouched)).toBeNull()
    for (const choice of ["deadline", "repeat", "on_demand", "event"] as const) {
      expect(scheduleChoiceOf({ ...untouched, ...scheduleChoicePatch(choice) })).toBe(choice)
    }
  })

  it("una meta de personas propone una sola fecha límite y lo dice", () => {
    const result = scheduleForPeopleGoal(untouched, "2027-12-31")
    expect(result.patch).toEqual({ scheduleMode: "scheduled", scheduleKind: "one_time", scheduleTouched: true, oneTimeDate: "2027-12-31" })
    expect(result.notice).toContain("31-12-2027")
    expect(result.repeats).toBe(false)
  })

  it("si ya eligió que se repite no se le cambia nada: se avisa", () => {
    expect(scheduleForPeopleGoal({ ...untouched, scheduleTouched: true }, "2027-12-31")).toEqual({ patch: null, notice: null, repeats: true })
    expect(repeatedPeopleGoalWarning("90")).toContain("el 90 %")
  })

  it("con fecha límite, a demanda o por evento no hay nada que avisar", () => {
    for (const choice of ["deadline", "on_demand", "event"] as const) {
      expect(scheduleForPeopleGoal({ ...untouched, ...scheduleChoicePatch(choice), oneTimeDate: "2027-05-01" }, "2027-12-31")).toEqual({ patch: null, notice: null, repeats: false })
    }
  })

  it("reconoce los intervalos habituales", () => {
    expect(frequencyPresetOf(3, "month")).toBe("quarter")
    expect(frequencyPresetOf(2, "week")).toBe("custom")
  })
})

it("todo destino tiene su frase «Con …»", () => {
  for (const connector of listPdtpExecutionConnectors()) {
    expect(proofLabel(connector)).toMatch(/^Con (un|una|el|la) /)
  }
})
