import { beforeEach, describe, expect, it, vi } from "vitest"
import { Resend } from "resend"
import { resendProvider } from "./resend"
import { EMAIL_FROM_DISPLAY, type OutboundEmail } from "./types"

const { mockSend, mockBatchSend } = vi.hoisted(() => ({
  mockSend: vi.fn(),
  mockBatchSend: vi.fn(),
}))

vi.mock("resend", () => ({ Resend: vi.fn() }))

const API_KEY = "re_secret_key_123"

const message: OutboundEmail = {
  to: "user@example.cl",
  subject: "Asunto",
  text: "hola",
  html: "<p>hola</p>",
}

function sdkError(name: string, statusCode: number | null, errorMessage = `mensaje de ${name}`) {
  return { data: null, error: { name, statusCode, message: errorMessage }, headers: null }
}

beforeEach(() => {
  vi.clearAllMocks()
  mockSend.mockResolvedValue({ data: { id: "msg_1" }, error: null })
  mockBatchSend.mockResolvedValue({ data: { data: [{ id: "a" }, { id: "b" }] }, error: null })
  vi.mocked(Resend).mockImplementation(function () {
    return { emails: { send: mockSend }, batch: { send: mockBatchSend } }
  } as never)
})

describe("resendProvider", () => {
  it("se identifica como resend", () => {
    expect(resendProvider.id).toBe("resend")
  })
})

describe("resendProvider.send", () => {
  it("envía con el remitente fijo y la clave recibida", async () => {
    const result = await resendProvider.send(API_KEY, message)

    expect(result).toEqual({ ok: true })
    expect(Resend).toHaveBeenCalledWith(API_KEY)
    expect(mockSend).toHaveBeenCalledOnce()
    expect(mockSend.mock.calls[0]![0]).toEqual({
      from: EMAIL_FROM_DISPLAY,
      to: "user@example.cl",
      subject: "Asunto",
      text: "hola",
      html: "<p>hola</p>",
    })
  })

  it("no manda `attachments` cuando el mensaje no trae o trae una lista vacía", async () => {
    await resendProvider.send(API_KEY, message)
    await resendProvider.send(API_KEY, { ...message, attachments: [] })

    expect(mockSend.mock.calls[0]![0]).not.toHaveProperty("attachments")
    expect(mockSend.mock.calls[1]![0]).not.toHaveProperty("attachments")
  })

  it("preserva el contentId de la imagen inline e ignora publicUrl", async () => {
    const logo = Buffer.from("logo")
    await resendProvider.send(API_KEY, {
      ...message,
      html: '<img src="cid:brand" alt="">',
      attachments: [
        { filename: "logo.png", content: logo, contentId: "brand", publicUrl: "https://chome.cl/logo.png" },
      ],
    })

    expect(mockSend.mock.calls[0]![0].attachments).toEqual([
      { filename: "logo.png", content: logo, contentId: "brand" },
    ])
  })

  it("no inventa contentId en un adjunto normal", async () => {
    await resendProvider.send(API_KEY, {
      ...message,
      attachments: [{ filename: "informe.xlsx", content: Buffer.from("x") }],
    })

    const [attachment] = mockSend.mock.calls[0]![0].attachments
    expect(attachment).toEqual({ filename: "informe.xlsx", content: Buffer.from("x") })
    expect(attachment).not.toHaveProperty("contentId")
  })

  it("con la clave vacía falla como config sin crear el cliente (no lee RESEND_API_KEY)", async () => {
    const result = await resendProvider.send("  ", message)

    expect(result).toEqual({ ok: false, reason: "Clave de Resend no configurada", kind: "config" })
    expect(Resend).not.toHaveBeenCalled()
    expect(mockSend).not.toHaveBeenCalled()
  })
})

describe("resendProvider.send: clasificación de errores", () => {
  const cases: Array<[string, string, number | null, "config" | "transient" | "rejected"]> = [
    ["clave faltante", "missing_api_key", 401, "config"],
    ["clave inválida", "invalid_api_key", 403, "config"],
    ["clave restringida a envío", "restricted_api_key", 401, "config"],
    ["clave inactiva", "restricted_api_key", 403, "config"],
    ["dominio sin verificar (validation_error 403)", "validation_error", 403, "config"],
    ["límite de ritmo", "rate_limit_exceeded", 429, "transient"],
    ["cuota diaria", "daily_quota_exceeded", 429, "transient"],
    ["cuota mensual", "monthly_quota_exceeded", 429, "transient"],
    ["error de aplicación", "application_error", 500, "transient"],
    ["error interno", "internal_server_error", 500, "transient"],
    ["5xx sin nombre conocido", "otro_error", 503, "transient"],
    ["corte de red (sin código HTTP)", "application_error", null, "transient"],
    ["application_error tras un proxy 4xx", "application_error", 404, "transient"],
    ["validación del mensaje", "validation_error", 422, "rejected"],
    ["remitente inválido", "invalid_from_address", 422, "rejected"],
    ["adjunto inválido", "invalid_attachment", 422, "rejected"],
    ["parámetro faltante", "missing_required_field", 422, "rejected"],
    ["otro 4xx", "not_found", 404, "rejected"],
  ]

  it.each(cases)("%s -> %s/%s/%s", async (_label, name, status, kind) => {
    mockSend.mockResolvedValue(sdkError(name, status, "texto del SDK"))

    const result = await resendProvider.send(API_KEY, message)

    // El motivo es el `message` del SDK tal cual: es lo que la UI mostraba hoy.
    expect(result).toEqual({ ok: false, reason: "texto del SDK", kind })
  })

  it("si el mensaje viene vacío usa el nombre del error como motivo", async () => {
    mockSend.mockResolvedValue(sdkError("validation_error", 422, ""))

    const result = await resendProvider.send(API_KEY, message)

    expect(result).toEqual({ ok: false, reason: "validation_error", kind: "rejected" })
  })

  it("si el SDK lanza, devuelve transient en vez de propagar la excepción", async () => {
    mockSend.mockRejectedValue(new Error("fetch failed"))

    const result = await resendProvider.send(API_KEY, message)

    expect(result).toEqual({ ok: false, reason: "fetch failed", kind: "transient" })
  })

  it("si lo lanzado no es un Error, usa un motivo genérico", async () => {
    mockSend.mockRejectedValue("boom")

    const result = await resendProvider.send(API_KEY, message)

    expect(result).toEqual({ ok: false, reason: "No se pudo contactar a Resend", kind: "transient" })
  })

  it("si el constructor del SDK lanza, también es transient", async () => {
    vi.mocked(Resend).mockImplementation(function () {
      throw new Error("Missing API key")
    } as never)

    const result = await resendProvider.send(API_KEY, message)

    expect(result).toMatchObject({ ok: false, kind: "transient" })
  })

  it("el motivo nunca contiene la clave, aunque el proveedor la repita", async () => {
    mockSend.mockResolvedValue(sdkError("invalid_api_key", 403, `API key ${API_KEY} is invalid`))
    const rejected = await resendProvider.send(API_KEY, message)

    mockSend.mockRejectedValue(new Error(`request to https://api.resend.com failed with ${API_KEY}`))
    const thrown = await resendProvider.send(API_KEY, message)

    for (const result of [rejected, thrown]) {
      expect(result.ok).toBe(false)
      if (!result.ok) {
        expect(result.reason).not.toContain(API_KEY)
        expect(result.reason).toContain("***")
      }
    }
  })

  it("un mensaje de error común no se altera", async () => {
    mockSend.mockResolvedValue(sdkError("invalid_api_key", 403, "API key is invalid"))

    const result = await resendProvider.send(API_KEY, message)

    expect(result).toEqual({ ok: false, reason: "API key is invalid", kind: "config" })
  })
})

describe("resendProvider.sendBatch", () => {
  const second: OutboundEmail = { ...message, to: "otra@example.cl", subject: "Otro" }

  it("envía todos los mensajes en una sola llamada de lote", async () => {
    const result = await resendProvider.sendBatch(API_KEY, [message, second])

    expect(result).toEqual({ ok: true })
    expect(Resend).toHaveBeenCalledWith(API_KEY)
    expect(mockBatchSend).toHaveBeenCalledOnce()
    expect(mockBatchSend.mock.calls[0]![0]).toEqual([
      { from: EMAIL_FROM_DISPLAY, to: "user@example.cl", subject: "Asunto", text: "hola", html: "<p>hola</p>" },
      { from: EMAIL_FROM_DISPLAY, to: "otra@example.cl", subject: "Otro", text: "hola", html: "<p>hola</p>" },
    ])
    expect(mockSend).not.toHaveBeenCalled()
  })

  it("no manda adjuntos: la API de lotes de Resend no los admite", async () => {
    await resendProvider.sendBatch(API_KEY, [
      { ...message, attachments: [{ filename: "a.png", content: Buffer.from("a"), contentId: "a" }] },
    ])

    expect(mockBatchSend.mock.calls[0]![0][0]).not.toHaveProperty("attachments")
  })

  it("con una lista vacía devuelve ok sin tocar el SDK", async () => {
    const result = await resendProvider.sendBatch(API_KEY, [])

    expect(result).toEqual({ ok: true })
    expect(Resend).not.toHaveBeenCalled()
    expect(mockBatchSend).not.toHaveBeenCalled()
  })

  it("con la clave vacía falla como config sin crear el cliente", async () => {
    const result = await resendProvider.sendBatch("", [message])

    expect(result).toEqual({ ok: false, reason: "Clave de Resend no configurada", kind: "config" })
    expect(Resend).not.toHaveBeenCalled()
  })

  it.each([
    ["clave inválida", "invalid_api_key", 403, "config"],
    ["límite de ritmo", "rate_limit_exceeded", 429, "transient"],
    ["error interno", "internal_server_error", 500, "transient"],
    ["validación", "validation_error", 422, "rejected"],
  ] as const)("%s -> %s", async (_label, name, status, kind) => {
    mockBatchSend.mockResolvedValue(sdkError(name, status, "texto del SDK"))

    const result = await resendProvider.sendBatch(API_KEY, [message])

    expect(result).toEqual({ ok: false, reason: "texto del SDK", kind })
  })

  it("si el SDK lanza, devuelve transient", async () => {
    mockBatchSend.mockRejectedValue(new Error("socket hang up"))

    const result = await resendProvider.sendBatch(API_KEY, [message])

    expect(result).toEqual({ ok: false, reason: "socket hang up", kind: "transient" })
  })

  it("el motivo del lote tampoco contiene la clave", async () => {
    mockBatchSend.mockResolvedValue(sdkError("invalid_api_key", 403, `bad key ${API_KEY}`))

    const result = await resendProvider.sendBatch(API_KEY, [message])

    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.reason).not.toContain(API_KEY)
  })
})
