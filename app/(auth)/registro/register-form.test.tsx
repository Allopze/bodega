// @vitest-environment jsdom
/** El primer contacto de cada trabajador con la plataforma: desde un teléfono y muchas veces con mala señal. */
import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({ registerUser: vi.fn(), signIn: vi.fn(), getProviders: vi.fn(), push: vi.fn(), refresh: vi.fn() }))
vi.mock("./actions", () => ({ registerUser: mocks.registerUser }))
vi.mock("next-auth/react", () => ({ signIn: mocks.signIn, getProviders: mocks.getProviders }))
vi.mock("next/navigation", async (original) => ({
  ...await original<object>(), useRouter: () => ({ push: mocks.push, refresh: mocks.refresh }),
}))

const { RegisterForm } = await import("./register-form")

const button = () => screen.getByRole("button")
const password = () => screen.getByLabelText("Contraseña")
function create(value = "una-clave-larga") {
  render(<RegisterForm token="t" mode="invite" initialName="Ana Prueba" initialEmail="ana@correo.test" />)
  fireEvent.change(password(), { target: { value } })
  fireEvent.change(screen.getByLabelText("Confirmar contraseña"), { target: { value } })
  fireEvent.click(button())
}

/** Por qué no se entra con una cuenta que sí quedó creada. */
const CANNOT_ENTER: Array<[string, () => void, string]> = [
  ["la conexión está bloqueada", () => mocks.signIn.mockResolvedValue({ ok: true, error: "CredentialsSignin", code: "ip_rate_limited" }), "Espera 15 minutos"],
  ["se corta la señal", () => mocks.getProviders.mockResolvedValue(null), "Revisa la señal"],
]
const usedInvitation = { ok: false, fieldErrors: { token: ["Invitación inválida o ya utilizada"] } }

beforeEach(() => {
  vi.clearAllMocks()
  mocks.registerUser.mockResolvedValue({ ok: true })
  mocks.signIn.mockResolvedValue({ ok: true })
  mocks.getProviders.mockResolvedValue({ credentials: {} })
})

describe("crear la cuenta desde la invitación", () => {
  it("crea la cuenta y entra con ella", async () => {
    create()
    await waitFor(() => expect(mocks.push).toHaveBeenCalledWith("/"))
    expect(mocks.signIn).toHaveBeenCalledWith("credentials", { email: "ana@correo.test", password: "una-clave-larga", redirect: false })
    expect(mocks.signIn).toHaveBeenCalledOnce()
  })

  it("mientras trabaja el botón queda ocupado: un segundo toque leería «Invitación ya utilizada»", async () => {
    let finish = (_state: object) => {}
    mocks.registerUser.mockReturnValue(new Promise((resolve) => { finish = resolve }))
    create()
    await waitFor(() => expect(button()).toBeDisabled())
    finish({ ok: true })
    await waitFor(() => expect(mocks.push).toHaveBeenCalled())
    expect(mocks.registerUser).toHaveBeenCalledOnce()
  })

  it("sin señal conserva lo escrito y deja reintentar", async () => {
    mocks.registerUser.mockRejectedValueOnce(new TypeError("Failed to fetch"))
    create()
    expect(await screen.findByRole("alert")).toHaveTextContent("Sin conexión")
    expect(password()).toHaveValue("una-clave-larga")
    fireEvent.click(button())
    await waitFor(() => expect(mocks.push).toHaveBeenCalledWith("/"))
  })

  it("un dato rechazado se corrige sin escribir todo otra vez", async () => {
    mocks.registerUser.mockResolvedValueOnce({ ok: false, fieldErrors: { confirmPassword: ["Las contraseñas no coinciden"] } })
    create()
    expect(await screen.findByText("Las contraseñas no coinciden")).toBeInTheDocument()
    expect(password()).toHaveValue("una-clave-larga")
    expect(mocks.signIn).not.toHaveBeenCalled()
  })

  it.each(CANNOT_ENTER)("si %s al entrar, dice que la cuenta quedó creada y por qué no entró", async (_when, fail, reason) => {
    fail()
    create()
    expect(await screen.findByText("Tu cuenta quedó creada.")).toBeInTheDocument()
    expect(screen.getByRole("alert")).toHaveTextContent(reason)
    expect(screen.getByRole("link", { name: "Ir al inicio de sesión" })).toHaveAttribute("href", "/login")
    expect(mocks.push).not.toHaveBeenCalled()
  })

  it("si el primer envío llegó y se perdió la respuesta, el reintento entra con la cuenta que ya existe", async () => {
    mocks.registerUser.mockResolvedValue(usedInvitation)
    create()
    await waitFor(() => expect(mocks.push).toHaveBeenCalledWith("/"))
  })

  it.each(CANNOT_ENTER)("si en ese reintento %s, lo dice en vez de culpar a la invitación", async (_when, fail, reason) => {
    mocks.registerUser.mockResolvedValue(usedInvitation)
    fail()
    create()
    expect(await screen.findByRole("alert")).toHaveTextContent(reason)
    expect(screen.queryByText(/Invitación inválida/)).toBeNull()
    expect(password()).toHaveValue("una-clave-larga")
  })

  it("una invitación que de verdad no sirve dice por qué", async () => {
    mocks.registerUser.mockResolvedValue(usedInvitation)
    mocks.signIn.mockResolvedValue({ ok: true, error: "CredentialsSignin", code: "credentials" })
    create()
    expect(await screen.findByRole("alert")).toHaveTextContent("Invitación inválida o ya utilizada")
    expect(mocks.push).not.toHaveBeenCalled()
  })
})
