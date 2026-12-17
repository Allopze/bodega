import { beforeEach, describe, expect, it, vi } from "vitest"
import {
  sendBatchEmails,
  sendEmail,
  sendInvitationEmail,
  sendViaProvider,
} from "@/lib/email/smtp"
import type { EmailDeliveryConfig } from "@/lib/email/providers/types"
import { getEmailsEnabled } from "@/lib/services/system-settings"

const { brevoSend, brevoSendBatch, resendSend, resendSendBatch, mockReadConfig, mockWarn, mockError } = vi.hoisted(() => ({
  brevoSend: vi.fn(),
  brevoSendBatch: vi.fn(),
  resendSend: vi.fn(),
  resendSendBatch: vi.fn(),
  mockReadConfig: vi.fn(),
  mockWarn: vi.fn(),
  mockError: vi.fn(),
}))

vi.mock("@/lib/services/system-settings", () => ({
  getEmailsEnabled: vi.fn(async () => true),
}))

vi.mock("@/lib/services/email-templates", () => ({
  renderTemplate: vi.fn(async (_key: string, vars: Record<string, string>) => ({
    subject: `Invitación a ${vars.app_name ?? "Plataforma Chome"}`,
    html:    `<p>${vars.sender_name ? `<strong>${vars.sender_name}</strong> te ha invitado a` : "Has sido invitado a"} <strong>${vars.app_name ?? "Plataforma Chome"}</strong>.</p><p><a href="${vars.invite_url ?? ""}">Aceptar invitación</a></p>`,
  })),
}))

// El orden y las claves los decide `readEmailDeliveryConfig` (su precedencia se
// prueba en `email-delivery-settings.test.ts`); acá sólo importa la cadena.
vi.mock("@/lib/services/email-delivery-settings", () => ({ readEmailDeliveryConfig: mockReadConfig }))

vi.mock("@/lib/email/providers/brevo", () => ({
  brevoProvider: { id: "brevo", send: brevoSend, sendBatch: brevoSendBatch },
}))
vi.mock("@/lib/email/providers/resend", () => ({
  resendProvider: { id: "resend", send: resendSend, sendBatch: resendSendBatch },
}))

vi.mock("@/lib/logger", () => ({
  logger: { debug: vi.fn(), info: vi.fn(), warn: mockWarn, error: mockError },
}))

const OK = { ok: true } as const
const failure = (reason: string, kind: "config" | "transient" | "rejected" = "transient") =>
  ({ ok: false, reason, kind }) as const

function makeConfig(overrides: Partial<EmailDeliveryConfig> = {}): EmailDeliveryConfig {
  return {
    primary: "brevo",
    secondary: "resend",
    chain: [
      { id: "brevo", apiKey: "xkeysib-test" },
      { id: "resend", apiKey: "re_test_key" },
    ],
    apiKeys: { brevo: "xkeysib-test", resend: "re_test_key" },
    providers: {
      brevo: { configured: true, unreadable: false },
      resend: { configured: true, unreadable: false },
    },
    ...overrides,
  }
}

const MESSAGE = { to: "user@example.cl", subject: "Test", text: "hello", html: "<p>hello</p>" }

const makeBatch = (n: number) =>
  Array.from({ length: n }, (_, i) => ({ to: `u${i}@example.cl`, subject: `S${i}`, text: `t${i}`, html: `<p>${i}</p>` }))

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(getEmailsEnabled).mockResolvedValue(true)
  mockReadConfig.mockResolvedValue(makeConfig())
  brevoSend.mockResolvedValue(OK)
  brevoSendBatch.mockResolvedValue(OK)
  resendSend.mockResolvedValue(OK)
  resendSendBatch.mockResolvedValue(OK)
})

describe("sendEmail — cadena Brevo → Resend", () => {
  it("sale por el principal y no toca el respaldo", async () => {
    const result = await sendEmail(MESSAGE)
    expect(result).toEqual({ sent: true, provider: "brevo" })
    expect(brevoSend).toHaveBeenCalledExactlyOnceWith("xkeysib-test", MESSAGE)
    expect(resendSend).not.toHaveBeenCalled()
    expect(mockWarn).not.toHaveBeenCalled()
  })

  it("si el principal falla, el secundario lo manda y se informa de dónde cayó", async () => {
    brevoSend.mockResolvedValue(failure("Brevo respondió 503", "transient"))
    const result = await sendEmail(MESSAGE)
    expect(result).toEqual({
      sent: true,
      provider: "resend",
      fallbackFrom: { provider: "brevo", reason: "Brevo respondió 503" },
    })
    expect(resendSend).toHaveBeenCalledExactlyOnceWith("re_test_key", MESSAGE)
    expect(mockWarn).toHaveBeenCalledOnce()
  })

  it("registra la falla con proveedor, tipo y motivo, nunca con la clave", async () => {
    brevoSend.mockResolvedValue(failure("Clave rechazada", "config"))
    await sendEmail(MESSAGE)
    const logged = JSON.stringify(mockWarn.mock.calls[0])
    expect(mockWarn.mock.calls[0]![1]).toEqual({ provider: "brevo", kind: "config", reason: "Clave rechazada" })
    expect(logged).not.toContain("xkeysib-test")
    expect(logged).not.toContain("re_test_key")
  })

  it("respeta el orden configurado: con Resend principal, Brevo queda de respaldo", async () => {
    mockReadConfig.mockResolvedValue(makeConfig({
      primary: "resend",
      secondary: "brevo",
      chain: [
        { id: "resend", apiKey: "re_test_key" },
        { id: "brevo", apiKey: "xkeysib-test" },
      ],
    }))
    resendSend.mockResolvedValue(failure("rate limited"))
    const result = await sendEmail(MESSAGE)
    expect(result).toMatchObject({ sent: true, provider: "brevo", fallbackFrom: { provider: "resend" } })
  })

  it("si ambos fallan, junta los dos motivos con el nombre de cada proveedor", async () => {
    brevoSend.mockResolvedValue(failure("sin crédito", "rejected"))
    resendSend.mockResolvedValue(failure("Invalid API key", "config"))
    const result = await sendEmail(MESSAGE)
    expect(result).toEqual({ sent: false, reason: "Brevo: sin crédito · Resend: Invalid API key" })
    expect(mockWarn).toHaveBeenCalledTimes(2)
  })

  it("con un solo proveedor en la cadena no hay respaldo que probar", async () => {
    mockReadConfig.mockResolvedValue(makeConfig({
      chain: [{ id: "brevo", apiKey: "xkeysib-test" }],
      apiKeys: { brevo: "xkeysib-test", resend: "" },
      providers: {
        brevo: { configured: true, unreadable: false },
        resend: { configured: false, unreadable: false },
      },
    }))
    brevoSend.mockResolvedValue(failure("timeout"))
    const result = await sendEmail(MESSAGE)
    expect(result).toEqual({ sent: false, reason: "Brevo: timeout" })
    expect(resendSend).not.toHaveBeenCalled()
  })

  it("un adaptador que lanza no rompe el respaldo", async () => {
    brevoSend.mockRejectedValue(new Error("boom con datos internos"))
    const result = await sendEmail(MESSAGE)
    expect(result).toMatchObject({ sent: true, provider: "resend" })
    expect(result).toMatchObject({ fallbackFrom: { reason: "Error inesperado del proveedor" } })
    expect(mockError).toHaveBeenCalledOnce()
  })

  it("con la cadena vacía explica que no hay proveedor configurado", async () => {
    mockReadConfig.mockResolvedValue(makeConfig({
      chain: [],
      apiKeys: { brevo: "", resend: "" },
      providers: {
        brevo: { configured: false, unreadable: false },
        resend: { configured: false, unreadable: false },
      },
    }))
    const result = await sendEmail(MESSAGE)
    expect(result).toEqual({ sent: false, reason: "Correo no configurado: ningún proveedor tiene clave (Brevo ni Resend)" })
    expect(brevoSend).not.toHaveBeenCalled()
    expect(resendSend).not.toHaveBeenCalled()
  })

  it("explica la clave guardada que este servidor no puede abrir con su llavero", async () => {
    mockReadConfig.mockResolvedValue(makeConfig({
      chain: [],
      apiKeys: { brevo: "", resend: "" },
      providers: {
        brevo: { configured: false, unreadable: true },
        resend: { configured: false, unreadable: false },
      },
    }))
    const result = await sendEmail(MESSAGE)
    expect(result).toEqual({
      sent: false,
      reason: "La clave de Brevo guardada no se puede abrir con el llavero de este servidor",
    })
  })

  it("ignora la clave ilegible de un proveedor que no está elegido", async () => {
    mockReadConfig.mockResolvedValue(makeConfig({
      secondary: "none",
      chain: [],
      apiKeys: { brevo: "", resend: "" },
      providers: {
        brevo: { configured: false, unreadable: false },
        resend: { configured: false, unreadable: true },
      },
    }))
    const result = await sendEmail(MESSAGE)
    expect(result).toEqual({ sent: false, reason: "Correo no configurado: ningún proveedor tiene clave (Brevo ni Resend)" })
  })

  it("con el interruptor global apagado no lee la configuración ni llama a nadie", async () => {
    vi.mocked(getEmailsEnabled).mockResolvedValue(false)
    const result = await sendEmail(MESSAGE)
    expect(result).toEqual({ sent: false, reason: "Envío de correos desactivado" })
    expect(mockReadConfig).not.toHaveBeenCalled()
    expect(brevoSend).not.toHaveBeenCalled()
    expect(resendSend).not.toHaveBeenCalled()
  })

  it("entrega los adjuntos al adaptador tal cual, con contentId y URL pública", async () => {
    const attachments = [
      { content: Buffer.from("logo"), contentId: "brand", filename: "logo.png", publicUrl: "https://app.example.cl/email/chome-logo.png" },
    ]
    const message = { ...MESSAGE, html: '<img src="cid:brand" alt="">', attachments }
    await sendEmail(message)
    expect(brevoSend.mock.calls[0]![1]).toBe(message)
    expect(brevoSend.mock.calls[0]![1].attachments).toEqual(attachments)
  })

  it("el respaldo recibe el mismo mensaje, con los mismos adjuntos", async () => {
    brevoSend.mockResolvedValue(failure("caído"))
    const attachments = [{ content: Buffer.from("logo"), contentId: "brand", filename: "logo.png" }]
    await sendEmail({ ...MESSAGE, attachments })
    expect(resendSend.mock.calls[0]![1].attachments).toEqual(attachments)
  })
})

describe("sendInvitationEmail", () => {
  it("manda la invitación por la cadena y devuelve { sent: true }", async () => {
    const result = await sendInvitationEmail({
      to: "new@example.cl",
      inviteUrl: "https://app.example.cl/registro?token=abc",
      invitedByName: "Admin User",
    })
    expect(result).toMatchObject({ sent: true, provider: "brevo" })
    const sent = brevoSend.mock.calls[0]![1]
    expect(sent.subject).toBe("Invitación a Plataforma Chome")
    expect(sent.html).toContain("abc")
    expect(sent.text).toContain("Admin User")
  })

  it("funciona sin invitedByName", async () => {
    const result = await sendInvitationEmail({
      to: "new@example.cl",
      inviteUrl: "https://app.example.cl/registro?token=xyz",
    })
    expect(result).toMatchObject({ sent: true })
    expect(brevoSend.mock.calls[0]![1].text).toContain("Has sido invitado")
  })
})

describe("sendBatchEmails", () => {
  it("manda un lote chico en una sola llamada y devuelve { sent: true, count }", async () => {
    const messages = makeBatch(2)
    const result = await sendBatchEmails(messages)
    expect(result).toEqual({ sent: true, count: 2 })
    expect(brevoSendBatch).toHaveBeenCalledExactlyOnceWith("xkeysib-test", messages)
    expect(resendSendBatch).not.toHaveBeenCalled()
  })

  it("un lote vacío devuelve count 0 sin leer la configuración", async () => {
    const result = await sendBatchEmails([])
    expect(result).toEqual({ sent: true, count: 0 })
    expect(mockReadConfig).not.toHaveBeenCalled()
    expect(brevoSendBatch).not.toHaveBeenCalled()
  })

  it("trocea 250 correos en 100, 100 y 50", async () => {
    const result = await sendBatchEmails(makeBatch(250))
    expect(result).toEqual({ sent: true, count: 250 })
    expect(brevoSendBatch.mock.calls.map((c) => c[1].length)).toEqual([100, 100, 50])
  })

  it("si Brevo falla en el 2.º trozo, sólo ése sale por Resend", async () => {
    brevoSendBatch
      .mockResolvedValueOnce(OK)
      .mockResolvedValueOnce(failure("429 Too Many Requests"))
      .mockResolvedValueOnce(OK)
    const messages = makeBatch(250)
    const result = await sendBatchEmails(messages)
    expect(result).toEqual({ sent: true, count: 250 })
    expect(resendSendBatch).toHaveBeenCalledOnce()
    expect(resendSendBatch.mock.calls[0]![1]).toEqual(messages.slice(100, 200))
    expect(mockWarn).toHaveBeenCalledOnce()
  })

  it("si un trozo falla en ambos, informa cuántos lotes y cuántos correos sí salieron", async () => {
    brevoSendBatch
      .mockResolvedValueOnce(OK)
      .mockResolvedValueOnce(failure("sin crédito"))
      .mockResolvedValueOnce(OK)
    resendSendBatch.mockResolvedValue(failure("Invalid API key"))
    const result = await sendBatchEmails(makeBatch(250))
    expect(result).toEqual({
      sent: false,
      reason: "1 de 3 lotes no se pudieron enviar (150 de 250 correos sí salieron): Brevo: sin crédito · Resend: Invalid API key",
      delivered: 150,
    })
    // El 3.er trozo igual se intentó: un trozo caído no frena a los demás.
    expect(brevoSendBatch).toHaveBeenCalledTimes(3)
  })

  it("repite el motivo una sola vez cuando fallan varios trozos por lo mismo", async () => {
    brevoSendBatch.mockResolvedValue(failure("caído"))
    resendSendBatch.mockResolvedValue(failure("caído"))
    const result = await sendBatchEmails(makeBatch(150))
    expect(result).toEqual({
      sent: false,
      reason: "2 de 2 lotes no se pudieron enviar (0 de 150 correos sí salieron): Brevo: caído · Resend: caído",
      delivered: 0,
    })
  })

  it("con la cadena vacía devuelve el motivo legible y no llama a nadie", async () => {
    mockReadConfig.mockResolvedValue(makeConfig({
      chain: [],
      apiKeys: { brevo: "", resend: "" },
      providers: {
        brevo: { configured: false, unreadable: false },
        resend: { configured: false, unreadable: false },
      },
    }))
    const result = await sendBatchEmails(makeBatch(1))
    expect(result).toMatchObject({
      sent: false,
      reason: expect.stringContaining("Correo no configurado"),
    })
    expect(brevoSendBatch).not.toHaveBeenCalled()
  })

  it("con el interruptor global apagado no llama a nadie", async () => {
    vi.mocked(getEmailsEnabled).mockResolvedValue(false)
    const result = await sendBatchEmails(makeBatch(3))
    expect(result).toEqual({ sent: false, reason: "Envío de correos desactivado" })
    expect(brevoSendBatch).not.toHaveBeenCalled()
    expect(resendSendBatch).not.toHaveBeenCalled()
  })
})

describe("sendViaProvider", () => {
  it("prueba sólo el proveedor pedido y no usa respaldo aunque falle", async () => {
    brevoSend.mockResolvedValue(failure("Brevo respondió 401", "config"))
    const result = await sendViaProvider("brevo", MESSAGE)
    expect(result).toEqual({ sent: false, reason: "Brevo respondió 401" })
    expect(brevoSend).toHaveBeenCalledExactlyOnceWith("xkeysib-test", MESSAGE)
    expect(resendSend).not.toHaveBeenCalled()
  })

  it("devuelve el proveedor cuando acepta", async () => {
    const result = await sendViaProvider("resend", MESSAGE)
    expect(result).toEqual({ sent: true, provider: "resend" })
    expect(resendSend).toHaveBeenCalledExactlyOnceWith("re_test_key", MESSAGE)
    expect(brevoSend).not.toHaveBeenCalled()
  })

  it("usa la clave vigente aunque el proveedor no esté en la cadena", async () => {
    mockReadConfig.mockResolvedValue(makeConfig({
      secondary: "none",
      chain: [{ id: "brevo", apiKey: "xkeysib-test" }],
    }))
    const result = await sendViaProvider("resend", MESSAGE)
    expect(result).toEqual({ sent: true, provider: "resend" })
    expect(resendSend).toHaveBeenCalledExactlyOnceWith("re_test_key", MESSAGE)
  })

  it("sin clave dice cuál falta", async () => {
    mockReadConfig.mockResolvedValue(makeConfig({
      apiKeys: { brevo: "", resend: "re_test_key" },
      providers: {
        brevo: { configured: false, unreadable: false },
        resend: { configured: true, unreadable: false },
      },
    }))
    const result = await sendViaProvider("brevo", MESSAGE)
    expect(result).toEqual({ sent: false, reason: "Clave de Brevo no configurada" })
    expect(brevoSend).not.toHaveBeenCalled()
  })

  it("con la clave guardada ilegible explica lo del llavero", async () => {
    mockReadConfig.mockResolvedValue(makeConfig({
      apiKeys: { brevo: "xkeysib-test", resend: "" },
      providers: {
        brevo: { configured: true, unreadable: false },
        resend: { configured: false, unreadable: true },
      },
    }))
    const result = await sendViaProvider("resend", MESSAGE)
    expect(result).toEqual({
      sent: false,
      reason: "La clave de Resend guardada no se puede abrir con el llavero de este servidor",
    })
    expect(resendSend).not.toHaveBeenCalled()
  })

  it("respeta el interruptor global", async () => {
    vi.mocked(getEmailsEnabled).mockResolvedValue(false)
    const result = await sendViaProvider("brevo", MESSAGE)
    expect(result).toEqual({ sent: false, reason: "Envío de correos desactivado" })
    expect(mockReadConfig).not.toHaveBeenCalled()
    expect(brevoSend).not.toHaveBeenCalled()
  })
})
