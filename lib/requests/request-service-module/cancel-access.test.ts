import { describe, expect, it, vi } from "vitest"
import type { Session } from "next-auth"

vi.mock("@/db", () => ({ db: {} }))
vi.mock("@/lib/auth/auth", () => ({ auth: vi.fn() }))

const { decideRequestCancelAccess, whoCancelsPartsNoteRequestText } = await import("./cancel-access")

function session(id: string, permissions: string[], opts: { global?: boolean; worksiteIds?: string[] } = {}): Session {
  return {
    expires: "2099-01-01",
    user: { id, email: `${id}@example.test`, name: id, roles: [], permissions, isGlobal: opts.global ?? false, worksiteIds: opts.worksiteIds ?? ["ws-1"] },
  } as unknown as Session
}

const common = { requesterId: "u-pide", worksiteId: "ws-1", noteCodes: [] as string[] }
const fromNote = { ...common, requesterId: "u-aprobador", noteCodes: ["NP-2026-0007"] }

describe("quién cancela una solicitud (A7, D34)", () => {
  it("una solicitud común: quien la pidió, con requests:create", () => {
    expect(decideRequestCancelAccess(session("u-pide", ["requests:create"]), common)).toEqual({ allowed: true, via: "solicitante" })
  })

  it("una solicitud común: quien ve todas puede; quien sólo la creó otro, no", () => {
    expect(decideRequestCancelAccess(session("u-otro", ["requests:view_all"]), common)).toEqual({ allowed: true, via: "solicitante" })
    expect(decideRequestCancelAccess(session("u-otro", ["requests:create"]), common)).toEqual({ allowed: false, message: "Solo puedes cancelar tus propias solicitudes" })
  })

  it("NEGATIVO: una solicitud común no se cancela por la vía de las notas, tenga el permiso que tenga", () => {
    for (const permission of ["mant:np:manage", "mant:np:purchase", "mant:np:approve"]) {
      const decision = decideRequestCancelAccess(session("u-jefe", [permission]), common)
      expect(decision).toEqual({ allowed: false, message: "Sin permisos para cancelar solicitudes" })
    }
    // Ni siquiera con los tres a la vez y pidiendo otra persona la solicitud.
    expect(decideRequestCancelAccess(session("u-jefe", ["mant:np:manage", "mant:np:purchase", "mant:np:approve", "requests:create"]), common))
      .toEqual({ allowed: false, message: "Solo puedes cancelar tus propias solicitudes" })
  })

  it("la solicitud de una nota la cancela quien resuelve, compra o aprueba notas, aunque no la haya pedido ni tenga requests:*", () => {
    for (const permission of ["mant:np:manage", "mant:np:purchase", "mant:np:approve"]) {
      expect(decideRequestCancelAccess(session("u-jefe", [permission]), fromNote)).toEqual({ allowed: true, via: "nota_de_pedido" })
    }
  })

  it("quien sólo ve notas no la cancela, y el mensaje dice quién puede", () => {
    const decision = decideRequestCancelAccess(session("u-mec", ["mant:np:view_worksite", "mant:np:create"]), fromNote)
    expect(decision.allowed).toBe(false)
    if (decision.allowed) return
    expect(decision.message).toBe(whoCancelsPartsNoteRequestText(["NP-2026-0007"]))
    expect(decision.message).toContain("NP-2026-0007")
    expect(decision.message).toMatch(/quien la pidió/)
    expect(decision.message).toMatch(/resuelven, compran o aprueban/)
  })

  it("el alcance de faena sigue valiendo para la vía de la nota", () => {
    const outside = session("u-jefe", ["mant:np:manage"], { worksiteIds: ["ws-otra"] })
    expect(decideRequestCancelAccess(outside, fromNote)).toEqual({ allowed: false, message: "No tienes acceso a la faena de esta solicitud" })
    expect(decideRequestCancelAccess(session("u-jefe", ["mant:np:manage"], { global: true, worksiteIds: [] }), fromNote)).toEqual({ allowed: true, via: "nota_de_pedido" })
  })

  it("quien pidió la solicitud sigue cancelándola por la vía de siempre aunque venga de una nota", () => {
    expect(decideRequestCancelAccess(session("u-aprobador", ["requests:create"]), fromNote)).toEqual({ allowed: true, via: "solicitante" })
  })

  it("varias notas se nombran todas", () => {
    expect(whoCancelsPartsNoteRequestText(["NP-1", "NP-2"])).toContain("las notas de pedido NP-1, NP-2")
  })
})
