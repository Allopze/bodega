// @vitest-environment jsdom
/**
 * La barra de acciones compartida de las hojas de impresión (UIUX-138): OC,
 * entrega, guía de despacho, acta SST y acta de TI. Reúne los casos que antes
 * probaba cada copia por su cuenta.
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { PrintTrigger } from "./print-trigger"

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe("PrintTrigger compartido", () => {
  it("vuelve al destino que nombra cada hoja", () => {
    render(
      <PrintTrigger
        pdfHref="/entregas/del-1/print/pdf"
        suggestedFilename="comprobante-entrega-ENT-1.pdf"
        backHref="/entregas"
        backLabel="Volver a entregas"
      />,
    )

    expect(screen.getByRole("link", { name: "Volver a entregas" })).toHaveAttribute("href", "/entregas")
    expect(screen.getByText("Nombre del archivo: comprobante-entrega-ENT-1.pdf")).toBeInTheDocument()
  })

  it("con `onBack` la vuelta es un botón con su propia lógica", () => {
    const onBack = vi.fn()
    render(<PrintTrigger pdfHref="/ti/actas/a-1/print/pdf" suggestedFilename="acta.pdf" onBack={onBack} />)

    expect(screen.queryByRole("link")).toBeNull()
    fireEvent.click(screen.getByRole("button", { name: "Volver" }))
    expect(onBack).toHaveBeenCalledTimes(1)
  })

  it("un PDF que no se genera se anuncia como alerta, en todas las hojas", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false, status: 503 }))
    render(<PrintTrigger pdfHref="/bodega/guias/g-1/print/pdf" suggestedFilename="GDI-1.pdf" backHref="/bodega/guias/g-1" />)

    fireEvent.click(screen.getByRole("button", { name: "Descargar PDF" }))

    expect(await screen.findByRole("alert")).toHaveTextContent("No se pudo generar el PDF (Error 503). Intenta nuevamente.")
  })

  it("descarga el PDF con el nombre sugerido", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, blob: async () => new Blob(["%PDF"]) }))
    // Las URL de objeto se simulan y se devuelven a como estaban al terminar.
    const original = { createObjectURL: URL.createObjectURL, revokeObjectURL: URL.revokeObjectURL }
    const revokeObjectURL = vi.fn()
    Object.assign(URL, { createObjectURL: vi.fn(() => "blob:pdf"), revokeObjectURL })
    const clicked: string[] = []
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      clicked.push(this.download)
    })
    render(<PrintTrigger pdfHref="/compras/oc-1/print/pdf" suggestedFilename="OC-0001.pdf" backHref="/compras/oc-1" />)

    fireEvent.click(screen.getByRole("button", { name: "Descargar PDF" }))

    expect(await screen.findByRole("button", { name: "Descargar PDF" })).toBeEnabled()
    expect(clicked).toEqual(["OC-0001.pdf"])
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:pdf")
    click.mockRestore()
    Object.assign(URL, original)
  })
})
