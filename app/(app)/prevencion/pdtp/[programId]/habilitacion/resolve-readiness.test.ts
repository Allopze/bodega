import { describe, expect, it } from "vitest"
import type { PdtpCoverageInstrument } from "@/lib/services/pdtp/instrument-gap"
import type { PdtpFulfillmentCoverageIssue } from "@/lib/services/prevention-pdtp"
import { canEnableInstrumentsIn, resolveGeneralAction, resolveInstrumentAction, type ReadinessAccess, type ReadinessContext } from "./resolve-readiness"

function access(permissions: string[] = [], userId = "u-1"): ReadinessAccess {
  return { can: (permission) => permissions.includes(permission), userId }
}

function issue(over: Partial<PdtpFulfillmentCoverageIssue> = {}): PdtpFulfillmentCoverageIssue {
  return { activityId: "act-37", n: 37, activity: "Charlas de seguridad", status: "config_required", reason: "motivo", ...over }
}

const CONTEXT: ReadinessContext = { programId: "pdtp-2026", canManageProgram: true, programStatus: "active" }

describe("resolveGeneralAction — vincular no necesita una revisión v+1", () => {
  it("«Sin declarar en la faena» lleva al Centro, sobre la actividad: ya no al ancla inexistente del editor", () => {
    const resolution = resolveGeneralAction(issue({ status: "config_required" }), access(), CONTEXT)
    expect(resolution).toEqual({
      kind: "open",
      href: "/prevencion/pdtp/pdtp-2026/habilitacion?pestana=actividades&actividad=act-37",
      label: "Vincular un instrumento",
    })
    expect(resolution.kind === "open" && resolution.href).not.toContain("/editar")
  })

  it("con el programa ACTIVO vincular es directo: no se ofrece crear una revisión", () => {
    for (const status of ["config_required", "link_required"] as const) {
      const resolution = resolveGeneralAction(issue({ status }), access(), { ...CONTEXT, programStatus: "active" })
      expect(resolution.kind, status).toBe("open")
    }
  })

  it("con el programa en borrador también va al Centro", () => {
    expect(resolveGeneralAction(issue({ status: "link_required" }), access(), { ...CONTEXT, programStatus: "draft" }).kind).toBe("open")
  })

  it("quien no administra el programa recibe a quién pedírselo", () => {
    const resolution = resolveGeneralAction(issue({ status: "link_required" }), access(), { ...CONTEXT, canManageProgram: false })
    expect(resolution).toEqual({
      kind: "blocked",
      askRoles: ["quien administra el programa"],
      permissionLabel: "vincular instrumentos a las actividades",
    })
  })

  it("lo que sí cambia el catálogo firmado sigue pidiendo editor (borrador) o revisión v+1 (activo)", () => {
    const draft = resolveGeneralAction(issue({ status: "code_gap" }), access(), { ...CONTEXT, programStatus: "draft" })
    expect(draft.kind === "open" && draft.href).toBe("/prevencion/pdtp/pdtp-2026/editar?seccion=actividades&corregir=act-37#actividad-37")
    expect(resolveGeneralAction(issue({ status: "code_gap" }), access(), CONTEXT)).toMatchObject({ kind: "revision", programId: "pdtp-2026" })
    expect(resolveGeneralAction(issue({ status: "executor_required" }), access(), CONTEXT)).toMatchObject({ label: "Crear revisión y asignar ejecutor" })
  })

  it("en borrador, cada brecha cae en la sección donde se arregla", () => {
    const href = (status: PdtpFulfillmentCoverageIssue["status"]) => {
      const resolution = resolveGeneralAction(issue({ status }), access(), { ...CONTEXT, programStatus: "draft" })
      return resolution.kind === "open" ? resolution.href : null
    }
    expect(href("executor_required")).toBe("/prevencion/pdtp/pdtp-2026/editar?seccion=revision#actividad-37")
    expect(href("instrument_required")).toBe("/prevencion/pdtp/pdtp-2026/editar?seccion=actividades#actividad-37")
    for (const status of ["permission_gap", "destination_not_configured"] as const) {
      expect(href(status), status).toContain("seccion=actividades&corregir=act-37")
    }
  })

  it("el padrón se declara en aplicabilidad y lo respaldado por un tercero no tiene acción", () => {
    expect(resolveGeneralAction(issue({ status: "decision_required" }), access(), CONTEXT)).toMatchObject({ kind: "open", href: "/prevencion/pdtp/aplicabilidad" })
    expect(resolveGeneralAction(issue({ status: "segregated_valid" }), access(), CONTEXT)).toEqual({ kind: "none" })
  })

  it("un ejecutor sin permiso lleva a roles sólo a quien administra roles", () => {
    expect(resolveGeneralAction(issue({ status: "executor_permission_gap" }), access(["admin:roles"]), CONTEXT)).toEqual({ kind: "roles", href: "/admin/roles" })
    expect(resolveGeneralAction(issue({ status: "executor_permission_gap", executorRoleLabels: ["Mecánico"] }), access(), CONTEXT)).toMatchObject({ kind: "blocked", askRoles: ["Mecánico"] })
  })
})

describe("canEnableInstrumentsIn — el permiso del módulo del instrumento", () => {
  it("es el mismo con que «Problemas» ofrece su remedio", () => {
    expect(canEnableInstrumentsIn("inspections", "prevention:inspections:manage", access(["prevention:inspections:approve"]))).toBe(true)
    expect(canEnableInstrumentsIn("inspections", "prevention:inspections:manage", access(["prevention:inspections:manage"]))).toBe(true)
    expect(canEnableInstrumentsIn("training", "prevention:training:record", access(["prevention:training:view"]))).toBe(true)
    expect(canEnableInstrumentsIn("emergencies", "prevention:emergency:manage", access(["prevention:emergency:approve"]))).toBe(true)
  })

  it("quien sólo ve el programa no puede habilitar nada", () => {
    for (const [key, permission] of [["inspections", "prevention:inspections:manage"], ["training", "prevention:training:record"], ["emergencies", "prevention:emergency:manage"]] as const) {
      expect(canEnableInstrumentsIn(key, permission, access(["prevention:pdtp:view"])), key).toBe(false)
    }
  })

  it("un submódulo sin remedio propio cae en su permiso de configuración", () => {
    expect(canEnableInstrumentsIn("documentation", "prevention:docs:manage", access(["prevention:docs:manage"]))).toBe(true)
    expect(canEnableInstrumentsIn("documentation", "prevention:docs:manage", access([]))).toBe(false)
  })
})

describe("resolveInstrumentAction — cada alternativa con su propia acción", () => {
  const template = (over: Partial<Extract<PdtpCoverageInstrument, { kind: "inspection_template" }>> = {}): PdtpCoverageInstrument => ({
    kind: "inspection_template", id: "tpl-1", code: "INS-014", versionLabel: "v3", name: "Extintores",
    status: "draft", authorUserId: "u-2", blocker: "template_not_approved", ...over,
  })
  const course: PdtpCoverageInstrument = { kind: "training_catalog_item", id: "c-1", code: "CAP-07", title: "Inducción", blocker: "catalog_item_inactive" }

  it("quien puede aprobar abre la plantilla; el autor sin permiso especial pide que otro la apruebe", () => {
    expect(resolveInstrumentAction(template(), access(["prevention:inspections:approve"]))).toMatchObject({ kind: "open" })
    const own = resolveInstrumentAction(template({ authorUserId: "u-1" }), access(["prevention:inspections:approve", "prevention:inspections:manage"]))
    expect(own).toMatchObject({ kind: "request", label: "Pedir que otro la apruebe" })
  })

  it("dos alternativas de la misma fila se resuelven por separado", () => {
    const a = resolveInstrumentAction(template(), access(["prevention:inspections:manage"]))
    const b = resolveInstrumentAction(course, access(["prevention:training:view"]))
    expect(a).toMatchObject({ kind: "request" })
    expect(b).toMatchObject({ kind: "open", href: "/prevencion/capacitacion" })
  })

  it("sin permiso para nada, dice a quién pedírselo", () => {
    expect(resolveInstrumentAction(course, access())).toMatchObject({ kind: "blocked", askRoles: ["Jefatura de Prevención"] })
  })
})
