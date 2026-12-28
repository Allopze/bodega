// @vitest-environment jsdom
/** Recuperar la clave desde un teléfono: lo mal escrito se dice y nada de lo escrito se pierde. */
import { fireEvent, render, screen } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({ forgot: vi.fn(), reset: vi.fn() }))
vi.mock("./actions", () => ({ forgotPasswordAction: mocks.forgot }))
vi.mock("./[token]/actions", () => ({ resetPasswordAction: mocks.reset }))

const { ForgotPasswordForm } = await import("./forgot-form")
const { ResetPasswordForm } = await import("./[token]/reset-form")

beforeEach(() => vi.clearAllMocks())

describe("pedir el enlace", () => {
  const send = (email: string) => {
    render(<ForgotPasswordForm />)
    fireEvent.change(screen.getByLabelText("Correo electrónico"), { target: { value: email } })
    fireEvent.click(screen.getByRole("button", { name: "Enviar instrucciones" }))
  }

  it("un correo mal escrito se marca y queda para corregirlo", async () => {
    mocks.forgot.mockResolvedValue({ ok: false, fieldErrors: { email: ["Ingresa un correo válido"] } })
    send("ana.prueba")
    expect(await screen.findByText("Ingresa un correo válido")).toBeInTheDocument()
    expect(screen.getByLabelText("Correo electrónico")).toHaveValue("ana.prueba")
  })

  it("sin señal conserva el correo", async () => {
    mocks.forgot.mockRejectedValue(new TypeError("Failed to fetch"))
    send("ana@correo.test")
    expect(await screen.findByRole("alert")).toHaveTextContent("tus datos siguen aquí")
    expect(screen.getByLabelText("Correo electrónico")).toHaveValue("ana@correo.test")
  })
})

it("la clave nueva mal repetida se corrige sin escribir las dos otra vez", async () => {
  mocks.reset.mockResolvedValue({ ok: false, fieldErrors: { confirmPassword: ["Las contraseñas no coinciden"] } })
  render(<ResetPasswordForm token="t" />)
  fireEvent.change(screen.getByLabelText("Nueva contraseña"), { target: { value: "una-clave-larga" } })
  fireEvent.change(screen.getByLabelText("Confirmar contraseña"), { target: { value: "otra" } })
  fireEvent.click(screen.getByRole("button", { name: "Establecer nueva contraseña" }))
  expect(await screen.findByText("Las contraseñas no coinciden")).toBeInTheDocument()
  expect(screen.getByLabelText("Nueva contraseña")).toHaveValue("una-clave-larga")
  expect(screen.getByText("Mínimo 8 caracteres.")).toBeInTheDocument()
})
