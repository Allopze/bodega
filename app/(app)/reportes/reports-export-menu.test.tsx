// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react"
import type { ReactNode } from "react"
import { describe, expect, it, vi } from "vitest"
import { ReportsExportMenu } from "./reports-export-menu"

vi.mock("@/components/export-dialog", () => ({
  ExportDialog: ({ trigger }: { trigger: ReactNode }) => <>{trigger}</>,
}))

const WORKSITES = [{ id: "ws-1", name: "Faena Norte" }]
const PURCHASING_REPORTS = ["items_sin_oc", "gasto_faena", "oc_cerradas_sin_factura", "oc_por_estado"]

function openMenu() {
  fireEvent.pointerDown(screen.getByRole("button", { name: "Exportar Excel" }), { button: 0, ctrlKey: false })
}

describe("ReportsExportMenu", () => {
  it("keeps the four Excel reports behind one page-level entry point", () => {
    render(<ReportsExportMenu worksites={WORKSITES} allowedTipos={PURCHASING_REPORTS} />)

    openMenu()

    expect(screen.getByText("Elige el informe a exportar")).toBeInTheDocument()
    expect(screen.getByRole("menuitem", { name: "Ítems sin OC" })).toBeInTheDocument()
    expect(screen.getByRole("menuitem", { name: "Gasto por faena" })).toBeInTheDocument()
    expect(screen.getByRole("menuitem", { name: "OC cerradas sin factura" })).toBeInTheDocument()
    expect(screen.getByRole("menuitem", { name: "OC por estado" })).toBeInTheDocument()
  })

  // Revisión 2026-12-08: «Valorización» y «Rotación» se listaban a quien no tiene
  // `warehouse:export`, que al bajar recibía un 403. El menú ofrece sólo lo que
  // la ruta entrega (`exportableReportTypes`, calculado en el servidor).
  it("ofrece sólo los informes que la sesión puede bajar", () => {
    render(<ReportsExportMenu worksites={WORKSITES} allowedTipos={PURCHASING_REPORTS} />)
    openMenu()

    expect(screen.queryByRole("menuitem", { name: "Valorización de inventario" })).toBeNull()
    expect(screen.queryByRole("menuitem", { name: "Rotación y stock muerto" })).toBeNull()
    expect(screen.queryByRole("menuitem", { name: "Facturación y cobranza" })).toBeNull()
  })

  it("con el permiso de exportar de Bodega aparecen sus dos informes", () => {
    render(<ReportsExportMenu worksites={WORKSITES} allowedTipos={[...PURCHASING_REPORTS, "bodega_valorizacion", "bodega_rotacion"]} />)
    openMenu()

    expect(screen.getByRole("menuitem", { name: "Valorización de inventario" })).toBeInTheDocument()
    expect(screen.getByRole("menuitem", { name: "Rotación y stock muerto" })).toBeInTheDocument()
  })

  it("sin ningún informe permitido no muestra el botón", () => {
    const { container } = render(<ReportsExportMenu worksites={WORKSITES} allowedTipos={[]} />)
    expect(container).toBeEmptyDOMElement()
  })
})
