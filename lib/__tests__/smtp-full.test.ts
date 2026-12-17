/**
 * Pruebas de integración de la fachada de correo (Brevo principal, Resend de
 * respaldo): precedencia de los guardas (interruptor global, proveedor
 * configurado) y que invitaciones y lotes conserven contenido y orden por el
 * camino real de troceo. `smtp.test.ts` cubre el detalle de la cadena; el
 * remitente canónico lo prueban los tests de cada adaptador.
 */
import { beforeEach, describe, expect, it, vi } from "vitest"
import { sendEmail, sendBatchEmails, sendInvitationEmail, sendViaProvider } from "@/lib/email/smtp"
import type { EmailDeliveryConfig } from "@/lib/email/providers/types"
import { getEmailsEnabled } from "@/lib/services/system-settings"

const { brevoSend, brevoSendBatch, resendSend, resendSendBatch, mockReadConfig } = vi.hoisted(() => ({
  brevoSend: vi.fn(),
  brevoSendBatch: vi.fn(),
  resendSend: vi.fn(),
  resendSendBatch: vi.fn(),
  mockReadConfig: vi.fn(),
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

// La cadena efectiva la arma `readEmailDeliveryConfig` (precedencia en `email-delivery-settings.test.ts`).
vi.mock("@/lib/services/email-delivery-settings", () => ({ readEmailDeliveryConfig: mockReadConfig }))

vi.mock("@/lib/email/providers/brevo", () => ({
  brevoProvider: { id: "brevo", send: brevoSend, sendBatch: brevoSendBatch },
}))
vi.mock("@/lib/email/providers/resend", () => ({
  resendProvider: { id: "resend", send: resendSend, sendBatch: resendSendBatch },
}))

vi.mock("@/lib/logger", () => ({
  logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}))

const FULL_CONFIG: EmailDeliveryConfig = {
  primary: "brevo",
  secondary: "resend",
  chain: [
    { id: "brevo", apiKey: "xkeysib-full" },
    { id: "resend", apiKey: "re_test_full" },
  ],
  apiKeys: { brevo: "xkeysib-full", resend: "re_test_full" },
  providers: {
    brevo: { configured: true, unreadable: false },
    resend: { configured: true, unreadable: false },
  },
}

const NO_PROVIDER_CONFIG: EmailDeliveryConfig = {
  ...FULL_CONFIG,
  chain: [],
  apiKeys: { brevo: "", resend: "" },
  providers: {
    brevo: { configured: false, unreadable: false },
    resend: { configured: false, unreadable: false },
  },
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(getEmailsEnabled).mockResolvedValue(true)
  mockReadConfig.mockResolvedValue(FULL_CONFIG)
  brevoSend.mockResolvedValue({ ok: true })
  brevoSendBatch.mockResolvedValue({ ok: true })
  resendSend.mockResolvedValue({ ok: true })
  resendSendBatch.mockResolvedValue({ ok: true })
})

describe("kill-switch precedence", () => {
  it("kill-switch blocks even when both providers have a key", async () => {
    vi.mocked(getEmailsEnabled).mockResolvedValue(false)
    const r = await sendEmail({ to: "a@b.cl", subject: "x", text: "x", html: "x" })
    expect(r).toMatchObject({ sent: false, reason: expect.stringContaining("desactivado") })
    expect(brevoSend).not.toHaveBeenCalled()
    expect(resendSend).not.toHaveBeenCalled()
  })

  it("missing providers block even when kill-switch is on", async () => {
    mockReadConfig.mockResolvedValue(NO_PROVIDER_CONFIG)
    const r = await sendEmail({ to: "a@b.cl", subject: "x", text: "x", html: "x" })
    // «no configurado» lo lee `isEmailDisabledReason` del informe de flota: sin
    // proveedores la corrida queda DESACTIVADA, no fallida (503).
    expect(r).toMatchObject({ sent: false, reason: expect.stringMatching(/no configurad/i) })
    expect(brevoSend).not.toHaveBeenCalled()
    expect(resendSend).not.toHaveBeenCalled()
  })

  it("the direct provider test also honours the kill-switch", async () => {
    vi.mocked(getEmailsEnabled).mockResolvedValue(false)
    const r = await sendViaProvider("resend", { to: "a@b.cl", subject: "x", text: "x", html: "x" })
    expect(r).toMatchObject({ sent: false, reason: expect.stringContaining("desactivado") })
    expect(resendSend).not.toHaveBeenCalled()
  })
})

describe("sendInvitationEmail", () => {
  it("includes the invite URL in both text and html", async () => {
    await sendInvitationEmail({ to: "x@x.cl", inviteUrl: "https://app.cl/registro?token=tok" })
    const call = brevoSend.mock.calls[0]![1]
    expect(call.text).toContain("tok")
    expect(call.html).toContain("tok")
  })

  it("mentions the inviter name when provided", async () => {
    await sendInvitationEmail({ to: "x@x.cl", inviteUrl: "https://app.cl/r", invitedByName: "María" })
    expect(brevoSend.mock.calls[0]![1].html).toContain("María")
  })

  it("still goes out through the fallback when the primary is down", async () => {
    brevoSend.mockResolvedValue({ ok: false, reason: "caído", kind: "transient" })
    const r = await sendInvitationEmail({ to: "x@x.cl", inviteUrl: "https://app.cl/r" })
    expect(r).toMatchObject({ sent: true, provider: "resend" })
    expect(resendSend.mock.calls[0]![1].html).toContain("https://app.cl/r")
  })
})

describe("sendBatchEmails", () => {
  const msgs = (n: number) =>
    Array.from({ length: n }, (_, i) => ({ to: `u${i}@x.cl`, subject: `S${i}`, text: `t${i}`, html: `<p>${i}</p>` }))

  it("passes all messages to the primary's batch API", async () => {
    const r = await sendBatchEmails(msgs(3))
    expect(r).toEqual({ sent: true, count: 3 })
    expect(brevoSendBatch.mock.calls[0]![0]).toBe("xkeysib-full")
    expect(brevoSendBatch.mock.calls[0]![1]).toHaveLength(3)
  })

  it("keeps order and content across chunks", async () => {
    const all = msgs(120)
    await sendBatchEmails(all)
    const sent = brevoSendBatch.mock.calls.flatMap((c) => c[1])
    expect(sent).toEqual(all)
  })

  it("reports the whole batch as failed only when every provider rejects a chunk", async () => {
    brevoSendBatch.mockResolvedValue({ ok: false, reason: "a", kind: "rejected" })
    resendSendBatch.mockResolvedValue({ ok: false, reason: "b", kind: "rejected" })
    const r = await sendBatchEmails(msgs(2))
    expect(r).toMatchObject({ sent: false, reason: expect.stringContaining("Brevo: a · Resend: b") })
  })
})
