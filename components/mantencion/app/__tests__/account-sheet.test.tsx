// @vitest-environment jsdom

import { fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import type { AppData } from "../app-context"
import { AppDataProvider } from "../app-context"
import { AccountSheet } from "../account-sheet"

const mocks = vi.hoisted(() => ({
  checkPin: vi.fn(async (_userId: string, _pin: string): Promise<{ ok: true } | { ok: false; locked: false; attemptsLeft: number }> => ({ ok: true })),
  setActiveAccount: vi.fn(async (_userId: string | null): Promise<void> => undefined),
  releaseMantPush: vi.fn(async (_userId?: string | null): Promise<void> => undefined),
}))
vi.mock("@/lib/mantencion/client/accounts", () => ({ checkPin: mocks.checkPin, setActiveAccount: mocks.setActiveAccount }))
vi.mock("@/lib/mantencion/client/queue", () => ({ queueStats: () => ({ pending: 0 }) }))
// El resto del módulo de push (lo usa «Avisos en este teléfono») es el real; sólo se observa la baja al cambiar de cuenta.
vi.mock("@/lib/mantencion/client/push", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/mantencion/client/push")>()),
  releaseMantPush: mocks.releaseMantPush,
}))

function renderSheet(online: boolean, myHrUserId: string | null = null) {
  const account = { userId: "u1", name: "Mecánico Uno", email: "m1@chome.cl" } as AppData["account"]
  const data = { account, accounts: [account], queue: [], online, now: Date.now(), myHrUserId } as unknown as AppData
  const noop = () => {}
  document.body.innerHTML = '<div id="mant-content"></div><div id="mant-modals"></div>'
  return render(
    <AppDataProvider value={data}>
      <AccountSheet onClose={noop} onSwitched={noop} onOtherAccount={noop} onForgotPin={noop} />
    </AppDataProvider>,
  )
}

describe("AccountSheet · «Ir a la plataforma» (M10)", () => {
  it("con señal, ofrece abrir el tablero de la plataforma", async () => {
    renderSheet(true)
    expect((await screen.findByRole("link", { name: "Ir a la plataforma" })).getAttribute("href")).toBe("/dashboard")
  })

  it("sin señal no ofrece un enlace que no abriría: lo dice", async () => {
    renderSheet(false)
    expect(await screen.findByText("Para ir a la plataforma necesitas señal.")).toBeTruthy()
    expect(screen.queryByRole("link", { name: "Ir a la plataforma" })).toBeNull()
  })
})

describe("AccountSheet · «Mis vacaciones y permisos»", () => {
  const link = () => screen.queryByRole("link", { name: "Mis vacaciones y permisos" })

  it("lleva a lo suyo a quien abrió la sesión", async () => {
    renderSheet(true, "u1")
    await screen.findByRole("link", { name: "Ir a la plataforma" })
    expect(link()?.getAttribute("href")).toBe("/mi")
  })

  it("a otra cuenta del mismo teléfono no: vería lo de quien abrió la sesión", async () => {
    renderSheet(true, "u2")
    await screen.findByRole("link", { name: "Ir a la plataforma" })
    expect(link()).toBeNull()
  })

  it("ni sin señal, ni a quien todavía no pide en Chome", async () => {
    renderSheet(false, "u1")
    await screen.findByText("Para ir a la plataforma necesitas señal.")
    expect(link()).toBeNull()
    renderSheet(true)
    await screen.findByRole("link", { name: "Ir a la plataforma" })
    expect(link()).toBeNull()
  })
})

describe("AccountSheet · cambiar de cuenta y los avisos al teléfono (AV-5)", () => {
  beforeEach(() => {
    mocks.checkPin.mockReset().mockResolvedValue({ ok: true })
    mocks.setActiveAccount.mockReset().mockResolvedValue(undefined)
    mocks.releaseMantPush.mockReset().mockResolvedValue(undefined)
  })

  function renderSwitch(onSwitched: () => void) {
    const ana = { userId: "u-ana", name: "Ana Mecánica", email: "ana@chome.cl", token: "t-ana" } as AppData["account"]
    const beto = { userId: "u-beto", name: "Beto Mecánico", email: "beto@chome.cl", token: "t-beto" } as AppData["account"]
    const data = { account: ana, accounts: [ana, beto], queue: [], online: true, now: Date.now() } as unknown as AppData
    const noop = () => {}
    document.body.innerHTML = '<div id="mant-content"></div><div id="mant-modals"></div>'
    return render(
      <AppDataProvider value={data}>
        <AccountSheet onClose={noop} onSwitched={onSwitched} onOtherAccount={noop} onForgotPin={noop} />
      </AppDataProvider>,
    )
  }

  async function enterPin(name: string) {
    fireEvent.click(await screen.findByRole("button", { name: new RegExp(name) }))
    const pad = within(await screen.findByRole("group", { name: "Teclado numérico" }))
    for (const digit of "1234") fireEvent.click(pad.getByRole("button", { name: digit }))
  }

  it("al entrar otra persona con su PIN, el teléfono deja de recibir los avisos de quien se va, antes de activar la nueva cuenta", async () => {
    const order: string[] = []
    mocks.releaseMantPush.mockImplementation(async (userId) => { order.push(`avisos:${userId}`) })
    mocks.setActiveAccount.mockImplementation(async (userId) => { order.push(`activa:${userId}`) })
    const onSwitched = vi.fn()
    renderSwitch(onSwitched)

    await enterPin("Beto Mecánico")

    await waitFor(() => expect(onSwitched).toHaveBeenCalledTimes(1))
    expect(order).toEqual(["avisos:u-ana", "activa:u-beto"])
  })

  it("con un PIN equivocado la cuenta no cambia y los avisos siguen como estaban", async () => {
    mocks.checkPin.mockResolvedValue({ ok: false, locked: false, attemptsLeft: 2 })
    const onSwitched = vi.fn()
    renderSwitch(onSwitched)

    await enterPin("Beto Mecánico")

    expect(await screen.findByText(/PIN incorrecto/)).toBeTruthy()
    expect(mocks.releaseMantPush).not.toHaveBeenCalled()
    expect(onSwitched).not.toHaveBeenCalled()
  })
})
