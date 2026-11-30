// @vitest-environment jsdom
import { cleanup, screen, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { noteDetail, noteLine } from "./notas-pedido-fixtures"
import { BUY, lineItems, view } from "./parts-note-detail-support"

const { refresh, actions, toastSuccess } = vi.hoisted(() => ({
  refresh: vi.fn(),
  actions: {
    resolveNoteItemFromStockAction: vi.fn(),
    rejectNoteItemAction: vi.fn(),
    voidPartsNoteAction: vi.fn(),
    acceptPartsNoteAction: vi.fn(),
    holdPartsNoteAction: vi.fn(),
    rejectPartsNoteAction: vi.fn(),
    reopenPartsNoteAction: vi.fn(),
  },
  toastSuccess: vi.fn(),
}))

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh }) }))
vi.mock("@/app/(app)/mantencion/notas-pedido/actions", () => actions)
vi.mock("@/lib/toast", () => ({ toast: { success: (...args: unknown[]) => toastSuccess(...args), error: vi.fn(), warning: vi.fn() } }))

beforeEach(() => vi.clearAllMocks())
afterEach(cleanup)

describe("PartsNoteDetailView: cabecera", () => {
  it("dice la OT, el equipo, la faena, quién la pidió y cuándo, el comentario y si el equipo está detenido", () => {
    view({ note: noteDetail({ equipmentStopped: true }) })
    const header = within(document.body)
    expect(header.getByRole("link", { name: "OT-BIO-0001" }).getAttribute("href")).toBe("/mantencion/ot/ot-1")
    expect(header.getByText("KA-135")).toBeTruthy()
    expect(header.getByText("Biodiversa")).toBeTruthy()
    expect(header.getAllByText(/Javier Roa/).length).toBeGreaterThan(0)
    expect(header.getByText("Se rompió en la ruta; el equipo no puede salir.")).toBeTruthy()
    expect(header.getByText("Equipo detenido")).toBeTruthy()
  })

  it("las dos tarjetas se llaman «Datos de la nota» y «Líneas de la nota», sin descripciones que repitan los botones", () => {
    view()
    expect(screen.getByRole("heading", { name: "Datos de la nota" })).toBeTruthy()
    expect(screen.getByRole("heading", { name: "Líneas de la nota" })).toBeTruthy()
    expect(screen.queryByRole("heading", { name: "Pedido" })).toBeNull()
    expect(screen.queryByText(/Resuelve cada línea/)).toBeNull()
    cleanup()
    view({ note: noteDetail({ canManage: false, canBuy: false }) })
    expect(screen.queryByText(/Dónde está cada repuesto pedido/)).toBeNull()
  })

  it("sin permiso para abrir la OT el folio es texto, y una nota anulada dice su motivo y no ofrece acciones", () => {
    view({ canOpenWorkOrder: false, note: noteDetail({ status: "anulada", voidReason: "Se pidió para el equipo equivocado", lines: [noteLine({ resolution: "rechazada", resolutionReason: "Anulada", stage: "rechazado" })] }) })
    expect(screen.queryByRole("link", { name: "OT-BIO-0001" })).toBeNull()
    expect(screen.getByText("Esta nota está anulada")).toBeTruthy()
    expect(screen.getByText(/Se pidió para el equipo equivocado/)).toBeTruthy()
    expect(screen.queryByRole("button", { name: "Reservar de bodega" })).toBeNull()
    expect(screen.queryByRole("link", { name: "Armar solicitud…" })).toBeNull()
  })
})

describe("PartsNoteDetailView: estado, historial y notas sin OT", () => {
  const events = [
    { id: "e1", kind: "creada" as const, fromStatus: null, toStatus: "enviada" as const, reason: null, actorName: "Javier Roa", itemDescription: null, createdAt: "2026-11-20T15:00:00.000Z" },
    { id: "e2", kind: "transicion" as const, fromStatus: "enviada" as const, toStatus: "aceptada" as const, reason: null, actorName: "Ana Pérez", itemDescription: null, createdAt: "2026-11-21T09:30:00.000Z" },
    { id: "e3", kind: "transicion" as const, fromStatus: "aceptada" as const, toStatus: "en_espera" as const, reason: "Falta confirmar el equipo", actorName: "Ana Pérez", itemDescription: null, createdAt: "2026-11-21T10:00:00.000Z" },
    { id: "e4", kind: "transicion" as const, fromStatus: "en_espera" as const, toStatus: "aceptada" as const, reason: null, actorName: null, itemDescription: "Filtro de aceite", createdAt: "2026-11-22T08:15:00.000Z" },
  ]

  it("«Historial» lista cada evento con fecha y hora, de qué estado a cuál, el motivo y quién (o «Automático»)", () => {
    view({ note: noteDetail({ status: "aceptada", events }) })
    expect(screen.getByRole("heading", { name: "Historial" })).toBeTruthy()
    const items = within(screen.getByRole("list", { name: "Historial de la nota" })).getAllByRole("listitem")
    expect(items).toHaveLength(4)
    expect(items[0]!.textContent).toContain("20-11-2026")
    expect(items[0]!.textContent).toContain("Nota creada")
    expect(items[0]!.textContent).toContain("Enviada")
    expect(items[0]!.textContent).toContain("Javier Roa")
    expect(items[1]!.textContent).toMatch(/Enviada.*Aceptada/)
    expect(items[1]!.textContent).toContain("Ana Pérez")
    expect(items[2]!.textContent).toMatch(/Aceptada.*En espera/)
    expect(items[2]!.textContent).toContain("Motivo: Falta confirmar el equipo")
    // Sin quien actuó, lo hizo el sistema; y dice qué línea lo causó.
    expect(items[3]!.textContent).toContain("Automático")
    expect(items[3]!.textContent).toContain("Línea: Filtro de aceite")
    // La hora viaja en un <time> con la fecha completa.
    expect(items[0]!.querySelector("time")?.getAttribute("datetime")).toBe("2026-11-20T15:00:00.000Z")
  })

  it("una nota en espera muestra el motivo de la espera, y quien la administra lee que se acepta para seguir", () => {
    view({ note: noteDetail({ status: "en_espera", holdReason: "Falta confirmar el equipo" }) })
    expect(screen.getByText("Esta nota está en espera")).toBeTruthy()
    expect(screen.getByText(/Motivo: Falta confirmar el equipo/)).toBeTruthy()
    expect(screen.getByText(/Acéptala para seguir resolviendo/)).toBeTruthy()
    // En espera las líneas no se resuelven: el servidor lo rechaza y la pantalla no ofrece los botones.
    expect(screen.queryByRole("button", { name: "Reservar de bodega" })).toBeNull()
    expect(screen.queryByRole("button", { name: "Rechazar esta línea" })).toBeNull()
    expect(screen.queryByRole("link", { name: "Armar solicitud…" })).toBeNull()
    cleanup()
    view({ note: noteDetail({ status: "en_espera", holdReason: "Falta confirmar el equipo", canManage: false, canBuy: false }) })
    expect(screen.getByText(/Motivo: Falta confirmar el equipo/)).toBeTruthy()
    expect(screen.queryByText(/Acéptala para seguir/)).toBeNull()
  })

  it("dice el estado con su insignia y desde cuándo, y la referencia externa de una nota importada", () => {
    view({ note: noteDetail({ status: "en_compra", externalRef: "CHOME-123", statusSince: "2026-11-20T15:00:00.000Z" }) })
    const estado = screen.getByText("Estado", { selector: "dt" }).parentElement!
    expect(within(estado).getByText("En compra")).toBeTruthy()
    expect(screen.getByText("CHOME-123")).toBeTruthy()
  })

  it("sin OT: «Sin OT», «Sin equipo», cargo y proveedor sugerido por línea, y sin «Reservar de bodega»", () => {
    view({
      note: noteDetail({
        workOrderId: null, workOrderFolio: null, equipmentCode: "", equipmentPlate: "", urgent: true,
        lines: [
          noteLine({ charge: { vehicleId: "v1", costCenterId: null, label: "KA-135 · RBYD-98" }, suggestedSupplierId: "s1", suggestedSupplierName: "Repuestos Tr", supplierHint: "Repuestos Tr" }),
          noteLine({ id: "i2", description: "Grasa", productId: null, freeInWorksite: null, charge: { vehicleId: null, costCenterId: null, label: "CR43-51-52" }, supplierHint: "Don Pepe" }),
        ],
      }),
    })
    expect(screen.getByText("Sin OT")).toBeTruthy()
    expect(screen.queryByText("Sin equipo")).toBeNull()
    expect(screen.queryByRole("link", { name: /OT-BIO/ })).toBeNull()
    expect(screen.getByText("Urgente")).toBeTruthy()
    const [first, second] = lineItems().map((item) => within(item))
    expect(first!.getByText("KA-135 · RBYD-98")).toBeTruthy()
    expect(first!.getByText("Repuestos Tr")).toBeTruthy()
    expect(second!.getByText("CR43-51-52")).toBeTruthy()
    expect(second!.getByText("Don Pepe")).toBeTruthy()
    // Sin OT no hay reserva: sólo comprar o rechazar.
    expect(screen.queryByRole("button", { name: "Reservar de bodega" })).toBeNull()
    expect(first!.getByRole("link", { name: "Armar solicitud…" })).toBeTruthy()
    expect(first!.getByRole("button", { name: "Rechazar esta línea" })).toBeTruthy()
  })

  it("sin OT lo que llegó queda «En la faena» y la cadena de avance termina en «Llegó» (no hay consumo de una reserva)", () => {
    view({
      note: noteDetail({
        workOrderId: null, workOrderFolio: null,
        lines: [noteLine({ resolution: "en_compra", stage: "en_bodega", arrived: 2, quantity: 2, purchases: [] })],
      }),
    })
    const line = within(lineItems()[0]!)
    expect(line.getByText("En la faena")).toBeTruthy()
    expect(line.queryByText("Reservado")).toBeNull()
    expect(expect(line.getByRole("list", { name: "Avance de la línea" }).textContent).toContain("Llegó 2/2")).toBeTruthy()
    expect(line.queryByText(/^Usado/)).toBeNull()
  })

  it("quien sólo compra (mant:np:purchase) ve «Comprar» pero no «Reservar de bodega» ni «Rechazar»", () => {
    view({ note: noteDetail({ canManage: false, canBuy: true }) })
    const line = within(lineItems()[0]!)
    expect(line.getByRole("link", { name: "Armar solicitud…" }).getAttribute("href")).toBe(BUY)
    expect(line.queryByRole("button", { name: "Reservar de bodega" })).toBeNull()
    expect(line.queryByRole("button", { name: "Rechazar" })).toBeNull()
  })

  it("modo lectura (view_own): ningún botón de línea ni «Comprar», aunque la página tuviera un enlace", () => {
    view({ note: noteDetail({ canManage: false, canBuy: false }) })
    expect(screen.queryAllByRole("button")).toHaveLength(0)
    expect(screen.queryByRole("link", { name: "Armar solicitud…" })).toBeNull()
  })
})

describe("PartsNoteDetailView: línea de personas bajo el título", () => {
  it("dice quién pide y la última acción del historial, de quien la hizo y cuándo (el último evento es el que manda)", () => {
    view({ note: noteDetail({ events: [
      { id: "e1", kind: "creada", fromStatus: null, toStatus: "enviada", reason: null, actorName: "Javier Roa", itemDescription: null, createdAt: "2026-11-20T15:00:00.000Z" },
      { id: "e2", kind: "transicion", fromStatus: "enviada", toStatus: "aceptada", reason: null, actorName: "Ana Pérez", itemDescription: null, createdAt: "2026-11-21T09:30:00.000Z" },
    ] }) })
    expect(screen.getByText(/^Pide:/).textContent).toBe("Pide: Javier Roa · Última acción: Pasó a «Aceptada» por Ana Pérez · 21-11-2026 06:30")
  })
})
