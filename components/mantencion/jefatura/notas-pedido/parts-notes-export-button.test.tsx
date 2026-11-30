// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"
import { PartsNotesExportButton } from "./parts-notes-export-button"

afterEach(cleanup)

describe("PartsNotesExportButton", () => {
  it("es un enlace de descarga (ExportLink, sin diálogo) que lleva la pestaña y los filtros de la bandeja, sin los vacíos", () => {
    render(<PartsNotesExportButton tabLabel="Por resolver" params={{ estado: "por_revisar", faena: "ws-2", urgencia: "urgente", desde: undefined, equipo: "" }} />)
    const link = screen.getByRole("link", { name: /Exportar Excel de «Por resolver»/ })
    const url = new URL(link.getAttribute("href")!, "http://localhost")
    expect(url.pathname).toBe("/api/mantencion/notas-pedido/export")
    expect(Object.fromEntries(url.searchParams)).toEqual({ estado: "por_revisar", faena: "ws-2", urgencia: "urgente" })
    expect(link.hasAttribute("download")).toBe(true)
  })

  it("el nombre accesible dice qué se exporta: una fila por línea y el historial en otra hoja; no abre diálogo", () => {
    render(<PartsNotesExportButton tabLabel="Cerradas" params={{ estado: "cerradas" }} />)
    const link = screen.getByRole("link", { name: /una fila por línea/ })
    expect(link.getAttribute("aria-label")).toContain("Cerradas")
    expect(screen.queryByRole("dialog")).toBeNull()
  })
})
