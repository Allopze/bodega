import { beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"

const mocks = vi.hoisted(() => ({
  verifyCronSecret: vi.fn(),
  capture: vi.fn(),
  withCronLock: vi.fn(),
  loggerWarn: vi.fn(),
  loggerError: vi.fn(),
}))

vi.mock("@/lib/security/cron-auth", () => ({
  verifyCronSecret: (...args: unknown[]) => mocks.verifyCronSecret(...args),
}))
vi.mock("@/lib/services/operational-metric-snapshots", () => ({
  captureOperationalMetricSnapshots: (...args: unknown[]) => mocks.capture(...args),
}))
vi.mock("@/lib/services/cron-lock", () => ({
  withCronLock: (...args: unknown[]) => mocks.withCronLock(...args),
}))
vi.mock("@/lib/logger", () => ({
  logger: {
    info: vi.fn(),
    warn: (...args: unknown[]) => mocks.loggerWarn(...args),
    error: (...args: unknown[]) => mocks.loggerError(...args),
  },
}))

const { GET } = await import("./route")

const request = (auth = "Bearer secreto") =>
  new NextRequest("http://localhost/api/cron/operational-metric-snapshots", { headers: { authorization: auth } })

beforeEach(() => {
  vi.clearAllMocks()
  process.env.CRON_SECRET = "secreto"
  mocks.verifyCronSecret.mockReturnValue(true)
  mocks.capture.mockResolvedValue({ snapshotDate: "2026-11-28", written: 12 })
  mocks.withCronLock.mockImplementation(async (_name: string, run: () => Promise<unknown>) => run())
})

describe("GET /api/cron/operational-metric-snapshots", () => {
  it("captura bajo el lock del cron (deja su corrida en cron_runs) y responde el resultado", async () => {
    const response = await GET(request())

    expect(response.status).toBe(200)
    expect(mocks.withCronLock).toHaveBeenCalledWith("operational-metric-snapshots", expect.any(Function))
    expect(mocks.capture).toHaveBeenCalledTimes(1)
    await expect(response.json()).resolves.toEqual({ ok: true, snapshotDate: "2026-11-28", written: 12 })
  })

  it("rechaza sin el secreto y no captura ni abre corrida", async () => {
    mocks.verifyCronSecret.mockReturnValue(false)

    const response = await GET(request("Bearer otro"))

    expect(response.status).toBe(401)
    expect(mocks.withCronLock).not.toHaveBeenCalled()
    expect(mocks.capture).not.toHaveBeenCalled()
  })

  it("500 sin CRON_SECRET configurado", async () => {
    delete process.env.CRON_SECRET

    const response = await GET(request())

    expect(response.status).toBe(500)
    expect(mocks.withCronLock).not.toHaveBeenCalled()
  })

  it("409 y sin captura cuando otra corrida está en curso", async () => {
    mocks.withCronLock.mockResolvedValue({ skipped: true, reason: "otra corrida en curso" })

    const response = await GET(request())

    expect(response.status).toBe(409)
    await expect(response.json()).resolves.toMatchObject({ ok: false, outcome: "conflict" })
    expect(mocks.capture).not.toHaveBeenCalled()
  })

  it("500 si la captura falla (el lock deja la corrida en «failed» y relanza)", async () => {
    mocks.capture.mockRejectedValue(new Error("db caída"))

    const response = await GET(request())

    expect(response.status).toBe(500)
    expect(mocks.loggerError).toHaveBeenCalled()
  })
})
