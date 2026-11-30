// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"
import { EXPORT_ICON, ExportLink } from "./export-button"
import { FilePdf } from "@phosphor-icons/react"

afterEach(cleanup)

/** Ícono de prueba: deja una marca en el DOM para saber cuál pintó el enlace. */
function MarkerIcon({ className }: { className?: string }) {
  return <svg data-testid="marca-icono" className={className} />
}

describe("ExportLink · ícono (UI-TRV-10p)", () => {
  it("por defecto dibuja el ícono de «Exportar Excel», igual que ExportButton", () => {
    render(<ExportLink href="/api/reportes/export?x=1" />)
    const link = screen.getByRole("link", { name: "Exportar Excel" })
    const expected = render(<EXPORT_ICON className="h-4 w-4 mr-1 shrink-0" />).container.innerHTML
    expect(link.querySelector("svg")?.outerHTML).toBe(expected)
    expect(link.getAttribute("download")).toBe("")
    expect(link.getAttribute("href")).toBe("/api/reportes/export?x=1")
  })

  it("con `icon` dibuja ese ícono en su lugar, con la misma clase de tamaño", () => {
    render(<ExportLink href="/mantencion/informe/pdf?p=1" label="Exportar PDF" icon={MarkerIcon} />)
    const link = screen.getByRole("link", { name: "Exportar PDF" })
    const icon = link.querySelector("[data-testid='marca-icono']")
    expect(icon).not.toBeNull()
    expect(icon?.getAttribute("class")).toBe("h-4 w-4 mr-1 shrink-0")
  })

  it("acepta un ícono de Phosphor real, como FilePdf del Panel", () => {
    render(<ExportLink href="/mantencion/informe/pdf" label="Exportar PDF" icon={FilePdf} />)
    const link = screen.getByRole("link", { name: "Exportar PDF" })
    expect(link.querySelector("svg")).not.toBeNull()
    expect(link.querySelector("svg")?.outerHTML).not.toBe(render(<EXPORT_ICON className="h-4 w-4 mr-1 shrink-0" />).container.innerHTML)
  })
})
