import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  requirePermission: vi.fn(),
  readOnwayConfig: vi.fn(),
  start: vi.fn(),
  audit: vi.fn(),
  limit: vi.fn(),
  auth: vi.fn(),
  can: vi.fn(),
  phase: vi.fn(),
}))

vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } }))
vi.mock("@/lib/auth/can", () => ({
  requirePermission: (...args: unknown[]) => Reflect.apply(mocks.requirePermission, null, args),
  can: (...args: unknown[]) => Reflect.apply(mocks.can, null, args),
}))
vi.mock("@/lib/auth/auth", () => ({
  auth: (...args: unknown[]) => Reflect.apply(mocks.auth, null, args),
}))
vi.mock("@/lib/audit", () => ({
  recordAudit: (...args: unknown[]) => Reflect.apply(mocks.audit, null, args),
}))
vi.mock("@/lib/services/rate-limit", () => ({
  consumeFixedWindowLimit: (...args: unknown[]) => Reflect.apply(mocks.limit, null, args),
}))
vi.mock("@/lib/integrations/onway/onway-settings", () => ({
  readOnwayConfig: (...args: unknown[]) => Reflect.apply(mocks.readOnwayConfig, null, args),
}))
vi.mock("@/lib/integrations/onway/onway-client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/integrations/onway/onway-client")>()
  return {
    ...actual,
    startOnwayInteractiveAuthentication: (...args: unknown[]) => Reflect.apply(mocks.start, null, args),
    getOnwayInteractiveAuthStartPhase: (...args: unknown[]) => Reflect.apply(mocks.phase, null, args),
  }
})

const { GET, POST } = await import("./route")
const { OnwayChallengeError, OnwayClientError } = await import("@/lib/integrations/onway/onway-client")

const challenge = {
  id: "onwayauth-c1",
  status: "awaiting" as const,
  expiresAt: 1_800_000,
  viewport: { width: 1_280, height: 720 },
}

describe("POST /api/flota/monitoreo/onway-verificacion", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.requirePermission.mockResolvedValue({ user: { id: "user-1", email: "flota@chome.cl" } })
    mocks.readOnwayConfig.mockResolvedValue({ hasCredentials: true, username: "flota@chome.cl", password: "secreto" })
    mocks.limit.mockResolvedValue({ allowed: true, remaining: 2 })
    mocks.audit.mockResolvedValue(undefined)
    // Como el cliente real: la cuota se cobra justo antes de abrir el portal.
    mocks.start.mockImplementation(async (_credentials: unknown, _userId: unknown, options?: { beforeOpen?: () => Promise<void> }) => {
      await options?.beforeOpen?.()
      return { status: "awaiting", challenge }
    })
  })

  it("exige el permiso de administración del GPS", async () => {
    mocks.requirePermission.mockRejectedValue(new Error("forbidden"))
    const response = await POST()
    expect(response.status).toBe(403)
    expect(mocks.start).not.toHaveBeenCalled()
    expect(response.headers.get("cache-control")).toBe("no-store")
  })

  it("limita las aperturas del portal para no multiplicar navegadores", async () => {
    mocks.limit.mockResolvedValue({ allowed: false, remaining: 0 })
    const response = await POST()
    expect(response.status).toBe(429)
    expect(await response.json()).toMatchObject({ code: "RATE_LIMITED" })
    expect(mocks.audit).not.toHaveBeenCalled()
  })

  it("rendirse esperando la actualización en curso no gasta cuota", async () => {
    mocks.start.mockRejectedValue(new OnwayChallengeError("ONWAY_CHALLENGE_BUSY"))
    const response = await POST()
    expect(response.status).toBe(409)
    expect(mocks.limit).not.toHaveBeenCalled()
  })

  it("reabrir la propia vista no gasta cuota", async () => {
    mocks.start.mockResolvedValue({ status: "awaiting", challenge })
    const response = await POST()
    expect(response.status).toBe(200)
    expect(mocks.limit).not.toHaveBeenCalled()
  })

  it("sin credenciales no abre el portal", async () => {
    mocks.readOnwayConfig.mockResolvedValue({ hasCredentials: false, username: "", password: "" })
    const response = await POST()
    expect(response.status).toBe(409)
    expect(await response.json()).toMatchObject({ code: "ONWAY_CREDENTIALS_REQUIRED" })
    expect(mocks.start).not.toHaveBeenCalled()
  })

  it("si la sesión ya estaba autenticada responde sin crear una vista", async () => {
    mocks.start.mockResolvedValue({ status: "authenticated" })
    const response = await POST()
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ ok: true, status: "authenticated" })
    expect(mocks.audit).not.toHaveBeenCalled()
  })

  it("abre la vista, la audita y devuelve el id del desafío", async () => {
    const response = await POST()
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ ok: true, ...challenge })
    expect(mocks.start).toHaveBeenCalledWith(
      { username: "flota@chome.cl", password: "secreto" },
      "user-1",
      expect.objectContaining({ beforeOpen: expect.any(Function) }),
    )
    expect(mocks.limit).toHaveBeenCalledWith("onway-interactive-auth:user-1", { maxAttempts: 3, lockMs: 600_000 })
    expect(mocks.audit).toHaveBeenCalledWith(expect.objectContaining({
      userId: "user-1",
      action: "login",
      entityType: "fleet_onway_interactive_auth",
      entityId: "onwayauth-c1",
    }))
  })

  it("traduce un desafío ya abierto por otra persona a un 409 explicable", async () => {
    mocks.start.mockRejectedValue(new OnwayChallengeError("ONWAY_CHALLENGE_ACTIVE"))
    const response = await POST()
    expect(response.status).toBe(409)
    expect(await response.json()).toMatchObject({ code: "ONWAY_CHALLENGE_ACTIVE" })
  })

  it("traduce un rechazo de credenciales de Auth0 a un 409", async () => {
    mocks.start.mockRejectedValue(new OnwayClientError("ONWAY_AUTH_REJECTED"))
    const response = await POST()
    expect(response.status).toBe(409)
    expect(await response.json()).toMatchObject({ code: "ONWAY_AUTH_REJECTED" })
  })

  it("un fallo desconocido no filtra el detalle y responde 502", async () => {
    mocks.start.mockRejectedValue(new Error("boom con datos internos"))
    const response = await POST()
    expect(response.status).toBe(502)
    expect(JSON.stringify(await response.json())).not.toContain("boom")
  })
})

describe("GET /api/flota/monitoreo/onway-verificacion", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.auth.mockResolvedValue({ user: { id: "user-1" } })
    mocks.can.mockReturnValue(true)
    mocks.phase.mockReturnValue("waiting_read")
  })

  it("sin sesión responde 401", async () => {
    mocks.auth.mockResolvedValue(null)
    const response = await GET()
    expect(response.status).toBe(401)
    expect(mocks.phase).not.toHaveBeenCalled()
  })

  it("sin el permiso de GPS responde 403", async () => {
    mocks.can.mockReturnValue(false)
    const response = await GET()
    expect(response.status).toBe(403)
    expect(mocks.phase).not.toHaveBeenCalled()
  })

  it("devuelve la etapa de la apertura de quien pregunta, sin caché", async () => {
    const response = await GET()
    expect(response.status).toBe(200)
    expect(response.headers.get("cache-control")).toBe("no-store")
    expect(await response.json()).toEqual({ ok: true, phase: "waiting_read" })
    expect(mocks.phase).toHaveBeenCalledWith("user-1")
  })
})
