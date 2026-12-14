// @vitest-environment jsdom
import "fake-indexeddb/auto"
import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { UUID, account, catalog, equipment, freshDb, workOrder } from "@/lib/mantencion/client/__tests__/fixtures"
import { buildRows } from "@/lib/mantencion/client/fleet-view"
import { buildOtViews } from "@/lib/mantencion/client/ot-model"
import type { StoredCatalog } from "@/lib/mantencion/client/types"
import { AppActionsProvider, AppDataProvider, type AppActions, type AppData } from "../app-context"
import { CatalogStamp } from "../catalog-stamp"
import { MyNotesSheet } from "../my-notes-sheet"
import { OtSheet } from "../ot-sheet"

/**
 * M14: de cuándo es lo que se ve. El mismo «Actualizado …» en la cabecera de «Mis notas» y de la hoja de la OT, en ámbar y con
 * palabras pasadas 24 h sin señal.
 */

const NOW = Date.parse("2026-12-14T15:00:00.000Z")
const actions = (): AppActions => ({ syncNow: vi.fn(), refreshCatalog: vi.fn(async () => "unchanged" as const), toast: vi.fn() })

function stored(fetchedAt: string): StoredCatalog {
  return { userId: "u-1", etag: '"v1"', fetchedAt, catalog: { ...catalog("u-1", [equipment()]), workOrders: [workOrder()] }, others: null }
}

function withData(catalogStored: StoredCatalog | null, children: React.ReactNode) {
  const data = {
    deviceId: UUID(900), appVersion: "test", account: account("u-1"), accounts: [account("u-1")], stored: catalogStored,
    rows: catalogStored ? buildRows(catalogStored, []) : [], queue: [], online: true, now: NOW,
  } as AppData
  return <AppDataProvider value={data}><AppActionsProvider value={actions()}>{children}</AppActionsProvider></AppDataProvider>
}

beforeEach(async () => {
  await freshDb()
  document.body.innerHTML = '<div id="mant-content"></div><div id="mant-modals"></div>'
})
afterEach(cleanup)

describe("CatalogStamp", () => {
  it("de hoy: la hora, sin aviso", () => {
    render(withData(stored("2026-12-14T11:40:00.000Z"), <CatalogStamp />))
    const line = screen.getByText("Actualizado hoy 08:40")
    expect(line.className).not.toContain("stale")
    expect(line.getAttribute("role")).toBeNull()
  })

  it("pasadas 24 h sin señal: en ámbar y lo dice con palabras", () => {
    render(withData(stored("2026-12-12T11:40:00.000Z"), <CatalogStamp />))
    const line = screen.getByText("Actualizado el 12-12-2026 08:40 · puede estar desactualizado")
    expect(line.className).toContain("stale")
    expect(line.getAttribute("role")).toBe("status")
  })

  it("sin catálogo guardado no dice nada", () => {
    const { container } = render(withData(null, <CatalogStamp />))
    expect(container.innerHTML).toBe("")
  })
})

describe("dónde aparece", () => {
  it("«Mis notas» lo dice en su cabecera, también sin pedidos", () => {
    render(withData(stored("2026-12-14T11:40:00.000Z"), <MyNotesSheet notes={[]} onRead={() => {}} onClose={() => {}} />))
    expect(screen.getByText("Actualizado hoy 08:40")).toBeTruthy()
  })

  it("la hoja de la OT lo dice junto a lo que muestra (la entrega y el estado de los repuestos)", () => {
    const catalogStored = stored("2026-12-13T20:10:00.000Z")
    const view = buildOtViews(catalogStored.catalog, [], { id: "u-1", name: "Javier Roa" }).mine[0]!
    render(withData(catalogStored, <OtSheet view={view} onClose={() => {}} onRegister={() => {}} />))
    expect(screen.getByText("Actualizado ayer 17:10")).toBeTruthy()
  })
})
