// @vitest-environment jsdom
/**
 * F99: sin señal, el aviso general «tu PPA se guardará y enviará automáticamente» sólo aparece si el formulario puede
 * completarse sin señal. Sin enlace de faena y sin persona identificada, el paso de identificación ya dice «no podemos
 * verificar tu RUT»; los dos avisos juntos se contradecían.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { cleanup, render, screen } from "@testing-library/react"

const queue = vi.hoisted(() => ({ online: false }))

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }))
vi.mock("./actions", () => ({ submitPpaAction: vi.fn(), findWorkerByRutAction: vi.fn() }))
vi.mock("@/lib/toast", () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), dismiss: vi.fn() } }))
vi.mock("@/lib/pwa/use-online-status", () => ({ useOnlineStatus: () => queue.online }))
vi.mock("@/lib/pwa/hooks", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/pwa/hooks")>()),
  usePpaOfflineQueue: () => ({ online: queue.online, pendingCount: 0, syncing: false, triggerSync: vi.fn(), enqueue: vi.fn() }),
}))

import { PpaForm } from "./ppa-form"
import type { PpaFormProps } from "./ppa-form.types"

const baseProps: PpaFormProps = {
  worksites: [{ id: "ws-1", name: "Faena Uno" }],
  workPermits: [],
  initialWorksiteId: "",
  hasFaenaParam: false,
  accessToken: "",
  tipoTrabajoOptions: [],
  controlOptions: [],
  complementarias: [],
}

const GENERAL = /tu PPA se guardará y enviará automáticamente/
const VERIFICAR = /no podemos verificar tu RUT/

beforeEach(() => {
  queue.online = false
  localStorage.clear()
  sessionStorage.clear()
})
afterEach(() => { cleanup(); localStorage.clear(); sessionStorage.clear() })

describe("PpaForm sin señal (F99)", () => {
  it("sin enlace de faena ni faena recordada, queda sólo el aviso de verificación del RUT", () => {
    render(<PpaForm {...baseProps} />)
    expect(screen.getByText(VERIFICAR)).toBeInTheDocument()
    expect(screen.queryByText(GENERAL)).toBeNull()
  })

  it("con el enlace de la faena abierto, el aviso general se mantiene y el de verificación ofrece el modo manual", () => {
    render(<PpaForm {...baseProps} initialWorksiteId="ws-1" hasFaenaParam accessToken={"a".repeat(64)} />)
    expect(screen.getByText(GENERAL)).toBeInTheDocument()
    expect(screen.getByText(VERIFICAR)).toHaveTextContent(/identificación manual/)
  })

  it("con la faena recordada en el teléfono, también", () => {
    localStorage.setItem("chome:pwa-accredited:ppa", "ws-1|" + "b".repeat(64))
    render(<PpaForm {...baseProps} />)
    expect(screen.getByText(GENERAL)).toBeInTheDocument()
  })

  it("con señal no hay aviso de ningún tipo", () => {
    queue.online = true
    render(<PpaForm {...baseProps} />)
    expect(screen.queryByText(GENERAL)).toBeNull()
    expect(screen.queryByText(VERIFICAR)).toBeNull()
  })
})
