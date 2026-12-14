// @vitest-environment jsdom
/**
 * UIUX-77 — el enlace de recuperación vencido o ya usado ya no cae en el 404
 * en inglés de Next: la pantalla es propia, en español, con la salida a mano.
 */
import { render, screen } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({ validateResetToken: vi.fn() }))

vi.mock("@/lib/services/password-reset", () => ({
  validateResetToken: mocks.validateResetToken,
}))
vi.mock("./reset-form", () => ({
  ResetPasswordForm: () => <form aria-label="Formulario de nueva contraseña" />,
}))

const { default: ResetPasswordPage } = await import("@/app/(auth)/recuperar/[token]/page")

const params = (token: string, origen?: string | string[]) => ({
  params: Promise.resolve({ token }),
  searchParams: Promise.resolve(origen === undefined ? {} : { origen }),
})

describe("UIUX-77 — enlace de recuperación sin vigencia", () => {
  beforeEach(() => vi.clearAllMocks())

  it("muestra una pantalla propia con «Pedir otro enlace» en vez de un 404", async () => {
    mocks.validateResetToken.mockResolvedValue({ valid: false })

    render(await ResetPasswordPage(params("token-vencido")))

    expect(screen.getByText("El enlace venció o ya se usó")).toBeTruthy()
    expect(screen.getByRole("link", { name: /Pedir otro enlace/i }).getAttribute("href")).toBe("/recuperar")
    expect(screen.getByRole("link", { name: /Volver a iniciar sesión/i }).getAttribute("href")).toBe("/login")
    expect(screen.queryByLabelText("Formulario de nueva contraseña")).toBeNull()
  })

  it("con el enlace vigente sigue mostrando el formulario", async () => {
    mocks.validateResetToken.mockResolvedValue({ valid: true, userId: "u1" })

    render(await ResetPasswordPage(params("token-vigente")))

    expect(screen.getByLabelText("Formulario de nueva contraseña")).toBeTruthy()
    expect(screen.queryByText("El enlace venció o ya se usó")).toBeNull()
  })

  /** M11: quien pidió la recuperación desde la app del mecánico no sale de ella. */
  describe("origen=mantencion", () => {
    it("el enlace vencido ofrece pedir otro enlace y volver, ambos dentro de la app", async () => {
      mocks.validateResetToken.mockResolvedValue({ valid: false })

      render(await ResetPasswordPage(params("token-vencido", "mantencion")))

      expect(screen.getByRole("link", { name: /Pedir otro enlace/i }).getAttribute("href")).toBe("/recuperar?origen=mantencion")
      expect(screen.getByRole("link", { name: /Volver a iniciar sesión/i }).getAttribute("href")).toBe("/m/mantencion/entrar")
      expect(screen.getByRole("link", { name: /Volver al inicio de sesión/i }).getAttribute("href")).toBe("/m/mantencion/entrar")
    })

    it("con el enlace vigente, la salida del pie vuelve al ingreso de la app", async () => {
      mocks.validateResetToken.mockResolvedValue({ valid: true, userId: "u1" })

      render(await ResetPasswordPage(params("token-vigente", "mantencion")))

      expect(screen.getByLabelText("Formulario de nueva contraseña")).toBeTruthy()
      expect(screen.getByRole("link", { name: /Volver al inicio de sesión/i }).getAttribute("href")).toBe("/m/mantencion/entrar")
    })

    it.each([
      ["un destino", "/m/mantencion/entrar"],
      ["un sitio externo", "https://ejemplo.cl"],
      ["otro valor", "ot"],
      ["valores repetidos", ["mantencion", "mantencion"]],
    ])("un origen inválido (%s) cae a /login", async (_nombre, origen) => {
      mocks.validateResetToken.mockResolvedValue({ valid: false })

      render(await ResetPasswordPage(params("token-vencido", origen)))

      expect(screen.getByRole("link", { name: /Pedir otro enlace/i }).getAttribute("href")).toBe("/recuperar")
      expect(screen.getByRole("link", { name: /Volver a iniciar sesión/i }).getAttribute("href")).toBe("/login")
      expect(screen.getByRole("link", { name: /Volver al inicio de sesión/i }).getAttribute("href")).toBe("/login")
    })
  })
})
