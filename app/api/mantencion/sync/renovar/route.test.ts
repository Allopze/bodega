import { beforeEach, describe, expect, it, vi } from "vitest"

// `authenticateSyncRequest` real: sin Bearer corta antes de tocar la base. Para el caso con credencial se reemplaza el resultado.
const auth = vi.hoisted(() => ({ result: null as null | { ok: true; context: object } | { ok: false; failure: { status: number; code: string; message: string } } }))
vi.mock("@/lib/services/mantencion/sync-auth", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/services/mantencion/sync-auth")>()
  return {
    ...actual,
    authenticateSyncRequest: vi.fn(async (request: Request, options: { pathname: string }) => auth.result ?? actual.authenticateSyncRequest(request, options)),
  }
})
const renew = vi.hoisted(() => vi.fn())
vi.mock("@/lib/services/mantencion/device-credentials", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/services/mantencion/device-credentials")>()),
  renewDeviceCredential: renew,
}))
vi.mock("@/lib/logger", () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }))

import { authenticateSyncRequest } from "@/lib/services/mantencion/sync-auth"
import { POST } from "./route"

const post = (headers: Record<string, string> = {}) => POST(new Request("http://localhost/api/mantencion/sync/renovar", { method: "POST", headers }))
const CONTEXT = { credentialId: "cred-1", viewer: { email: "ana@chome.cl" } }

describe("POST /api/mantencion/sync/renovar", () => {
  beforeEach(() => {
    auth.result = null
    renew.mockReset()
    vi.mocked(authenticateSyncRequest).mockClear()
  })

  it("sin Bearer contesta 401 (la cookie del navegador no autentica esta ruta) y no renueva nada", async () => {
    const response = await post({ cookie: "authjs.session-token=cualquiera" })
    expect(response.status).toBe(401)
    expect(response.headers.get("cache-control")).toBe("no-store")
    expect(await response.json()).toMatchObject({ ok: false, code: "unauthorized" })
    expect(renew).not.toHaveBeenCalled()
  })

  it("autentica con la ruta propia y renueva SU credencial: la que acreditó el Bearer, no una que el cuerpo declare", async () => {
    auth.result = { ok: true, context: CONTEXT }
    renew.mockResolvedValue({ expiresAt: "2027-01-14T12:00:00.000Z", renewed: true })
    const response = await POST(new Request("http://localhost/api/mantencion/sync/renovar", {
      method: "POST", headers: { authorization: "Bearer t", "content-type": "application/json" }, body: JSON.stringify({ credentialId: "cred-ajena" }),
    }))
    expect(response.status).toBe(200)
    expect(response.headers.get("cache-control")).toBe("no-store")
    expect(await response.json()).toEqual({ ok: true, expiresAt: "2027-01-14T12:00:00.000Z", renewed: true })
    expect(authenticateSyncRequest).toHaveBeenCalledWith(expect.any(Request), { pathname: "/api/mantencion/sync/renovar" })
    expect(renew).toHaveBeenCalledWith("cred-1", { actorEmail: "ana@chome.cl" })
  })

  it("una credencial que se revocó o venció entre la autenticación y la renovación da 401 «entra de nuevo»", async () => {
    auth.result = { ok: true, context: CONTEXT }
    renew.mockResolvedValue(null)
    const response = await post({ authorization: "Bearer t" })
    expect(response.status).toBe(401)
    expect(await response.json()).toMatchObject({ ok: false, code: "session_expired" })
  })

  it("un fallo de autenticación (revocada, cuenta inactiva, sin permiso, módulo apagado) llega tal cual y no renueva", async () => {
    for (const failure of [
      { status: 401, code: "device_revoked", message: "Jefatura desconectó este teléfono." },
      { status: 401, code: "unauthorized", message: "Tu cuenta ya no está activa." },
      { status: 403, code: "forbidden", message: "Tu cuenta no tiene permiso para usar la app del mecánico." },
      { status: 503, code: "error", message: "La mantención está inactiva temporalmente." },
    ]) {
      auth.result = { ok: false, failure }
      const response = await post({ authorization: "Bearer t" })
      expect(response.status).toBe(failure.status)
      expect(await response.json()).toMatchObject({ code: failure.code })
    }
    expect(renew).not.toHaveBeenCalled()
  })

  it("si la base falla contesta 500 genérico, sin el detalle", async () => {
    auth.result = { ok: true, context: CONTEXT }
    renew.mockRejectedValue(new Error("connection refused 10.0.0.5"))
    const response = await post({ authorization: "Bearer t" })
    expect(response.status).toBe(500)
    expect(JSON.stringify(await response.json())).not.toContain("10.0.0.5")
  })
})
