/**
 * M10 — «/» decide el aterrizaje: el mecánico de campo entra directo a su app; el resto, al tablero. La redirección NO
 * vive en /dashboard (el enlace «Ir a la plataforma» de la app lo abre).
 */
import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({ auth: vi.fn(), isRouteOperational: vi.fn() }))
class Redirected extends Error { constructor(public to: string) { super(to) } }

vi.mock("next/navigation", () => ({ redirect: (to: string) => { throw new Redirected(to) } }))
vi.mock("@/lib/auth/auth", () => ({ auth: mocks.auth }))
vi.mock("@/lib/services/module-toggles", () => ({ isRouteOperational: mocks.isRouteOperational }))

const { default: RootPage } = await import("@/app/page")

const MECANICO = ["mant:app:use", "mant:ot:execute", "mant:records:view_own", "mant:np:create"]
const withPermissions = (permissions: string[]) => ({ user: { id: "u1", permissions } })

async function destino() {
  try { await RootPage() } catch (error) { if (error instanceof Redirected) return error.to; throw error }
  return null
}

describe("RootPage · aterrizaje por permisos (M10)", () => {
  beforeEach(() => { vi.clearAllMocks(); mocks.isRouteOperational.mockResolvedValue(true) })

  it("el mecánico de campo va a su app", async () => {
    mocks.auth.mockResolvedValue(withPermissions(MECANICO))
    expect(await destino()).toBe("/m/mantencion")
  })

  it("con Mantención apagada no lo manda a «módulo inactivo»: va al tablero", async () => {
    mocks.auth.mockResolvedValue(withPermissions(MECANICO))
    mocks.isRouteOperational.mockResolvedValue(false)
    expect(await destino()).toBe("/dashboard")
  })

  it("quien tiene permisos de jefatura va al tablero", async () => {
    mocks.auth.mockResolvedValue(withPermissions([...MECANICO, "mant:ot:manage"]))
    expect(await destino()).toBe("/dashboard")
  })

  it("sin sesión va al tablero (el proxy ya lo mandó al login)", async () => {
    mocks.auth.mockResolvedValue(null)
    expect(await destino()).toBe("/dashboard")
  })

  it("quien sólo tiene lo propio de RR. HH. va a /mi, y al tablero si el módulo está apagado", async () => {
    mocks.auth.mockResolvedValue(withPermissions(["rrhh:self:use"]))
    expect(await destino()).toBe("/mi")
    mocks.isRouteOperational.mockResolvedValue(false)
    expect(await destino()).toBe("/dashboard")
  })

  it("la persona de un mandante va a su portal, también con el módulo apagado: es el portal quien se lo dice", async () => {
    mocks.auth.mockResolvedValue({ user: { id: "u1", permissions: [], clientId: "cliente-1" } })
    expect(await destino()).toBe("/portal")
    mocks.isRouteOperational.mockResolvedValue(false)
    expect(await destino()).toBe("/portal")
  })
})
