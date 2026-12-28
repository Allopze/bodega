import { describe, expect, it, vi } from "vitest"

const { requirePermission } = vi.hoisted(() => ({ requirePermission: vi.fn() }))

vi.mock("@/lib/auth/can", () => ({ requirePermission, can: (session: { user: { permissions?: string[] } }, permission: string) => !!session.user.permissions?.includes(permission) }))
const { hasMyHr, isRouteOperational } = vi.hoisted(() => ({ hasMyHr: vi.fn(), isRouteOperational: vi.fn() }))
vi.mock("@/lib/services/hr/actor", () => ({ hasMyHr }))
vi.mock("@/lib/services/module-toggles", () => ({ isRouteOperational }))
const { redirect } = vi.hoisted(() => ({ redirect: vi.fn() }))
vi.mock("next/navigation", () => ({ redirect }))
// Más de 40 caracteres: la página y la ruta de versión deben recortar igual.
const { BUILD_ID_LARGO } = vi.hoisted(() => ({ BUILD_ID_LARGO: "2026-12-02T10:00:00Z-0123456789abcdef0123456789abcdef" }))
vi.mock("@/lib/build-info", () => ({ BUILD_ID: BUILD_ID_LARGO }))
vi.mock("@/components/mantencion/app/mant-app", () => ({ MantApp: () => null }))
vi.mock("@/lib/services/mantencion/sync-auth", () => ({
  authenticateSyncRequest: vi.fn(async () => ({ ok: true, context: {} })),
  syncFailureResponse: vi.fn(),
}))

import { GET as getPublishedVersion } from "@/app/api/mantencion/sync/version/route"
import MantencionAppPage from "./page"

/** La página sólo arma el elemento `<MantApp>`: se mira lo que recibe, sin renderizar. */
async function sessionUserFor(user: Record<string, unknown>) {
  requirePermission.mockResolvedValueOnce({ user })
  const element = await MantencionAppPage({ searchParams: Promise.resolve({}) }) as unknown as { props: { sessionUser: Record<string, unknown> } }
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

describe("el enlace a sus vacaciones y permisos", () => {
  async function offered(permissions?: string[]) {
    requirePermission.mockResolvedValueOnce({ user: { id: "u-1", name: "Ana Mecánica", email: "ana@example.test", permissions } })
    const element = await MantencionAppPage({ searchParams: Promise.resolve({}) }) as unknown as { props: { myHr: boolean } }
    return element.props.myHr
  }

  it("sólo con el permiso, con el módulo encendido y cuando su faena ya está abierta", async () => {
    isRouteOperational.mockResolvedValue(true)
    hasMyHr.mockResolvedValue(true)
    expect(await offered(["rrhh:self:use"])).toBe(true)
    expect(await offered()).toBe(false)
    isRouteOperational.mockResolvedValueOnce(false)
    expect(await offered(["rrhh:self:use"])).toBe(false)
    hasMyHr.mockResolvedValueOnce(false)
    expect(await offered(["rrhh:self:use"])).toBe(false)
  })

  it("si no se puede saber, la app abre igual", async () => {
    isRouteOperational.mockResolvedValue(true)
    hasMyHr.mockRejectedValueOnce(new Error("sin base"))
    expect(await offered(["rrhh:self:use"])).toBe(false)
  })
})

/**
 * La actualización automática depende de este acoplamiento: la app compara su `appVersion` (que entrega esta página y viaja
 * en el payload RSC del HTML) con lo que responde `/api/mantencion/sync/version`, y el service worker sólo guarda el HTML
 * nuevo si contiene esa misma cadena. Si la página deja de pasar `appVersion`, o si la ruta y la página recortan distinto,
 * ningún teléfono vuelve a actualizarse (el worker nunca encuentra la versión y no confirma).
 */
describe("la versión que entrega la página y la que publica el servidor (actualización automática)", () => {
  it("la página pasa appVersion = BUILD_ID recortado a 40 caracteres", async () => {
    requirePermission.mockResolvedValueOnce({ user: { id: "u-1", name: "Ana Mecánica", email: "ana@example.test" } })
    const element = await MantencionAppPage({ searchParams: Promise.resolve({}) }) as unknown as { props: { appVersion?: string } }
    expect(element.props.appVersion).toBe(BUILD_ID_LARGO.slice(0, 40))
  })

  it("es EXACTAMENTE lo que responde la ruta de versión", async () => {
    requirePermission.mockResolvedValueOnce({ user: { id: "u-1", name: "Ana Mecánica", email: "ana@example.test" } })
    const element = await MantencionAppPage({ searchParams: Promise.resolve({}) }) as unknown as { props: { appVersion?: string } }
    const response = await getPublishedVersion(new Request("http://localhost/api/mantencion/sync/version", { headers: { authorization: "Bearer t" } }))
    expect((await response.json() as { version: string }).version).toBe(element.props.appVersion)
  })
})

describe("enlace profundo ?ot= al entrar", () => {
  const OT = "11111111-1111-4111-8111-111111111111"
  async function redirigeA(ot: string | string[] | undefined) {
    redirect.mockClear()
    requirePermission.mockRejectedValueOnce(new Error("sin sesión"))
    redirect.mockImplementationOnce(() => { throw new Error("NEXT_REDIRECT") }) // el real corta la ejecución
    await MantencionAppPage({ searchParams: Promise.resolve({ ot }) }).catch(() => {})
    return redirect.mock.calls[0]?.[0]
  }

  it("un ?ot= válido se conserva hacia el login", async () => {
    expect(await redirigeA(OT)).toBe(`/m/mantencion/entrar?ot=${OT}`)
  })

  it("también con el id real de una OT (nanoid, no UUID)", async () => {
    expect(await redirigeA("V1StGXR8_Z5jdHi6B-myT")).toBe("/m/mantencion/entrar?ot=V1StGXR8_Z5jdHi6B-myT")
  })

  it("basura se descarta", async () => {
    expect(await redirigeA("x' or 1=1")).toBe("/m/mantencion/entrar")
    expect(await redirigeA([OT, OT])).toBe("/m/mantencion/entrar")
    expect(await redirigeA(undefined)).toBe("/m/mantencion/entrar")
  })
})
