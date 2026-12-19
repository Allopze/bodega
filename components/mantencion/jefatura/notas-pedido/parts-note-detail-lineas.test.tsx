// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react"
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

describe("PartsNoteDetailView: líneas", () => {
  it("sin OT, lo que llegó entero dice «En la faena» (quedó libre, no reservado); lo que llegó a medias, sólo la cadena", () => {
    view({
      note: noteDetail({
        workOrderId: null, workOrderFolio: null,
        lines: [
          noteLine({ resolution: "en_compra", stage: "en_bodega", arrived: 2, used: 0 }),
          noteLine({ id: "i2", description: "Correa", resolution: "en_compra", stage: "en_bodega", quantity: 2, arrived: 1, used: 0 }),
        ],
      }),
    })
    const [whole, partial] = lineItems()
    expect(within(whole!).getByText("En la faena")).toBeTruthy()
    expect(within(partial!).queryByText("En la faena")).toBeNull()
    expect(within(partial!).getByRole("list", { name: "Avance de la línea" }).textContent).toContain("Llegó 1/2")
  })

  it("una fila por línea con su etapa en texto, «Llegó n · Usado m» y sus compras con enlaces a la solicitud y a la OC", () => {
    view({
      note: noteDetail({
        lines: [
          noteLine({
            resolution: "en_compra", stage: "en_bodega", arrived: 2, used: 1,
            purchases: [{ requestItemId: "ri-1", requestId: "req-1", requestCode: "REP-0007", status: "purchased", requestStatus: "in_purchasing", orderId: "ord-1", orderCode: "OC-2026-0100" }],
          }),
          noteLine({ id: "i2", description: "Correa", resolution: "rechazada", resolutionReason: "Ya hay en la faena", stage: "rechazado", resolvedByName: "Ana Pérez", resolvedAt: "2026-11-21T10:00:00.000Z", productId: null, freeInWorksite: null }),
        ],
      }),
    })
    const items = lineItems()
    expect(items).toHaveLength(2)
    const first = within(items[0]!)
    expect(first.getByText("Filtro de aceite")).toBeTruthy()
    // SIM-NP-2: la etapa se lee una vez por línea, en la cadena de avance; la insignia de etapa sólo queda en la rechazada.
    expect(first.queryByText("Reservado")).toBeNull()
    expect(first.getAllByRole("list", { name: "Avance de la línea" })).toHaveLength(1)
    // La cadena de avance de la línea: lo que llegó y lo usado, sobre lo pedido.
    expect(expect(first.getByRole("list", { name: "Avance de la línea" }).textContent).toContain("Llegó 2/2")).toBeTruthy()
    expect(expect(first.getByRole("list", { name: "Avance de la línea" }).textContent).toContain("Usado 1/2")).toBeTruthy()
    expect(first.getByRole("link", { name: "REP-0007" }).getAttribute("href")).toBe("/solicitudes/req-1")
    expect(first.getByRole("link", { name: "OC-2026-0100" }).getAttribute("href")).toBe("/compras/ord-1")
    // El estado de la compra sale en español, nunca el valor crudo.
    expect(first.getByText("Pendiente de recepción")).toBeTruthy()
    expect(first.queryByText("purchased")).toBeNull()
    const second = within(items[1]!)
    expect(second.getByText("Rechazado")).toBeTruthy()
    expect(second.queryByRole("list", { name: "Avance de la línea" })).toBeNull()
    expect(second.getByText(/Ya hay en la faena/)).toBeTruthy()
    expect(second.getByText(/Ana Pérez · 21-11-2026/)).toBeTruthy()
  })

  it("A7: la línea que vuelve a «pendiente» porque se canceló su solicitud muestra el motivo; una pendiente común no muestra nada", () => {
    const returned = "Vuelve a pendiente: se canceló la solicitud REP-2026-0001 que la compraba. Motivo: El repuesto no se consigue en el mercado"
    view({
      note: noteDetail({
        lines: [
          noteLine({ id: "i1", description: "Filtro de aceite", resolution: "pendiente", resolutionReason: returned }),
          noteLine({ id: "i2", description: "Correa", resolution: "pendiente", resolutionReason: null }),
        ],
      }),
    })
    const [first, second] = lineItems().map((item) => within(item))
    expect(first!.getByText(returned)).toBeTruthy()
    expect(second!.queryByText(/Vuelve a pendiente/)).toBeNull()
  })

  // F111: al cancelar una solicitud sus ítems quedan «rechazados» en la base; la ficha dice «Cancelada», que es lo que pasó.
  it("F111: la compra cuya solicitud se canceló se rotula «Cancelada», no «Rechazado»; un ítem rechazado en una solicitud viva sigue «Rechazado»", () => {
    view({
      note: noteDetail({
        lines: [
          noteLine({
            id: "i1", description: "Filtro de aceite", resolution: "pendiente",
            purchases: [{ requestItemId: "ri-1", requestId: "req-1", requestCode: "REP-0007", status: "rejected", requestStatus: "cancelled", orderId: null, orderCode: null }],
          }),
          noteLine({
            id: "i2", description: "Correa", resolution: "pendiente", productId: null, freeInWorksite: null,
            purchases: [{ requestItemId: "ri-2", requestId: "req-2", requestCode: "REP-0008", status: "rejected", requestStatus: "in_purchasing", orderId: null, orderCode: null }],
          }),
        ],
      }),
    })
    const [cancelled, rejected] = lineItems().map((item) => within(item))
    expect(cancelled!.getByText("Cancelada")).toBeTruthy()
    expect(cancelled!.queryByText("Rechazado")).toBeNull()
    expect(rejected!.getByText("Rechazado")).toBeTruthy()
    expect(rejected!.queryByText("Cancelada")).toBeNull()
  })

  it("NAV-7: cada línea del catálogo enlaza a Bodega, filtrada por su producto y por la faena de la OT", () => {
    view({
      canOpenBodega: true,
      note: noteDetail({
        worksiteId: "ws-cab",
        lines: [
          noteLine({ id: "i1", description: "Filtro de aceite", productId: "prod-1" }),
          noteLine({ id: "i2", description: "Correa", productId: "prod-2", resolution: "rechazada", stage: "rechazado", resolutionReason: "Ya hay en la faena" }),
          // Texto libre del mecánico: no hay producto que mirar.
          noteLine({ id: "i3", description: "Sello a medida", productId: null, freeInWorksite: null }),
        ],
      }),
    })
    const [first, second, free] = lineItems().map((item) => within(item))
    expect(first!.getByRole("link", { name: "Ver en bodega: Filtro de aceite" }).getAttribute("href")).toBe("/bodega?vista=kardex&producto=prod-1&faena=ws-cab")
    expect(first!.getByText("Ver en bodega")).toBeTruthy()
    // También las líneas ya resueltas: mirar el stock no depende de que la línea siga pendiente.
    expect(second!.getByRole("link", { name: "Ver en bodega: Correa" }).getAttribute("href")).toBe("/bodega?vista=kardex&producto=prod-2&faena=ws-cab")
    expect(free!.queryByRole("link", { name: /Ver en bodega/ })).toBeNull()
  })

  it("NAV-7: sin el permiso de Bodega no se ofrece el enlace, aunque la línea tenga producto", () => {
    view({ canOpenBodega: false })
    expect(screen.queryByRole("link", { name: /Ver en bodega/ })).toBeNull()
    expect(screen.queryByText("Ver en bodega")).toBeNull()
  })

  it("una línea reservada del stock dice «Reservado» y quién la reservó, no «En bodega» ni «Sacada de la bodega»", () => {
    view({
      note: noteDetail({
        lines: [noteLine({ resolution: "desde_stock", stage: "en_bodega", arrived: 2, resolvedByName: "Ana Pérez", resolvedAt: "2026-11-21T10:00:00.000Z" })],
      }),
    })
    const line = within(lineItems()[0]!)
    expect(line.getByText(/^Reservado por Ana Pérez · 21-11-2026/)).toBeTruthy()
    expect(line.queryByText(/En bodega|Sacada de la bodega/)).toBeNull()
  })

  it("sin permiso de solicitudes ni de compras, los códigos son texto", () => {
    view({
      canOpenRequests: false, canOpenOrders: false,
      note: noteDetail({ lines: [noteLine({ resolution: "en_compra", stage: "en_compra", purchases: [{ requestItemId: "ri-1", requestId: "req-1", requestCode: "REP-0007", status: "approved", requestStatus: "in_purchasing", orderId: "ord-1", orderCode: "OC-2026-0100" }] })] }),
    })
    expect(screen.getByText("REP-0007")).toBeTruthy()
    expect(screen.getByText("OC-2026-0100")).toBeTruthy()
    expect(screen.queryByRole("link", { name: "REP-0007" })).toBeNull()
    expect(screen.queryByRole("link", { name: "OC-2026-0100" })).toBeNull()
  })

  it("las tres acciones sólo con canManage y sólo en una línea pendiente", () => {
    view({
      note: noteDetail({ lines: [noteLine(), noteLine({ id: "i2", description: "Correa", resolution: "en_compra", stage: "en_compra", productId: null, freeInWorksite: null })] }),
    })
    const [pending, resolved] = lineItems().map((item) => within(item))
    expect(pending!.getByRole("button", { name: "Reservar de bodega" })).toBeTruthy()
    expect(pending!.getByRole("link", { name: "Armar solicitud…" }).getAttribute("href")).toBe(BUY)
    expect(pending!.getByRole("button", { name: "Rechazar esta línea" })).toBeTruthy()
    expect(resolved!.queryByRole("button")).toBeNull()
    expect(resolved!.queryByRole("link", { name: "Armar solicitud…" })).toBeNull()
  })

  describe("con una sola línea pendiente, la línea no repite lo que ya ofrece la cabecera (crítica de UI, 2026-12-01)", () => {
    const send = "Enviar esta línea a compra"
    const reject = "Rechazar esta línea"
    const pendingLine = (id: string, description: string) => noteLine({ id, description, productId: null, freeInWorksite: null })

    it("nota «enviada» de una línea: la cabecera acepta y rechaza; la línea conserva sólo lo que la cabecera no hace", () => {
      view({ note: noteDetail({ canApprove: true,  status: "enviada", actions: ["aceptar", "en_espera", "rechazar", "anular"] }) })
      const [line] = lineItems().map((item) => within(item))
      expect(line!.getByRole("button", { name: "Reservar de bodega" })).toBeTruthy()
      expect(line!.getByRole("link", { name: "Armar solicitud…" })).toBeTruthy()
      expect(line!.queryByRole("button", { name: send })).toBeNull()
      expect(line!.queryByRole("button", { name: reject })).toBeNull()
    })

    it("nota «aceptada»: la cabecera ya no acepta, así que la línea conserva «Enviar esta línea a compra»; «Rechazar nota» sí cubre el rechazo", () => {
      view({ note: noteDetail({ canApprove: true,  status: "aceptada", actions: ["en_espera", "rechazar", "anular"] }) })
      const [line] = lineItems().map((item) => within(item))
      expect(line!.getByRole("button", { name: send })).toBeTruthy()
      expect(line!.queryByRole("button", { name: reject })).toBeNull()
    })

    it("nota «en gestión» con una línea que sigue pendiente entre otras ya resueltas: igual, sin «Rechazar esta línea»", () => {
      view({
        note: noteDetail({ canApprove: true, 
          status: "en_gestion",
          actions: ["rechazar", "anular"],
          lines: [noteLine({ id: "i0", description: "Filtro ya reservado", resolution: "desde_stock", stage: "en_bodega" }), pendingLine("i1", "Correa")],
        }),
      })
      const pending = lineItems().map((item) => within(item)).find((item) => item.queryByText("Correa"))!
      expect(pending.getByRole("button", { name: send })).toBeTruthy()
      expect(pending.queryByRole("button", { name: reject })).toBeNull()
    })

    it("con varias líneas pendientes cada una conserva sus acciones y la cabecera las suyas: sin cambios", () => {
      view({ note: noteDetail({ canApprove: true,  status: "enviada", actions: ["aceptar", "en_espera", "rechazar", "anular"], lines: [pendingLine("i1", "Correa"), pendingLine("i2", "Filtro")] }) })
      for (const line of lineItems().map((item) => within(item))) {
        expect(line.getByRole("button", { name: send })).toBeTruthy()
        expect(line.getByRole("button", { name: reject })).toBeTruthy()
      }
    })

    it("en espera la línea no actúa y la cabecera conserva «Rechazar nota»: no se quita nada de lo que se puede hacer", () => {
      view({ note: noteDetail({ canApprove: true,  status: "en_espera", holdReason: "Falta confirmar el modelo", actions: ["aceptar", "rechazar", "anular"] }) })
      const [line] = lineItems().map((item) => within(item))
      expect(line!.queryByRole("button")).toBeNull()
    })

    it("sin nada propio que ofrecer (sin OT ni enlace para armar la solicitud) la línea no dibuja la barra de acciones", () => {
      view({ buyHref: null, note: noteDetail({ canApprove: true,  status: "enviada", workOrderId: null, workOrderFolio: null, actions: ["aceptar", "en_espera", "rechazar", "anular"] }) })
      const [line] = lineItems()
      expect(within(line!).queryByRole("button")).toBeNull()
      expect(within(line!).queryByRole("link", { name: "Armar solicitud…" })).toBeNull()
      expect(line!.querySelector(".border-t")).toBeNull()
    })

    it("quien sólo compra (sin permiso de administrar, sin acciones de cabecera) conserva «Armar solicitud…»", () => {
      view({ note: noteDetail({ canApprove: false,  canManage: false, canBuy: true, actions: [] }) })
      const [line] = lineItems().map((item) => within(item))
      expect(line!.getByRole("link", { name: "Armar solicitud…" })).toBeTruthy()
      expect(line!.queryByRole("button")).toBeNull()
    })
  })

  it("una nota cerrada, rechazada o anulada no ofrece ninguna acción de línea, aunque una línea siga pendiente o «en compra» sin compra (importadas)", () => {
    for (const status of ["cerrada", "rechazada", "anulada"] as const) {
      view({
        note: noteDetail({ canApprove: true, 
          status,
          voidReason: status === "anulada" ? "Duplicada" : null,
          canManage: true,
          canBuy: true,
          lines: [noteLine(), noteLine({ id: "i2", description: "Correa", resolution: "en_compra", stage: "en_compra", productId: null, freeInWorksite: null })],
        }),
      })
      expect(screen.queryByRole("button", { name: "Reservar de bodega" }), status).toBeNull()
      expect(screen.queryByRole("button", { name: "Rechazar esta línea" }), status).toBeNull()
      expect(screen.queryByRole("link", { name: "Armar solicitud…" }), status).toBeNull()
      cleanup()
    }
  })

  it("sin canManage sólo se ve el estado; sin permiso para pedir no hay «Armar solicitud…»", () => {
    view({ note: noteDetail({ canApprove: false,  canManage: false, canBuy: false }) })
    expect(screen.queryByRole("button", { name: "Reservar de bodega" })).toBeNull()
    expect(screen.queryByRole("button", { name: "Rechazar esta línea" })).toBeNull()
    expect(screen.queryByRole("link", { name: "Armar solicitud…" })).toBeNull()
    cleanup()
    view({ buyHref: null })
    expect(screen.getByRole("button", { name: "Rechazar esta línea" })).toBeTruthy()
    expect(screen.queryByRole("link", { name: "Armar solicitud…" })).toBeNull()
  })

  it("una línea en texto libre sin repuestos con stock en la faena no se reserva de la bodega: lo dice y deja «Armar solicitud…»", () => {
    view({ note: noteDetail({ canApprove: true,  lines: [noteLine({ productId: null, freeInWorksite: null })], stockOptions: [] }) })
    expect((screen.getByRole("button", { name: "Reservar de bodega" }) as HTMLButtonElement).disabled).toBe(true)
    expect(screen.getByText(/No hay repuestos con stock libre en Biodiversa/)).toBeTruthy()
    expect(screen.getByRole("link", { name: "Armar solicitud…" })).toBeTruthy()
  })

  it("una línea en texto libre se reserva de la bodega eligiendo el repuesto entre los que tienen stock (lo encontró la E2E)", async () => {
    actions.resolveNoteItemFromStockAction.mockResolvedValue({ ok: true, message: "Reservado." })
    view({ note: noteDetail({ canApprove: true, 
      lines: [noteLine({ productId: null, productName: null, freeInWorksite: null, description: "Filtro de aceite motor", quantity: 1 })],
      stockOptions: [{ productId: "p9", name: "Filtro de aceite FA-1", partNumber: "FA-1", unit: "unidad", free: 3 }],
    }) })
    fireEvent.click(screen.getByRole("button", { name: "Reservar de bodega" }))
    const dialog = within(await screen.findByRole("dialog"))
    expect(dialog.getByText(/Quien la pidió escribió «Filtro de aceite motor»/)).toBeTruthy()
    // Aunque haya un solo repuesto con stock, no se preselecciona: puede no ser el que pidió el mecánico.
    expect((dialog.getByRole("button", { name: "Reservar de bodega" }) as HTMLButtonElement).disabled).toBe(true)
    // Sin repuesto elegido no se muestra saldo (ni el «no hay stock», que confundía).
    expect(dialog.queryByText(/libres en Biodiversa/)).toBeNull()
    expect(dialog.queryByText(/No hay stock libre/)).toBeNull()
    fireEvent.click(dialog.getByRole("combobox", { name: "Repuesto de la bodega" }))
    fireEvent.click(await screen.findByRole("option", { name: /Filtro de aceite FA-1/ }))
    expect(dialog.getByText("3 unidades libres en Biodiversa")).toBeTruthy()
    fireEvent.click(dialog.getByRole("button", { name: "Reservar de bodega" }))
    await waitFor(() => expect(actions.resolveNoteItemFromStockAction).toHaveBeenCalledWith({ noteId: "n1", itemId: "i1", productId: "p9", quantity: 1 }))
  })
})
