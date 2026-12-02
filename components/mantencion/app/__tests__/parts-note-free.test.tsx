// @vitest-environment jsdom
import "fake-indexeddb/auto"
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { UUID, account, catalog, equipment, freePartsNoteItem, freshDb, ownNote } from "@/lib/mantencion/client/__tests__/fixtures"
import { buildRows } from "@/lib/mantencion/client/fleet-view"
import { enqueueSimple, listQueue } from "@/lib/mantencion/client/queue"
import type { QueueItem, StoredCatalog } from "@/lib/mantencion/client/types"
import type { CatalogPartsNote, MantCatalog } from "@/lib/mantencion/contracts"
import { AppActionsProvider, AppDataProvider, type AppActions, type AppData } from "../app-context"
import { PartsHomeSection } from "../parts-home"

/**
 * «Repuestos» del inicio (ADR 0001, D35, 2026-12-02): una nota de pedido nace de una OT, así que el inicio ya NO ofrece
 * «Pedir repuestos». Sólo «Mis notas», con las que pidió esta persona, también las que aún están en el teléfono (las
 * notas sin OT de antes se siguen viendo).
 */

const actions = (): AppActions => ({ syncNow: vi.fn(), refreshCatalog: vi.fn(async () => "unchanged" as const), toast: vi.fn() })

function mantCatalog(extra: Partial<MantCatalog> = {}): MantCatalog {
  return {
    ...catalog("u-1", [equipment(), equipment({ id: "veh-2", code: "CR-52", plate: "CR-52", typeName: "Retroexcavadora" })]),
    user: { id: "u-1", name: "Javier Roa", worksiteIds: ["ws-bio"], canRequestParts: true },
    costCenters: [{ id: "cc-bio", name: "Taller", worksiteId: "ws-bio" }],
    ...extra,
  }
}

function stored(extra: Partial<MantCatalog> = {}): StoredCatalog {
  return { userId: "u-1", etag: '"v1"', fetchedAt: "2026-10-28T12:00:00.000Z", catalog: mantCatalog(extra), others: null }
}

function renderHome(catalogStored: StoredCatalog | null, queue: QueueItem[] = []) {
  const data: AppData = {
    deviceId: UUID(900), appVersion: "test", account: account("u-1"), accounts: [account("u-1")], stored: catalogStored,
    rows: catalogStored ? buildRows(catalogStored, queue) : [], queue, online: true, now: Date.parse("2026-10-28T18:00:00.000Z"),
  }
  render(
    <AppDataProvider value={data}>
      <AppActionsProvider value={actions()}>
        <div id="mant-content"><PartsHomeSection /></div>
      </AppActionsProvider>
    </AppDataProvider>,
  )
}

beforeEach(async () => {
  await freshDb()
  document.body.innerHTML = '<div id="mant-modals"></div>'
})
afterEach(cleanup)

describe("«Repuestos» en el inicio", () => {
  it("sin notas no ocupa lugar, con o sin catálogo", () => {
    renderHome({ userId: "u-1", etag: null, fetchedAt: "2026-10-28T12:00:00.000Z", catalog: catalog("u-1"), others: null })
    expect(screen.queryByRole("region", { name: "Repuestos" })).toBeNull()
    cleanup()
    renderHome(null)
    expect(screen.queryByRole("region", { name: "Repuestos" })).toBeNull()
  })

  it("con permiso NO ofrece «Pedir repuestos» en el inicio: se pide desde la OT; «Mis notas» cuenta las que siguen en curso", () => {
    renderHome(stored())
    expect(screen.queryByRole("button", { name: "Pedir repuestos" })).toBeNull()
    expect(screen.queryByRole("button", { name: /Mis notas/ })).toBeNull()
    cleanup()
    const notes: CatalogPartsNote[] = [ownNote({ id: "a", status: "en_compra" }), ownNote({ id: "b", status: "cerrada" }), ownNote({ id: "c", status: "enviada" })]
    renderHome(stored({ ownPartsNotes: notes }))
    expect(screen.getByRole("button", { name: "Mis notas (2)" })).toBeTruthy()
    expect(screen.queryByRole("button", { name: "Pedir repuestos" })).toBeNull()
  })

  it("un pedido que sólo está en el teléfono ya cuenta en «Mis notas»", () => {
    renderHome(stored(), [freePartsNoteItem(1)])
    expect(screen.getByRole("button", { name: "Mis notas (1)" })).toBeTruthy()
  })

  it("un pedido sin OT que quedó en el teléfono antes del cambio se sigue viendo, como «Por enviar»", async () => {
    await enqueueSimple(freePartsNoteItem(1))
    renderHome(stored(), await listQueue())
    fireEvent.click(screen.getByRole("button", { name: "Mis notas (1)" }))
    const sheet = within(screen.getByRole("dialog", { name: "Mis notas" }))
    expect(sheet.getByText("Por enviar", { selector: ".dtag" })).toBeTruthy()
    expect(sheet.getByText("Sin OT · Biodiversa")).toBeTruthy()
  })
})
