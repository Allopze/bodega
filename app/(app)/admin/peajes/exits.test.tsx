// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, expect, it, vi } from "vitest"

const actions = vi.hoisted(() => ({
  saveTollExit: vi.fn(),
  removeTollExit: vi.fn(),
  raiseTollExit: vi.fn(),
  testTollExit: vi.fn(),
}))
vi.mock("./actions", () => actions)
vi.mock("@/lib/toast", () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

import { ExitTable } from "./exits"

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

it("un rechazo no desmarca Cloudflare: la corrección se envía con la casilla como se ve", async () => {
  const sent: Record<string, FormDataEntryValue>[] = []
  actions.saveTollExit.mockImplementation(async (_: unknown, data: FormData) => {
    sent.push(Object.fromEntries(data))
    return sent.length === 1 ? { ok: false, message: "Revisa los campos marcados.", fieldErrors: { host: ["Sin https://."] } } : { ok: true }
  })
  render(<ExitTable rows={[]} authorize={null} canStoreSecrets />)
  fireEvent.click(screen.getByRole("button", { name: "Agregar salida" }))
  const type = (label: RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } })
  type(/^Nombre/, "debian")
  type(/^Servidor/, "https://vps.test")
  type(/^Usuario/, "chome")
  fireEvent.click(screen.getByLabelText(/Cloudflare/))
  const submit = () => fireEvent.submit(document.querySelector("form")!)
  submit()
  await screen.findByText("Sin https://.")
  expect(screen.getByLabelText<HTMLInputElement>(/Cloudflare/).checked).toBe(true)
  type(/^Servidor/, "vps.test")
  submit()
  await waitFor(() => expect(sent).toHaveLength(2))
  expect(sent[1]).toMatchObject({ name: "debian", host: "vps.test", user: "chome", port: "22", cloudflare: "on" })
  await waitFor(() => expect(document.querySelector("form")).toBeNull())
})
