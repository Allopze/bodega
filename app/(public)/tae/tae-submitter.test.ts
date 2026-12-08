// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const queue = vi.hoisted(() => ({
  countTaeQueue: vi.fn(async () => ({ total: 0, pending: 0, syncing: 0, failed: 0 })),
  enqueueTaeSubmission: vi.fn(async (_token: string, _payload: Record<string, unknown>, _evidence: unknown[]) => ({})),
  getFailedTaeSubmissions: vi.fn(async () => []),
  getPendingTaeSubmissions: vi.fn(async () => []),
  getTaeAccessToken: vi.fn(async () => "tok"),
  getTaeSubmission: vi.fn(async (_id: string): Promise<Record<string, unknown> | null> => null),
  registerTaeBackgroundSync: vi.fn(async () => true),
  updateTaeSubmission: vi.fn(async () => {}),
}))
vi.mock("@/lib/pwa/tae-offline-queue", () => queue)
vi.mock("@/lib/pwa/heartbeat", () => ({ getOrCreateDeviceId: () => "device-1", sendHeartbeat: vi.fn(async () => {}) }))

const { createPublicEnqueuer, createPublicSubmitter, sendQueued, taeSubmitTimeoutMs } = await import("./tae-submitter")

const MB = 1024 * 1024
const photo = (bytes: number) => ({ kind: "odometer" as const, blob: new Blob([new Uint8Array(bytes)], { type: "image/jpeg" }), fileName: "o.jpg" })
const PAYLOAD = { clientSubmissionId: "load-1", worksiteId: "ws-1", vehicleId: "veh-1" }

beforeEach(() => { vi.clearAllMocks() })
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  vi.useRealTimers()
})

describe("taeSubmitTimeoutMs (revisión 2026-12-08, M5)", () => {
  it("sin fotos conserva el plazo corto: la señal colgada se detecta pronto", () => {
    expect(taeSubmitTimeoutMs(2_000)).toBeLessThan(21_000)
  })

  it("con 3 fotos (1,5 MB) da tiempo para subirlas a ~32 kbit/s", () => {
    const uploadAt32kbps = (1.5 * MB / 4096) * 1000
    expect(taeSubmitTimeoutMs(1.5 * MB)).toBeGreaterThanOrEqual(20_000 + uploadAt32kbps)
  })

  it("tiene tope", () => {
    expect(taeSubmitTimeoutMs(50 * MB)).toBe(10 * 60_000)
  })
})

describe("sendQueued", () => {
  it("el plazo del envío crece con las fotos: una carga de 1,5 MB no se corta a los 20 s", async () => {
    const timeout = vi.spyOn(AbortSignal, "timeout")
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ ok: true, data: { publicResultToken: "res-1" } }), { status: 200 })))

    await expect(sendQueued({ id: "load-1", accessToken: "tok", payload: PAYLOAD, evidence: [photo(0.5 * MB), { ...photo(MB), kind: "liter_meter" as const }], attempts: 0 })).resolves.toBe("res-1")

    expect(timeout).toHaveBeenCalledTimes(1)
    expect(timeout.mock.calls[0]![0]).toBeGreaterThanOrEqual(taeSubmitTimeoutMs(1.5 * MB))
    expect(timeout.mock.calls[0]![0]).toBeGreaterThan(5 * 60_000)
  })
})

describe("createPublicSubmitter", () => {
  it("si el envío se rinde tras minutos, la carga se encola con la hora en que se mandó", async () => {
    vi.useFakeTimers({ toFake: ["Date"] })
    vi.setSystemTime(new Date("2026-12-08T15:00:00.000Z"))
    vi.stubGlobal("fetch", vi.fn(async () => {
      vi.setSystemTime(new Date("2026-12-08T15:06:00.000Z"))
      throw new DOMException("signal timed out", "TimeoutError")
    }))
    const refreshQueue = vi.fn(async () => {})

    const outcome = await createPublicSubmitter("tok", refreshQueue)(PAYLOAD, [photo(MB)])

    expect(outcome).toEqual({ kind: "queued" })
    expect(queue.enqueueTaeSubmission).toHaveBeenCalledTimes(1)
    expect(queue.enqueueTaeSubmission.mock.calls[0]![1]).toMatchObject({ clientSubmissionId: "load-1", offline: true, capturedAt: "2026-12-08T15:00:00.000Z" })
  })

  it("si la carga ya se guardó para después mientras el envío viajaba, el corte no la pisa (M6)", async () => {
    queue.getTaeSubmission.mockResolvedValueOnce({ id: "load-1", status: "syncing", attempts: 1 })
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("Failed to fetch") }))
    const refreshQueue = vi.fn(async () => {})

    const outcome = await createPublicSubmitter("tok", refreshQueue)(PAYLOAD, [photo(MB)])

    expect(outcome).toEqual({ kind: "queued" })
    expect(queue.getTaeSubmission).toHaveBeenCalledWith("load-1")
    expect(queue.enqueueTaeSubmission).not.toHaveBeenCalled()
    expect(refreshQueue).toHaveBeenCalled()
  })

  it("un rechazo del servidor no se encola", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ message: "Los litros no cuadran.", field: "liters" }), { status: 400 })))

    const outcome = await createPublicSubmitter("tok", vi.fn(async () => {}))(PAYLOAD, [photo(MB)])

    expect(outcome).toEqual({ kind: "rejected", message: "Los litros no cuadran.", field: "liters" })
    expect(queue.enqueueTaeSubmission).not.toHaveBeenCalled()
  })
})

describe("createPublicEnqueuer", () => {
  it("guarda la carga en el teléfono con la hora de ahora", async () => {
    const outcome = await createPublicEnqueuer("tok", vi.fn(async () => {}))(PAYLOAD, [photo(MB)])

    expect(outcome).toEqual({ kind: "queued" })
    expect(queue.enqueueTaeSubmission).toHaveBeenCalledTimes(1)
    expect(queue.enqueueTaeSubmission.mock.calls[0]![1]).toMatchObject({ clientSubmissionId: "load-1", offline: true })
  })
})
