import { describe, expect, it } from "vitest"
import { absenceLabel, isHealthAbsence, isStatutoryKind, visibleAbsenceLabel } from "../catalog"
import { requestAbsenceSchema, registerAbsenceSchema } from "../schemas"
import { routeApproval, type ApprovalRouteInput } from "../routing"

const base: ApprovalRouteInput = {
  legalKind: null, balanceAfter: 5, requesterUserIds: ["yo"], manager: { userId: "jefa", absentToday: false }, worksiteApproverIds: ["admin1", "admin2"],
}

describe("a quién le toca resolver", () => {
  it("primero la jefatura directa", () => {
    expect(routeApproval(base)).toEqual({ level: "jefatura", userId: "jefa" })
  })
  it("sin jefatura, ausente hoy o si es quien pide, la faena", () => {
    expect(routeApproval({ ...base, manager: null })).toEqual({ level: "faena", userId: null })
    expect(routeApproval({ ...base, manager: { userId: "jefa", absentToday: true } }).level).toBe("faena")
    expect(routeApproval({ ...base, manager: { userId: "yo", absentToday: false } }).level).toBe("faena")
  })
  it("nadie resuelve lo suyo aunque tenga el permiso en la faena", () => {
    expect(routeApproval({ ...base, manager: null, worksiteApproverIds: ["yo"] })).toEqual({ level: "rrhh", userId: null })
    expect(routeApproval({ ...base, manager: null, worksiteApproverIds: ["yo", "admin1"] })).toEqual({ level: "faena", userId: "admin1" })
  })
  it("saldo negativo y permisos de ley van a Recursos Humanos", () => {
    expect(routeApproval({ ...base, balanceAfter: -0.25 }).level).toBe("rrhh")
    expect(routeApproval({ ...base, balanceAfter: 0 }).level).toBe("jefatura")
    expect(routeApproval({ ...base, balanceAfter: null, balanceMissing: true }).level).toBe("rrhh")
    expect(routeApproval({ ...base, legalKind: "matrimonio", balanceAfter: null }).level).toBe("rrhh")
  })
})

describe("qué se muestra", () => {
  it("una ausencia de salud es «Ausente» para quien no puede saberlo", () => {
    for (const absence of [
      { type: "licencia_medica" as const }, { type: "licencia_maternal" as const },
      { type: "permiso_con_goce" as const, legalKind: "salud" as const }, { type: "permiso_con_goce" as const, legalKind: "examenes_preventivos" as const },
    ]) {
      expect(isHealthAbsence(absence)).toBe(true)
      expect(visibleAbsenceLabel(absence, false)).toBe("Ausente")
      expect(visibleAbsenceLabel(absence, true)).not.toBe("Ausente")
    }
  })
  it("nombra vacaciones y permisos en palabras", () => {
    expect(visibleAbsenceLabel({ type: "vacaciones", vacationBucket: "normal" }, false)).toBe("Vacaciones")
    expect(absenceLabel({ type: "permiso_con_goce", legalKind: "matrimonio" })).toBe("Permiso: matrimonio o unión civil")
    expect(absenceLabel({ type: "permiso_sin_goce", legalKind: "otro" })).toBe("Permiso sin goce de sueldo")
  })
  it("los permisos de ley son los del plan", () => {
    expect(isStatutoryKind("vacunacion")).toBe(true)
    expect(isStatutoryKind("otro")).toBe(false)
    expect(isStatutoryKind("administrativo")).toBe(false)
  })
})

describe("entradas", () => {
  const vacation = { type: "vacaciones" as const, startsOn: "2027-01-04", endsOn: "2027-01-08" }
  it("acepta vacaciones sin más datos", () => {
    expect(requestAbsenceSchema.parse(vacation)).toMatchObject({ unit: "dias", bucket: "normal" })
  })
  it("desde el teléfono no se pide una licencia", () => {
    expect(requestAbsenceSchema.safeParse({ ...vacation, type: "licencia_medica" }).success).toBe(false)
  })
  it("rechaza fechas al revés, medio día sin jornada y permiso sin motivo", () => {
    expect(requestAbsenceSchema.safeParse({ ...vacation, endsOn: "2027-01-01" }).success).toBe(false)
    expect(requestAbsenceSchema.safeParse({ ...vacation, endsOn: vacation.startsOn, unit: "medio_dia" }).success).toBe(false)
    expect(requestAbsenceSchema.safeParse({ ...vacation, type: "permiso_con_goce" }).success).toBe(false)
    expect(requestAbsenceSchema.safeParse({ ...vacation, type: "permiso_con_goce", legalKind: "otro" }).success).toBe(false)
  })
  it("no deja escribir el motivo de una licencia", () => {
    const leave = { workerId: "w1", type: "licencia_medica" as const, startsOn: "2027-01-04", endsOn: "2027-01-10" }
    expect(registerAbsenceSchema.safeParse(leave).success).toBe(true)
    expect(registerAbsenceSchema.safeParse({ ...leave, comment: "lumbago" }).success).toBe(false)
  })
})
