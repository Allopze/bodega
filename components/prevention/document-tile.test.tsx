// @vitest-environment jsdom

import { fireEvent, render, screen } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"
import { DocumentTile } from "./document-tile"

const FILE_META = {
  Icon: () => null,
  color: "var(--color-primary)",
} as never

const PROPS = {
  name: "Procedimiento seguro",
  selected: false,
  selectionActive: false,
  canSelect: true,
  onSelect: vi.fn(),
  onOpen: vi.fn(),
  onContextMenu: vi.fn(),
  onAction: vi.fn(),
  draggable: false,
}

describe("DocumentTile", () => {
  it("no anida controles dentro de un control: la tarjeta no es role=button", () => {
    render(<DocumentTile {...PROPS} kind="document" fileMeta={FILE_META} />)
    // Un `role="button"` deja presentacionales a sus hijos: los controles de la
    // tarjeta eran inalcanzables para el lector de pantalla.
    expect(screen.queryByRole("button", { name: "Documento Procedimiento seguro" })?.tagName).toBe("BUTTON")
    expect(screen.getByRole("article")).toBeTruthy()
  })

  it("deja presentes la selección y las acciones sin pasar el puntero", () => {
    render(<DocumentTile {...PROPS} kind="document" fileMeta={FILE_META} />)
    expect(screen.getByRole("checkbox", { name: "Seleccionar documento Procedimiento seguro" })).toBeTruthy()
    expect(screen.getByRole("button", { name: "Acciones de Procedimiento seguro" })).toBeTruthy()
  })

  it("abre con el botón principal y no al pulsar sus acciones", () => {
    const onOpen = vi.fn()
    const onAction = vi.fn()
    render(<DocumentTile {...PROPS} onOpen={onOpen} onAction={onAction} kind="folder" subtitle="Archivado el 12-11-2026 por Ana Pérez" />)

    expect(screen.getByText("Archivado el 12-11-2026 por Ana Pérez")).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: "Acciones de Procedimiento seguro" }))
    expect(onAction).toHaveBeenCalled()
    expect(onOpen).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole("button", { name: "Carpeta Procedimiento seguro" }))
    expect(onOpen).toHaveBeenCalled()
  })
})
