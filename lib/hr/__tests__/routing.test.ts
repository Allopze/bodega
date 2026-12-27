import { describe, expect, it } from "vitest"
import { absenceLabel, isHealthAbsence, isReservedAbsence, isStatutoryKind, visibleAbsenceLabel } from "../catalog"
import { requestAbsenceSchema, registerAbsenceSchema } from "../schemas"
import { routeApproval, type ApprovalRouteInput } from "../routing"

const base: ApprovalRouteInput = {
  legalKind: null, balanceAfter: 5, unavailableUserIds: ["yo"], managerUserId: "jefa", worksiteApproverIds: ["admin1", "admin2"],
}

describe("a quién le toca resolver", () => {
  it("primero la jefatura directa", () => {
    expect(routeApproval(base)).toEqual({ level: "jefatura", userId: "jefa" })
  })
  it("sin jefatura, ausente hoy o si es quien pide, la faena", () => {
    expect(routeApproval({ ...base, managerUserId: null })).toEqual({ level: "faena", userId: null })
    expect(routeApproval({ ...base, unavailableUserIds: ["yo", "jefa"] }).level).toBe("faena")
    expect(routeApproval({ ...base, managerUserId: "yo" }).level).toBe("faena")
  })
  it("a quien hoy está ausente no le llega, tampoco en la faena", () => {
    expect(routeApproval({ ...base, unavailableUserIds: ["yo", "jefa", "admin1"] })).toEqual({ level: "faena", userId: "admin2" })
    // Es jefatura y además la única que aprueba en la faena: volvería a ella.
    expect(routeApproval({ ...base, unavailableUserIds: ["yo", "jefa"], worksiteApproverIds: ["jefa"] })).toEqual({ level: "rrhh", userId: null })
  })
  it("nadie resuelve lo suyo aunque tenga el permiso en la faena", () => {
    expect(routeApproval({ ...base, managerUserId: null, worksiteApproverIds: ["yo"] })).toEqual({ level: "rrhh", userId: null })
    expect(routeApproval({ ...base, managerUserId: null, worksiteApproverIds: ["yo", "admin1"] })).toEqual({ level: "faena", userId: "admin1" })
  })
  it("saldo negativo y permisos de ley o de salud van a Recursos Humanos", () => {
    expect(routeApproval({ ...base, balanceAfter: -0.25 }).level).toBe("rrhh")
    expect(routeApproval({ ...base, balanceAfter: 0 }).level).toBe("jefatura")
    expect(routeApproval({ ...base, balanceAfter: null, balanceMissing: true }).level).toBe("rrhh")
    expect(routeApproval({ ...base, legalKind: "matrimonio", balanceAfter: null }).level).toBe("rrhh")
    expect(routeApproval({ ...base, legalKind: "salud", balanceAfter: null }).level).toBe("rrhh")
    expect(routeApproval({ ...base, legalKind: "otro", balanceAfter: null }).level).toBe("jefatura")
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
  it("un permiso de ley también es «Ausente»: si no, «Ausente» querría decir «salud»", () => {
    for (const legalKind of ["matrimonio", "nacimiento", "muerte_hijo", "muerte_familiar"] as const) {
      const absence = { type: "permiso_con_goce" as const, legalKind }
      expect(isHealthAbsence(absence)).toBe(false)
      expect(isReservedAbsence(absence)).toBe(true)
      expect(visibleAbsenceLabel(absence, false)).toBe("Ausente")
    }
    expect(visibleAbsenceLabel({ type: "permiso_con_goce", legalKind: "otro" }, false)).toBe("Permiso con goce de sueldo")
    expect(visibleAbsenceLabel({ type: "permiso_con_goce", legalKind: "administrativo" }, false)).toBe("Permiso: día administrativo")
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
    const doctor = { ...vacation, type: "permiso_con_goce" as const, legalKind: "salud" as const }
    expect(requestAbsenceSchema.safeParse(doctor).success).toBe(true)
    expect(requestAbsenceSchema.safeParse({ ...doctor, comment: "lumbago" }).success).toBe(false)
  })
})
