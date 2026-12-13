import { describe, expect, it, vi } from "vitest"

vi.mock("@/db", () => ({ db: {} }))
vi.mock("@/lib/email/smtp", () => ({ getAppBaseUrl: () => "https://chome.test", sendEmail: vi.fn(), sendBatchEmails: vi.fn() }))
vi.mock("@/lib/services/email-templates", () => ({ renderTemplate: vi.fn() }))

const { plainTextBody } = await import("@/lib/services/notification-create")

describe("plainTextBody", () => {
  it("lleva la URL absoluta cuando hay enlace", () => {
    expect(plainTextBody({ title: "T", body: "B", entityHref: "/m/mantencion?ot=1" }, "https://chome.test"))
      .toBe("T\n\nB\n\nVer detalle: https://chome.test/m/mantencion?ot=1")
  })
  it("sin enlace ni cuerpo es solo el título", () => {
    expect(plainTextBody({ title: "T" }, "https://chome.test")).toBe("T")
  })
})
