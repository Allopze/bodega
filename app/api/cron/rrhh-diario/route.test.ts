import { NextRequest } from "next/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

const calls = vi.hoisted(() => [] as string[])
const mocks = vi.hoisted(() => ({
  isRouteOperational: vi.fn(),
  loadHrTransferSettings: vi.fn(),
  runHrTransfer: vi.fn(),
  grantProgressiveDays: vi.fn(),
  reroutePendingAbsences: vi.fn(),
  remindUnresolvedAbsences: vi.fn(),
  runHrDailyAlerts: vi.fn(),
  loggerError: vi.fn(),
  ledger: vi.fn(),
}))

vi.mock("@/db", () => ({ db: {} }))
vi.mock("@/lib/services/module-toggles", () => ({ isRouteOperational: mocks.isRouteOperational }))
vi.mock("@/lib/services/rate-limit", () => ({ consumeFixedWindowLimit: async () => ({ allowed: true, remaining: 9 }) }))
vi.mock("@/lib/services/cron-lock", () => ({
  withCronLock: async (job: string, run: () => Promise<unknown>) => {
    try {
      const result = await run()
      mocks.ledger(job, "success")
      return result
    } catch (error) {
      mocks.ledger(job, "failed")
      throw error
    }
  },
}))
vi.mock("@/lib/integrations/talana/hr/hr-settings", () => ({ loadHrTransferSettings: mocks.loadHrTransferSettings }))
vi.mock("@/lib/integrations/talana/hr/hr-transfer", () => ({ HR_TRANSFER_JOB: "rrhh-traslado", runHrTransfer: mocks.runHrTransfer }))
vi.mock("@/lib/services/hr/balances", () => ({ grantProgressiveDays: mocks.grantProgressiveDays }))
vi.mock("@/lib/services/hr/approvals", () => ({
  reroutePendingAbsences: mocks.reroutePendingAbsences, remindUnresolvedAbsences: mocks.remindUnresolvedAbsences,
}))
vi.mock("@/lib/services/hr/alerts", () => ({ runHrDailyAlerts: mocks.runHrDailyAlerts }))
vi.mock("@/lib/logger", () => ({ logger: { error: mocks.loggerError } }))

const { GET } = await import("./route")
const { HrTransferFailure } = await import("@/lib/integrations/talana/hr/hr-failure")

const request = (authorization = "Bearer cron-secret") => new NextRequest("http://localhost/api/cron/rrhh-diario", { headers: { authorization } })
const step = <T,>(name: string, result: T) => async () => {
  calls.push(name)
  return result
}

describe("GET /api/cron/rrhh-diario", () => {
  beforeEach(() => {
    process.env.CRON_SECRET = "cron-secret"
    vi.clearAllMocks()
    calls.length = 0
    mocks.isRouteOperational.mockResolvedValue(true)
    mocks.loadHrTransferSettings.mockResolvedValue({ mode: "apply", sending: "manual", contacts: "real" })
    mocks.runHrTransfer.mockImplementation(step("traslado", { runId: "run-1", status: "success" }))
    mocks.grantProgressiveDays.mockImplementation(step("progresivos", { granted: 1, corrected: 0, failed: 0 }))
    mocks.reroutePendingAbsences.mockImplementation(step("reasignar", { moved: 2, failed: 0, notify: step("avisar reasignadas", undefined) }))
    mocks.remindUnresolvedAbsences.mockImplementation(step("recordar", { unresolved: 0 }))
    mocks.runHrDailyAlerts.mockImplementation(step("avisos", { contractEndings: 0, accumulated: 0 }))
  })

  it("corre los cinco pasos en orden, con el modo configurado", async () => {
    const response = await GET(request())
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({
      ok: true, outcome: "success", code: "RRHH_CRON_SUCCESS",
      steps: { traslado: { ok: true, runId: "run-1" }, progresivos: { granted: 1 }, reasignar: { moved: 2 }, recordar: { ok: true }, avisos: { ok: true } },
    })
    expect(calls).toEqual(["traslado", "progresivos", "reasignar", "avisar reasignadas", "recordar", "avisos"])
    expect(mocks.runHrTransfer).toHaveBeenCalledWith({ trigger: "cron", mode: "apply" })
  })

  it("un paso que falla no detiene a los que siguen; la respuesta dice cuáles y el registro sólo lleva códigos", async () => {
    const personal = new Error("RUT 12.345.678-5 de Ana Soto")
    mocks.runHrTransfer.mockRejectedValue(new HrTransferFailure("TALANA_TIMEOUT"))
    mocks.grantProgressiveDays.mockRejectedValue(personal)
    mocks.reroutePendingAbsences.mockRejectedValue(personal)
    const response = await GET(request())
    const body = await response.text()
    expect(response.status).toBe(503)
    expect(JSON.parse(body)).toMatchObject({
      ok: false, outcome: "partial", code: "RRHH_CRON_PARTIAL", failed: ["traslado", "progresivos", "reasignar"],
      steps: { traslado: { ok: false, code: "TALANA_TIMEOUT" }, avisos: { ok: true } },
    })
    expect(calls).toEqual(["recordar", "avisos"])
    expect(mocks.ledger).toHaveBeenCalledWith("rrhh-diario", "failed")
    expect(body + JSON.stringify(mocks.loggerError.mock.calls)).not.toMatch(/Ana|12\.345/)

    mocks.runHrDailyAlerts.mockRejectedValue(personal)
    expect((await (await GET(request())).json()).failed).toEqual(["traslado", "progresivos", "reasignar", "avisos"])
  })

  it("si alguien quedó sin hacer, el paso cuenta como falla y conserva lo que sí se hizo", async () => {
    mocks.grantProgressiveDays.mockResolvedValue({ granted: 3, corrected: 0, failed: 1 })
    const body = await (await GET(request())).json()
    expect(body).toMatchObject({ outcome: "partial", failed: ["progresivos"], steps: { progresivos: { ok: false, granted: 3, failed: 1 } } })
    expect(calls).toEqual(["traslado", "reasignar", "avisar reasignadas", "recordar", "avisos"])
  })

  it("un traslado que se detuvo sin escribir cuenta como falla", async () => {
    mocks.runHrTransfer.mockResolvedValue({ runId: "run-2", status: "blocked", blockReason: "caida_de_personas" })
    const body = await (await GET(request())).json()
    expect(body).toMatchObject({ outcome: "partial", failed: ["traslado"], steps: { traslado: { code: "HR_TRANSFER_BLOCKED" } } })
    expect(calls).toEqual(["progresivos", "reasignar", "avisar reasignadas", "recordar", "avisos"])
  })

  it("con el traslado apagado corren los demás", async () => {
    mocks.loadHrTransferSettings.mockResolvedValue({ mode: "off", sending: "manual", contacts: "masked" })
    expect((await GET(request())).status).toBe(200)
    expect(mocks.runHrTransfer).not.toHaveBeenCalled()
    expect(calls).toEqual(["progresivos", "reasignar", "avisar reasignadas", "recordar", "avisos"])
  })

  it("sin la clave, o con el módulo apagado, no corre nada", async () => {
    for (const authorization of ["", "Bearer otra", "cron-secret"]) expect((await GET(request(authorization))).status).toBe(401)
    mocks.isRouteOperational.mockResolvedValue(false)
    const response = await GET(request())
    expect(await response.json()).toMatchObject({ ok: true, outcome: "disabled", code: "RRHH_CRON_DISABLED" })
    expect(mocks.isRouteOperational).toHaveBeenCalledWith("/api/cron/rrhh-diario")
    expect(calls).toEqual([])
  })
})
