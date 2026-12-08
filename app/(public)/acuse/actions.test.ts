/**
 * Acuse público sin cuenta (`submitPublicAcknowledgement`): lo que ocurre
 * DESPUÉS de guardar el acuse no puede convertirlo en error (revisión UI/UX
 * 2026-12-08). Si la telemetría del limitador lanzaba, la acción respondía «No
 * fue posible registrar el acuse» sobre un acuse ya guardado, y la persona lo
 * volvía a intentar.
 */
import { afterEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  acknowledge: vi.fn(),
  recordSuccessForTelemetry: vi.fn(),
  recordFailure: vi.fn(),
  revalidatePath: vi.fn(),
  loggerError: vi.fn(),
}))

vi.mock("next/headers", () => ({ headers: async () => new Headers({ "user-agent": "vitest" }) }))
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidatePath }))
vi.mock("@/lib/security/login-rate-limit-ip", () => ({ resolveTrustedClientIp: () => "203.0.113.7" }))
vi.mock("@/lib/services/rate-limit", () => ({
  checkRateLimit: async () => ({ allowed: true }),
  recordFailure: mocks.recordFailure,
  recordSuccessForTelemetry: mocks.recordSuccessForTelemetry,
}))
vi.mock("@/lib/services/module-toggles", () => ({ isRouteOperational: async () => true }))
vi.mock("@/lib/services/prevention-permits", () => ({ acknowledgePermitCrewByPublicToken: mocks.acknowledge }))
vi.mock("@/lib/logger", () => ({ logger: { error: mocks.loggerError, warn: vi.fn(), info: vi.fn(), debug: vi.fn() } }))

const { submitPublicAcknowledgement } = await import("./actions")

function form() {
  const fd = new FormData()
  fd.set("kind", "permiso")
  fd.set("targetId", "crew-1")
  fd.set("token", "tok-1")
  return fd
}

afterEach(() => { vi.clearAllMocks() })

describe("submitPublicAcknowledgement", () => {
  it("un acuse guardado sigue siendo éxito aunque la telemetría falle, y el fallo queda en el log", async () => {
    mocks.acknowledge.mockResolvedValue(undefined)
    mocks.recordSuccessForTelemetry.mockRejectedValue(new Error("rate_limits no disponible"))

    const result = await submitPublicAcknowledgement({ ok: false, message: "" }, form())

    expect(result).toEqual({ ok: true, message: "Acuse registrado. Gracias." })
    expect(mocks.acknowledge).toHaveBeenCalledTimes(1)
    expect(mocks.loggerError).toHaveBeenCalledWith(expect.stringContaining("telemetría"), expect.any(Error))
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/acuse/permiso/crew-1/tok-1")
  })

  it("si el acuse no se guarda, responde el error y cuenta el intento fallido", async () => {
    mocks.acknowledge.mockRejectedValue(new Error("Token vencido"))

    const result = await submitPublicAcknowledgement({ ok: false, message: "" }, form())

    expect(result.ok).toBe(false)
    expect(mocks.recordFailure).toHaveBeenCalledTimes(1)
    expect(mocks.recordSuccessForTelemetry).not.toHaveBeenCalled()
  })
})
