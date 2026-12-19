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

  it("SIM-NP-2: «Urgencia» sólo aparece si la nota es urgente o tiene el equipo detenido; una nota normal no trae la fila", () => {
    view({ note: noteDetail({ urgent: false, equipmentStopped: false }) })
    expect(screen.queryByText("Urgencia")).toBeNull()
    expect(screen.queryByText("Normal")).toBeNull()
    cleanup()
    view({ note: noteDetail({ urgent: true, equipmentStopped: false }) })
    expect(screen.getByText("Urgencia")).toBeTruthy()
    cleanup()
    view({ note: noteDetail({ urgent: false, equipmentStopped: true }) })
    expect(screen.getByText("Urgencia")).toBeTruthy()
  })

  it("M13: una nota en compra dice cuándo llega con la fecha de la OC, o «Sin fecha de llegada todavía»; el resto de los estados no dice nada", () => {
    view({ note: noteDetail({ status: "en_compra", estimatedDelivery: "2099-12-18" }) })
    expect(screen.getByText("Llega el 18-12-2099")).toBeTruthy()
    expect(screen.queryByText("Sin fecha de llegada todavía")).toBeNull()
    cleanup()
    view({ note: noteDetail({ status: "recibida_parcial", estimatedDelivery: null }) })
    expect(screen.getByText("Sin fecha de llegada todavía")).toBeTruthy()
    cleanup()
    // Una fecha que ya pasó no promete: dice «Se esperaba…».
    view({ note: noteDetail({ status: "en_compra", estimatedDelivery: "2020-01-05" }) })
    expect(screen.getByText("Se esperaba el 05-01-2020")).toBeTruthy()
    // Aún no se compra, o ya terminó: nada que decir.
    for (const status of ["enviada", "aceptada", "en_espera", "cerrada", "anulada"] as const) {
      cleanup()
      view({ note: noteDetail({ status, estimatedDelivery: status === "cerrada" ? "2099-12-18" : null }) })
      expect(screen.queryByText(/Llega el|Sin fecha de llegada|Se esperaba/), status).toBeNull()
    }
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

describe("PartsNoteDetailView: lo que impide anular va bajo el encabezado (UI-NP-1, M1)", () => {
  const otBlocker = { reason: "r", text: "«Pasador de balde» ya está apartado de la bodega: libéralo en la OT", linkLabel: "OT-BIO-0001", href: "/mantencion/ot/ot-1", target: "ot" as const }
  const requestBlocker = { reason: "r", text: "Anula primero la solicitud", linkLabel: "SOL-0007", href: "/solicitudes/req-7", target: "solicitud" as const }

  it("dice qué falta con un título propio y enlaza la OT con permiso de la OT; sin él, el folio queda como texto", () => {
    view({ note: { ...noteDetail({ status: "en_gestion", actions: ["rechazar", "anular"] }), voidBlocker: otBlocker } })
    const notice = within(screen.getByText("No se puede anular todavía").closest("[role=status]") as HTMLElement)
    expect(notice.getByText(/ya está apartado de la bodega: libéralo en la OT/)).toBeTruthy()
    expect(notice.getByRole("link", { name: "OT-BIO-0001" }).getAttribute("href")).toBe("/mantencion/ot/ot-1")
    cleanup()
    view({ canOpenWorkOrder: false, canOpenRequests: true, note: { ...noteDetail(), voidBlocker: otBlocker } })
    expect(screen.queryByRole("link", { name: "OT-BIO-0001" })).toBeNull()
    const text = within(screen.getByText("No se puede anular todavía").closest("[role=status]") as HTMLElement)
    expect(text.getByText("OT-BIO-0001")).toBeTruthy()
  })

  it("una solicitud sólo se enlaza con permiso de solicitudes, no con el de la OT", () => {
    view({ canOpenWorkOrder: true, canOpenRequests: false, note: { ...noteDetail(), voidBlocker: requestBlocker } })
    expect(screen.queryByRole("link", { name: "SOL-0007" })).toBeNull()
    expect(screen.getByText("SOL-0007")).toBeTruthy()
    cleanup()
    view({ canOpenWorkOrder: false, canOpenRequests: true, note: { ...noteDetail(), voidBlocker: requestBlocker } })
    expect(screen.getByRole("link", { name: "SOL-0007" }).getAttribute("href")).toBe("/solicitudes/req-7")
  })

  it("sin impedimento no hay aviso", () => {
    view({ note: { ...noteDetail(), voidBlocker: null } })
    expect(screen.queryByText("No se puede anular todavía")).toBeNull()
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
    expect(screen.getByRole("list", { name: "Historial de la nota" })).toBeTruthy()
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

  // F111: el motivo de la cancelación ya trae su «Motivo:» dentro; el historial no le antepone otro.
  it("F111: el evento de una solicitud cancelada muestra un solo «Motivo», y uno sin rótulo lo recibe", () => {
    const returned = "Vuelve a pendiente: se canceló la solicitud REP-2026-0001 que la compraba. Motivo: El repuesto no se consigue"
    view({
      note: noteDetail({
        status: "aceptada",
        events: [
          { id: "e5", kind: "transicion" as const, fromStatus: "en_gestion" as const, toStatus: "aceptada" as const, reason: returned, actorName: "Ana Pérez", itemDescription: null, createdAt: "2026-11-23T09:00:00.000Z" },
          ...events.slice(2, 3),
        ],
      }),
    })
    const [cancelled, plain] = within(screen.getByRole("list", { name: "Historial de la nota" })).getAllByRole("listitem")
    expect(cancelled!.textContent).toContain(returned)
    expect(cancelled!.textContent!.match(/Motivo:/g)).toHaveLength(1)
    expect(plain!.textContent!.match(/Motivo:/g)).toHaveLength(1)
    expect(plain!.textContent).toContain("Motivo: Falta confirmar el equipo")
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
    // La insignia dice lo que la cadena no: quedó libre en la faena, no reservada (SIM-NP-2 la había quitado).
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
  it("dice sólo quién pide: la última acción no se repite aquí, ya está en «Estado» y en el «Historial» (SIM-NP-2)", () => {
    view({ note: noteDetail({ events: [
      { id: "e1", kind: "creada", fromStatus: null, toStatus: "enviada", reason: null, actorName: "Javier Roa", itemDescription: null, createdAt: "2026-11-20T15:00:00.000Z" },
      { id: "e2", kind: "transicion", fromStatus: "enviada", toStatus: "aceptada", reason: null, actorName: "Ana Pérez", itemDescription: null, createdAt: "2026-11-21T09:30:00.000Z" },
    ] }) })
    expect(screen.getByText(/^Pide:/).textContent).toBe("Pide: Javier Roa")
    expect(screen.queryByText(/Última acción/)).toBeNull()
    // El historial conserva el cambio.
    expect(screen.getByRole("list", { name: "Historial de la nota" })).toBeTruthy()
  })
})
