/**
 * Una persona de un mandante, con el proxy y Auth.js de verdad: sólo llega al portal, aunque su token diga otra cosa, y al
 * quitarle el acceso la sesión termina en vez de quedar como la de una cuenta interna sin permisos.
 */
import { NextRequest } from "next/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

const SECRET = vi.hoisted(() => (process.env.AUTH_SECRET = "secreto-de-prueba-con-largo-suficiente"))
const state = vi.hoisted(() => ({ rbac: null as Record<string, unknown> | null, enabled: true }))

vi.mock("@/db", () => ({ db: {} }))
vi.mock("@/lib/auth/rbac", async (original) => ({
  ...(await original<typeof import("@/lib/auth/rbac")>()),
  getUserRbacById: async () => state.rbac,
}))
vi.mock("@/lib/services/module-toggles", async (original) => ({
  ...(await original<typeof import("@/lib/services/module-toggles")>()),
  getNavigationToggleState: async () => ({}),
  routeIsEnabled: () => state.enabled,
}))

const { encode } = await import("next-auth/jwt")
const { default: proxy } = await import("@/proxy")

const NAME = "__Secure-authjs.session-token"
const EXTERNAL = {
  id: "u-ext", name: "Paula", email: "paula@mandante.test", roles: [], permissions: [], worksiteIds: [], depotWorksiteIds: [],
  primaryWorksiteId: null, clientId: "cli-1", avatarColor: null, isActive: true, isGlobal: false, sessionsValidFrom: null,
}

async function visit(path: string, init: { method?: string; headers?: Record<string, string>; claims?: Record<string, unknown> } = {}) {
  const token = await encode({ token: { id: "u-ext", sessionIssuedAt: Date.now(), clientId: "cli-1", ...init.claims }, secret: SECRET, salt: NAME })
  const response = await proxy(new NextRequest(`https://chome.test${path}`, {
    method: init.method ?? "GET",
    headers: { cookie: `${NAME}=${token}`, "x-forwarded-host": "chome.test", "x-forwarded-proto": "https", ...init.headers },
  })) as Response
  const location = response.headers.get("location")
  return location ? new URL(location).pathname : response.headers.get("x-middleware-next") === "1" ? "pasa" : response.status
}

describe("cuenta de un mandante en el proxy", () => {
  beforeEach(() => { state.rbac = EXTERNAL; state.enabled = true })

  it("llega al portal y a sus archivos", async () => {
    for (const path of ["/portal", "/portal/informes", "/portal/equipos/v-1", "/api/portal/informes/r-1"]) expect(await visit(path), path).toBe("pasa")
  })

  it("todo lo demás la devuelve al portal o la rechaza, también lo que sólo empieza parecido", async () => {
    for (const path of ["/", "/dashboard", "/mandantes", "/perfil", "/soporte", "/mi", "/admin/usuarios", "/entregas/e-1/print", "/modulo-inactivo", "/portalito"]) {
      expect(await visit(path), path).toBe("/portal")
    }
    for (const path of ["/api/notifications", "/api/mandantes/informes/r-1", "/api/flota/documentos/d-1", "/api/apps/recientes", "/api/portalito"]) {
      expect(await visit(path), path).toBe(403)
    }
  })

  it("una acción de servidor pedida desde otra pantalla no llega a ejecutarse", async () => {
    expect(await visit("/perfil", { method: "POST", headers: { "next-action": "a".repeat(42), origin: "https://chome.test" } })).toBe("/portal")
  })

  it("lo que manda es la base: un token viejo sin mandante o con permisos no abre nada", async () => {
    expect(await visit("/dashboard", { claims: { clientId: null, permissions: ["admin:users"], isGlobal: true } })).toBe("/portal")
  })

  it("con el módulo apagado igual llega al portal, que lo explica: el aviso interno no es para ella", async () => {
    state.enabled = false
    expect(await visit("/portal")).toBe("pasa")
  })

  it("sin acceso, la sesión termina; no queda como una cuenta interna sin permisos", async () => {
    state.rbac = null
    expect(await visit("/portal")).toBe("/login")
    expect(await visit("/dashboard")).toBe("/login")
  })
})
