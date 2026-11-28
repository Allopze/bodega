import { describe, expect, it, vi } from "vitest"

const { requirePermission } = vi.hoisted(() => ({ requirePermission: vi.fn() }))

vi.mock("@/lib/auth/can", () => ({ requirePermission }))
vi.mock("next/navigation", () => ({ redirect: vi.fn() }))
vi.mock("@/lib/build-info", () => ({ BUILD_ID: "build-de-prueba" }))
vi.mock("@/components/mantencion/app/mant-app", () => ({ MantApp: () => null }))

import MantencionAppPage from "./page"

/** La página sólo arma el elemento `<MantApp>`: se mira lo que recibe, sin renderizar. */
async function sessionUserFor(user: Record<string, unknown>) {
  requirePermission.mockResolvedValueOnce({ user })
  const element = await MantencionAppPage() as unknown as { props: { sessionUser: Record<string, unknown> } }
  return element.props.sessionUser
}

describe("entrada de la app del mecánico (APP-1)", () => {
  it("pasa la hora de emisión de la sesión como issuedAt: un ingreso nuevo con la misma cuenta se distingue de una recarga", async () => {
    const sessionUser = await sessionUserFor({ id: "u-1", name: "Ana Mecánica", email: "ana@example.test", sessionIssuedAt: 1_700_000_000_000 })
    expect(sessionUser).toEqual({ id: "u-1", name: "Ana Mecánica", email: "ana@example.test", issuedAt: 1_700_000_000_000 })
  })

  it("una sesión sin hora de emisión (anterior a la marca) deja issuedAt indefinido, sin inventarla", async () => {
    const sessionUser = await sessionUserFor({ id: "u-1", name: "Ana Mecánica", email: "ana@example.test" })
    expect(sessionUser.issuedAt).toBeUndefined()
  })
})
