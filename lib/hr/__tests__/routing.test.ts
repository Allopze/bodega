import { describe, expect, it } from "vitest"
import { absenceLabel, isHealthAbsence, isReservedAbsence, isStatutoryKind, LEGAL_KIND_RULES, visibleAbsenceLabel } from "../catalog"
import { LEGAL_KINDS } from "../types"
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
    expect(absenceLabel({ type: "vacaciones", vacationBucket: "progresivo" })).toBe("Vacaciones, días progresivos")
    expect(absenceLabel({ type: "permiso_con_goce", legalKind: "matrimonio" })).toBe("Permiso: matrimonio o unión civil")
    expect(absenceLabel({ type: "permiso_sin_goce", legalKind: "otro" })).toBe("Permiso sin goce de sueldo")
  })
  it("cada permiso de ley dura, avisa y se acredita como dice su artículo", () => {
    const rules = Object.entries(LEGAL_KIND_RULES).filter(([, rule]) => rule.article !== null)
      .map(([kind, { article, length, splittable, noticeDays, certificate, selectable }]) =>
        [kind, article, length && "count" in length ? `${length.count} ${length.counting}` : length?.counting ?? null, splittable?.withinDays ?? null, noticeDays, !!certificate, selectable])
    expect(rules).toEqual([
      ["muerte_hijo", "66", "10 corridos", null, null, true, true],
      ["muerte_conyuge", "66", "7 corridos", null, null, true, true],
      ["muerte_hijo_gestacion", "66", "7 habiles", null, null, true, true],
      ["muerte_padre_madre_hermano", "66", "4 habiles", null, null, true, true],
      ["muerte_familiar", "66", null, null, null, true, false],
      ["nacimiento", "195", "5 habiles", 30, null, true, true],
      ["matrimonio", "207 bis", "5 habiles", null, 30, true, true],
      ["examenes_preventivos", "66 bis", "medio_dia", null, 7, true, true],
      ["vacunacion", "66 ter", "medio_dia", null, 2, true, true],
    ])
    // Los que vienen de Talana sin decir cuál fue no se ofrecen al pedir.
    expect(LEGAL_KINDS.filter((kind) => !LEGAL_KIND_RULES[kind].selectable)).toEqual(["muerte_familiar", "administrativo"])
  })
  it("los permisos de ley son los del plan", () => {
    expect(isStatutoryKind("vacunacion")).toBe(true)
    expect(isStatutoryKind("otro")).toBe(false)
    expect(isStatutoryKind("administrativo")).toBe(false)
  })
})
