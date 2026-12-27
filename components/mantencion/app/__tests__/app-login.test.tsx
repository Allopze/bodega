// @vitest-environment jsdom

import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { renderToString } from "react-dom/server"
import { afterEach, describe, expect, it, vi } from "vitest"

const signIn = vi.fn()
const getProviders = vi.fn(async (): Promise<object | null> => ({ credentials: {} }))
vi.mock("next-auth/react", () => ({ signIn: (...args: unknown[]) => signIn(...args), getProviders: () => getProviders() }))

const { AppLogin } = await import("../app-login")

function fill(email: string, password: string) {
  fireEvent.change(screen.getByLabelText("Correo"), { target: { value: email } })
  fireEvent.change(screen.getByLabelText("Contraseña"), { target: { value: password } })
  fireEvent.click(screen.getByRole("button", { name: "Entrar" }))
}

describe("AppLogin (login propio de la app del mecánico)", () => {
  afterEach(() => { signIn.mockReset(); vi.unstubAllGlobals() })

  it("con credenciales inválidas muestra el mismo mensaje de la plataforma y no sale de la pantalla", async () => {
    signIn.mockResolvedValue({ error: "CredentialsSignin", code: "credentials" })
    render(<AppLogin />)
    fill("Mecanico@Chome.cl", "mala")
    expect(await screen.findByRole("alert")).toHaveTextContent("Correo o contraseña incorrectos.")
    expect(signIn).toHaveBeenCalledWith("credentials", { email: "mecanico@chome.cl", password: "mala", redirect: false })
  })

  it("si está bloqueado por intentos lo dice, y no que la contraseña esté mala", async () => {
    signIn.mockResolvedValue({ error: "CredentialsSignin", code: "ip_rate_limited" })
    render(<AppLogin />)
    fill("mecanico@chome.cl", "buena")
    expect(await screen.findByRole("alert")).toHaveTextContent("Espera 15 minutos")
  })

  it("sin señal lo dice y conserva lo escrito", async () => {
    getProviders.mockResolvedValueOnce(null)
    render(<AppLogin />)
    fill("mecanico@chome.cl", "buena")
    expect(await screen.findByRole("alert")).toHaveTextContent("Revisa la señal")
    expect(signIn).not.toHaveBeenCalled()
    expect(screen.getByLabelText("Contraseña")).toHaveValue("buena")
    expect(screen.getByRole("button", { name: "Entrar" })).toBeEnabled()
  })

  it("al entrar recarga la app, nunca el escritorio de la plataforma", async () => {
    signIn.mockResolvedValue({ ok: true })
    const assign = vi.fn()
    vi.stubGlobal("location", { ...window.location, assign })
    render(<AppLogin />)
    fill("mecanico@chome.cl", "buena")
    await waitFor(() => expect(assign).toHaveBeenCalledWith("/m/mantencion"))
  })

  it("con una OT en el enlace, al entrar vuelve a esa OT", async () => {
    signIn.mockResolvedValue({ ok: true })
    const assign = vi.fn()
    vi.stubGlobal("location", { ...window.location, assign })
    const ot = "11111111-1111-4111-8111-111111111111"
    render(<AppLogin ot={ot} />)
    fill("mecanico@chome.cl", "buena")
    await waitFor(() => expect(assign).toHaveBeenCalledWith(`/m/mantencion?ot=${ot}`))
  })

  it("enviar antes de que cargue la página no deja la clave en la dirección: React guarda el envío", () => {
    expect(renderToString(<AppLogin />)).toMatch(/<form[^>]* action="javascript:/)
  })

  it("sin correo o contraseña no llama al servidor", () => {
    render(<AppLogin />)
    fireEvent.click(screen.getByRole("button", { name: "Entrar" }))
    expect(screen.getByRole("alert")).toHaveTextContent("Escribe tu correo y tu contraseña.")
    expect(signIn).not.toHaveBeenCalled()
  })

  it("«¿Olvidaste tu contraseña?» abre la recuperación con el origen de la app, para volver a ella (M11)", () => {
    render(<AppLogin />)
    expect(screen.getByRole("link", { name: "¿Olvidaste tu contraseña?" }).getAttribute("href")).toBe("/recuperar?origen=mantencion")
  })
})
