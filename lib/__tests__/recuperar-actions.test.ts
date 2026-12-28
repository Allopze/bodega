/**
 * Unit tests for password recovery actions — forgotPasswordAction / resetPasswordAction.
 *
 * Covers:
 *  1. Validation (empty email, missing @)
 *  2. Rate limiting (blocks after threshold)
 *  3. Always-success response (anti-enumeration)
 *  4. Reset: password mismatch, short password, invalid token
 *  5. Reset: happy path
 */

import { describe, it, expect, vi, beforeEach } from "vitest"

const mockCheckRateLimit = vi.hoisted(() => vi.fn())
const mockRecordFailure = vi.hoisted(() => vi.fn())
const mockRequestPasswordReset = vi.hoisted(() => vi.fn())
const mockApplyPasswordReset = vi.hoisted(() => vi.fn())

vi.mock("@/lib/services/rate-limit", async (importOriginal) => ({
  CONNECTION_LIMIT: (await importOriginal<typeof import("@/lib/services/rate-limit")>()).CONNECTION_LIMIT,
  checkRateLimit: mockCheckRateLimit,
  recordFailure: mockRecordFailure,
  recordSuccess: vi.fn(),
}))

vi.mock("@/db", () => ({ db: {} }))

vi.mock("@/lib/services/password-reset", () => ({
  requestPasswordReset: mockRequestPasswordReset,
  applyPasswordReset: mockApplyPasswordReset,
}))

vi.mock("next/headers", () => ({
  headers: () => Promise.resolve(new Headers({ "cf-connecting-ip": "203.0.113.7" })),
}))

// ── forgotPasswordAction ─────────────────────────────────────────────────────

describe("forgotPasswordAction", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockCheckRateLimit.mockResolvedValue({ allowed: true, waitTimeRemainingMs: 0 })
    mockRequestPasswordReset.mockResolvedValue(undefined)
  })

  it("rejects empty email", async () => {
    const { forgotPasswordAction } = await import("@/app/(auth)/recuperar/actions")
    const fd = new FormData()
    fd.set("email", "")
    const result = await forgotPasswordAction({ ok: false }, fd)
    expect(result.ok).toBe(false)
    expect(result.fieldErrors?.email).toBeDefined()
  })

  it("rejects email without @", async () => {
    const { forgotPasswordAction } = await import("@/app/(auth)/recuperar/actions")
    const fd = new FormData()
    fd.set("email", "invalido")
    const result = await forgotPasswordAction({ ok: false }, fd)
    expect(result.ok).toBe(false)
    expect(result.fieldErrors?.email).toBeDefined()
  })

  it("returns success even for non-existent email (anti-enumeration)", async () => {
    mockRequestPasswordReset.mockResolvedValue(undefined)
    const { forgotPasswordAction } = await import("@/app/(auth)/recuperar/actions")
    const fd = new FormData()
    fd.set("email", "noexiste@test.cl")
    const result = await forgotPasswordAction({ ok: false }, fd)
    expect(result.ok).toBe(true)
    expect(result.message).toContain("Si el correo existe")
    expect(mockRequestPasswordReset).toHaveBeenCalledWith("noexiste@test.cl", { origin: null })
  })

  it("pasa el origen de la app del mecánico al servicio (M11)", async () => {
    const { forgotPasswordAction } = await import("@/app/(auth)/recuperar/actions")
    const fd = new FormData()
    fd.set("email", "mec@test.cl")
    fd.set("origen", "mantencion")
    await forgotPasswordAction({ ok: false }, fd)
    expect(mockRequestPasswordReset).toHaveBeenCalledWith("mec@test.cl", { origin: "mantencion" })
  })

  it.each(["/m/mantencion/entrar", "https://ejemplo.cl", "otro", ""])("descarta un origen inválido (%j): el enlace queda sin origen", async (origen) => {
    const { forgotPasswordAction } = await import("@/app/(auth)/recuperar/actions")
    const fd = new FormData()
    fd.set("email", "mec@test.cl")
    fd.set("origen", origen)
    await forgotPasswordAction({ ok: false }, fd)
    expect(mockRequestPasswordReset).toHaveBeenCalledWith("mec@test.cl", { origin: null })
  })

  it("rechaza un correo más largo de lo que admite un correo", async () => {
    const { forgotPasswordAction } = await import("@/app/(auth)/recuperar/actions")
    const fd = new FormData()
    fd.set("email", `${"a".repeat(250)}@test.cl`)
    const result = await forgotPasswordAction({ ok: false }, fd)
    expect(result.fieldErrors?.email).toEqual(["Ingresa un correo válido"])
    expect(mockCheckRateLimit).not.toHaveBeenCalled()
  })

  it.each([
    ["la conexión", "recuperar:ip:203.0.113.7"],
    ["el correo", "recuperar:email:user@test.cl"],
  ])("no manda nada cuando %s llegó a su tope", async (_, locked) => {
    mockCheckRateLimit.mockImplementation(async (key: string) => (
      key === locked ? { allowed: false, waitTimeRemainingMs: 300_000 } : { allowed: true, waitTimeRemainingMs: 0 }
    ))
    const { forgotPasswordAction } = await import("@/app/(auth)/recuperar/actions")
    const fd = new FormData()
    fd.set("email", "User@test.cl ")
    const result = await forgotPasswordAction({ ok: false }, fd)
    expect(result).toEqual({ ok: false, message: "Demasiados intentos. Espera 5 minutos." })
    expect(mockRequestPasswordReset).not.toHaveBeenCalled()
    expect(mockRecordFailure).not.toHaveBeenCalled()
  })

  it("cuenta cada solicitud: 20 por conexión y las 5 de siempre por correo", async () => {
    const { forgotPasswordAction } = await import("@/app/(auth)/recuperar/actions")
    const fd = new FormData()
    fd.set("email", "user@test.cl")
    await forgotPasswordAction({ ok: false }, fd)
    expect(mockRecordFailure.mock.calls).toEqual([
      ["recuperar:ip:203.0.113.7", { maxAttempts: 20 }],
      ["recuperar:email:user@test.cl"],
    ])
  })
})

// ── resetPasswordAction ──────────────────────────────────────────────────────

describe("resetPasswordAction", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it("rejects mismatched passwords", async () => {
    const { resetPasswordAction } = await import("@/app/(auth)/recuperar/[token]/actions")
    const fd = new FormData()
    fd.set("token", "valid-token")
    fd.set("password", "password123")
    fd.set("confirmPassword", "different123")
    const result = await resetPasswordAction({ ok: false }, fd)
    expect(result.ok).toBe(false)
    expect(result.fieldErrors?.confirmPassword).toBeDefined()
  })

  it("rejects short password", async () => {
    const { resetPasswordAction } = await import("@/app/(auth)/recuperar/[token]/actions")
    const fd = new FormData()
    fd.set("token", "valid-token")
    fd.set("password", "short")
    fd.set("confirmPassword", "short")
    const result = await resetPasswordAction({ ok: false }, fd)
    expect(result.ok).toBe(false)
    expect(result.fieldErrors?.password).toBeDefined()
  })

  it("rejects empty token", async () => {
    const { resetPasswordAction } = await import("@/app/(auth)/recuperar/[token]/actions")
    const fd = new FormData()
    fd.set("token", "")
    fd.set("password", "password123")
    fd.set("confirmPassword", "password123")
    const result = await resetPasswordAction({ ok: false }, fd)
    expect(result.ok).toBe(false)
    expect(result.fieldErrors?.token).toBeDefined()
  })

  it("propagates service error for invalid token", async () => {
    mockApplyPasswordReset.mockResolvedValue({ ok: false, error: "Token inválido o expirado" })
    const { resetPasswordAction } = await import("@/app/(auth)/recuperar/[token]/actions")
    const fd = new FormData()
    fd.set("token", "bad-token")
    fd.set("password", "password123")
    fd.set("confirmPassword", "password123")
    const result = await resetPasswordAction({ ok: false }, fd)
    expect(result.ok).toBe(false)
    expect(result.message).toContain("Token inválido")
  })

  it("returns success on valid reset", async () => {
    mockApplyPasswordReset.mockResolvedValue({ ok: true })
    const { resetPasswordAction } = await import("@/app/(auth)/recuperar/[token]/actions")
    const fd = new FormData()
    fd.set("token", "good-token")
    fd.set("password", "newpassword123")
    fd.set("confirmPassword", "newpassword123")
    const result = await resetPasswordAction({ ok: false }, fd)
    expect(result.ok).toBe(true)
    expect(result.message).toContain("Contraseña actualizada")
    expect(mockApplyPasswordReset).toHaveBeenCalledWith("good-token", "newpassword123")
  })
})
