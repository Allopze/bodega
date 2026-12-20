// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const search = vi.hoisted(() => ({ query: "" }))

vi.mock("@/components/layout/header-context", () => ({
  useSafeShellHeader: () => ({ searchQuery: search.query, setSearchQuery: () => {} }),
}))
vi.mock("./actions", () => ({
  toggleModuleAction: vi.fn(async () => ({ ok: true })),
  toggleSubmoduleAction: vi.fn(async () => ({ ok: true })),
}))
vi.mock("@/lib/toast", () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

import { ModuleToggleList } from "./module-toggle-list"

const MODULES = [
  {
    id: "flota",
    label: "Flota",
    enabled: true,
    submodules: [
      { label: "Vehículos", href: "/flota", enabled: true, permissions: ["flota:read"] },
      { label: "Traslados", href: "/flota/traslados", enabled: false, permissions: ["flota:read"] },
    ],
  },
  {
    id: "analytics",
    label: "Analítica",
    enabled: false,
    submodules: [{ label: "Analítica", href: "/analitica", enabled: true, permissions: ["analytics:read"] }],
  },
]

beforeEach(() => { search.query = "" })
afterEach(() => cleanup())

describe("ModuleToggleList", () => {
  it("parte con los submódulos plegados y los abre desde el botón del módulo", () => {
    render(<ModuleToggleList moduleToggles={MODULES} />)
    const trigger = screen.getByRole("button", { name: /Flota/ })
    expect(trigger).toHaveAttribute("aria-expanded", "false")
    expect(screen.queryByLabelText("Desactivar Vehículos")).not.toBeVisible()

    fireEvent.click(trigger)
    expect(trigger).toHaveAttribute("aria-expanded", "true")
    expect(screen.getByLabelText("Desactivar Vehículos")).toBeVisible()
  })

  it("cuenta con plural correcto y marca sólo las excepciones (módulo apagado, pantalla oculta)", () => {
    render(<ModuleToggleList moduleToggles={MODULES} />)
    expect(screen.getByText("2 submódulos · 1 activo")).toBeInTheDocument()
    expect(screen.getByText("1 submódulo · 1 activo")).toBeInTheDocument()
    expect(screen.getAllByText("Desactivado")).toHaveLength(1)
    // «Activo», «Requiere permiso» y «Visible y operativo» no se repiten en cada fila.
    expect(screen.queryByText("Requiere permiso")).not.toBeInTheDocument()
    expect(screen.queryByText("Visible y operativo")).not.toBeInTheDocument()
    expect(screen.queryByText("Activo")).not.toBeInTheDocument()
    expect(screen.getByText("Oculta para todos")).toBeInTheDocument()
  })

  it("un submódulo con el nombre de su módulo se rotula «Pantalla principal»", () => {
    render(<ModuleToggleList moduleToggles={MODULES} />)
    const section = document.querySelector("section[data-module-id='analytics']") as HTMLElement
    expect(within(section).getByText("Pantalla principal")).toBeInTheDocument()
    // El interruptor conserva su nombre accesible original.
    expect(within(section).getByLabelText("Desactivar Analítica")).toBeInTheDocument()
  })

  it("el buscador del TopBar filtra y abre lo que calzó, sin tildes", () => {
    search.query = "traslado"
    render(<ModuleToggleList moduleToggles={MODULES} />)
    expect(screen.queryByText("Analítica")).not.toBeInTheDocument()
    expect(screen.getByLabelText("Activar Traslados")).toBeVisible()
    expect(screen.queryByLabelText("Desactivar Vehículos")).not.toBeInTheDocument()
  })

  it("sin coincidencias lo dice", () => {
    search.query = "zzz"
    render(<ModuleToggleList moduleToggles={MODULES} />)
    expect(screen.getByRole("status")).toHaveTextContent("Ningún módulo ni pantalla coincide con «zzz»")
  })
})
