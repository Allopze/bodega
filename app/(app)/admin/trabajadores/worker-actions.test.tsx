// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), replace: vi.fn(), push: vi.fn() }) }))
vi.mock("@/lib/toast", () => ({ toast: { error: vi.fn(), success: vi.fn() } }))
vi.mock("./actions", () => ({ createWorker: vi.fn(), updateWorker: vi.fn(), importWorkersFromXlsx: vi.fn(), downloadWorkerImportTemplateAction: vi.fn() }))

import { WorkerActions } from "./worker-actions"

afterEach(() => cleanup())

/** El menú de Radix no abre con un `click` sintético en jsdom: abre con teclado. */
async function openMenu() {
  const trigger = screen.getByRole("button", { name: "Más acciones" })
  trigger.focus()
  fireEvent.keyDown(trigger, { key: "Enter" })
  return screen.findByRole("menu")
}

describe("WorkerActions — encabezado lleno (Fase 0)", () => {
  it("«Nuevo trabajador» queda a la vista y Exportar e Importar van al menú «Más acciones»", async () => {
    render(<WorkerActions worksites={[]} sizeFamilies={[]} positions={[]} />)

    expect(screen.getByRole("button", { name: "Nuevo trabajador" })).toBeVisible()
    // Ni «Exportar Excel» ni «Importar Excel» ocupan el encabezado.
    expect(screen.queryByRole("link", { name: /Exportar Excel/ })).toBeNull()
    expect(screen.queryByRole("button", { name: "Importar Excel" })).toBeNull()

    const menu = await openMenu()
    const items = within(menu).getAllByRole("menuitem")
    expect(items.map((item) => item.textContent)).toEqual(["Exportar Excel", "Importar Excel"])
    expect(items[0]).toHaveAttribute("href", "/api/admin/catalogos/export?tipo=trabajadores")
  })

  it("«Importar Excel» abre la hoja de importación", async () => {
    render(<WorkerActions worksites={[]} sizeFamilies={[]} positions={[]} />)

    const menu = await openMenu()
    fireEvent.click(within(menu).getByRole("menuitem", { name: "Importar Excel" }))

    expect(await screen.findByRole("dialog", { name: "Importar trabajadores desde Excel" })).toBeTruthy()
  })

  it("la hoja de importación trae la plantilla y el listado actual dentro de sí: no manda al botón de la página, que queda tapado", async () => {
    render(<WorkerActions worksites={[]} sizeFamilies={[]} positions={[]} />)

    const menu = await openMenu()
    fireEvent.click(within(menu).getByRole("menuitem", { name: "Importar Excel" }))
    const sheet = await screen.findByRole("dialog", { name: "Importar trabajadores desde Excel" })

    expect(within(sheet).getByRole("button", { name: "Descargar plantilla" })).toBeEnabled()
    expect(within(sheet).getByRole("link", { name: "Descargar listado actual" })).toHaveAttribute("href", "/api/admin/catalogos/export?tipo=trabajadores")
    expect(sheet.textContent).not.toMatch(/Más acciones/)
  })
})
