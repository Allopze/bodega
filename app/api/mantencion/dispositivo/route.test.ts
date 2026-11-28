import { beforeEach, describe, expect, it, vi } from "vitest"
import { consumeFixedWindowLimit } from "@/lib/services/rate-limit"
import { issueDeviceCredential } from "@/lib/services/mantencion/device-credentials"
import { POST } from "./route"

vi.mock("@/lib/auth/can", () => ({
  guardPermission: vi.fn(async () => ({
    error: null,
    session: { user: { id: "u-1", name: "Ana Mecánica", email: "ana@e2e.chome.cl", sessionIssuedAt: 1_000 } },
  })),
}))

vi.mock("@/lib/services/rate-limit", () => ({
  consumeFixedWindowLimit: vi.fn(async () => ({ allowed: true, remaining: 19 })),
}))

vi.mock("@/lib/services/mantencion/device-credentials", () => ({
  DeviceReissueBlockedError: class extends Error {},
  issueDeviceCredential: vi.fn(async () => ({ token: "token-nuevo", expiresAt: "2026-12-28T00:00:00.000Z", credentialId: "c-1" })),
}))

vi.mock("@/lib/logger", () => ({ logger: { error: vi.fn() } }))

const DEVICE_ID = "00000000-0000-4000-8000-0000000000d1"

const request = () => new Request("http://localhost/api/mantencion/dispositivo", {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ deviceId: DEVICE_ID, label: "Tablet taller" }),
})

beforeEach(() => {
  vi.mocked(consumeFixedWindowLimit).mockClear()
  vi.mocked(issueDeviceCredential).mockClear()
  vi.mocked(consumeFixedWindowLimit).mockResolvedValue({ allowed: true, remaining: 19 })
})

describe("POST /api/mantencion/dispositivo: tope de credenciales por cuenta (APP-7, informe 28-11)", () => {
  it("cada cuenta tiene su propio cupo de emisiones", async () => {
    await POST(request())
    expect(consumeFixedWindowLimit).toHaveBeenCalledWith("mant-device-issue:u-1", expect.objectContaining({ maxAttempts: 20 }))
  })

  it("sobre el cupo contesta 429 y no emite ninguna credencial nueva", async () => {
    vi.mocked(consumeFixedWindowLimit).mockResolvedValueOnce({ allowed: false, remaining: 0 })
    const response = await POST(request())
    expect(response.status).toBe(429)
    expect(response.headers.get("retry-after")).toBe("3600")
    expect(await response.json()).toMatchObject({ ok: false, code: "rate_limited" })
    expect(issueDeviceCredential).not.toHaveBeenCalled()
  })

  it("dentro del cupo emite la credencial como antes", async () => {
    const response = await POST(request())
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ token: "token-nuevo", user: { id: "u-1" } })
    expect(issueDeviceCredential).toHaveBeenCalledTimes(1)
  })
})
