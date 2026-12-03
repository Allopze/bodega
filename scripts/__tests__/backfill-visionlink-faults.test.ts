import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  loadVisionLinkConfig: vi.fn(),
  syncVisionLinkHealth: vi.fn(),
  withCronLock: vi.fn(async (_job: string, run: () => Promise<unknown>, _options?: { ledger?: boolean }) => run()),
}))

vi.mock("@/lib/integrations/visionlink/visionlink-settings", () => ({ loadVisionLinkConfig: (...args: unknown[]) => Reflect.apply(mocks.loadVisionLinkConfig, null, args) }))
vi.mock("@/lib/integrations/visionlink/visionlink-health-sync", () => ({ syncVisionLinkHealth: (...args: unknown[]) => Reflect.apply(mocks.syncVisionLinkHealth, null, args) }))
vi.mock("@/lib/services/cron-lock", () => ({ withCronLock: (...args: [string, () => Promise<unknown>, { ledger?: boolean }?]) => Reflect.apply(mocks.withCronLock, null, args) }))

const { parseFaultsBackfillArgs, runFaultsBackfill } = await import("../backfill-visionlink-faults")

const CONFIG = { clientId: "id", clientSecret: "secret", scope: "", syncEnabled: true, hasCredentials: true }
const RESULT = { summaries: 6, faultsFrom: "2026-10-01T00:00:00Z", faultsTo: "2026-10-31T00:00:00Z", faultsInserted: 40, faultsUpdated: 0, failedWindows: [] }

describe("parseFaultsBackfillArgs", () => {
  it("exige --from con una fecha válida", () => {
    expect(() => parseFaultsBackfillArgs([], "2026-12-03")).toThrow(/--from=YYYY-MM-DD/)
    expect(() => parseFaultsBackfillArgs(["--from=2026-13-01"], "2026-12-03")).toThrow(/--from=YYYY-MM-DD/)
    expect(() => parseFaultsBackfillArgs(["--from=2026-02-30"], "2026-12-03")).toThrow(/--from=YYYY-MM-DD/)
  })

  it("--to es hoy por defecto y se valida", () => {
    expect(parseFaultsBackfillArgs(["--from=2026-11-01"], "2026-12-03")).toEqual({ from: "2026-11-01", to: "2026-12-03" })
    expect(parseFaultsBackfillArgs(["--from=2026-11-01", "--to=2026-11-10"], "2026-12-03")).toEqual({ from: "2026-11-01", to: "2026-11-10" })
    expect(() => parseFaultsBackfillArgs(["--from=2026-11-01", "--to=hoy"], "2026-12-03")).toThrow(/--to/)
  })

  it("--from no puede ser posterior a --to", () => {
    expect(() => parseFaultsBackfillArgs(["--from=2026-11-10", "--to=2026-11-01"], "2026-12-03")).toThrow(/posterior/)
  })
})

describe("runFaultsBackfill", () => {
  const log = vi.fn()

  beforeEach(() => {
    vi.clearAllMocks()
    mocks.loadVisionLinkConfig.mockResolvedValue(CONFIG)
    mocks.syncVisionLinkHealth.mockResolvedValue(RESULT)
    mocks.withCronLock.mockImplementation(async (_job, run) => run())
  })

  it("sincroniza el rango con el candado de la salud y sin bitácora, e imprime el resumen sin credenciales", async () => {
    const outcome = await runFaultsBackfill({ from: "2026-10-01", to: "2026-10-31" }, log)
    expect(outcome).toEqual({ exitCode: 0 })
    expect(mocks.withCronLock).toHaveBeenCalledWith("fuel-visionlink-health", expect.any(Function), { ledger: false })
    expect(mocks.syncVisionLinkHealth).toHaveBeenCalledWith(CONFIG, { from: "2026-10-01", to: "2026-10-31" })
    const printed = log.mock.calls.map((call) => String(call[0])).join("\n")
    expect(printed).toContain("faultsInserted")
    expect(printed).not.toContain("secret")
  })

  it("sin credenciales no llama a VisionLink", async () => {
    mocks.loadVisionLinkConfig.mockResolvedValue({ ...CONFIG, clientSecret: "", hasCredentials: false })
    await expect(runFaultsBackfill({ from: "2026-10-01", to: "2026-10-31" }, log)).rejects.toThrow(/credenciales/)
    expect(mocks.syncVisionLinkHealth).not.toHaveBeenCalled()
  })

  it("si el cron de salud tiene el candado, no arranca y lo dice", async () => {
    mocks.withCronLock.mockResolvedValue({ skipped: true, reason: "otra corrida en curso" })
    await expect(runFaultsBackfill({ from: "2026-10-01", to: "2026-10-31" }, log)).rejects.toThrow(/en curso/)
    expect(mocks.syncVisionLinkHealth).not.toHaveBeenCalled()
  })

  it("una ventana rechazada deja el código de salida en 1, salvo la de retención", async () => {
    const window = { from: "2026-10-01", to: "2026-10-31", code: "VISIONLINK_TIMEOUT", status: null }
    mocks.syncVisionLinkHealth.mockResolvedValue({ ...RESULT, failedWindows: [{ ...window, beyondRetention: false }] })
    expect(await runFaultsBackfill({ from: "2026-10-01", to: "2026-10-31" }, log)).toEqual({ exitCode: 1 })

    mocks.syncVisionLinkHealth.mockResolvedValue({ ...RESULT, failedWindows: [{ ...window, code: "VISIONLINK_HTTP_ERROR", status: 400, beyondRetention: true }] })
    expect(await runFaultsBackfill({ from: "2024-01-01", to: "2026-10-31" }, log)).toEqual({ exitCode: 0 })
  })
})
