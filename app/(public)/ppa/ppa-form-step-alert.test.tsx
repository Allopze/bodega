// @vitest-environment jsdom
/**
 * F89 (re-verificación en vivo 15-12): la alerta roja del paso («Selecciona el trabajo que vas a realizar.», «Responde si hubo
 * un cambio…») seguía visible hasta el siguiente «Continuar» aunque el campo ya estuviera resuelto: `stepError` sólo se
 * limpiaba al continuar o volver. Con la alerta a la vista, cada cambio revalida el paso: se retira cuando ya no falta nada y
 * pasa a decir lo que falte si queda algo. Sin alerta a la vista, contestar no la hace aparecer.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }))
vi.mock("./actions", () => ({ submitPpaAction: vi.fn(), findWorkerByRutAction: vi.fn() }))
vi.mock("@/lib/toast", () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), dismiss: vi.fn() } }))
vi.mock("@/lib/pwa/use-online-status", () => ({ useOnlineStatus: () => true }))
vi.mock("@/lib/pwa/hooks", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/pwa/hooks")>()),
  usePpaOfflineQueue: () => ({ online: true, pendingCount: 0, syncing: false, triggerSync: vi.fn(), enqueue: vi.fn() }),
}))

import { PpaForm } from "./ppa-form"
import type { PpaFormProps } from "./ppa-form.types"

// Con el enlace de la faena abierto y acreditado: la faena viene fijada y existe el modo manual (sin llamar al servidor).
const props: PpaFormProps = {
  worksites: [{ id: "ws-1", name: "Faena Uno" }],
  workPermits: [],
  initialWorksiteId: "ws-1",
  hasFaenaParam: true,
  accessToken: "a".repeat(64),
  tipoTrabajoOptions: [{ value: "conductor_batea", label: "Conductor de batea" }],
  controlOptions: [],
  complementarias: [],
}

const IDENTIFICAR = "Identifica a la persona que realizará la tarea."
const TRABAJO = "Selecciona el trabajo que vas a realizar."
const CAMBIO = "Responde si hubo un cambio respecto a lo planificado."
const PELIGRO = "Responde si queda algo peligroso sin resolver."

beforeEach(() => { localStorage.clear(); sessionStorage.clear() })
afterEach(() => { cleanup(); localStorage.clear(); sessionStorage.clear() })

const alertText = () => screen.queryByRole("alert")?.textContent ?? null
const continuar = () => fireEvent.click(screen.getByRole("button", { name: "Continuar" }))
/** El `Select` real de Radix deja un `<select>` nativo oculto dentro del `<form>`: es lo que cambia un lector de pantalla o el autocompletado. */
const chooseTask = (container: HTMLElement) => {
  const native = container.querySelector("option[value='conductor_batea']")?.parentElement as HTMLSelectElement
  fireEvent.change(native, { target: { value: "conductor_batea" } })
}
const renderManual = () => {
  const view = render(<PpaForm {...props} />)
  fireEvent.click(screen.getByRole("button", { name: /identificación manual/ }))
  return view
}

describe("F89: la alerta del paso se retira cuando el campo queda resuelto", () => {
  it("paso 1: «Selecciona el trabajo…» desaparece al elegir el trabajo, sin otro «Continuar»", () => {
    const { container } = renderManual()
    fireEvent.change(document.getElementById("wname")!, { target: { value: "Ana Pérez" } })
    continuar()
    expect(alertText()).toBe(TRABAJO)

    act(() => chooseTask(container))
    expect(alertText()).toBeNull()
    // Seguir adelante sigue funcionando: ya no falta nada en el paso.
    continuar()
    expect(screen.getByText(/Paso 2 de 3/)).toBeInTheDocument()
  })

  it("paso 1: al resolver lo que decía, la alerta pasa a decir lo que falta y se retira al completar", () => {
    const { container } = renderManual()
    continuar()
    expect(alertText()).toBe(IDENTIFICAR)

    fireEvent.change(document.getElementById("wname")!, { target: { value: "Ana Pérez" } })
    expect(alertText()).toBe(TRABAJO)

    act(() => chooseTask(container))
    expect(alertText()).toBeNull()
  })

  it("paso 2: «Responde si hubo un cambio…» pasa a «…algo peligroso…» y se retira al contestar las dos", () => {
    const { container } = renderManual()
    fireEvent.change(document.getElementById("wname")!, { target: { value: "Ana Pérez" } })
    act(() => chooseTask(container))
    continuar()
    expect(screen.getByText(/Paso 2 de 3/)).toBeInTheDocument()

    continuar()
    expect(alertText()).toBe(CAMBIO)
    fireEvent.click(screen.getByTestId("cambio-no"))
    expect(alertText()).toBe(PELIGRO)
    fireEvent.click(screen.getByTestId("peligro-no"))
    expect(alertText()).toBeNull()
    // La advertencia amarilla de controles no es esta alerta: sigue, y «Continuar» deja pasar al paso 3.
    continuar()
    expect(screen.getByText(/Paso 3 de 3/)).toBeInTheDocument()
  })

  it("sin alerta a la vista, contestar no la hace aparecer", () => {
    const { container } = renderManual()
    fireEvent.change(document.getElementById("wname")!, { target: { value: "Ana Pérez" } })
    act(() => chooseTask(container))
    continuar()
    expect(alertText()).toBeNull()
    fireEvent.click(screen.getByTestId("cambio-no"))
    expect(alertText()).toBeNull()
  })

  it("la alerta sigue en pantalla mientras lo que decía siga faltando", () => {
    renderManual()
    continuar()
    expect(alertText()).toBe(IDENTIFICAR)
    // Escribir y borrar el nombre no resuelve nada: el aviso no parpadea ni se retira.
    fireEvent.change(document.getElementById("wname")!, { target: { value: "   " } })
    expect(alertText()).toBe(IDENTIFICAR)
  })
})
