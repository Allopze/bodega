// @vitest-environment jsdom
/**
 * UIUX-199: «Exportar Excel» de Bodega vive en el encabezado y exporta la vista
 * activa con los filtros a la vista. Reemplazó a los botones «Excel» que cada
 * tabla (Stock, Movimientos) llevaba en su propia cabecera.
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"
import { BodegaExportButton } from "./bodega-export-button"

afterEach(cleanup)

const WORKSITES = [{ id: "ws-1", name: "Biodiversa" }, { id: "ws-2", name: "Cholguán" }]

function downloadHref() {
  fireEvent.click(screen.getByRole("button", { name: "Exportar Excel" }))
  return new URL(screen.getByRole("link", { name: "Descargar" }).getAttribute("href")!, "http://x")
}

describe("BodegaExportButton", () => {
  it("sin `warehouse:export` no se ofrece", () => {
    const { container } = render(<BodegaExportButton view="stock" worksites={WORKSITES} canExport={false} />)
    expect(container).toBeEmptyDOMElement()
  })

  it("en Stock baja la foto de hoy de la faena a la vista, sin rango de fechas", () => {
    render(<BodegaExportButton view="stock" worksites={WORKSITES} canExport baseParams={{ faena: "ws-1", q: "guantes" }} />)

    const href = downloadHref()
    expect(href.pathname).toBe("/api/bodega/stock/export")
    expect(Object.fromEntries(href.searchParams)).toEqual({ faena: "ws-1", q: "guantes" })
    expect(screen.queryByLabelText(/desde/i)).toBeNull()
  })

  it("en Movimientos lleva faena, producto, período, búsqueda y tipo con los nombres que lee el endpoint", () => {
    render(
      <BodegaExportButton
        view="kardex"
        worksites={WORKSITES}
        canExport
        baseParams={{ faena: "ws-2", producto: "p-1", from: "2026-11-01", to: "2026-11-30", q: "bota", tipo: "egreso_entrega" }}
      />,
    )

    const href = downloadHref()
    expect(href.pathname).toBe("/api/bodega/kardex/export")
    expect(Object.fromEntries(href.searchParams)).toEqual({
      faena: "ws-2", producto: "p-1", from: "2026-11-01", to: "2026-11-30", q: "bota", tipo: "egreso_entrega",
    })
  })
})
