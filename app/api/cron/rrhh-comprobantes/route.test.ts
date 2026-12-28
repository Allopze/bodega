import { NextRequest } from "next/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  loadHrTransferSettings: vi.fn(), runHrReceipts: vi.fn(), loggerError: vi.fn(),
  withCronLock: vi.fn((_job: string, run: () => Promise<unknown>) => run()),
}))

vi.mock("@/lib/services/module-toggles", () => ({ isRouteOperational: async () => true }))
vi.mock("@/lib/services/rate-limit", () => ({ consumeFixedWindowLimit: async () => ({ allowed: true, remaining: 9 }) }))
vi.mock("@/lib/services/cron-lock", () => ({ withCronLock: mocks.withCronLock }))
vi.mock("@/lib/integrations/talana/hr/hr-settings", () => ({ loadHrTransferSettings: mocks.loadHrTransferSettings }))
vi.mock("@/lib/integrations/talana/hr/hr-receipts", () => ({ HR_RECEIPTS_JOB: "rrhh-comprobantes", runHrReceipts: mocks.runHrReceipts }))
vi.mock("@/lib/logger", () => ({ logger: { error: mocks.loggerError } }))

const { GET } = await import("./route")
const { HrTransferFailure } = await import("@/lib/integrations/talana/hr/hr-failure")

const request = (authorization = "Bearer cron-secret") => new NextRequest("http://localhost/api/cron/rrhh-comprobantes", { headers: { authorization } })

describe("GET /api/cron/rrhh-comprobantes", () => {
  beforeEach(() => {
    process.env.CRON_SECRET = "cron-secret"
    vi.clearAllMocks()
    mocks.loadHrTransferSettings.mockResolvedValue({ mode: "apply" })
    mocks.runHrReceipts.mockResolvedValue({ pending: 3, saved: 2, rejected: 1 })
  })

  it("baja sólo si el traslado está aplicando, y sólo con la clave", async () => {
    expect((await GET(request("Bearer otra"))).status).toBe(401)
    for (const mode of ["off", "simulate"]) {
      mocks.loadHrTransferSettings.mockResolvedValue({ mode })
      expect(await (await GET(request())).json()).toMatchObject({ ok: true, outcome: "disabled", code: "RRHH_CRON_DISABLED" })
    }
    expect(mocks.runHrReceipts).not.toHaveBeenCalled()
    // Queda anotado que corrió: si no, la revisión de salud la daría por caída.
    expect(mocks.withCronLock).toHaveBeenCalledTimes(2)

    mocks.loadHrTransferSettings.mockResolvedValue({ mode: "apply" })
    expect(await (await GET(request())).json()).toEqual({
      ok: true, outcome: "success", code: "RRHH_CRON_SUCCESS", health: "healthy", pending: 3, saved: 2, rejected: 1,
    })
  })

  it("una falla responde con su código, sin su mensaje", async () => {
    mocks.runHrReceipts.mockRejectedValueOnce(new HrTransferFailure("TALANA_AUTH_FAILED"))
    const response = await GET(request())
    expect(response.status).toBe(503)
    expect(await response.json()).toMatchObject({ ok: false, outcome: "failed", code: "RRHH_CRON_FAILED", errorCode: "TALANA_AUTH_FAILED" })
    mocks.runHrReceipts.mockRejectedValueOnce(new Error("Ana Soto, 12.345.678-5"))
    expect(await (await GET(request())).text() + JSON.stringify(mocks.loggerError.mock.calls)).not.toMatch(/Ana|12\.345/)
  })
})
