import { beforeEach, describe, expect, it, vi } from "vitest"

const mockHeaders = vi.hoisted(() => vi.fn())
const mockCheckRateLimit = vi.hoisted(() => vi.fn())
const mockConsumeFixedWindowLimit = vi.hoisted(() => vi.fn())
const mockRecordFailure = vi.hoisted(() => vi.fn())
const mockRecordSuccessForTelemetry = vi.hoisted(() => vi.fn())
const mockCreateTaeSubmission = vi.hoisted(() => vi.fn())
const mockIsRouteOperational = vi.hoisted(() => vi.fn())
const mockSafeParse = vi.hoisted(() => vi.fn())

vi.mock("next/headers", () => ({ headers: mockHeaders }))
vi.mock("sharp", () => ({ default: vi.fn() }))
vi.mock("@/lib/services/rate-limit", () => ({
  checkRateLimit: mockCheckRateLimit,
  consumeFixedWindowLimit: mockConsumeFixedWindowLimit,
  recordFailure: mockRecordFailure,
  recordSuccessForTelemetry: mockRecordSuccessForTelemetry,
}))
vi.mock("@/lib/services/fuel-tae", () => ({ createTaeSubmission: mockCreateTaeSubmission }))
vi.mock("@/lib/services/module-toggles", () => ({ isRouteOperational: mockIsRouteOperational }))
vi.mock("@/lib/validation/fuel-tae", () => ({
  taeEvidenceKinds: [],
  taePublicSubmissionSchema: { safeParse: mockSafeParse },
}))
vi.mock("@/lib/file-validation", () => ({ MimeType: { IMAGE: "image" }, validateFileBuffer: vi.fn() }))
vi.mock("@/lib/services/tae-ocr", () => ({ extractMeterReading: vi.fn() }))

const { TaeLinkUnavailable, TaeSubmissionConflict, TaeSubmissionRejected } = await import("@/lib/services/fuel-tae/errors")
const { PossibleDuplicateLoad } = await import("@/lib/combustibles/field-load-rules")

const trustedIp = "198.51.100.24"

function headersFor(xForwardedFor: string) {
  return {
    get: (key: string) => ({
      "cf-connecting-ip": trustedIp,
      "x-forwarded-for": xForwardedFor,
    })[key] ?? null,
  }
}

function makeRequest(): Request {
  const formData = new FormData()
  formData.set("payload", "{}")
  return { formData: () => Promise.resolve(formData) } as unknown as Request
}

describe("POST /api/tae/submit", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockHeaders.mockResolvedValue(headersFor("10.0.0.1"))
    mockIsRouteOperational.mockResolvedValue(true)
    mockConsumeFixedWindowLimit.mockResolvedValue({ allowed: true, remaining: 1 })
    mockCheckRateLimit.mockResolvedValue({ allowed: true, waitTimeRemainingMs: 0 })
    mockSafeParse.mockReturnValue({ success: true, data: { worksiteId: "ws-1" } })
    mockCreateTaeSubmission.mockResolvedValue({ id: "tae-1" })
  })

  it("mantiene límites y auditoría por IP confiable aunque rote X-Forwarded-For", async () => {
    const { POST } = await import("./route")

    await POST(makeRequest())
    mockHeaders.mockResolvedValue(headersFor("10.0.0.2"))
    await POST(makeRequest())

    expect(mockConsumeFixedWindowLimit.mock.calls
      .filter(([key]) => String(key).startsWith("tae:submit-volume:ip:"))
      .map(([key]) => key)).toEqual([
      `tae:submit-volume:ip:${trustedIp}`,
      `tae:submit-volume:ip:${trustedIp}`,
    ])
    expect(mockCheckRateLimit.mock.calls.map(([key]) => key)).toEqual([
      `tae:submit:${trustedIp}`,
      `tae:submit:${trustedIp}`,
    ])
    expect(mockRecordSuccessForTelemetry.mock.calls.map(([key]) => key)).toEqual([
      `tae:submit:${trustedIp}`,
      `tae:submit:${trustedIp}`,
    ])
    expect(mockCreateTaeSubmission).toHaveBeenNthCalledWith(1, expect.objectContaining({ ipAddress: trustedIp }))
    expect(mockCreateTaeSubmission).toHaveBeenNthCalledWith(2, expect.objectContaining({ ipAddress: trustedIp }))
  })

  it("registra el fallo en el límite confiable cuando la carga TAE falla", async () => {
    mockCreateTaeSubmission.mockRejectedValueOnce(new Error("fallo de carga"))
    const { POST } = await import("./route")

    const response = await POST(makeRequest())

    expect(response.status).toBe(400)
    expect(mockRecordFailure).toHaveBeenCalledWith(`tae:submit:${trustedIp}`, { maxAttempts: 12 })
  })

  it.each([
    ["meter_regression", "La lectura 100 es menor que la última registrada para este equipo (200). Pide a tu supervisor que lo corrija.", "meterReading"],
    ["over_capacity", "Los 500 L superan la capacidad del estanque de este equipo (300 L).", "liters"],
    ["filler_seal", "El sello retirado \"777777\" no parece un número real.", "removedSealNumber"],
  ] as const)("responde 422 con el motivo para el operador cuando el servicio rechaza (%s)", async (code, message, field) => {
    mockCreateTaeSubmission.mockRejectedValueOnce(new TaeSubmissionRejected(message, code, field))
    const { POST } = await import("./route")

    const response = await POST(makeRequest())

    expect(response.status).toBe(422)
    expect(await response.json()).toEqual({ ok: false, code, field, message })
    // Un rechazo de negocio no es abuso: no cuenta contra el límite de reintentos del origen.
    expect(mockRecordFailure).not.toHaveBeenCalled()
  })

  it("responde 409 sin id ni token cuando la clave de envío es de otra carga, y no cuenta como abuso", async () => {
    mockCreateTaeSubmission.mockRejectedValueOnce(new TaeSubmissionConflict())
    const { POST } = await import("./route")

    const response = await POST(makeRequest())

    expect(response.status).toBe(409)
    const body = await response.json()
    expect(body).toMatchObject({ ok: false, code: "client_submission_conflict" })
    expect(body).not.toHaveProperty("data")
    expect(JSON.stringify(body)).not.toContain("publicResultToken")
    expect(mockRecordFailure).not.toHaveBeenCalled()
  })

  it.each(["revoked", "expired"] as const)("responde 410 con qué hacer cuando el QR de una carga guardada ya no vale (%s), sin contar como abuso", async (reason) => {
    mockCreateTaeSubmission.mockRejectedValueOnce(new TaeLinkUnavailable(reason))
    const { POST } = await import("./route")

    const response = await POST(makeRequest())

    // 410 no es reintentable para el teléfono (`tae-submitter`): la carga queda
    // fallida con este mensaje en vez de reintentarse para siempre.
    expect(response.status).toBe(410)
    const body = await response.json()
    expect(body).toMatchObject({ ok: false, code: "link_unavailable" })
    expect(body.message).toContain("Corregir y reenviar")
    expect(mockRecordFailure).not.toHaveBeenCalled()
  })

  it("un enlace que nunca existió sigue contando contra el límite del origen", async () => {
    mockCreateTaeSubmission.mockRejectedValueOnce(new Error("Este enlace TAE no está disponible"))
    const { POST } = await import("./route")

    const response = await POST(makeRequest())

    expect(response.status).toBe(400)
    expect(mockRecordFailure).toHaveBeenCalledWith(`tae:submit:${trustedIp}`, { maxAttempts: 12 })
  })

  it("responde 422 con la otra carga cuando una carga sin conexión parece repetida", async () => {
    mockCreateTaeSubmission.mockRejectedValueOnce(new PossibleDuplicateLoad({
      id: "t1", loadedAt: "2026-11-20T13:00:00.000Z", liters: 100, equipment: "LS-1", href: "/combustibles/cargas?id=t1",
    }))
    const { POST } = await import("./route")

    const response = await POST(makeRequest())

    expect(response.status).toBe(422)
    expect(await response.json()).toMatchObject({ ok: false, code: "possible_duplicate" })
    expect(mockRecordFailure).not.toHaveBeenCalled()
  })
})
