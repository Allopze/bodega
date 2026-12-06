// @vitest-environment jsdom
/**
 * «Pagos › Facturas» muestra el neto, el IEC y el IVA como columnas (antes sólo
 * el total), con los estados en palabras y un enlace a la ficha de cada carga.
 * La misma información sale como tarjetas bajo `md`.
 */
import { cleanup, render, screen, within } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"
import { resolvePagination } from "@/lib/pagination"
import { InvoicesTable, type InvoiceRow } from "./invoices-table"

afterEach(() => cleanup())

const row: InvoiceRow = {
  id: "load-1", loadDate: "2026-10-28", serviceType: "TCT", product: "PETROLEO DIESEL", receiptNumber: "F-881204",
  odometerReading: 120_300, hourMeterReading: null, liters: 62, baseAmount: 78_210, iecTotal: 14_880, ivaAmount: 17_690, totalAmount: 110_780,
  status: "registered", vehicle: { code: "CM-11", plate: "AA-BB-11", type: "Camión" }, supplierName: "Copec", worksiteName: "Biodiversa",
}

function renderTable(rows: InvoiceRow[] = [row], totalItems = rows.length) {
  return render(
    <InvoicesTable
      rows={rows}
      pagination={resolvePagination({ pageParam: "1", totalItems, pageSize: 50 })}
      hrefForPage={(page) => `/combustibles/pagos?pagina=${page}`}
    />,
  )
}

describe("InvoicesTable", () => {
  it("separa neto, IEC e IVA en columnas, con la sigla explicada", () => {
    renderTable()
    const table = screen.getByRole("table")

    for (const header of ["Neto", "IEC", "IVA", "Total"]) expect(within(table).getByRole("columnheader", { name: header })).toBeInTheDocument()
    expect(within(table).getByText("IEC")).toHaveAttribute("title", expect.stringMatching(/impuesto específico/i))
    expect(within(table).getByText("IVA")).toHaveAttribute("title", expect.stringMatching(/19 %/))
    expect(within(table).getByText("$78.210")).toBeInTheDocument()
    expect(within(table).getByText("$14.880")).toBeInTheDocument()
    expect(within(table).getByText("$17.690")).toBeInTheDocument()
    expect(within(table).getByText("$110.780")).toBeInTheDocument()
  })

  it("dice el estado en palabras, la fecha legible y el tipo de tarjeta con el nombre del glosario", () => {
    renderTable()
    const table = screen.getByRole("table")

    expect(within(table).getByText("28-10-2026")).toBeInTheDocument()
    expect(within(table).getByText("Tarjeta Copec de equipos")).toBeInTheDocument()
    expect(within(table).queryByText("registered")).toBeNull()
    expect(within(table).queryByText("TCT")).toBeNull()
  })

  it("sólo marca el estado cuando la factura se sale de «Registrada» (TB2)", () => {
    renderTable()
    expect(within(screen.getByRole("table")).queryByText("Registrado")).toBeNull()

    cleanup()
    renderTable([{ ...row, status: "cancelled" }])
    expect(within(screen.getByRole("table")).getByText("Anulado")).toBeInTheDocument()
  })

  it("cada factura lleva a su ficha de carga desde la identidad del equipo (TB4)", () => {
    renderTable()

    const link = within(screen.getByRole("table")).getByRole("link", { name: /abrir la factura f-881204/i })
    expect(link).toHaveAttribute("href", "/combustibles/cargas/factura/load-1")
    // No hay botón «Ver» por fila.
    expect(within(screen.getByRole("table")).queryByRole("link", { name: /^ver$/i })).toBeNull()
  })

  it("sin equipo, el número de factura es el enlace a la ficha", () => {
    renderTable([{ ...row, vehicle: null }])

    const link = within(screen.getByRole("table")).getByRole("link", { name: "F-881204" })
    expect(link).toHaveAttribute("href", "/combustibles/cargas/factura/load-1")
  })

  it("en el teléfono toda la tarjeta es el enlace y sólo lleva identidad, estado y dos datos (TB6)", () => {
    const { container } = renderTable()
    const cards = container.querySelector<HTMLElement>("div.md\\:hidden")!

    const link = within(cards).getByRole("link", { name: /CM-11 · AA-BB-11/ })
    expect(link).toHaveAttribute("href", "/combustibles/cargas/factura/load-1")
    // Toda la tarjeta es el enlace: una sola entrada al detalle, sin botón «Ver factura» repetido.
    expect(within(cards).getAllByRole("link")).toHaveLength(1)
    // Total y número de factura se quedan; el desglose Neto / IEC / IVA vive en la ficha.
    expect(within(cards).getByText("Total")).toBeInTheDocument()
    expect(within(cards).getByText("$110.780")).toBeInTheDocument()
    expect(within(cards).getByText("N.º factura")).toBeInTheDocument()
    expect(within(cards).queryByText("IEC")).toBeNull()
    expect(within(cards).queryByText("IVA")).toBeNull()
    expect(within(cards).queryByText("Litros")).toBeNull()
  })

  it("cuenta facturas (no cargas) y nombra el equipo como en las demás tablas: código arriba, tipo y patente debajo, y el medidor rotulado aparte", () => {
    renderTable()

    expect(screen.getByText(/factura en esta lista/)).toBeInTheDocument()
    expect(screen.queryByText(/cargas? en esta lista/)).toBeNull()
    const table = screen.getByRole("table")
    expect(within(table).getByText("CM-11")).toHaveClass("font-mono")
    expect(within(table).getByText("Camión · AA-BB-11")).toBeInTheDocument()
    // El medidor ya no ocupa el lugar del tipo (se leía como otro dato del equipo): va en su línea, con su rótulo.
    expect(within(table).getByText("Medidor:")).toBeInTheDocument()
    expect(within(table).getByText("120.300 km")).toHaveClass("font-mono")
  })

  it("el proveedor y el número de factura no se parten ni desbordan: una línea, con el nombre completo en un title", () => {
    renderTable([{ ...row, supplierName: "Combustibles y Lubricantes del Sur S.A." }])
    const table = screen.getByRole("table")

    expect(within(table).getByTitle("Combustibles y Lubricantes del Sur S.A.")).toHaveClass("truncate")
    expect(within(table).getByRole("columnheader", { name: "N.º factura" })).toHaveClass("whitespace-nowrap")
    expect(within(table).getByText("F-881204")).toHaveClass("whitespace-nowrap")
  })

  it("pagina con enlaces que conservan el resto de la URL", () => {
    renderTable([row], 120)

    expect(screen.getByRole("link", { name: "Página siguiente" })).toHaveAttribute("href", "/combustibles/pagos?pagina=2")
    expect(screen.getByRole("navigation", { name: "Paginación" })).toHaveTextContent("1 - 50 de 120")
  })

  it("una carga sin equipo ni medidor no inventa datos", () => {
    renderTable([{ ...row, vehicle: null, odometerReading: null, receiptNumber: null, supplierName: null, worksiteName: null }])
    const table = screen.getByRole("table")

    expect(within(table).queryByText(/km|\bh\b/)).toBeNull()
    expect(within(table).getAllByText("—").length).toBeGreaterThanOrEqual(3)
  })
})
