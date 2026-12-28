/**
 * Auth.js vuelve a escribir la cookie de sesión en cada respuesta del proxy. Las que venían en camino al cerrar sesión la revivían
 * (2026-12-28): aquí se mira, con Auth.js de verdad, en qué respuestas viaja.
 */
import { NextRequest } from "next/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

const SECRET = vi.hoisted(() => (process.env.AUTH_SECRET = "secreto-de-prueba-con-largo-suficiente"))
const rbac = vi.hoisted(() => ({ current: null as Record<string, unknown> | null }))

vi.mock("@/db", () => ({ db: {} }))
vi.mock("@/lib/auth/rbac", async (original) => ({
  ...(await original<typeof import("@/lib/auth/rbac")>()),
  getUserRbacById: async () => rbac.current,
}))
vi.mock("@/lib/services/module-toggles", async (original) => ({
  ...(await original<typeof import("@/lib/services/module-toggles")>()),
  getNavigationToggleState: async () => ({}),
  routeIsEnabled: () => true,
}))

const { encode } = await import("next-auth/jwt")
const { default: proxy } = await import("@/proxy")
const { GET } = await import("@/app/api/auth/[...nextauth]/route")

const NAME = "__Secure-authjs.session-token"
const HOUR = 60 * 60 * 1000
const PERSON = {
  id: "u-1", name: "Ana", email: "ana@example.test", roles: ["administrador"], permissions: ["dashboard:view"], worksiteIds: [],
  depotWorksiteIds: [], primaryWorksiteId: null, avatarColor: null, isActive: true, isGlobal: true, sessionsValidFrom: null,
}

/** Pide `path` con una sesión renovada hace `age` ms, como llega a producción (HTTPS y detrás del túnel). */
async function visit(path: string, age: number, claims: Record<string, unknown> = {}) {
  vi.useFakeTimers({ now: Date.now() - age, toFake: ["Date"] })
  const token = await encode({ token: { id: "u-1", sessionIssuedAt: Date.now(), ...claims }, secret: SECRET, salt: NAME })
  vi.useRealTimers()
  // Auth.js parte en trozos la sesión que no cabe en una cookie.
  const chunks = token.match(/.{1,3900}/g)!
  const cookie = chunks.map((chunk, index) => `${NAME}${chunks.length > 1 ? `.${index}` : ""}=${chunk}`).join("; ")
  const headers = { cookie, "x-forwarded-host": "chome.test", "x-forwarded-proto": "https" }
  const request = new NextRequest(`https://chome.test${path}`, { headers })
  const response = await (path.startsWith("/api/auth/") ? GET(request) : proxy(request)) as Response
  return {
    response,
    chunks: chunks.length,
    signedIn: !response.headers.get("location")?.includes("/login"),
    /** Las cookies de sesión que la respuesta escribe o borra, sin su contenido cifrado. */
    session: response.headers.getSetCookie().filter((item) => item.startsWith(NAME)).map((item) => item.replace(/^([^=]+)=[^;]+/, "$1=…")),
  }
}

describe("renovación de la sesión en el proxy", () => {
  beforeEach(() => { rbac.current = PERSON })

  it("una página o una llamada con la sesión recién renovada no la vuelve a escribir", async () => {
    expect(await visit("/dashboard", HOUR)).toMatchObject({ chunks: 1, signedIn: true, session: [] })
    expect(await visit("/api/notifications", HOUR)).toMatchObject({ chunks: 1, signedIn: true, session: [] })
  })

  it("la renueva cuando ya pasó un día", async () => {
    const { signedIn, session } = await visit("/dashboard", 25 * HOUR)
    expect(signedIn).toBe(true)
    expect(session).toEqual([expect.stringMatching(/^__Secure-authjs\.session-token=…; .*Expires=/)])
  })

  it("si la sesión se achicó, tampoco borra la parte que sobra: quedaría a medias y sacaría a la persona", async () => {
    // Al emitirse no cabía en una cookie; con los permisos de hoy, sí.
    const permissions = Array.from({ length: 400 }, (_, index) => `modulo:permiso-${index}`)
    const { chunks, signedIn, session } = await visit("/dashboard", HOUR, { permissions })
    expect(chunks).toBeGreaterThan(1)
    expect(signedIn).toBe(true)
    expect(session).toEqual([])
  })

  it("una sesión revocada se borra en el acto, aunque sea reciente", async () => {
    rbac.current = { ...PERSON, sessionsValidFrom: new Date(Date.now() + HOUR).toISOString() }
    const { signedIn, session } = await visit("/dashboard", HOUR)
    expect(signedIn).toBe(false)
    expect(session).toEqual([expect.stringMatching(/^__Secure-authjs\.session-token=; Max-Age=0/)])
  })

  it("una foto tampoco la trae, y le prohíbe a Cloudflare guardarla: por la extensión lo haría", async () => {
    const { response, session } = await visit("/api/prevencion/inspecciones/evidence/foto.jpg", HOUR)
    expect(session).toEqual([])
    expect(response.headers.get("cdn-cache-control")).toBe("no-store")
  })

  it("consultar la sesión desde la página sigue la misma regla", async () => {
    const recent = await visit("/api/auth/session", HOUR)
    expect(await recent.response.json()).toMatchObject({ user: { id: "u-1" } })
    expect(recent.session).toEqual([])
    expect((await visit("/api/auth/session", 25 * HOUR)).session).toHaveLength(1)
  })
})
