/**
 * Contrato de la ruta de cron `fleet-daily-report` — mismo patrón que
 * `app/api/cron/deadline-reminders/route.test.ts`: secreto, lock de corrida,
 * mapeo de desenlaces y errores seguros.
 */
import { beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"

const mocks = vi.hoisted(() => ({
  verifyCronSecret: vi.fn(),
  work: vi.fn(),
  withCronLock: vi.fn(),
  loggerInfo: vi.fn(), loggerWarn: vi.fn(), loggerError: vi.fn(),
}))

vi.mock("@/lib/security/cron-auth", () => ({
  verifyCronSecret: (...args: unknown[]) => mocks.verifyCronSecret(...args),
}))
vi.mock("@/lib/services/fleet-daily-report", () => ({
  runFleetDailyReport: (...args: unknown[]) => mocks.work(...args),
}))
vi.mock("@/lib/services/cron-lock", () => ({
  withCronLock: (...args: unknown[]) => mocks.withCronLock(...args),
}))
vi.mock("@/lib/logger", () => ({
  logger: {
    info: (...args: unknown[]) => mocks.loggerInfo(...args),
    warn: (...args: unknown[]) => mocks.loggerWarn(...args),
    error: (...args: unknown[]) => mocks.loggerError(...args),
  },
}))

const { GET } = await import("./route")

const request = (auth = "Bearer secreto") =>
  new NextRequest("http://localhost/api/cron/fleet-daily-report", { headers: { authorization: auth } })

const successResult = {
  outcome: "success" as const,
  reportDay: "2026-09-14",
  recipients: 4,
  sent: 4,
  failed: 0,
  skipped: 0,
}

beforeEach(() => {
  vi.clearAllMocks()
  process.env.CRON_SECRET = "secreto"
  mocks.verifyCronSecret.mockReturnValue(true)
  mocks.work.mockResolvedValue(successResult)
  mocks.withCronLock.mockImplementation(async (_n: string, run: () => Promise<unknown>) => run())
})

describe("GET /api/cron/fleet-daily-report", () => {
  it("genera el informe y responde 200 con código y contadores", async () => {
    const response = await GET(request())
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.ok).toBe(true)
    expect(body.outcome).toBe("success")
    expect(body.code).toBe("FLEET_DAILY_REPORT_SUCCESS")
    expect(body.reportDay).toBe("2026-09-14")
    expect(body.recipients).toBe(4)
    expect(body.sent).toBe(4)
    expect(body.failed).toBe(0)
    expect(body.skipped).toBe(0)
    expect(mocks.work).toHaveBeenCalledTimes(1)
  })

  it("un informe deshabilitado responde 200", async () => {
    mocks.work.mockResolvedValue({
      outcome: "disabled",
      reportDay: "2026-09-14",
      recipients: 0,
      sent: 0,
      failed: 0,
      skipped: 0,
      reason: "fleet daily report disabled",
    })
    const response = await GET(request())
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.ok).toBe(true)
    expect(body.outcome).toBe("disabled")
    expect(body.code).toBe("FLEET_DAILY_REPORT_DISABLED")
    expect(body.reason).toBe("fleet daily report disabled")
  })

  it("un envío parcial responde 503", async () => {
    mocks.work.mockResolvedValue({
      outcome: "partial",
      reportDay: "2026-09-14",
      recipients: 4,
      sent: 3,
      failed: 1,
      skipped: 0,
      reason: "smtp rejected one recipient",
    })
    const response = await GET(request())
    expect(response.status).toBe(503)
    const body = await response.json()
    expect(body.ok).toBe(false)
    expect(body.outcome).toBe("partial")
    expect(body.code).toBe("FLEET_DAILY_REPORT_PARTIAL")
    expect(body.sent).toBe(3)
    expect(body.failed).toBe(1)
  })

  it("un desenlace failed del servicio responde 503", async () => {
    mocks.work.mockResolvedValue({
      outcome: "failed",
      reportDay: "2026-09-14",
      recipients: 4,
      sent: 0,
      failed: 4,
      skipped: 0,
      reason: "smtp unavailable",
    })
    const response = await GET(request())
    expect(response.status).toBe(503)
    const body = await response.json()
    expect(body.ok).toBe(false)
    expect(body.outcome).toBe("failed")
    expect(body.code).toBe("FLEET_DAILY_REPORT_FAILED")
    expect(body.failed).toBe(4)
  })

  it("un fallo lanzado responde 503 con mensaje seguro", async () => {
    mocks.work.mockRejectedValue(new Error("se cayó"))
    const response = await GET(request())
    expect(response.status).toBe(503)
    const body = await response.json()
    expect(body.ok).toBe(false)
    expect(body.outcome).toBe("failed")
    expect(body.code).toBe("FLEET_DAILY_REPORT_FAILED")
    expect(body.error).toBe("se cayó")
    expect(mocks.loggerError).toHaveBeenCalled()
  })

  it("oculta errores internos del driver tras el mensaje de respaldo", async () => {
    mocks.work.mockRejectedValue(new Error("Failed query: select * from fleet_vehicles", { cause: new Error("boom") }))
    const response = await GET(request())
    expect(response.status).toBe(503)
    const body = await response.json()
    expect(body.outcome).toBe("failed")
    expect(body.code).toBe("FLEET_DAILY_REPORT_FAILED")
    expect(body.error).toBe("No fue posible generar el reporte diario de flota")
  })

  it("sin CRON_SECRET configurado falla con 500, no con 200 en silencio", async () => {
    delete process.env.CRON_SECRET
    const response = await GET(request())
    expect(response.status).toBe(500)
    const body = await response.json()
    expect(body.ok).toBe(false)
    expect(body.outcome).toBe("failed")
    expect(body.code).toBe("FLEET_DAILY_REPORT_CONFIGURATION")
    expect(mocks.withCronLock).not.toHaveBeenCalled()
    expect(mocks.work).not.toHaveBeenCalled()
  })

  it("rechaza sin secreto correcto y no ejecuta nada", async () => {
    mocks.verifyCronSecret.mockReturnValue(false)
    const response = await GET(request("Bearer otro"))
    expect(response.status).toBe(401)
    const body = await response.json()
    expect(body.ok).toBe(false)
    expect(body.outcome).toBe("unauthorized")
    expect(body.code).toBe("FLEET_DAILY_REPORT_UNAUTHORIZED")
    expect(mocks.withCronLock).not.toHaveBeenCalled()
    expect(mocks.work).not.toHaveBeenCalled()
  })

  it("pasa por el lock de corrida, con el nombre del job", async () => {
    await GET(request())
    expect(mocks.withCronLock).toHaveBeenCalledWith("fleet-daily-report", expect.any(Function))
  })

  it("un disparo solapado se salta sin ejecutar el servicio", async () => {
    mocks.withCronLock.mockResolvedValue({ skipped: true, reason: "another run in progress" })
    const response = await GET(request())
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.ok).toBe(true)
    expect(body.outcome).toBe("skipped")
    expect(body.code).toBe("FLEET_DAILY_REPORT_SKIPPED")
    expect(body.reason).toBe("another run in progress")
    expect(mocks.work).not.toHaveBeenCalled()
  })
})
