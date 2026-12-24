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

import type { ExitRow } from "@/lib/fleet/tolls/exits"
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

const row = { id: "p1", kind: "proxy", name: "webshare", host: "45.38.107.97", port: 6014, user: "abcd", testing: false, at: null, error: null } satisfies ExitRow
const ssh = { ...row, id: "e1", kind: "ssh", name: "debian", host: "vps.test", port: 22, cloudflare: false } satisfies ExitRow
const choose = async (exit: string, action: string) => {
  fireEvent.keyDown(screen.getByRole("button", { name: new RegExp(`la salida ${exit}`) }), { key: "Enter" })
  fireEvent.click(await screen.findByRole("menuitem", { name: action }))
}

it("agrega un proxy: pide clave, no ofrece Cloudflare ni arrastra el puerto de SSH", async () => {
  const sent: Record<string, FormDataEntryValue>[] = []
  actions.saveTollExit.mockImplementation(async (_: unknown, data: FormData) => {
    sent.push(Object.fromEntries(data))
    return { ok: true }
  })
  render(<ExitTable rows={[]} authorize={null} canStoreSecrets />)
  fireEvent.click(screen.getByRole("button", { name: "Agregar salida" }))
  fireEvent.click(screen.getByLabelText(/Cloudflare/))
  fireEvent.click(screen.getByRole("button", { name: "Proxy" }))
  expect(screen.queryByLabelText(/Cloudflare/)).toBeNull()
  expect(screen.getByLabelText<HTMLInputElement>(/^Puerto/).value).toBe("")
  const type = (label: RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } })
  type(/^Nombre/, "webshare")
  type(/^Servidor/, "45.38.107.97")
  type(/^Puerto/, "6014")
  type(/^Usuario/, "abcd")
  type(/^Clave/, "secreta")
  fireEvent.submit(document.querySelector("form")!)
  await waitFor(() => expect(sent).toEqual([{ id: "", kind: "proxy", name: "webshare", host: "45.38.107.97", port: "6014", user: "abcd", password: "secreta" }]))
})

it("al editar un proxy no se cambia el tipo y la clave puede quedar vacía", async () => {
  render(<ExitTable rows={[row]} authorize={null} canStoreSecrets />)
  expect(screen.getByText("Proxy 45.38.107.97:6014")).toBeTruthy()
  await choose("webshare", "Editar")
  expect(await screen.findByLabelText<HTMLInputElement>(/^Clave/)).toMatchObject({ value: "", required: false })
  expect(screen.queryByRole("group", { name: "Tipo de salida" })).toBeNull()
})

it("al quitar el último equipo avisa que se borra la llave, aunque queden proxies", async () => {
  render(<ExitTable rows={[row, ssh]} authorize="comando" canStoreSecrets />)
  await choose("debian", "Quitar")
  expect(await screen.findByText(/último equipo con SSH, también se borra la llave/)).toBeTruthy()
})
