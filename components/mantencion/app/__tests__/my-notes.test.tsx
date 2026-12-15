// @vitest-environment jsdom
import "fake-indexeddb/auto"
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { UUID, account, catalog, freePartsNoteItem, freshDb, ownNote } from "@/lib/mantencion/client/__tests__/fixtures"
import { buildRows } from "@/lib/mantencion/client/fleet-view"
import { buildMyNotes } from "@/lib/mantencion/client/parts-notes-model"
import { enqueueSimple, listQueue } from "@/lib/mantencion/client/queue"
import type { QueueItem, StoredCatalog } from "@/lib/mantencion/client/types"
import type { CatalogMechanicRequest, CatalogPartsNote } from "@/lib/mantencion/contracts"
import { AppActionsProvider, AppDataProvider, type AppActions, type AppData } from "../app-context"
import { MyNotesSheet } from "../my-notes-sheet"

// «Anular el pedido» habla con la plataforma ahora (no pasa por la cola): la red se cambia por un doble que dice lo que el servidor diría.
const voidCall = vi.hoisted(() => ({ run: vi.fn() }))
vi.mock("@/lib/mantencion/client/note-void", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/mantencion/client/note-void")>()),
  voidOwnNote: (...args: unknown[]) => voidCall.run(...args),
}))

const actions = (): AppActions => ({ syncNow: vi.fn(), refreshCatalog: vi.fn(async () => "unchanged" as const), toast: vi.fn() })
const LINE = (overrides: Partial<CatalogPartsNote["lines"][number]> = {}): CatalogPartsNote["lines"][number] => ({
  id: "l-1", description: "Filtro de aceite", quantity: 5, unit: "unidad", partNumber: null, stage: "pedido", arrived: 0, used: 0, rejectionReason: null, ...overrides,
})

function renderNotes(notes: CatalogPartsNote[], queue: QueueItem[] = [], ownRequests: CatalogMechanicRequest[] = [], options: { online?: boolean; onRead?: (key: string) => void } = {}) {
  const bag = actions()
  const stored: StoredCatalog = { userId: "u-1", etag: '"v1"', fetchedAt: "2026-10-28T12:00:00.000Z", catalog: { ...catalog("u-1"), ownPartsNotes: notes, ownRequests }, others: null }
  const data: AppData = {
    deviceId: UUID(900), appVersion: "test", account: account("u-1"), accounts: [account("u-1")], stored,
    rows: buildRows(stored, queue), queue, online: options.online ?? true, now: Date.parse("2026-10-28T18:00:00.000Z"),
  }
  render(
    <AppDataProvider value={data}>
      <AppActionsProvider value={bag}>
        <div id="mant-content" />
        <MyNotesSheet notes={buildMyNotes(stored.catalog, queue, "u-1")} onRead={options.onRead ?? (() => {})} onClose={() => {}} />
      </AppActionsProvider>
    </AppDataProvider>,
  )
  return bag
}

const sheet = () => within(screen.getByRole("dialog", { name: "Mis notas" }))

beforeEach(async () => {
  await freshDb()
  document.body.innerHTML = '<div id="mant-modals"></div>'
  voidCall.run.mockReset()
})
afterEach(cleanup)

describe("hoja «Mis notas»", () => {
  it("sin notas explica dónde se piden", () => {
    renderNotes([])
    expect(sheet().getByText(/Todavía no pediste repuestos/)).toBeTruthy()
  })

  it("cada nota dice su estado con palabras, su faena u OT, y el avance de cada línea («Llegó 2 de 5»)", () => {
    renderNotes([
      ownNote({
        id: "a", code: "NP-2026-0101", status: "recibida_parcial", urgent: true, createdAt: "2026-10-28T17:00:00.000Z",
        lines: [LINE({ id: "a1", description: "Filtro de aceite", quantity: 5, stage: "en_bodega", arrived: 2 }), LINE({ id: "a2", description: "Correa", quantity: 1, stage: "en_compra" })],
      }),
      ownNote({
        id: "b", code: "NP-2026-0100", status: "en_gestion", workOrderId: "ot-1", workOrderFolio: "OT-BIO-0001", equipmentCode: "KA-140", equipmentPlate: "SGCP-84", createdAt: "2026-10-27T10:00:00.000Z",
        lines: [LINE({ id: "b1", description: "Manguera", stage: "pedido" })],
      }),
    ])
    const first = within(sheet().getByRole("region", { name: "NP-2026-0101" }))
    expect(first.getByText("Llegó una parte")).toBeTruthy()
    expect(first.getByText("Urgente")).toBeTruthy()
    expect(first.getByText("Taller · Biodiversa")).toBeTruthy()
    expect(first.getByText("Llegó 2 de 5")).toBeTruthy()
    expect(first.getByText("En compra")).toBeTruthy()
    expect(first.getByText("hoy 14:00")).toBeTruthy()

    const second = within(sheet().getByRole("region", { name: "NP-2026-0100" }))
    expect(second.getByText("En gestión")).toBeTruthy()
    expect(second.getByText("KA-140 · SGCP-84 · OT-BIO-0001")).toBeTruthy()
    expect(second.getByText("Pedido")).toBeTruthy()
  })

  it("una nota en espera muestra el motivo de la espera, sin tener que abrir nada", () => {
    renderNotes([ownNote({ id: "a", code: "NP-2026-0101", status: "en_espera", statusReason: "Esperando la cotización del proveedor" })])
    const note = within(sheet().getByRole("region", { name: "NP-2026-0101" }))
    expect(note.getByText("En espera", { selector: ".dtag" })).toBeTruthy()
    expect(note.getByText("Motivo de la espera: Esperando la cotización del proveedor")).toBeTruthy()
  })

  it("una nota rechazada muestra su motivo, y una línea rechazada de una nota abierta, el suyo", () => {
    renderNotes([
      ownNote({ id: "a", code: "NP-2026-0101", status: "rechazada", createdAt: "2026-10-28T09:00:00.000Z", lines: [LINE({ id: "a1", stage: "rechazado", rejectionReason: "Ya hay en bodega" })] }),
      ownNote({ id: "b", code: "NP-2026-0102", status: "en_gestion", createdAt: "2026-10-28T10:00:00.000Z", lines: [LINE({ id: "b1", description: "Pastillas", stage: "rechazado", rejectionReason: "No es compatible" }), LINE({ id: "b2", description: "Correa", stage: "pedido" })] }),
    ])
    // La rechazada ya está cerrada: vive en el plegable.
    const open = within(sheet().getByRole("region", { name: "NP-2026-0102" }))
    expect(open.getByText("Rechazado: No es compatible")).toBeTruthy()
    fireEvent.click(sheet().getByRole("button", { name: /Cerradas, rechazadas y anuladas \(1\)/ }))
    const rejected = within(sheet().getByRole("region", { name: "NP-2026-0101" }))
    expect(rejected.getByText("Rechazada", { selector: ".dtag" })).toBeTruthy()
    expect(rejected.getByText("Motivo: Ya hay en bodega")).toBeTruthy()
  })

  it("las cerradas, rechazadas y anuladas van plegadas; las abiertas, a la vista", () => {
    renderNotes([
      ownNote({ id: "a", code: "NP-2026-0101", status: "en_compra", createdAt: "2026-10-28T09:00:00.000Z" }),
      ownNote({ id: "b", code: "NP-2026-0102", status: "cerrada", createdAt: "2026-10-28T10:00:00.000Z" }),
      ownNote({ id: "c", code: "NP-2026-0103", status: "anulada", statusReason: "Se pidió dos veces", createdAt: "2026-10-28T11:00:00.000Z" }),
    ])
    expect(sheet().getByRole("region", { name: "NP-2026-0101" })).toBeTruthy()
    expect(sheet().queryByRole("region", { name: "NP-2026-0102" })).toBeNull()
    const toggle = sheet().getByRole("button", { name: /Cerradas, rechazadas y anuladas \(2\)/ })
    expect(toggle.getAttribute("aria-expanded")).toBe("false")
    fireEvent.click(toggle)
    expect(toggle.getAttribute("aria-expanded")).toBe("true")
    expect(sheet().getByRole("region", { name: "NP-2026-0102" })).toBeTruthy()
    expect(within(sheet().getByRole("region", { name: "NP-2026-0103" })).getByText("Motivo: Se pidió dos veces")).toBeTruthy()
  })

  it("un pedido que sólo está en el teléfono sale «Por enviar» y su línea también", async () => {
    const pending = freePartsNoteItem(1, { urgent: true })
    renderNotes([], [pending])
    const card = within(sheet().getByRole("region", { name: "Pedido de repuestos" }))
    expect(card.getByText("Por enviar", { selector: ".dtag" })).toBeTruthy()
    expect(card.getByText("Por enviar", { selector: ".pst" })).toBeTruthy()
    expect(card.getByText("Urgente")).toBeTruthy()
    expect(card.getByText("Rodamiento 6205")).toBeTruthy()
  })

  it("un envío rechazado dice su motivo y «Entendido» lo saca de la cola", async () => {
    const rejected = { ...freePartsNoteItem(1), status: "rejected" as const, lastError: "Esa faena no es de tu alcance." }
    await enqueueSimple(rejected)
    renderNotes([], [rejected])
    const card = within(sheet().getByRole("region", { name: "Pedido de repuestos" }))
    expect(card.getByText("Rechazado")).toBeTruthy()
    expect(card.getByText("Motivo: Esa faena no es de tu alcance.")).toBeTruthy()
    fireEvent.click(card.getByRole("button", { name: "Entendido" }))
    await waitFor(async () => expect((await listQueue()).some((item) => item.type === "parts_note")).toBe(false))
  })

  it("dice cuándo llega lo que falta y desde cuándo está en su estado", () => {
    renderNotes([ownNote({ id: "a", code: "NP-2026-0101", status: "en_compra", statusSince: "2026-10-25T10:00:00.000Z", estimatedDelivery: "2026-11-02", lines: [LINE({ stage: "en_compra" })] })])
    const note = within(sheet().getByRole("region", { name: "NP-2026-0101" }))
    expect(note.getByText("Llega el 02-11-2026")).toBeTruthy()
    expect(note.getByText("En este estado desde hace 3 días")).toBeTruthy()
  })

  it("en compra y sin fecha dice «Sin fecha de llegada todavía» en vez de callar (M13)", () => {
    renderNotes([ownNote({ id: "a", code: "NP-2026-0101", status: "en_compra", statusSince: "2026-10-25T10:00:00.000Z", lines: [LINE({ stage: "en_compra" })] })])
    const note = within(sheet().getByRole("region", { name: "NP-2026-0101" }))
    expect(note.getByText("Sin fecha de llegada todavía")).toBeTruthy()
    expect(note.queryByText(/Llega/)).toBeNull()
  })

  it("una nota cerrada no dice nada de la llegada", () => {
    renderNotes([ownNote({ id: "a", code: "NP-2026-0102", status: "cerrada", lines: [LINE({ stage: "en_bodega", arrived: 5 })] })])
    fireEvent.click(sheet().getByRole("button", { name: /Cerradas, rechazadas y anuladas/ }))
    const note = within(sheet().getByRole("region", { name: "NP-2026-0102" }))
    expect(note.queryByText(/Sin fecha de llegada/)).toBeNull()
  })

  it("sin fecha de compra no promete ninguna", () => {
    renderNotes([ownNote({ id: "a", code: "NP-2026-0101", status: "en_gestion", lines: [LINE({ stage: "pedido" })] })])
    const note = within(sheet().getByRole("region", { name: "NP-2026-0101" }))
    expect(note.queryByText(/Llega/)).toBeNull()
    expect(note.queryByText(/Se esperaba/)).toBeNull()
  })

  it("una nota cerrada con una línea rechazada está a la vista, con su motivo, y «Entendido» avisa que se leyó", () => {
    const onRead = vi.fn()
    renderNotes([ownNote({
      id: "a", code: "NP-2026-0101", status: "cerrada", updatedAt: "2026-10-28T10:00:00.000Z",
      lines: [LINE({ id: "a1", description: "Filtro", stage: "en_bodega", arrived: 5 }), LINE({ id: "a2", description: "Manguera", stage: "rechazado", rejectionReason: "No es compatible" })],
    })], [], [], { onRead })
    // Sin abrir ningún plegable.
    expect(sheet().queryByRole("button", { name: /Cerradas, rechazadas y anuladas/ })).toBeNull()
    const note = within(sheet().getByRole("region", { name: "NP-2026-0101" }))
    expect(note.getByText("Rechazado: No es compatible")).toBeTruthy()
    fireEvent.click(note.getByRole("button", { name: "Entendido" }))
    expect(onRead).toHaveBeenCalledWith("a@2026-10-28T10:00:00.000Z")
  })
})

describe("«Pedir corrección» de una nota (MEC-COR-1)", () => {
  const queuedRequests = async () => (await listQueue()).filter((item) => item.type === "request")

  it("una nota abierta que ya está en la plataforma, con líneas por resolver, ofrece pedir la corrección con un motivo", async () => {
    const bag = renderNotes([ownNote({ id: "np-1", code: "NP-2026-0101", status: "en_gestion", lines: [LINE({ id: "a1", stage: "pedido" })] })])
    const card = within(sheet().getByRole("region", { name: "NP-2026-0101" }))
    fireEvent.click(card.getByRole("button", { name: "Pedir corrección" }))
    const form = within(await screen.findByRole("dialog", { name: "Pedir corrección del pedido" }))
    expect(form.getByText("NP-2026-0101")).toBeTruthy()
    fireEvent.click(form.getByRole("button", { name: "Pedir corrección" }))
    expect(await form.findByText("Cuenta qué hay que corregir (al menos 10 letras).")).toBeTruthy()
    fireEvent.change(form.getByLabelText("¿Qué hay que corregir?"), { target: { value: "Pedí 5 filtros y eran 2" } })
    fireEvent.click(form.getByRole("button", { name: "Pedir corrección" }))
    await waitFor(async () => expect(await queuedRequests()).toHaveLength(1))
    const [item] = await queuedRequests()
    expect(item).toMatchObject({
      type: "request", authorUserId: "u-1", payload: { kind: "correction", target: { type: "note", id: "np-1" }, text: "Pedí 5 filtros y eran 2" },
      summary: { label: "NP-2026-0101", text: "Pedí 5 filtros y eran 2" },
    })
    expect(bag.syncNow).toHaveBeenCalled()
    expect(bag.toast).toHaveBeenCalledWith("Pedido guardado. Enviando a tu jefatura…")
  })

  it("no se ofrece en una nota cerrada, sin líneas por resolver ni en una que sólo está en el teléfono", () => {
    renderNotes(
      [
        ownNote({ id: "np-1", code: "NP-2026-0101", status: "cerrada", lines: [LINE({ id: "a1", stage: "en_bodega", arrived: 5 })] }),
        ownNote({ id: "np-2", code: "NP-2026-0102", status: "en_compra", lines: [LINE({ id: "b1", stage: "en_compra" })] }),
        ownNote({ id: "np-3", code: "NP-2026-0103", status: "anulada", lines: [LINE({ id: "c1", stage: "pedido" })], statusReason: "Se pidió dos veces" }),
      ],
      [freePartsNoteItem(1)],
    )
    expect(screen.queryByRole("button", { name: "Pedir corrección" })).toBeNull()
  })

  it("lo que ya se pidió se dice en la nota: «Por enviar» mientras está en el teléfono, «Corrección pedida» cuando la plataforma lo tiene", () => {
    const base = ownNote({ id: "np-1", code: "NP-2026-0101", status: "aceptada", lines: [LINE({ id: "a1", stage: "pedido" })] })
    const asked = { id: UUID(1500), kind: "correction" as const, createdAt: "2026-10-28T17:30:00.000Z", text: "Pedí 5 y eran 2", workOrderId: null, workOrderFolio: null, vehicleId: null, equipmentCode: null, equipmentPlate: null, target: { type: "note" as const, id: "np-1" } }
    renderNotes([base], [], [asked])
    const card = within(sheet().getByRole("region", { name: "NP-2026-0101" }))
    expect(card.getByText(/^Corrección pedida · hoy 14:30/)).toBeTruthy()
    expect(card.getByText(/Tu jefatura ya lo sabe y lo revisa/)).toBeTruthy()
    expect(card.queryByRole("button", { name: "Pedir corrección" })).toBeNull()
  })
})

describe("«Anular el pedido» (MEC-COR-4): el mecánico retira su pedido mientras siga «Enviada»", () => {
  const sent = (overrides: Partial<CatalogPartsNote> = {}) => ownNote({ id: "np-1", code: "NP-2026-0101", status: "enviada", lines: [LINE({ id: "a1", stage: "pedido" })], ...overrides })
  const dialog = () => within(screen.getByRole("alertdialog", { name: "Anular el pedido NP-2026-0101" }))

  it("sólo la que ya está en la plataforma y sigue «Enviada»: no en una aceptada, en espera, cerrada ni en una que sólo está en el teléfono", () => {
    renderNotes(
      [
        sent(),
        ownNote({ id: "np-2", code: "NP-2026-0102", status: "aceptada", lines: [LINE({ id: "b1", stage: "pedido" })] }),
        ownNote({ id: "np-3", code: "NP-2026-0103", status: "en_espera", statusReason: "Falta cotizar", lines: [LINE({ id: "c1", stage: "pedido" })] }),
        ownNote({ id: "np-4", code: "NP-2026-0104", status: "cerrada", lines: [LINE({ id: "d1", stage: "en_bodega", arrived: 5 })] }),
      ],
      [freePartsNoteItem(1)],
    )
    expect(screen.getAllByRole("button", { name: "Anular el pedido" })).toHaveLength(1)
    expect(within(sheet().getByRole("region", { name: "NP-2026-0101" })).getByRole("button", { name: "Anular el pedido" })).toBeTruthy()
    expect(within(sheet().getByRole("region", { name: "NP-2026-0102" })).queryByRole("button", { name: "Anular el pedido" })).toBeNull()
  })

  it("pide el motivo en un diálogo con el foco en «Conservar el pedido»; sin motivo no llama a la plataforma y lo dice", async () => {
    renderNotes([sent()])
    fireEvent.click(within(sheet().getByRole("region", { name: "NP-2026-0101" })).getByRole("button", { name: "Anular el pedido" }))
    const ask = dialog()
    expect(document.activeElement).toBe(ask.getByRole("button", { name: "Conservar el pedido" }))
    fireEvent.click(ask.getByRole("button", { name: "Anular el pedido" }))
    expect(await ask.findByText("Cuenta por qué lo anulas (al menos 10 letras).")).toBeTruthy()
    expect(voidCall.run).not.toHaveBeenCalled()
    // Conservarlo no hace nada: cierra el diálogo y la nota sigue ahí.
    fireEvent.click(ask.getByRole("button", { name: "Conservar el pedido" }))
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull())
    expect(sheet().getByRole("region", { name: "NP-2026-0101" })).toBeTruthy()
  })

  it("con el motivo la anula con la nota correcta y avisa; el motivo viaja sin espacios de más", async () => {
    voidCall.run.mockResolvedValue({ ok: true })
    const bag = renderNotes([sent()])
    fireEvent.click(within(sheet().getByRole("region", { name: "NP-2026-0101" })).getByRole("button", { name: "Anular el pedido" }))
    const ask = dialog()
    fireEvent.change(ask.getByLabelText("¿Por qué lo anulas?"), { target: { value: "  La pedí dos veces por error  " } })
    fireEvent.click(ask.getByRole("button", { name: "Anular el pedido" }))
    await waitFor(() => expect(voidCall.run).toHaveBeenCalledTimes(1))
    expect(voidCall.run).toHaveBeenCalledWith("u-1", { noteId: "np-1", reason: "La pedí dos veces por error" })
    await waitFor(() => expect(bag.toast).toHaveBeenCalledWith("Anulaste el pedido NP-2026-0101."))
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull())
  })

  it("si la plataforma lo rechaza (ya la aceptaron), el motivo se lee dentro del diálogo, que sigue abierto con lo que escribió", async () => {
    const message = "El pedido NP-2026-0101 ya está «Aceptada»: sólo se anula mientras está «Enviada». Pide la corrección a tu jefatura."
    voidCall.run.mockResolvedValue({ ok: false, message })
    const bag = renderNotes([sent()])
    fireEvent.click(within(sheet().getByRole("region", { name: "NP-2026-0101" })).getByRole("button", { name: "Anular el pedido" }))
    const ask = dialog()
    fireEvent.change(ask.getByLabelText("¿Por qué lo anulas?"), { target: { value: "La pedí dos veces por error" } })
    fireEvent.click(ask.getByRole("button", { name: "Anular el pedido" }))
    expect(await ask.findByText(message)).toBeTruthy()
    expect(ask.getByLabelText("¿Por qué lo anulas?")).toHaveProperty("value", "La pedí dos veces por error")
    expect(bag.toast).not.toHaveBeenCalled()
    // Y se puede volver a intentar: el botón no quedó trabado.
    expect(ask.getByRole("button", { name: "Anular el pedido" })).toHaveProperty("disabled", false)
  })

  it("sin señal el botón no se puede usar y el diálogo dice por qué; no se llama a la plataforma", () => {
    renderNotes([sent()], [], [], { online: false })
    fireEvent.click(within(sheet().getByRole("region", { name: "NP-2026-0101" })).getByRole("button", { name: "Anular el pedido" }))
    const ask = dialog()
    expect(ask.getByText("Necesitas señal para anular el pedido.")).toBeTruthy()
    expect(ask.getByRole("button", { name: "Anular el pedido" })).toHaveProperty("disabled", true)
    fireEvent.click(ask.getByRole("button", { name: "Anular el pedido" }))
    expect(voidCall.run).not.toHaveBeenCalled()
  })
})
