// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const push = vi.hoisted(() => ({ ui: "off" as string | null, pending: false, message: "", activate: vi.fn(), deactivate: vi.fn() }))
vi.mock("@/lib/hooks/use-platform-push", () => ({ usePlatformPush: () => push }))

const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1"
const ANDROID = "Mozilla/5.0 (Linux; Android 14; SM-A145M) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36"
const DESKTOP = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36"
const setUserAgent = (value: string) => Object.defineProperty(window.navigator, "userAgent", { value, configurable: true })
const setInstalled = (value: boolean | undefined) => Object.defineProperty(window.navigator, "standalone", { value, configurable: true })
const offer = (prompt = vi.fn().mockResolvedValue(undefined)) => {
  act(() => {
    window.dispatchEvent(Object.assign(new Event("beforeinstallprompt", { cancelable: true }), { prompt, userChoice: Promise.resolve({ outcome: "accepted" }) }))
  })
  return prompt
}

/** El evento del navegador vive en una variable de módulo: cada caso lo carga de nuevo. */
async function show(which: "install" | "prompt" | "settings") {
  vi.resetModules()
  const { InstallCard } = await import("./install-card")
  const { PushCard } = await import("./push-card")
  return render(which === "install" ? <InstallCard /> : <PushCard prompt={which === "prompt"} />)
}

beforeEach(() => { window.localStorage.clear(); Object.assign(push, { ui: "off", pending: false, message: "" }); push.activate.mockClear(); push.deactivate.mockClear() })
afterEach(() => { cleanup(); setUserAgent(DESKTOP); setInstalled(undefined) })

describe("instalar la app", () => {
  it("en Android abre el diálogo del teléfono", async () => {
    setUserAgent(ANDROID)
    await show("install")
    const prompt = offer()
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Instalar" })) })
    expect(prompt).toHaveBeenCalledTimes(1)
    expect(screen.queryByText("Instala la app en tu teléfono")).toBeNull()
  })

  it("en iPhone muestra los pasos, y «Ahora no» la calla sin tocar la del mecánico", async () => {
    setUserAgent(IPHONE)
    await show("install")
    expect(screen.getByText("Agregar a inicio")).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: "Ahora no" }))
    expect(screen.queryByText("Instala la app en tu teléfono")).toBeNull()
    expect(Object.keys(window.localStorage)).toEqual(["mi-install-snoozed-at"])
  })

  it("en un computador o ya instalada no la ofrece", async () => {
    await show("install")
    offer()
    expect(screen.queryByText("Instala la app en tu teléfono")).toBeNull()
    cleanup()
    setUserAgent(IPHONE)
    setInstalled(true)
    await show("install")
    expect(screen.queryByText("Instala la app en tu teléfono")).toBeNull()
  })
})

describe("los avisos en el teléfono", () => {
  it("en el inicio se ofrecen sólo con la app instalada, y se activan de un toque", async () => {
    await show("prompt")
    expect(screen.queryByText("Activa los avisos")).toBeNull()
    cleanup()
    setInstalled(true)
    await show("prompt")
    fireEvent.click(await screen.findByRole("button", { name: "Activar avisos" }))
    expect(push.activate).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByRole("button", { name: "Ahora no" }))
    await waitFor(() => expect(screen.queryByText("Activa los avisos")).toBeNull())
  })

  it("ya activados no vuelve a ofrecerlos en el inicio, y se quitan desde «Mis datos»", async () => {
    push.ui = "on"
    setInstalled(true)
    await show("prompt")
    expect(screen.queryByText("Activa los avisos")).toBeNull()
    cleanup()
    await show("settings")
    fireEvent.click(screen.getByRole("button", { name: "Desactivar avisos" }))
    expect(push.deactivate).toHaveBeenCalledTimes(1)
  })

  it.each([["blocked", "bloqueados"], ["ios-install", "Agregar a inicio"], ["unsupported", "por correo"], ["offline", "necesitas señal"]])(
    "en «Mis datos», si están en %s, dice qué hacer y no deja un botón que no sirve", async (ui, text) => {
      push.ui = ui
      await show("settings")
      expect(screen.getByText(new RegExp(text))).toBeTruthy()
      expect(screen.queryByRole("button")).toBeNull()
    })

  it("si el servidor no los tiene habilitados no muestra nada", async () => {
    push.ui = null
    const { container } = await show("settings")
    expect(container.textContent).toBe("")
  })
})
