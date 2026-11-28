import { beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"

const mocks = vi.hoisted(() => ({
  verifyCronSecret: vi.fn(),
  getHealth: vi.fn(),
  withCronLock: vi.fn(),
  loggerWarn: vi.fn(),
  loggerError: vi.fn(),
}))

vi.mock("@/lib/security/cron-auth", () => ({
  verifyCronSecret: (...args: unknown[]) => mocks.verifyCronSecret(...args),
}))
vi.mock("@/lib/services/operational-metric-snapshots", () => ({
  getOperationalSnapshotHealth: (...args: unknown[]) => mocks.getHealth(...args),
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

const request = () => new NextRequest("http://localhost/api/cron/operational-snapshot-health", { headers: { authorization: "Bearer secreto" } })

const healthy = {
  lastSnapshotDate: "2026-11-28",
  ageDays: 0,
  activeWorksites: 3,
  expectedRowsPerDay: 12,
  lastDayRows: 12,
  lastDayComplete: true,
  completeDaysLast30: 20,
}

beforeEach(() => {
  vi.clearAllMocks()
  process.env.CRON_SECRET = "secreto"
  mocks.verifyCronSecret.mockReturnValue(true)
  mocks.getHealth.mockResolvedValue(healthy)
  // Por defecto el lock deja pasar y devuelve lo que produce el trabajo.
  mocks.withCronLock.mockImplementation(async (_name: string, run: () => Promise<unknown>) => run())
})

describe("GET /api/cron/operational-snapshot-health", () => {
  it("responde 200 con salud al día", async () => {
    const response = await GET(request())

    expect(response.status).toBe(200)
    await expect(response.json()).resolves.toMatchObject({ ok: true, status: "healthy" })
  })

  it("PAN-3: responde 503 y ok:false cuando la salud es crítica", async () => {
    mocks.getHealth.mockResolvedValue({ ...healthy, ageDays: 5, lastSnapshotDate: "2026-11-23", completeDaysLast30: 1, lastDayComplete: true })

    const response = await GET(request())

    expect(response.status).toBe(503)
    await expect(response.json()).resolves.toMatchObject({ ok: false, status: "critical" })
  })

  it("PAN-3: responde 503 también con cobertura incompleta (degraded)", async () => {
    mocks.getHealth.mockResolvedValue({ ...healthy, lastDayRows: 6, lastDayComplete: false })

    const response = await GET(request())

    expect(response.status).toBe(503)
    await expect(response.json()).resolves.toMatchObject({ ok: false, status: "degraded" })
  })

  it("sin faenas activas no es una falla", async () => {
    mocks.getHealth.mockResolvedValue({ ...healthy, activeWorksites: 0, expectedRowsPerDay: 0 })

    const response = await GET(request())

    expect(response.status).toBe(200)
  })

  it("deja su corrida en cron_runs (withCronLock) y un 503 de salud no es una falla del cron", async () => {
    mocks.getHealth.mockResolvedValue({ ...healthy, lastDayRows: 6, lastDayComplete: false })

    const response = await GET(request())

    expect(mocks.withCronLock).toHaveBeenCalledWith("operational-snapshot-health", expect.any(Function))
    // El trabajo devuelve el hallazgo en vez de lanzar: la bitácora queda en «success» aunque el HTTP sea 503.
    expect(response.status).toBe(503)
  })

  it("409 cuando otra corrida está en curso y no consulta la salud", async () => {
    mocks.withCronLock.mockResolvedValue({ skipped: true, reason: "otra corrida en curso" })

    const response = await GET(request())

    expect(response.status).toBe(409)
    await expect(response.json()).resolves.toMatchObject({ ok: false, outcome: "conflict" })
    expect(mocks.getHealth).not.toHaveBeenCalled()
  })

  it("rechaza sin el secreto antes de abrir la corrida", async () => {
    mocks.verifyCronSecret.mockReturnValue(false)

    const response = await GET(request())

    expect(response.status).toBe(401)
    expect(mocks.withCronLock).not.toHaveBeenCalled()
  })

  it("500 si la lectura de salud falla", async () => {
    mocks.getHealth.mockRejectedValue(new Error("db caída"))

    const response = await GET(request())

    expect(response.status).toBe(500)
  })
})
