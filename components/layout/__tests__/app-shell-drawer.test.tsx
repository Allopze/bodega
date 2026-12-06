// @vitest-environment jsdom

import * as React from "react"
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import type { Session } from "next-auth"
import { AppShell } from "../app-shell"

vi.mock("next/navigation", () => ({
  usePathname: () => "/dashboard",
  useSearchParams: () => new URLSearchParams(),
}))

vi.mock("next-auth/react", () => ({
  signOut: vi.fn(),
  getSession: vi.fn(async () => null),
}))

vi.mock("../desktop-nav", () => ({
  DesktopNav: () => <nav aria-label="Navegación" />,
}))
const navegar = vi.hoisted(() => ({ onNavigate: undefined as undefined | (() => void) }))
vi.mock("../mobile-nav", () => ({
  MobileNav: (props: { onNavigate?: () => void }) => {
    navegar.onNavigate = props.onNavigate
    return (
      <nav aria-label="Navegación móvil">
        <button type="button" onClick={props.onNavigate}>Inicio</button>
        <button type="button">Adquisiciones</button>
      </nav>
    )
  },
}))
vi.mock("../notification-bell", () => ({
  NotificationBell: () => <button type="button" aria-label="Notificaciones" />,
}))
vi.mock("../app-launcher", () => ({
  AppLauncher: () => <button type="button" aria-label="Apps" />,
}))
vi.mock("../app-visit-tracker", () => ({
  AppVisitTracker: () => null,
}))
vi.mock("../command-palette", () => ({
  CommandPalette: () => null,
}))

function makeSession(): Session {
  return {
    expires: "2026-12-31T00:00:00.000Z",
    user: {
      id: "user-1",
      name: "Admin Chome",
      email: "admin@chome.cl",
      roles: ["administrador"],
      permissions: [],
      worksiteIds: [],
      primaryWorksiteId: null,
      avatarColor: null,
      isActive: true,
      isGlobal: true,
    },
  }
}

async function montar() {
  const utils = render(
    <AppShell session={makeSession()}>
      <p>contenido centinela de la página</p>
    </AppShell>,
  )
  await screen.findByRole("main")
  return utils
}

/** Espera a que se ejecute el `setTimeout(…, 0)` con que Radix desmonta el contenido. */
async function asentar() {
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 30)) })
}

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

describe("AppShell — el cajón de navegación es un diálogo modal", () => {
  it("abre un role=dialog con aria-modal y nombre «Menú de navegación»", async () => {
    await montar()
    fireEvent.click(screen.getByRole("button", { name: "Abrir menú" }))

    const cajon = await screen.findByRole("dialog", { name: "Menú de navegación" })
    expect(cajon.getAttribute("aria-modal")).toBe("true")
  })

  it("al abrir, el foco queda DENTRO del cajón", async () => {
    await montar()
    const disparador = screen.getByRole("button", { name: "Abrir menú" })
    disparador.focus()
    fireEvent.click(disparador)

    const cajon = await screen.findByRole("dialog", { name: "Menú de navegación" })
    await waitFor(() => expect(cajon.contains(document.activeElement)).toBe(true))
  })

  it("Escape cierra el cajón", async () => {
    await montar()
    fireEvent.click(screen.getByRole("button", { name: "Abrir menú" }))
    await screen.findByRole("dialog", { name: "Menú de navegación" })

    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" })
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
  })

  it("al cerrar, el foco vuelve al botón hamburguesa", async () => {
    await montar()
    const disparador = screen.getByRole("button", { name: "Abrir menú" })
    disparador.focus()
    fireEvent.click(disparador)
    await screen.findByRole("dialog", { name: "Menú de navegación" })

    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" })
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
    await asentar()
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Abrir menú" }))
  })

  it("mientras está abierto, main no es alcanzable: queda aria-hidden", async () => {
    const { container } = await montar()
    fireEvent.click(screen.getByRole("button", { name: "Abrir menú" }))
    await screen.findByRole("dialog", { name: "Menú de navegación" })

    const main = container.querySelector("main")!
    expect(main.closest("[aria-hidden='true']")).not.toBeNull()
  })

  it("mientras está abierto, un control de main no resuelve ni recibe el foco", async () => {
    await montar()
    const centinela = screen.getByText("contenido centinela de la página")
    const control = document.createElement("button")
    control.type = "button"
    control.textContent = "Eliminar usuario"
    centinela.after(control)

    fireEvent.click(screen.getByRole("button", { name: "Abrir menú" }))
    await screen.findByRole("dialog", { name: "Menú de navegación" })

    // Lo tapado por el overlay deja de existir para el lector y para el Tab.
    expect(screen.queryByRole("button", { name: "Eliminar usuario" })).toBeNull()
    expect(control.closest("[aria-hidden='true']")).not.toBeNull()
  })

  it("navegar desde el cajón lo cierra", async () => {
    await montar()
    fireEvent.click(screen.getByRole("button", { name: "Abrir menú" }))
    await screen.findByRole("dialog", { name: "Menú de navegación" })

    expect(navegar.onNavigate).toBeTypeOf("function")
    act(() => navegar.onNavigate!())
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
  })

  it("el botón hamburguesa apunta al cajón con aria-controls y anuncia el estado", async () => {
    const { container } = await montar()
    const disparador = screen.getByRole("button", { name: "Abrir menú" })
    expect(disparador.getAttribute("aria-expanded")).toBe("false")

    const id = disparador.getAttribute("aria-controls")
    expect(id).toBeTruthy()

    fireEvent.click(disparador)
    const cajon = await screen.findByRole("dialog", { name: "Menú de navegación" })
    expect(cajon.id).toBe(id)

    // El disparador queda `aria-hidden` —correcto: es parte de la página que el
    // modal tapa—, así que se lee el atributo, no el rol.
    const disparadorAbierto = container.querySelector<HTMLButtonElement>(`button[aria-controls="${id}"]`)!
    expect(disparadorAbierto.getAttribute("aria-expanded")).toBe("true")
    expect(disparadorAbierto.getAttribute("aria-label")).toBe("Cerrar menú")
  })
})
