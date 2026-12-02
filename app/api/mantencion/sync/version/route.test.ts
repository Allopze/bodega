import { beforeEach, describe, expect, it, vi } from "vitest"

// 60 caracteres: `version` lleva sólo los primeros 40, igual que `appVersion` de la página.
const { LONG_BUILD_ID } = vi.hoisted(() => ({ LONG_BUILD_ID: "2026-12-02T10:00:00Z-0123456789abcdef0123456789abcdef" }))

vi.mock("@/lib/build-info", () => ({ BUILD_ID: LONG_BUILD_ID }))

// `authenticateSyncRequest` real: sin Bearer corta antes de tocar la base. Para el caso con credencial se reemplaza el resultado.
const auth = vi.hoisted(() => ({ result: null as null | { ok: true; context: object } | { ok: false; failure: { status: number; code: string; message: string } } }))
vi.mock("@/lib/services/mantencion/sync-auth", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/services/mantencion/sync-auth")>()
  return {
    ...actual,
    authenticateSyncRequest: vi.fn(async (request: Request, options: { pathname: string }) => auth.result ?? actual.authenticateSyncRequest(request, options)),
  }
})

import { authenticateSyncRequest } from "@/lib/services/mantencion/sync-auth"
import { GET } from "./route"

const get = (headers: Record<string, string> = {}) => GET(new Request("http://localhost/api/mantencion/sync/version", { headers }))

describe("GET /api/mantencion/sync/version", () => {
  beforeEach(() => {
    auth.result = null
    vi.mocked(authenticateSyncRequest).mockClear()
  })

  it("sin Bearer contesta 401 (la cookie del navegador no autentica esta ruta) y no entrega la versión", async () => {
    const response = await get({ cookie: "authjs.session-token=cualquiera" })
    expect(response.status).toBe(401)
    expect(response.headers.get("cache-control")).toBe("no-store")
    expect(response.headers.get("www-authenticate")).toContain("Bearer")
    const body = await response.json() as Record<string, unknown>
    expect(body).toMatchObject({ ok: false, code: "unauthorized" })
    expect(JSON.stringify(body)).not.toContain(LONG_BUILD_ID.slice(0, 40))
  })

  it("con la credencial de un mecánico vigente entrega la versión (BUILD_ID de 40 caracteres) sin caché", async () => {
    auth.result = { ok: true, context: {} }
    const response = await get({ authorization: "Bearer token-de-prueba" })
    expect(response.status).toBe(200)
    expect(response.headers.get("cache-control")).toBe("no-store")
    expect(await response.json()).toEqual({ version: LONG_BUILD_ID.slice(0, 40) })
  })

  it("autentica con la ruta propia: así valen el permiso de la app, el interruptor del módulo y el límite de tasa", async () => {
    auth.result = { ok: true, context: {} }
    await get({ authorization: "Bearer token-de-prueba" })
    expect(authenticateSyncRequest).toHaveBeenCalledWith(expect.any(Request), { pathname: "/api/mantencion/sync/version" })
  })

  it("un fallo de autenticación (403, 429, módulo apagado 503) llega tal cual y no trae la versión", async () => {
    for (const failure of [
      { status: 403, code: "forbidden", message: "Tu cuenta no tiene permiso para usar la app del mecánico." },
      { status: 429, code: "rate_limited", message: "Demasiados envíos seguidos." },
      { status: 503, code: "error", message: "La mantención está inactiva temporalmente." },
    ]) {
      auth.result = { ok: false, failure }
      const response = await get({ authorization: "Bearer token-de-prueba" })
      expect(response.status).toBe(failure.status)
      expect(JSON.stringify(await response.json())).not.toContain(LONG_BUILD_ID.slice(0, 40))
    }
  })
})
