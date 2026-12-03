import { beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"

const mocks = vi.hoisted(() => ({
  cronRequestSource: vi.fn(() => null),
  parseCronAllowedSources: vi.fn(() => []),
  verifyCronRequest: vi.fn(() => true),
  verifyCronInternalRequest: vi.fn(() => false),
  isRouteOperational: vi.fn(),
  syncVisionLinkHourly: vi.fn(),
  syncVisionLinkHealth: vi.fn(),
  loadVisionLinkConfig: vi.fn(),
  withCronLock: vi.fn(async (_job: string, run: () => Promise<unknown>) => run()),
  consumeFixedWindowLimit: vi.fn(async () => ({ allowed: true, remaining: 9 })),
}))

vi.mock("@/lib/security/cron-auth", () => ({
  cronRequestSource: (...args: unknown[]) => Reflect.apply(mocks.cronRequestSource, null, args),
  parseCronAllowedSources: (...args: unknown[]) => Reflect.apply(mocks.parseCronAllowedSources, null, args),
  verifyCronRequest: (...args: unknown[]) => Reflect.apply(mocks.verifyCronRequest, null, args),
  verifyCronInternalRequest: (...args: unknown[]) => Reflect.apply(mocks.verifyCronInternalRequest, null, args),
}))
vi.mock("@/lib/services/module-toggles", () => ({ isRouteOperational: (...args: unknown[]) => Reflect.apply(mocks.isRouteOperational, null, args) }))
vi.mock("@/lib/integrations/visionlink/visionlink-hourly-sync", () => ({ syncVisionLinkHourly: (...args: unknown[]) => Reflect.apply(mocks.syncVisionLinkHourly, null, args) }))
vi.mock("@/lib/integrations/visionlink/visionlink-health-sync", () => ({ syncVisionLinkHealth: (...args: unknown[]) => Reflect.apply(mocks.syncVisionLinkHealth, null, args) }))
vi.mock("@/lib/integrations/visionlink/visionlink-settings", () => ({ loadVisionLinkConfig: (...args: unknown[]) => Reflect.apply(mocks.loadVisionLinkConfig, null, args) }))
vi.mock("@/lib/services/cron-lock", () => ({ withCronLock: (...args: [string, () => Promise<unknown>]) => Reflect.apply(mocks.withCronLock, null, args) }))
vi.mock("@/lib/services/rate-limit", () => ({ consumeFixedWindowLimit: (...args: unknown[]) => Reflect.apply(mocks.consumeFixedWindowLimit, null, args) }))

const { GET } = await import("./route")
const { VisionLinkClientError } = await import("@/lib/integrations/visionlink/visionlink-client")

function request() {
  return new NextRequest("http://localhost/api/cron/fuel-visionlink-hourly", { headers: { authorization: "Bearer cron-secret" } })
}

const CONFIG = { clientId: "id", clientSecret: "secret", scope: "", syncEnabled: true, hasCredentials: true }
const RESULT = { from: "2026-11-19", to: "2026-11-20", vehicles: 6, segments: 300, hoursWritten: 90, failedVehicles: [] }
const HEALTH = {
  summaries: 6, faultsFrom: "2026-11-18T00:00:00Z", faultsTo: "2026-11-20T15:00:00.000Z", faultsInserted: 12, faultsUpdated: 3, failedWindows: [],
}

describe("GET /api/cron/fuel-visionlink-hourly", () => {
  beforeEach(() => {
    process.env.CRON_SECRET = "cron-secret"
    vi.clearAllMocks()
    mocks.verifyCronRequest.mockReturnValue(true)
    mocks.isRouteOperational.mockResolvedValue(true)
    mocks.loadVisionLinkConfig.mockResolvedValue(CONFIG)
    mocks.withCronLock.mockImplementation(async (_job: string, run: () => Promise<unknown>) => run())
    mocks.syncVisionLinkHourly.mockResolvedValue(RESULT)
    mocks.syncVisionLinkHealth.mockResolvedValue(HEALTH)
  })

  it("rechaza una petición sin autorización", async () => {
    mocks.verifyCronRequest.mockReturnValue(false)
    const response = await GET(request())
    expect(response.status).toBe(401)
    expect(mocks.syncVisionLinkHourly).not.toHaveBeenCalled()
    expect(mocks.syncVisionLinkHealth).not.toHaveBeenCalled()
  })

  it("respeta el interruptor del submódulo de control (el mismo de la corrida diaria)", async () => {
    mocks.isRouteOperational.mockResolvedValue(false)
    expect(await (await GET(request())).json()).toMatchObject({ outcome: "disabled" })
    expect(mocks.isRouteOperational).toHaveBeenCalledWith("/combustibles/fuentes")
    expect(mocks.syncVisionLinkHourly).not.toHaveBeenCalled()
    expect(mocks.syncVisionLinkHealth).not.toHaveBeenCalled()
  })

  it("informa deshabilitado —no falla— sin credenciales o con el sync apagado", async () => {
    mocks.loadVisionLinkConfig.mockResolvedValue({ ...CONFIG, clientSecret: "", hasCredentials: false })
    expect(await (await GET(request())).json()).toMatchObject({ outcome: "disabled", reason: "sin credenciales" })
    mocks.loadVisionLinkConfig.mockResolvedValue({ ...CONFIG, syncEnabled: false })
    expect(await (await GET(request())).json()).toMatchObject({ outcome: "disabled", reason: "sync deshabilitado" })
    expect(mocks.syncVisionLinkHourly).not.toHaveBeenCalled()
    expect(mocks.syncVisionLinkHealth).not.toHaveBeenCalled()
  })

  it("sincroniza ayer y hoy con su propio candado y devuelve el resumen", async () => {
    const response = await GET(request())
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ outcome: "success", code: "FUEL_CRON_SUCCESS", segments: 300, hoursWritten: 90 })
    expect(mocks.withCronLock).toHaveBeenCalledWith("fuel-visionlink-hourly", expect.any(Function))
    expect(mocks.syncVisionLinkHourly).toHaveBeenCalledWith(CONFIG, { lookbackDays: 2 })
  })

  it("después de los tramos corre la salud con su propio candado y la informa aparte del health del contrato", async () => {
    const order: string[] = []
    mocks.syncVisionLinkHourly.mockImplementation(async () => { order.push("tramos"); return RESULT })
    mocks.syncVisionLinkHealth.mockImplementation(async () => { order.push("salud"); return HEALTH })
    const body = await (await GET(request())).json()
    expect(order).toEqual(["tramos", "salud"])
    expect(mocks.withCronLock).toHaveBeenCalledWith("fuel-visionlink-health", expect.any(Function))
    expect(mocks.syncVisionLinkHealth).toHaveBeenCalledWith(CONFIG)
    // `health` es el estado del contrato del cron («healthy»…): el resultado de la salud no lo pisa.
    expect(body).toMatchObject({ ok: true, outcome: "success", health: "healthy", segments: 300, healthSync: { summaries: 6, faultsInserted: 12 } })
  })

  it("paso de salud que falla deja la respuesta en partial y conserva los tramos", async () => {
    mocks.syncVisionLinkHealth.mockRejectedValue(new VisionLinkClientError("VISIONLINK_RATE_LIMITED", 429))
    const response = await GET(request())
    expect(response.status).toBe(503)
    expect(await response.json()).toMatchObject({
      ok: false, outcome: "partial", health: "degraded",
      segments: 300, hoursWritten: 90, failedVehicles: [],
      healthSync: { errorCode: "VISIONLINK_RATE_LIMITED" },
    })
    expect(mocks.syncVisionLinkHourly).toHaveBeenCalledTimes(1)
  })

  it("un error inesperado en la salud sale sólo con un código genérico, nunca con su mensaje", async () => {
    mocks.syncVisionLinkHealth.mockRejectedValue(new Error("fetch failed: Bearer abc.def.ghi"))
    const response = await GET(request())
    const text = await response.text()
    expect(response.status).toBe(503)
    expect(JSON.parse(text)).toMatchObject({ outcome: "partial", healthSync: { errorCode: "VISIONLINK_HEALTH_SYNC_FAILED" } })
    expect(text).not.toContain("abc.def.ghi")
  })

  it("la ventana más antigua de la carga histórica rechazada con 400 (fuera de los 24 meses) no vuelve la corrida parcial", async () => {
    const failedWindows = [{ from: "2024-12-04", to: "2025-03-01", code: "VISIONLINK_HTTP_ERROR", status: 400, beyondRetention: true }]
    mocks.syncVisionLinkHealth.mockResolvedValue({ ...HEALTH, failedWindows })
    const response = await GET(request())
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ outcome: "success", healthSync: { failedWindows: [{ code: "VISIONLINK_HTTP_ERROR", beyondRetention: true }] } })
  })

  it("cualquier otra ventana de fallas rechazada cuenta como falla del paso de salud: la corrida queda partial", async () => {
    const failedWindows = [{ from: "2026-11-20", to: "2026-12-01", code: "VISIONLINK_TIMEOUT", status: null, beyondRetention: false }]
    mocks.syncVisionLinkHealth.mockResolvedValue({ ...HEALTH, failedWindows })
    const response = await GET(request())
    expect(response.status).toBe(503)
    expect(await response.json()).toMatchObject({
      ok: false, outcome: "partial", health: "degraded", segments: 300, healthSync: { failedWindows: [{ code: "VISIONLINK_TIMEOUT" }] },
    })
  })

  it("un 400 que no es de la ventana más antigua de una carga histórica también vuelve la corrida parcial", async () => {
    const failedWindows = [{ from: "2026-09-01", to: "2026-11-28", code: "VISIONLINK_HTTP_ERROR", status: 400, beyondRetention: false }]
    mocks.syncVisionLinkHealth.mockResolvedValue({ ...HEALTH, failedWindows })
    const response = await GET(request())
    expect(response.status).toBe(503)
    expect(await response.json()).toMatchObject({ outcome: "partial" })
  })

  it("la salud omitida porque otra corrida tiene su candado no es una falla", async () => {
    mocks.withCronLock.mockImplementation(async (job: string, run: () => Promise<unknown>) => (job === "fuel-visionlink-health" ? { skipped: true } : run()))
    const response = await GET(request())
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ outcome: "success", health: "healthy", healthSync: { skipped: true } })
    expect(mocks.syncVisionLinkHealth).not.toHaveBeenCalled()
  })

  it("si los tramos fallan en algunos equipos y la salud también, es parcial con ambos fallos a la vista", async () => {
    mocks.syncVisionLinkHourly.mockResolvedValue({ ...RESULT, failedVehicles: [{ vehicleCode: "CR-51", errorCode: "VISIONLINK_TIMEOUT" }] })
    mocks.syncVisionLinkHealth.mockRejectedValue(new VisionLinkClientError("VISIONLINK_TIMEOUT"))
    const response = await GET(request())
    expect(response.status).toBe(503)
    expect(await response.json()).toMatchObject({
      outcome: "partial", failedVehicles: [{ vehicleCode: "CR-51" }], healthSync: { errorCode: "VISIONLINK_TIMEOUT" },
    })
  })

  it("informa conflicto cuando otra corrida tiene todos los candados", async () => {
    mocks.withCronLock.mockResolvedValue({ skipped: true })
    const response = await GET(request())
    expect(response.status).toBe(409)
    expect(await response.json()).toMatchObject({ outcome: "conflict", healthSync: { skipped: true } })
    expect(mocks.syncVisionLinkHealth).not.toHaveBeenCalled()
  })

  describe("el paso de salud no depende de los tramos (B4)", () => {
    const hourlyLocked = () => mocks.withCronLock.mockImplementation(async (job: string, run: () => Promise<unknown>) => (job === "fuel-visionlink-hourly" ? { skipped: true } : run()))

    it("con el candado de tramos tomado igual corre la salud y la informa", async () => {
      hourlyLocked()
      const response = await GET(request())
      expect(mocks.syncVisionLinkHourly).not.toHaveBeenCalled()
      expect(mocks.syncVisionLinkHealth).toHaveBeenCalledTimes(1)
      expect(mocks.withCronLock).toHaveBeenCalledWith("fuel-visionlink-health", expect.any(Function))
      // Los tramos no corrieron por un conflicto, no por una falla: el contrato sigue diciendo conflicto.
      expect(response.status).toBe(409)
      expect(await response.json()).toMatchObject({ outcome: "conflict", code: "FUEL_CRON_ACTIVE_RUN", healthSync: { summaries: 6, faultsInserted: 12 } })
    })

    it("con el candado de tramos tomado y la salud fallando, la salud sola cuenta: la corrida falló", async () => {
      hourlyLocked()
      mocks.syncVisionLinkHealth.mockRejectedValue(new VisionLinkClientError("VISIONLINK_TIMEOUT"))
      const response = await GET(request())
      expect(response.status).toBe(503)
      expect(await response.json()).toMatchObject({ ok: false, outcome: "failed", health: "critical", healthSync: { errorCode: "VISIONLINK_TIMEOUT" } })
    })

    it("si los tramos lanzan, la salud igual corre y la corrida queda partial con el código de los tramos", async () => {
      mocks.syncVisionLinkHourly.mockRejectedValue(new VisionLinkClientError("VISIONLINK_HTTP_ERROR", 500))
      const response = await GET(request())
      expect(mocks.syncVisionLinkHealth).toHaveBeenCalledTimes(1)
      expect(response.status).toBe(503)
      expect(await response.json()).toMatchObject({
        ok: false, outcome: "partial", health: "degraded", errorCode: "VISIONLINK_HTTP_ERROR", healthSync: { summaries: 6 },
      })
    })

    it("si los tramos lanzan y la salud también, la corrida falló y se ven los dos códigos", async () => {
      mocks.syncVisionLinkHourly.mockRejectedValue(new VisionLinkClientError("VISIONLINK_AUTH_FAILED", 401))
      mocks.syncVisionLinkHealth.mockRejectedValue(new VisionLinkClientError("VISIONLINK_AUTH_FAILED", 401))
      const response = await GET(request())
      expect(response.status).toBe(503)
      expect(await response.json()).toMatchObject({
        ok: false, outcome: "failed", health: "critical", errorCode: "VISIONLINK_AUTH_FAILED", healthSync: { errorCode: "VISIONLINK_AUTH_FAILED" },
      })
    })

    it("los tramos que lanzan con un error inesperado salen con un código genérico y la salud sigue", async () => {
      mocks.syncVisionLinkHourly.mockRejectedValue(new Error("fetch failed: Bearer abc.def.ghi"))
      const response = await GET(request())
      const text = await response.text()
      expect(JSON.parse(text)).toMatchObject({ outcome: "partial", errorCode: "VISIONLINK_HOURLY_SYNC_FAILED" })
      expect(text).not.toContain("abc.def.ghi")
      expect(mocks.syncVisionLinkHealth).toHaveBeenCalledTimes(1)
    })

    it("la salud con una ventana rechazada y los tramos con un equipo caído suman sus fallas en el mismo contrato", async () => {
      mocks.syncVisionLinkHourly.mockResolvedValue({ ...RESULT, vehicles: 6, failedVehicles: [{ vehicleCode: "CR-51", errorCode: "VISIONLINK_TIMEOUT" }] })
      mocks.syncVisionLinkHealth.mockResolvedValue({ ...HEALTH, failedWindows: [{ from: "2026-11-20", to: "2026-12-01", code: "VISIONLINK_TIMEOUT", status: null, beyondRetention: false }] })
      const response = await GET(request())
      // 2 fallas de 7 unidades (6 equipos + la salud): parcial, no total.
      expect(response.status).toBe(503)
      expect(await response.json()).toMatchObject({ outcome: "partial" })
    })
  })

  it("responde 429 cuando se agotó la cuota de llamadas", async () => {
    mocks.consumeFixedWindowLimit.mockResolvedValueOnce({ allowed: false, remaining: 0 })
    expect((await GET(request())).status).toBe(429)
    expect(mocks.syncVisionLinkHourly).not.toHaveBeenCalled()
  })

  it("un equipo que falla vuelve la corrida parcial, con el detalle", async () => {
    mocks.syncVisionLinkHourly.mockResolvedValue({ ...RESULT, failedVehicles: [{ vehicleCode: "CR-51", errorCode: "VISIONLINK_HTTP_ERROR" }] })
    const response = await GET(request())
    expect(response.status).toBe(503)
    expect(await response.json()).toMatchObject({ outcome: "partial", failedVehicles: [{ vehicleCode: "CR-51", errorCode: "VISIONLINK_HTTP_ERROR" }] })
  })

  it("falla con el código del cliente y sin detalles del proveedor", async () => {
    mocks.syncVisionLinkHourly.mockRejectedValue(new VisionLinkClientError("VISIONLINK_AUTH_FAILED", 401))
    mocks.syncVisionLinkHealth.mockRejectedValue(new VisionLinkClientError("VISIONLINK_AUTH_FAILED", 401))
    const response = await GET(request())
    expect(response.status).toBe(503)
    expect(await response.json()).toEqual(expect.objectContaining({ outcome: "failed", errorCode: "VISIONLINK_AUTH_FAILED" }))
  })
})
