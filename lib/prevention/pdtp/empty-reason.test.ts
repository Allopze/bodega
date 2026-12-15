import { describe, expect, it } from "vitest"
import { describePdtpEmptyReason, pdtpEmptyScopeKind, type PdtpEmptyReasonInput } from "./empty-reason"

const base: PdtpEmptyReasonInput = {
  year: 2026,
  program: { id: "prog-1", status: "active" },
  planned: 10,
  executed: 0,
  pendingExecutions: 0,
  nextStep: null,
  holders: null,
}

const legalStep = { label: "el paso «Representante legal (Legal y RRHH)»", requiredPermission: "prevention:pdtp:sign_legal" }

describe("pdtpEmptyScopeKind (F103)", () => {
  it("sin faenas autorizadas, el motivo es de la persona", () => {
    expect(pdtpEmptyScopeKind({ userWorksiteCount: 0, appliesToAllWorksites: false, declaredWorksiteCount: 4 })).toBe("user_without_worksites")
    expect(pdtpEmptyScopeKind({ userWorksiteCount: 0, appliesToAllWorksites: false, declaredWorksiteCount: 0 })).toBe("user_without_worksites")
  })

  it("con faenas y un programa que no declara ninguna ni es corporativo, el motivo es del programa", () => {
    expect(pdtpEmptyScopeKind({ userWorksiteCount: 3, appliesToAllWorksites: false, declaredWorksiteCount: 0 })).toBe("program_declares_none")
  })

  it("con un programa que declara faenas, ninguna de las cuales es de la persona", () => {
    expect(pdtpEmptyScopeKind({ userWorksiteCount: 3, appliesToAllWorksites: false, declaredWorksiteCount: 2 })).toBe("outside_user_scope")
  })
})

describe("describePdtpEmptyReason", () => {
  it("sin programa dice que no hay nada que medir y ofrece crearlo sólo a quien puede", () => {
    const withPermission = describePdtpEmptyReason({ ...base, program: null, viewerPermissions: ["prevention:pdtp:program:manage"] })
    expect(withPermission).toMatchObject({ code: "no_program", href: "/prevencion/pdtp/nuevo" })
    const withoutPermission = describePdtpEmptyReason({ ...base, program: null, viewerPermissions: ["prevention:pdtp:view"] })
    expect(withoutPermission).toMatchObject({ code: "no_program", href: null, hrefLabel: null })
  })

  it("borrador: no acredita, dice qué falta y quién lo hace", () => {
    const reason = describePdtpEmptyReason({
      ...base,
      program: { id: "prog-1", status: "draft" },
      nextStep: { label: "enviarlo a revisión", requiredPermission: "prevention:pdtp:submit_review" },
      holders: { names: ["Ana Pérez", "Luis Soto"], more: 1, permissionDescription: null },
    })
    expect(reason).toMatchObject({
      code: "draft",
      title: "Borrador: no acredita ejecuciones",
      requiredPermission: "prevention:pdtp:submit_review",
      href: "/prevencion/pdtp/prog-1",
    })
    expect(reason?.detail).toContain("Falta: enviarlo a revisión.")
    expect(reason?.detail).toContain("Lo puede hacer: Ana Pérez, Luis Soto y 1 más.")
  })

  it("en revisión nombra el paso pendiente con su permiso real", () => {
    const reason = describePdtpEmptyReason({
      ...base,
      program: { id: "prog-1", status: "in_review" },
      nextStep: legalStep,
      holders: { names: ["Jefa Chome"], more: 0, permissionDescription: null },
    })
    expect(reason).toMatchObject({ code: "in_review", requiredPermission: "prevention:pdtp:sign_legal" })
    expect(reason?.detail).toContain("Falta: el paso «Representante legal (Legal y RRHH)».")
    expect(reason?.detail).toContain("Lo puede hacer: Jefa Chome.")
  })

  it("si nadie tiene el permiso del paso lo dice y manda a TI", () => {
    const reason = describePdtpEmptyReason({
      ...base,
      program: { id: "prog-1", status: "in_review" },
      nextStep: legalStep,
      holders: { names: [], more: 0, permissionDescription: "Firmar el programa como Gerencia Legal y Recursos Humanos" },
    })
    expect(reason?.detail).toContain("Hoy nadie tiene el permiso («Firmar el programa como Gerencia Legal y Recursos Humanos»): pídelo a TI.")
  })

  it("si los titulares del permiso están bloqueados por segregación dice que nadie puede dar el paso", () => {
    const reason = describePdtpEmptyReason({
      ...base,
      program: { id: "prog-1", status: "in_review" },
      nextStep: { label: "el paso «Revisión técnica JDPR»", requiredPermission: "prevention:pdtp:approve" },
      holders: { names: [], more: 0, permissionDescription: "Aprobar el programa", blockedBySegregation: true },
    })
    expect(reason?.detail).toContain("Hoy nadie puede dar este paso")
    expect(reason?.detail).not.toContain("Lo puede hacer")
  })

  it("rechazado y archivado se distinguen", () => {
    expect(describePdtpEmptyReason({ ...base, program: { id: "p", status: "rejected" } })).toMatchObject({ code: "rejected" })
    expect(describePdtpEmptyReason({ ...base, program: { id: "p", status: "archived" } })).toMatchObject({ code: "archived" })
  })

  it("activo sin actividades con meta no es lo mismo que sin ejecuciones", () => {
    expect(describePdtpEmptyReason({ ...base, planned: 0 })).toMatchObject({ code: "no_activities" })
    expect(describePdtpEmptyReason({ ...base })).toMatchObject({ code: "no_executions" })
  })

  it("activo con ejecuciones sin aprobar manda a la bandeja sólo a quien aprueba", () => {
    const input = {
      ...base,
      pendingExecutions: 3,
      nextStep: { label: "aprobar las ejecuciones registradas", requiredPermission: "prevention:pdtp:approve" },
      holders: { names: ["Ana Pérez"], more: 0, permissionDescription: null },
    }
    const approver = describePdtpEmptyReason({ ...input, viewerPermissions: ["prevention:pdtp:approve"] })
    expect(approver).toMatchObject({ code: "pending_approval", href: "/prevencion/pdtp/aprobaciones" })
    expect(approver?.detail).toContain("3 ejecuciones esperan aprobación")
    const viewer = describePdtpEmptyReason({ ...input, viewerPermissions: ["prevention:pdtp:view"] })
    expect(viewer).toMatchObject({ code: "pending_approval", href: null })
  })

  it("con avance acreditado no hay nada que explicar", () => {
    expect(describePdtpEmptyReason({ ...base, executed: 4 })).toBeNull()
  })
})
