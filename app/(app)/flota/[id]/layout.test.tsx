import { beforeEach, describe, expect, it, vi } from "vitest"
import type { Session } from "next-auth"

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  requireRecord: vi.fn(),
  redirect: vi.fn((url: string) => { throw new Error(`NEXT_REDIRECT:${url}`) }),
}))

vi.mock("next/navigation", () => ({ redirect: (url: string) => mocks.redirect(url), notFound: () => { throw new Error("NEXT_NOT_FOUND") } }))
vi.mock("@/lib/auth/auth", () => ({ auth: mocks.auth }))
vi.mock("@/lib/routing/require-record", () => ({ requireRecord: mocks.requireRecord }))
vi.mock("@/db", () => ({ db: {} }))

const { default: Layout } = await import("./layout")

const session = (permissions: string[]) => ({ user: { id: "u1", permissions, isGlobal: true, worksiteIds: [] } }) as unknown as Session
const render = () => Layout({ children: "contenido", params: Promise.resolve({ id: "veh-1" }) })

beforeEach(() => {
  vi.clearAllMocks()
  mocks.requireRecord.mockResolvedValue(undefined)
})

describe("/flota/[id] layout (TRV-14)", () => {
  it("sin permiso de ninguna área de la ficha manda a «Sin permiso» y NO consulta si el vehículo existe", async () => {
    mocks.auth.mockResolvedValue(session(["purchasing:view"]))

    await expect(render()).rejects.toThrow(/NEXT_REDIRECT:\/forbidden/)
    expect(mocks.requireRecord).not.toHaveBeenCalled()
  })

  it("sin sesión tampoco consulta la existencia", async () => {
    mocks.auth.mockResolvedValue(null)

    await expect(render()).rejects.toThrow(/NEXT_REDIRECT:\/forbidden/)
    expect(mocks.requireRecord).not.toHaveBeenCalled()
  })

  it.each([["flota:view"], ["combustibles:view"], ["mant:records:view_all"]])("con %s comprueba la existencia y deja pasar", async (permission) => {
    mocks.auth.mockResolvedValue(session([permission]))

    await expect(render()).resolves.toBe("contenido")
    expect(mocks.requireRecord).toHaveBeenCalledTimes(1)
  })

  it("con permiso, un id inexistente sigue siendo el 404 real", async () => {
    mocks.auth.mockResolvedValue(session(["flota:view"]))
    mocks.requireRecord.mockRejectedValue(new Error("NEXT_NOT_FOUND"))

    await expect(render()).rejects.toThrow("NEXT_NOT_FOUND")
  })
})
