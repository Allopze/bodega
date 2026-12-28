/**
 * M23 (revisión UI/UX 2026-12-08): la regla de espacios del borde de UIUX-80
 * vivía sólo en el cliente del login principal. `authorize`, Mi perfil y la app
 * del mecánico usaban la clave cruda: quien guardaba `"abcd1234 "` en Mi perfil
 * no entraba después por el login principal, que la recortaba.
 *
 * Aquí se recorre con bcrypt real la ida y vuelta completa: lo que Mi perfil
 * guarda es lo que `authorize` reconoce, y una clave ya guardada con espacios
 * (antes de M23) sigue entrando.
 */
import bcrypt from "bcryptjs"
import { beforeEach, describe, expect, it, vi } from "vitest"

const store = vi.hoisted(() => ({
  user: null as null | { id: string; email: string; isActive: boolean; hashedPassword: string },
}))
const mockAuth = vi.hoisted(() => vi.fn())

vi.mock("next-auth", () => ({
  default: vi.fn((config: unknown) => {
    (globalThis as unknown as { m23Config: unknown }).m23Config = config
    return { handlers: {}, auth: mockAuth, signIn: vi.fn(), signOut: vi.fn() }
  }),
  CredentialsSignin: class CredentialsSignin extends Error {
    code = "generic"
  },
}))
vi.mock("@/db", () => ({
  db: {
    query: { users: { findFirst: async () => store.user } },
    update: () => ({
      set: (values: { hashedPassword?: string }) => ({
        where: async () => {
          if (store.user && values.hashedPassword) store.user.hashedPassword = values.hashedPassword
        },
      }),
    }),
  },
}))
vi.mock("@/lib/services/rate-limit", () => ({
  CONNECTION_LIMIT: {},
  checkRateLimit: async () => ({ allowed: true, waitTimeRemainingMs: 0 }),
  recordFailure: vi.fn(),
  recordSuccess: vi.fn(),
}))
vi.mock("@/lib/auth/rbac", () => ({
  getUserRbacById: async (id: string) => ({ id, email: "ana@chome.cl", isActive: true }),
  applyRbacToToken: vi.fn(),
}))
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ "cf-connecting-ip": "203.0.113.9" }),
}))
vi.mock("@/lib/audit", () => ({ recordAudit: vi.fn() }))
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }))

await import("@/lib/auth/auth")
const { changePasswordAction } = await import("@/app/(app)/perfil/actions")
const { verifyPassword, hashPassword } = await import("@/lib/auth/password-hash")

type Authorize = (credentials: Record<string, string>) => Promise<Record<string, unknown> | null>
const authorize = (globalThis as unknown as { m23Config: { providers: { options: { authorize: Authorize } }[] } })
  .m23Config.providers[0]!.options.authorize

function form(fields: Record<string, string>) {
  const fd = new FormData()
  for (const [key, value] of Object.entries(fields)) fd.set(key, value)
  return fd
}

/** Hash barato para las cuentas sembradas: bcrypt compara igual con cualquier costo. */
const cheapHash = (value: string) => bcrypt.hash(value, 4)

describe("M23: una sola regla de espacios del borde al fijar y al verificar la clave", () => {
  beforeEach(() => {
    store.user = null
    mockAuth.mockResolvedValue({ user: { id: "u-ana", email: "ana@chome.cl" } })
  })

  it("verifyPassword: la clave normalizada entra con o sin espacios en el borde", async () => {
    const stored = await cheapHash("abcd1234")

    await expect(verifyPassword("abcd1234", stored)).resolves.toBe(true)
    await expect(verifyPassword("abcd1234 ", stored)).resolves.toBe(true)
    await expect(verifyPassword(" abcd1234\t", stored)).resolves.toBe(true)
    await expect(verifyPassword("abcd12345", stored)).resolves.toBe(false)
  })

  it("verifyPassword: una clave guardada cruda con espacios (antes de M23) sigue entrando tal cual", async () => {
    const legacy = await cheapHash("abcd1234 ")

    await expect(verifyPassword("abcd1234 ", legacy)).resolves.toBe(true)
    // No se inventa una clave que la persona nunca fijó.
    await expect(verifyPassword("abcd1234", legacy)).resolves.toBe(false)
    await expect(verifyPassword("abcd1234  ", legacy)).resolves.toBe(false)
  })

  it("hashPassword guarda la clave normalizada", async () => {
    const stored = await hashPassword("  Clave2026 ")

    await expect(bcrypt.compare("Clave2026", stored)).resolves.toBe(true)
    await expect(bcrypt.compare("  Clave2026 ", stored)).resolves.toBe(false)
  })

  it("lo que Mi perfil guarda con un espacio final entra por el login principal y por la app del mecánico", async () => {
    store.user = { id: "u-ana", email: "ana@chome.cl", isActive: true, hashedPassword: await cheapHash("Vieja2026") }

    const result = await changePasswordAction({ ok: false }, form({
      currentPassword: "Vieja2026",
      newPassword: "abcd1234 ",
      confirmPassword: "abcd1234 ",
    }))
    expect(result.ok).toBe(true)
    await expect(bcrypt.compare("abcd1234", store.user.hashedPassword)).resolves.toBe(true)

    // Login principal (antes recortaba en el cliente) y app del mecánico (cruda).
    await expect(authorize({ email: "ana@chome.cl", password: "abcd1234" })).resolves.toMatchObject({ id: "u-ana" })
    await expect(authorize({ email: "ana@chome.cl", password: "abcd1234 " })).resolves.toMatchObject({ id: "u-ana" })
    await expect(authorize({ email: "ana@chome.cl", password: "abcd12345" })).resolves.toBeNull()
  })

  it("Mi perfil mide el largo y la igualdad sobre la clave normalizada", async () => {
    store.user = { id: "u-ana", email: "ana@chome.cl", isActive: true, hashedPassword: await cheapHash("Vieja2026") }

    const corta = await changePasswordAction({ ok: false }, form({
      currentPassword: "Vieja2026",
      newPassword: "abc1234 ",
      confirmPassword: "abc1234 ",
    }))
    expect(corta.fieldErrors?.newPassword).toBeDefined()

    const igual = await changePasswordAction({ ok: false }, form({
      currentPassword: "Vieja2026",
      newPassword: " Vieja2026 ",
      confirmPassword: " Vieja2026 ",
    }))
    expect(igual.fieldErrors?.newPassword?.[0]).toMatch(/diferente/)
  })

  it("una cuenta que guardó la clave cruda con espacios sigue entrando y puede cambiarla en Mi perfil", async () => {
    store.user = { id: "u-ana", email: "ana@chome.cl", isActive: true, hashedPassword: await cheapHash("abcd1234 ") }

    await expect(authorize({ email: "ana@chome.cl", password: "abcd1234 " })).resolves.toMatchObject({ id: "u-ana" })

    const result = await changePasswordAction({ ok: false }, form({
      currentPassword: "abcd1234 ",
      newPassword: "Nueva2026",
      confirmPassword: "Nueva2026",
    }))
    expect(result.ok).toBe(true)
  })
})
