import { describe, expect, it } from "vitest"
import type { Session } from "next-auth"
import { isFieldMechanic, isSelfServiceOnly } from "@/lib/auth/field-landing"

function session(permissions: string[]): Session {
  return { user: { id: "u1", permissions }, expires: "2099-01-01" } as unknown as Session
}

/** Lo que el sistema le da al rol «mecánico» (modules/mantencion-equipos y modules/operations). */
const MECANICO = [
  "mant:app:use", "mant:records:view_own", "mant:ot:execute", "mant:np:create", "mant:np:view_own",
  "operations:view_work", "prevention:reserved_case:report",
]

describe("isFieldMechanic (M10, D25)", () => {
  it("el mecánico con los permisos de su rol es de campo, aunque traiga permisos de otros módulos", () => {
    expect(isFieldMechanic(session(MECANICO))).toBe(true)
  })

  it("sin sesión, o sin permisos, no lo es", () => {
    expect(isFieldMechanic(null)).toBe(false)
    expect(isFieldMechanic({ user: {} } as unknown as Session)).toBe(false)
  })

  it("exige los dos permisos: sólo la app, o sólo ejecutar, no basta", () => {
    expect(isFieldMechanic(session(["mant:app:use"]))).toBe(false)
    expect(isFieldMechanic(session(["mant:ot:execute"]))).toBe(false)
  })

  it.each([
    "mant:ot:manage", "mant:ot:view_all", "mant:ot:view_worksite", "mant:ot:create",
    "mant:records:view_worksite", "mant:records:view_all", "mant:records:observe", "mant:records:review", "mant:records:void",
    "mant:equipment:manage", "mant:schedules:manage", "mant:devices:manage", "mant:export",
    "mant:np:manage", "mant:np:approve", "mant:np:purchase", "mant:np:view_worksite",
  ])("un permiso de jefatura (%s) lo saca: usa el escritorio", (permission) => {
    expect(isFieldMechanic(session([...MECANICO, permission]))).toBe(false)
  })

  it("supervisión y jefatura de mantención (con app y ejecutar, pero además ven y revisan) no son de campo", () => {
    const supervisor = [...MECANICO, "mant:records:view_worksite", "mant:records:observe", "mant:records:review", "mant:ot:view_worksite", "mant:export"]
    expect(isFieldMechanic(session(supervisor))).toBe(false)
  })

  it("un permiso de Mantención que no existe hoy cuenta como de jefatura", () => {
    expect(isFieldMechanic(session([...MECANICO, "mant:algo:nuevo"]))).toBe(false)
  })
})

describe("isSelfServiceOnly (RR. HH.)", () => {
  it("sólo el permiso de lo propio entra a /mi", () => {
    expect(isSelfServiceOnly(session(["rrhh:self:use"]))).toBe(true)
  })

  it.each(["rrhh:absences:approve", "rrhh:people:manage", "mant:app:use", "operations:view_work"])(
    "con un permiso más (%s) va al tablero", (permission) => {
      expect(isSelfServiceOnly(session(["rrhh:self:use", permission]))).toBe(false)
    },
  )

  it("sin sesión o sin permisos, no", () => {
    expect(isSelfServiceOnly(null)).toBe(false)
    expect(isSelfServiceOnly(session([]))).toBe(false)
  })
})
