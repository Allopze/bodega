// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type { WorkOrderPartsRequest } from "@/lib/services/mantencion/work-orders/types"
import { otDetail } from "./__tests__/ot-fixtures"
import { OtItemsSection, OtObservationsSection, OtPartsRequestsSection } from "./ot-sections"

// Sólo `OtListFilters` lee la URL: el resto de lo que se prueba aquí no usa el router.
const navigation = vi.hoisted(() => ({ replace: vi.fn(), search: "" }))

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: navigation.replace, push: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/mantencion/ot",
  useSearchParams: () => new URLSearchParams(navigation.search),
}))

beforeEach(() => navigation.replace.mockClear())

afterEach(cleanup)

const PEDIR_REPUESTOS = "/solicitudes/nueva?tipo=repuestos&ot=ot-1"

function partsLine(overrides: Partial<WorkOrderPartsRequest> = {}): WorkOrderPartsRequest {
  return {
    requestId: "req-1", requestCode: "REP-0007", requestStatus: "approved", itemId: "it-1", partsNoteItemId: null, partsNoteCode: null, description: "Filtro hidráulico", productId: null, sku: null, partNumber: null, isSparePart: false, quantity: 3, unitOfMeasure: "unidad",
    itemStatus: "purchased", itemStatusLabel: "Pendiente de recepción", orderId: "oc-1", orderCode: "OC-2026-0100", orderStatus: "sent",
    estimatedDelivery: "2099-01-15", quantityReceived: 1, requestedAt: "2026-11-02T10:00:00.000Z", ...overrides,
  }
}

describe("«Solicitudes de compra» de la OT", () => {
  const partsTable = () => within(screen.getByRole("region", { name: "Solicitudes de compra" }))

  it("lista solicitud, repuesto, estado en español, orden de compra y entrega estimada; marca «Vencida» si la fecha pasó y falta recibir", () => {
    const detail = otDetail({
      partsRequests: [
        partsLine(),
        partsLine({ requestId: "req-2", requestCode: "REP-0008", itemId: "it-2", description: "Sello de pistón", quantity: 2, itemStatus: "approved", itemStatusLabel: "Aprobado", orderId: null, orderCode: null, orderStatus: null, estimatedDelivery: null, quantityReceived: 0 }),
        partsLine({ requestId: "req-3", requestCode: "REP-0009", itemId: "it-3", description: "Correa", quantity: 1, itemStatus: "purchased", orderCode: "OC-2026-0101", estimatedDelivery: "2020-02-03", quantityReceived: 0 }),
        // La fecha ya pasó, pero la línea llegó completa: no hay nada que esperar.
        partsLine({ requestId: "req-4", requestCode: "REP-0010", itemId: "it-4", description: "Perno", quantity: 4, itemStatus: "received", itemStatusLabel: "Recibido", orderCode: "OC-2026-0102", estimatedDelivery: "2020-02-04", quantityReceived: 4 }),
      ],
    })
    render(<OtPartsRequestsSection detail={detail} canOpenRequests partsRequestHref={PEDIR_REPUESTOS} />)

    expect(screen.getByRole("heading", { name: "Solicitudes de compra" })).toBeTruthy()
    const rows = partsTable().getAllByRole("row")
    // Cabecera + cuatro líneas; cada una con su solicitud, repuesto y estado en español (nunca el valor crudo).
    expect(rows).toHaveLength(5)
    expect(rows[1]!.textContent).toContain("REP-0007")
    expect(rows[1]!.textContent).toContain("Filtro hidráulico")
    expect(rows[1]!.textContent).toContain("Pendiente de recepción")
    expect(rows[1]!.textContent).toContain("OC-2026-0100")
    expect(rows[1]!.textContent).toContain("15-01-2099")
    expect(rows[1]!.textContent).toContain("1/3")
    expect(screen.queryByText("purchased")).toBeNull()
    expect(rows[2]!.textContent).toContain("Aprobado")
    expect(rows[2]!.textContent).toContain("0/2")
    expect(rows[2]!.textContent).not.toContain("OC-")

    const overdue = partsTable().getAllByText("Vencida")
    expect(overdue).toHaveLength(1)
    expect(overdue[0]!.closest("[data-overdue]")?.textContent).toContain("03-02-2020")
    expect(partsTable().getByText("04-02-2020").closest("[data-overdue]")).toBeNull()
  })

  it("muestra «Declarados en los registros» con folio, cantidad y descripción", () => {
    const detail = otDetail({
      partsRequests: [partsLine()],
      partsUsed: [
        { recordId: "rec-1", recordFolio: "MC-BIO-0007", quantity: 2, description: "Manguera hidráulica" },
        { recordId: "rec-2", recordFolio: "MC-SAN-0002", quantity: 1, description: "Abrazadera" },
      ],
    })
    render(<OtPartsRequestsSection detail={detail} canOpenRequests partsRequestHref={PEDIR_REPUESTOS} />)
    expect(screen.getByRole("heading", { name: "Declarados en los registros" })).toBeTruthy()
    const declared = within(screen.getByRole("list", { name: "Repuestos declarados en los registros" }))
    const items = declared.getAllByRole("listitem")
    expect(items).toHaveLength(2)
    expect(items[0]!.textContent).toContain("2 × Manguera hidráulica")
    expect(items[0]!.textContent).toContain("MC-BIO-0007")
    // El folio enlaza al registro sólo cuando quien mira puede abrirlo (la fixture marca `rec-2` como cerrado).
    expect(declared.getByRole("link", { name: "MC-BIO-0007" }).getAttribute("href")).toBe("/mantencion/registros/rec-1")
    expect(declared.queryByRole("link", { name: "MC-SAN-0002" })).toBeNull()
  })

  it("con solicitudes pero sin consumos, no dibuja «Declarados en los registros» con relleno (UI-OT-18)", () => {
    render(<OtPartsRequestsSection detail={otDetail({ partsRequests: [partsLine()], partsUsed: [] })} canOpenRequests partsRequestHref={null} />)
    expect(screen.queryByText("Ningún registro enlazado declara repuestos.")).toBeNull()
    expect(screen.queryByText("Declarados en los registros")).toBeNull()
  })

  it("sin nada, una sola línea dice que no hay compras ni consumos, sin tarjeta vacía con botón suelto (UI-OT-18)", () => {
    render(<OtPartsRequestsSection detail={otDetail()} canOpenRequests partsRequestHref={PEDIR_REPUESTOS} />)
    expect(screen.getByText("Sin compras ni consumos.")).toBeTruthy()
    expect(screen.queryByText("Sin solicitudes de compra")).toBeNull()
    const cta = screen.getAllByRole("link", { name: "Solicitud de compra" })
    expect(cta).toHaveLength(1)
    expect(cta[0]!.getAttribute("href")).toBe(PEDIR_REPUESTOS)
    expect(screen.queryByRole("region", { name: "Solicitudes de compra" })).toBeNull()
  })

  it("«Nota de repuestos» (la nota de pedido) va primero y «Solicitud de compra» queda como secundaria (UI-NP-11)", () => {
    render(<OtPartsRequestsSection detail={otDetail()} canOpenRequests partsRequestHref={PEDIR_REPUESTOS} partsNoteHref="/mantencion/notas-pedido/nueva?ot=ot-1" />)
    const note = screen.getByRole("link", { name: "Nota de repuestos" })
    expect(note.getAttribute("href")).toBe("/mantencion/notas-pedido/nueva?ot=ot-1")
    const request = screen.getByRole("link", { name: "Solicitud de compra" })
    // El orden del DOM es el de lectura: la nota antes que la compra directa.
    expect(note.compareDocumentPosition(request) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(screen.getByText(/Pide repuestos con una nota: jefatura los reserva de la bodega o los compra\./)).toBeTruthy()
  })

  it("sin permiso para crear notas, «Nota de repuestos» no aparece", () => {
    render(<OtPartsRequestsSection detail={otDetail()} canOpenRequests partsRequestHref={null} partsNoteHref={null} />)
    expect(screen.queryByRole("link", { name: "Nota de repuestos" })).toBeNull()
  })

  it("en una OT sin mecánico no hay enlace «Nota de repuestos» y una línea dice cuándo se piden (SIM-OT-11)", () => {
    render(<OtPartsRequestsSection detail={otDetail()} canOpenRequests partsRequestHref={null} partsNoteHref={null} partsNoteNotYet />)
    expect(screen.queryByRole("link", { name: "Nota de repuestos" })).toBeNull()
    expect(screen.getByText("Se piden repuestos cuando la orden tiene mecánico asignado.")).toBeTruthy()
  })

  it("con el enlace puesto, la línea no se repite", () => {
    render(<OtPartsRequestsSection detail={otDetail()} canOpenRequests partsRequestHref={null} partsNoteHref="/mantencion/notas-pedido/nueva?ot=ot-1" partsNoteNotYet />)
    expect(screen.queryByText("Se piden repuestos cuando la orden tiene mecánico asignado.")).toBeNull()
  })

  it("no tiene observaciones: la sección no se dibuja (UI-OT-18)", () => {
    const { container } = render(<OtObservationsSection detail={otDetail({ observations: null })} />)
    expect(container.firstChild).toBeNull()
  })

  it("una lista de ítems sin líneas no se dibuja (UI-OT-18)", () => {
    const { container } = render(<OtItemsSection detail={otDetail({ items: [] })} kind="anexo" />)
    expect(container.firstChild).toBeNull()
  })

  it("con solicitudes, «Solicitud de compra» queda en la cabecera de la sección, una sola vez", () => {
    render(<OtPartsRequestsSection detail={otDetail({ partsRequests: [partsLine()] })} canOpenRequests partsRequestHref={PEDIR_REPUESTOS} />)
    const cta = screen.getAllByRole("link", { name: "Solicitud de compra" })
    expect(cta).toHaveLength(1)
    expect(cta[0]!.getAttribute("href")).toBe(PEDIR_REPUESTOS)
  })

  it("sin permiso para pedir (o con la OT cerrada) no ofrece pedir y lo dice en una línea", () => {
    render(<OtPartsRequestsSection detail={otDetail()} canOpenRequests={false} partsRequestHref={null} />)
    expect(screen.getByText("Sin compras ni consumos.")).toBeTruthy()
    expect(screen.queryByRole("link", { name: "Solicitud de compra" })).toBeNull()
  })

  it("el SKU y el N° de parte no se parten a mitad de token (tarjetas móviles y tabla): sólo se corta entre campos (UX-9)", () => {
    // Chromium corta «QA-901» después del guion; a 390 px quedaba «QA-» en un renglón y «901» en el siguiente.
    const detail = otDetail({ partsRequests: [partsLine({ productId: "prod-1", sku: "RPT-004", partNumber: "QA-901", isSparePart: true })] })
    render(<OtPartsRequestsSection detail={detail} canOpenRequests canOpenSpareParts partsRequestHref={null} />)
    const cardList = within(screen.getByRole("list", { name: "Solicitudes de compra" }))
    for (const scope of [cardList, partsTable()]) {
      for (const token of ["RPT-004", "QA-901"]) {
        expect(scope.getByText(token).className).toContain("whitespace-nowrap")
      }
    }
    // El texto sigue siendo uno solo para quien lo lee o lo copia.
    expect(cardList.getByText("RPT-004").parentElement?.textContent).toBe("RPT-004 · N° de parte QA-901")
  })

  it("una línea con repuesto de catálogo muestra SKU y N° de parte; el nombre enlaza a la ficha sólo con repuestos:catalog", () => {
    const detail = otDetail({
      partsRequests: [
        partsLine({ productId: "prod-1", sku: "RPT-001", partNumber: "1R-0750", isSparePart: true }),
        partsLine({ itemId: "it-2", requestCode: "REP-0008", description: "Sello de pistón" }),
      ],
    })
    const { rerender } = render(<OtPartsRequestsSection detail={detail} canOpenRequests canOpenSpareParts partsRequestHref={null} />)
    const rows = partsTable().getAllByRole("row")
    expect(rows[1]!.textContent).toContain("RPT-001 · N° de parte 1R-0750")
    expect(partsTable().getByRole("link", { name: "Filtro hidráulico" }).getAttribute("href")).toBe("/mantencion/repuestos/prod-1")
    // El texto libre no trae identidad ni enlace.
    expect(rows[2]!.textContent).not.toContain("N° de parte")
    expect(partsTable().queryByRole("link", { name: "Sello de pistón" })).toBeNull()

    rerender(<OtPartsRequestsSection detail={detail} canOpenRequests canOpenSpareParts={false} partsRequestHref={null} />)
    expect(partsTable().queryByRole("link", { name: "Filtro hidráulico" })).toBeNull()
    expect(partsTable().getAllByRole("row")[1]!.textContent).toContain("RPT-001 · N° de parte 1R-0750")
  })

  it("SIM-OT-6: «Pedido por» dice la nota de la que nació la compra, o «Directa»; en móvil también", () => {
    const detail = otDetail({
      partsRequests: [
        partsLine({ itemId: "it-2", requestCode: "REP-0008", partsNoteItemId: "nl-1", partsNoteCode: "NP-2026-0042" }),
        partsLine(),
      ],
    })
    render(<OtPartsRequestsSection detail={detail} canOpenRequests partsRequestHref={null} />)
    const rows = partsTable().getAllByRole("row")
    expect(partsTable().getByRole("columnheader", { name: "Pedido por" })).toBeTruthy()
    expect(rows[1]!.textContent).toContain("Nota NP-2026-0042")
    expect(rows[2]!.textContent).toContain("Directa")
    const cards = within(screen.getByRole("list", { name: "Solicitudes de compra" }))
    expect(cards.getAllByText("Pedido por")).toHaveLength(2)
    expect(cards.getByText("Nota NP-2026-0042")).toBeTruthy()
  })

  it("sin permiso de solicitudes el código es texto, no enlace; con permiso lleva a la solicitud", () => {
    const detail = otDetail({ partsRequests: [partsLine()] })
    const { rerender } = render(<OtPartsRequestsSection detail={detail} canOpenRequests={false} partsRequestHref={null} />)
    expect(partsTable().getByText("REP-0007")).toBeTruthy()
    expect(screen.queryByRole("link", { name: "REP-0007" })).toBeNull()
    rerender(<OtPartsRequestsSection detail={detail} canOpenRequests partsRequestHref={null} />)
    expect(partsTable().getByRole("link", { name: "REP-0007" }).getAttribute("href")).toBe("/solicitudes/req-1")
  })

  it("en móvil cada línea es una tarjeta con repuesto, solicitud, estado, cantidad y recibido", () => {
    render(<OtPartsRequestsSection detail={otDetail({ partsRequests: [partsLine()] })} canOpenRequests partsRequestHref={null} />)
    const cards = screen.getByRole("list", { name: "Solicitudes de compra" })
    expect(cards.className).toContain("md:hidden")
    const card = within(cards)
    expect(card.getByRole("link", { name: "REP-0007" }).getAttribute("href")).toBe("/solicitudes/req-1")
    expect(card.getByText("Cantidad")).toBeTruthy()
    expect(card.getByText("Recibido")).toBeTruthy()
    // La tabla de escritorio queda oculta bajo md.
    expect(screen.getByRole("region", { name: "Solicitudes de compra" }).parentElement!.className).toContain("hidden md:block")
  })
})
