// @vitest-environment jsdom
import "fake-indexeddb/auto"
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { UUID, account, catalog, equipment, freshDb } from "@/lib/mantencion/client/__tests__/fixtures"
import { buildRows } from "@/lib/mantencion/client/fleet-view"
import { listQueue } from "@/lib/mantencion/client/queue"
import type { QueueItem, StoredCatalog } from "@/lib/mantencion/client/types"
import type { AppHistoryRecord, CatalogMechanicRequest, CatalogOwnRecord } from "@/lib/mantencion/contracts"
import { AppActionsProvider, AppDataProvider, type AppData } from "../app-context"
import { RecordDetailSheet } from "../record-detail-sheet"

vi.mock("../use-history", () => ({ useFleetHistory: vi.fn(), useHistoryPhoto: vi.fn(() => ({ status: "offline" })) }))

const RECORD: AppHistoryRecord = {
  id: UUID(77), folio: "MC-BIO-0007", kind: "C", vehicleId: "veh-1", worksiteName: "Biodiversa", workDate: "2026-10-20",
  reading: 40_100, unit: "km", executorKind: "yo", executorName: "Javier Roa", workOrderFolio: null, notes: null,
  schedule: null, itemsDone: 0, itemsFlagged: [],
  corrective: { description: "Fuga de aceite en el cárter", hours: 3.5, workTypes: ["Mecánico"], jobs: [], workshopEntryDate: null, workshopExitDate: null, stillInWorkshop: false },
  photos: [],
}

const OWN = (overrides: Partial<CatalogOwnRecord> = {}): CatalogOwnRecord => ({
  id: RECORD.id, folio: "MC-BIO-0007", kind: "C", equipmentCode: "KA-140", equipmentPlate: "SGCP-84", workDate: "2026-10-20",
  receivedAt: "2026-10-20T15:00:00.000Z", status: "vigente", review: "pendiente", intervalValue: null, unit: "km", ...overrides,
})

const actions = { syncNow: vi.fn(), refreshCatalog: vi.fn(async () => "unchanged" as const), toast: vi.fn() }

function renderSheet(options: { own?: CatalogOwnRecord | null; ownRequests?: CatalogMechanicRequest[]; queue?: QueueItem[] } = {}) {
  const own = options.own === undefined ? OWN() : options.own
  const stored: StoredCatalog = {
    userId: "u-1", etag: '"v1"', fetchedAt: "2026-10-28T12:00:00.000Z", others: null,
    catalog: { ...catalog("u-1", [equipment()]), myRecords: own ? [own] : [], ownRequests: options.ownRequests ?? [] },
  }
  const queue = options.queue ?? []
  const data: AppData = { deviceId: UUID(900), appVersion: "test", account: account("u-1"), accounts: [account("u-1")], stored, rows: buildRows(stored, queue), queue, online: true, now: Date.parse("2026-10-28T18:00:00.000Z") }
  render(<AppDataProvider value={data}><AppActionsProvider value={actions}><RecordDetailSheet record={RECORD} onClose={() => {}} /></AppActionsProvider></AppDataProvider>)
}

const queuedRequests = async () => (await listQueue()).filter((item) => item.type === "request")

beforeEach(async () => {
  await freshDb()
  document.body.innerHTML = '<div id="mant-content"></div><div id="mant-modals"></div>'
  vi.clearAllMocks()
})
afterEach(cleanup)

describe("detalle de un registro propio: pedir corrección (MEC-COR-1, D27)", () => {
  it("un registro propio, vigente y sin revisar ofrece «Pedir corrección»; el motivo se valida y el pedido queda en la cola", async () => {
    renderSheet()
    fireEvent.click(screen.getByRole("button", { name: "Pedir corrección" }))
    const form = within(await screen.findByRole("dialog", { name: "Pedir corrección del registro" }))
    expect(form.getByText(/Un registro firmado no se edita/)).toBeTruthy()
    expect(form.getByText("MC-BIO-0007 · KA-140")).toBeTruthy()
    fireEvent.change(form.getByLabelText("¿Qué hay que corregir?"), { target: { value: "x" } })
    fireEvent.click(form.getByRole("button", { name: "Pedir corrección" }))
    expect(await form.findByText("Cuenta qué hay que corregir (al menos 10 letras).")).toBeTruthy()
    expect(await queuedRequests()).toHaveLength(0)

    fireEvent.change(form.getByLabelText("¿Qué hay que corregir?"), { target: { value: "Puse el odómetro mal: era 40.350 y escribí 4.035" } })
    fireEvent.click(form.getByRole("button", { name: "Pedir corrección" }))
    await waitFor(async () => expect(await queuedRequests()).toHaveLength(1))
    const [item] = await queuedRequests()
    expect(item).toMatchObject({
      status: "pending", authorUserId: "u-1", id: item!.id,
      payload: { kind: "correction", id: item!.id, target: { type: "record", id: RECORD.id }, text: "Puse el odómetro mal: era 40.350 y escribí 4.035" },
      summary: { label: "MC-BIO-0007", equipmentCode: "KA-140", equipmentPlate: "SGCP-84" },
    })
    expect(actions.syncNow).toHaveBeenCalled()
    expect(actions.toast).toHaveBeenCalledWith("Pedido guardado. Enviando a tu jefatura…")
  })

  it("«Observado» todavía admite el pedido; «Revisado» y «Anulado» no (la ventana es hasta que esté revisado)", () => {
    renderSheet({ own: OWN({ review: "observado" }) })
    expect(screen.getByRole("button", { name: "Pedir corrección" })).toBeTruthy()
    cleanup()
    renderSheet({ own: OWN({ review: "revisado" }) })
    expect(screen.queryByRole("button", { name: "Pedir corrección" })).toBeNull()
    cleanup()
    renderSheet({ own: OWN({ status: "anulado" }) })
    expect(screen.queryByRole("button", { name: "Pedir corrección" })).toBeNull()
  })

  it("un registro que no es de los últimos propios (de otra persona, visto en el historial) no ofrece nada", () => {
    renderSheet({ own: null })
    expect(screen.queryByRole("button", { name: "Pedir corrección" })).toBeNull()
    // Una sola salida: la de la cabecera (SIM-APP-9).
    expect(screen.getAllByRole("button", { name: "Cerrar" })).toHaveLength(1)
  })

  it("lo que ya se pidió se dice en palabras y el botón no se repite", () => {
    const asked: CatalogMechanicRequest = {
      id: UUID(1500), kind: "correction", createdAt: "2026-10-28T17:30:00.000Z", text: "El odómetro está mal", workOrderId: null, workOrderFolio: null,
      vehicleId: "veh-1", equipmentCode: "KA-140", equipmentPlate: "SGCP-84", target: { type: "record", id: RECORD.id },
    }
    renderSheet({ ownRequests: [asked] })
    expect(screen.getByText(/^Corrección pedida · hoy 14:30/)).toBeTruthy()
    expect(screen.queryByRole("button", { name: "Pedir corrección" })).toBeNull()
  })
})
