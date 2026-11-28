import { beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"

const mocks = vi.hoisted(() => ({
  verifyCronRequest: vi.fn(() => true),
  verifyCronInternalRequest: vi.fn(() => false),
  isRouteOperational: vi.fn(),
  purge: vi.fn(),
  withCronLock: vi.fn(),
  loggerError: vi.fn(),
}))

vi.mock("@/lib/security/cron-auth", () => ({
  cronRequestSource: () => null,
  parseCronAllowedSources: () => [],
  verifyCronRequest: (...args: unknown[]) => Reflect.apply(mocks.verifyCronRequest, null, args),
  verifyCronInternalRequest: (...args: unknown[]) => Reflect.apply(mocks.verifyCronInternalRequest, null, args),
}))
vi.mock("@/lib/services/module-toggles", () => ({ isRouteOperational: (...args: unknown[]) => Reflect.apply(mocks.isRouteOperational, null, args) }))
vi.mock("@/lib/integrations/onway/onway-retention", () => ({ purgeOnwayRetention: (...args: unknown[]) => Reflect.apply(mocks.purge, null, args) }))
vi.mock("@/lib/services/cron-lock", () => ({ withCronLock: (...args: unknown[]) => Reflect.apply(mocks.withCronLock, null, args) }))
vi.mock("@/lib/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: (...args: unknown[]) => mocks.loggerError(...args) } }))

const { GET } = await import("./route")

const request = () => new NextRequest("http://localhost/api/cron/fleet-onway-retention", { headers: { authorization: "Bearer cron-secret" } })

beforeEach(() => {
  vi.clearAllMocks()
  process.env.CRON_SECRET = "cron-secret"
  mocks.verifyCronRequest.mockReturnValue(true)
  mocks.verifyCronInternalRequest.mockReturnValue(false)
  mocks.isRouteOperational.mockResolvedValue(true)
  mocks.purge.mockResolvedValue({ deletedPoints: 3, deletedLatestPositions: 1, purgedAlertCoordinates: 0, deletedAlerts: 0, deletedTrips: 0 })
  mocks.withCronLock.mockImplementation(async (_job: string, run: () => Promise<unknown>) => run())
})

describe("GET /api/cron/fleet-onway-retention", () => {
  it("purga y responde con el contrato de éxito", async () => {
    const response = await GET(request())

    expect(response.status).toBe(200)
    await expect(response.json()).resolves.toMatchObject({ ok: true, outcome: "success", code: "FLEET_GPS_CRON_SUCCESS", deletedPoints: 3, deletedLatestPositions: 1 })
  })

  it("FLO-6: una purga que falla deja el error en el log y responde el contrato `failed`", async () => {
    mocks.purge.mockRejectedValue(new Error("deadlock detected"))

    const response = await GET(request())

    expect(response.status).toBe(503)
    await expect(response.json()).resolves.toMatchObject({ ok: false, outcome: "failed", code: "FLEET_GPS_CRON_FAILED", health: "unhealthy" })
    expect(mocks.loggerError).toHaveBeenCalledTimes(1)
  })

  it("rechaza sin autorización y no purga", async () => {
    mocks.verifyCronRequest.mockReturnValue(false)

    const response = await GET(request())

    expect(response.status).toBe(401)
    expect(mocks.purge).not.toHaveBeenCalled()
  })

  it("con Monitoreo GPS apagado no purga", async () => {
    mocks.isRouteOperational.mockResolvedValue(false)

    const response = await GET(request())

    expect(response.status).toBe(200)
    await expect(response.json()).resolves.toMatchObject({ outcome: "disabled" })
    expect(mocks.purge).not.toHaveBeenCalled()
  })

  it("si otra corrida tiene el candado responde conflict", async () => {
    mocks.withCronLock.mockResolvedValue({ skipped: true, reason: "otra corrida" })

    const response = await GET(request())

    expect(response.status).toBe(409)
  })
})
