/**
 * UIUX-80 — contraseña con espacios en el borde.
 *
 * El registro y el restablecimiento guardaban la contraseña tal cual y el
 * inicio de sesión la recortaba: quien la escribía con un espacio final
 * entraba en el auto-login del registro y quedaba fuera en el ingreso
 * siguiente. Aquí se comprueba la ida y vuelta completa: lo que el registro
 * hashea es exactamente lo que el login compara.
 */
import { beforeEach, describe, expect, it, vi } from "vitest"
import bcrypt from "bcryptjs"

const mockCheckRateLimit = vi.hoisted(() => vi.fn())
const mockRecordFailure = vi.hoisted(() => vi.fn())
const mockRecordSuccess = vi.hoisted(() => vi.fn())
const mockApplyPasswordReset = vi.hoisted(() => vi.fn())

const fakeTx = vi.hoisted(() => {
  const inserted: { hashedPassword?: string; email?: string }[] = []
  return {
    inserted,
    tx: {
      execute: async () => undefined,
      select: () => ({ from: async () => [{ value: 0 }] }),
      insert: () => ({
        values: async (values: { hashedPassword?: string; email?: string } | { hashedPassword?: string; email?: string }[]) => {
          const rows = Array.isArray(values) ? values : [values]
          for (const row of rows) inserted.push(row)
        },
      }),
    },
  }
})

vi.mock("@/db", () => ({
  db: { transaction: async (cb: (tx: unknown) => Promise<void>) => cb(fakeTx.tx) },
}))
vi.mock("@/lib/auth/bootstrap", () => ({
  ensureSystemRbac: async () => undefined,
  hashInvitationToken: (token: string) => token,
}))
vi.mock("@/lib/services/rate-limit", () => ({
  checkRateLimit: mockCheckRateLimit,
  recordFailure: mockRecordFailure,
  recordSuccess: mockRecordSuccess,
}))
vi.mock("@/lib/services/password-reset", () => ({
  applyPasswordReset: mockApplyPasswordReset,
}))
vi.mock("next/headers", () => ({
  headers: () => Promise.resolve(new Headers({ "cf-connecting-ip": "192.168.1.10" })),
}))

function form(fields: Record<string, string>): FormData {
  const fd = new FormData()
  for (const [key, value] of Object.entries(fields)) fd.set(key, value)
  return fd
}

describe("UIUX-80 — registro y login coinciden aunque la contraseña traiga espacios", () => {
  beforeEach(() => {
    fakeTx.inserted.length = 0
    vi.clearAllMocks()
    mockCheckRateLimit.mockResolvedValue({ allowed: true, waitTimeRemainingMs: 0 })
  })

  it("el registro guarda la contraseña recortada y el login la acepta recortada", async () => {
    const { registerUser } = await import("@/app/(auth)/registro/actions")

    const result = await registerUser({ ok: false }, form({
      name: "Ana Pérez",
      email: "ana@chome.cl",
      password: "Clave2026 ",
      confirmPassword: "Clave2026 ",
    }))

    expect(result.ok).toBe(true)
    const stored = fakeTx.inserted.find((row) => row.hashedPassword)?.hashedPassword
    expect(stored).toBeTruthy()

    expect(await bcrypt.compare("Clave2026", stored!)).toBe(true)
    expect(await bcrypt.compare("Clave2026 ", stored!)).toBe(false)
  })

  it("el restablecimiento aplica la contraseña recortada", async () => {
    mockApplyPasswordReset.mockResolvedValue({ ok: true })
    const { resetPasswordAction } = await import("@/app/(auth)/recuperar/[token]/actions")

    const result = await resetPasswordAction({ ok: false }, form({
      token: "token-vigente",
      password: " Clave2026 ",
      confirmPassword: " Clave2026 ",
    }))

    expect(result.ok).toBe(true)
    expect(mockApplyPasswordReset).toHaveBeenCalledWith("token-vigente", "Clave2026")
  })
})
