// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => "/admin/contenedores",
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
}))

const actionMocks = vi.hoisted(() => ({ createContainerAction: vi.fn() }))
vi.mock("./actions", () => ({
  createContainerAction: actionMocks.createContainerAction,
  updateContainerAction: vi.fn(),
  deleteContainerAction: vi.fn(),
}))

import { ContainerList, ContainerPageActions, type ContainerRow } from "./container-list"

afterEach(() => { cleanup(); vi.clearAllMocks() })

const worksites = [{ id: "ws-a", name: "Biodiversa" }, { id: "ws-b", name: "Cholguán" }]

function openNewDialog(defaultWorksiteId?: string) {
  render(<ContainerPageActions worksites={worksites} canManage defaultWorksiteId={defaultWorksiteId} />)
  fireEvent.click(screen.getByRole("button", { name: "Nuevo contenedor" }))
  return screen.getByRole("dialog", { name: "Nuevo contenedor" })
}

describe("Nuevo contenedor", () => {
  it("deja la faena vacía si la persona no tiene una a la vista, en vez de ofrecer la primera de la lista", () => {
    const dialog = openNewDialog()
    const faena = within(dialog).getByRole("combobox", { name: /Faena/ })
    expect(faena).toHaveTextContent("Selecciona una faena")
    expect(faena).not.toHaveTextContent("Biodiversa")
  })

  it("preselecciona la faena de la persona cuando la tiene", () => {
    const dialog = openNewDialog("ws-b")
    expect(within(dialog).getByRole("combobox", { name: /Faena/ })).toHaveTextContent("Cholguán")
  })

  it("al enviar vacío marca todos los campos a la vez y no llama al servidor", () => {
    const dialog = openNewDialog()
    fireEvent.click(within(dialog).getByRole("button", { name: "Crear contenedor" }))

    // Un aviso bajo cada campo, los tres a la vez.
    const alerts = within(dialog).getAllByRole("alert").map((alert) => alert.textContent)
    expect(alerts).toEqual(["Selecciona una faena", "Completa este campo", "Completa este campo"])
    expect(actionMocks.createContainerAction).not.toHaveBeenCalled()
  })

  it("cierra con «Cancelar» en el pie", () => {
    const dialog = openNewDialog()
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancelar" }))
    expect(screen.queryByRole("dialog")).toBeNull()
  })
})

describe("lista de contenedores", () => {
  const row = (overrides: Partial<ContainerRow> = {}): ContainerRow => ({
    id: "c-1", worksiteId: "ws-a", worksiteName: "Biodiversa", code: "CT-001", location: "Acopio norte",
    status: "operational", notes: null, isActive: true, version: 1, inspectionCount: 2, ...overrides,
  })

  it("dibuja tabla y tarjetas móviles con las acciones en un menú, sin botones sueltos por fila", () => {
    render(<ContainerList rows={[row()]} worksites={worksites} canManage />)
    expect(screen.getAllByRole("link", { name: /CT-001/ }).length).toBeGreaterThan(0)
    expect(screen.queryByRole("button", { name: /^Editar$/ })).toBeNull()
    expect(screen.getAllByRole("button", { name: "Acciones de contenedor CT-001" }).length).toBeGreaterThan(0)
  })

  it("no ofrece borrar un contenedor con inspecciones", () => {
    render(<ContainerList rows={[row({ inspectionCount: 3 })]} worksites={worksites} canManage />)
    fireEvent.pointerDown(screen.getAllByRole("button", { name: "Acciones de contenedor CT-001" })[0]!, { button: 0, ctrlKey: false })
    expect(screen.getByRole("menuitem", { name: "Borrar (tiene inspecciones)" })).toHaveAttribute("aria-disabled", "true")
  })
})
