// @vitest-environment jsdom

import { render, screen } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"
import type { AppData } from "../app-context"
import { AppDataProvider } from "../app-context"
import { AccountSheet } from "../account-sheet"

vi.mock("@/lib/mantencion/client/accounts", () => ({ checkPin: vi.fn(), setActiveAccount: vi.fn() }))
vi.mock("@/lib/mantencion/client/queue", () => ({ queueStats: () => ({ pending: 0 }) }))

function renderSheet(online: boolean) {
  const account = { userId: "u1", name: "Mecánico Uno", email: "m1@chome.cl" } as AppData["account"]
  const data = { account, accounts: [account], queue: [], online, now: Date.now() } as unknown as AppData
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
