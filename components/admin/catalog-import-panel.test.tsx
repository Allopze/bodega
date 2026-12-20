// @vitest-environment jsdom

import type { ComponentProps } from "react"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const toast = vi.hoisted(() => Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), warning: vi.fn() }))
vi.mock("@/lib/toast", () => ({ toast }))

import { CatalogImportPanel } from "./catalog-import-panel"

/**
 * La hoja de importación de los catálogos (revisión de Administración 2026-12-19): «Cancelar» con borde, la
 * plantilla Excel descargable desde la propia hoja y nada que mande al botón de la página, que la hoja tapa.
 */

const downloads: Array<{ download: string; href: string }> = []

beforeEach(() => {
  downloads.length = 0
  toast.success.mockClear()
  toast.error.mockClear()
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
    downloads.push({ download: this.download, href: this.href })
  })
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

function renderPanel(props: Partial<ComponentProps<typeof CatalogImportPanel>> = {}) {
  const action = vi.fn(async () => ({ ok: true as const, message: "" }))
  const templateAction = vi.fn(async () => ({ ok: true, data: { base64: "UEs=", filename: "plantilla-prueba.xlsx" } }))
  render(
    <CatalogImportPanel
      open
      onClose={vi.fn()}
      title="Importar cosas desde Excel"
      description="Crea o actualiza cosas."
      action={action}
      templateAction={templateAction}
      {...props}
    />,
  )
  return { action, templateAction }
}

describe("CatalogImportPanel", () => {
  it("«Cancelar» es un botón secundario, con borde, y no uno fantasma", () => {
    renderPanel()
    const cancel = screen.getByRole("button", { name: "Cancelar" })
    expect(cancel.className).toContain("border-[var(--color-border-control)]")
  })

  it("«Descargar plantilla» pide el Excel al servidor y lo descarga con su nombre, sin enviar el formulario", async () => {
    const { action, templateAction } = renderPanel()
    fireEvent.click(screen.getByRole("button", { name: "Descargar plantilla" }))

    await waitFor(() => expect(downloads).toHaveLength(1))
    expect(templateAction).toHaveBeenCalledTimes(1)
    expect(downloads[0]).toMatchObject({ download: "plantilla-prueba.xlsx" })
    expect(downloads[0]!.href).toContain("data:application/vnd.openxmlformats-officedocument.spreadsheetml.sheet;base64,UEs=")
    expect(action).not.toHaveBeenCalled()
  })

  it("si la plantilla falla, lo avisa y no descarga nada", async () => {
    const templateAction = vi.fn(async () => ({ ok: false, message: "Sin permisos" }))
    renderPanel({ templateAction })
    fireEvent.click(screen.getByRole("button", { name: "Descargar plantilla" }))

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Sin permisos"))
    expect(downloads).toHaveLength(0)
  })

  it("ofrece el listado actual sólo cuando el importador actualiza por ID", () => {
    const { unmount } = render(
      <CatalogImportPanel
        open
        onClose={vi.fn()}
        title="Importar"
        description="d"
        action={vi.fn(async () => ({ ok: true as const, message: "" }))}
        templateAction={vi.fn(async () => ({ ok: true }))}
        currentListHref="/api/admin/catalogos/export?tipo=proveedores"
      />,
    )
    expect(screen.getByRole("link", { name: "Descargar listado actual" })).toHaveAttribute("href", "/api/admin/catalogos/export?tipo=proveedores")
    unmount()

    renderPanel()
    expect(screen.queryByRole("link", { name: "Descargar listado actual" })).toBeNull()
  })
})
