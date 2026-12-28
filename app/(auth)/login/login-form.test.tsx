// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react"
import { renderToString } from "react-dom/server"
import { expect, it, vi } from "vitest"

vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams() }))
const login = vi.hoisted(() => ({ mutateAsync: vi.fn(), isPending: false, data: undefined }))
vi.mock("@/lib/hooks/use-login", async (original) => ({ ...await original<typeof import("@/lib/hooks/use-login")>(), useLogin: () => login }))

import { LoginForm } from "./login-form"

it("enviar antes de que cargue la página no deja la clave en la dirección: React guarda el envío", () => {
  expect(renderToString(<LoginForm />)).toMatch(/<form[^>]* action="javascript:/)
})

it("si no se pudo entrar dice por qué y conserva lo escrito", async () => {
  login.mutateAsync.mockResolvedValue({ ok: false, error: "Correo o contraseña incorrectos." })
  render(<LoginForm />)
  fireEvent.change(screen.getByLabelText("Correo electrónico"), { target: { value: "Ana@Correo.test" } })
  fireEvent.change(screen.getByLabelText("Contraseña"), { target: { value: " mi clave " } })
  fireEvent.click(screen.getByRole("button", { name: "Ingresar" }))
  expect(await screen.findByText("Correo o contraseña incorrectos.")).toBeInTheDocument()
  expect(login.mutateAsync).toHaveBeenCalledExactlyOnceWith({ email: "ana@correo.test", password: " mi clave " })
  expect(screen.getByLabelText("Correo electrónico")).toHaveValue("Ana@Correo.test")
  expect(screen.getByLabelText("Contraseña")).toHaveValue(" mi clave ")
})
