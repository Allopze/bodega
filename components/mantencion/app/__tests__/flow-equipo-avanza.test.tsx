// @vitest-environment jsdom
import "fake-indexeddb/auto"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { UUID, account, equipment, freshDb, photo, storedCatalog } from "@/lib/mantencion/client/__tests__/fixtures"
import { buildRows } from "@/lib/mantencion/client/fleet-view"
import { putPhoto } from "@/lib/mantencion/client/photo-store"
import { newDraft, type FlowDraft } from "@/lib/mantencion/client/flow-types"
import { AppActionsProvider, AppDataProvider, type AppActions, type AppData } from "../app-context"
import { FlowScreen } from "../flow-screen"

// SIM-APP-5: elegir el equipo avanza al paso siguiente en el mismo gesto, con el resumen del equipo y «Cambiar».
const actions = (): AppActions => ({ syncNow: vi.fn(), refreshCatalog: vi.fn(async () => "unchanged" as const), toast: vi.fn() })

function data(): AppData {
  const stored = storedCatalog("u-1", [equipment(), equipment({ id: "veh-2", code: "KA-141", plate: "SRCJ-47" })])
  return { deviceId: UUID(900), appVersion: "test", account: account("u-1"), accounts: [account("u-1")], stored, rows: buildRows(stored, []), queue: [], online: true, now: Date.now() }
}

function show(initial: FlowDraft) {
  render(
    <AppDataProvider value={data()}>
      <AppActionsProvider value={actions()}>
        <FlowScreen initial={initial} onExit={() => {}} onSigned={() => {}} />
      </AppActionsProvider>
    </AppDataProvider>,
  )
}

beforeEach(async () => {
  await freshDb()
  document.body.innerHTML = '<div id="mant-content"></div><div id="mant-modals"></div>'
  Element.prototype.scrollTo = vi.fn()
  Element.prototype.scrollIntoView = vi.fn()
})
afterEach(cleanup)

describe("elegir el equipo avanza al paso siguiente", () => {
  it("sin equipo aún: un toque en la fila pasa a Lectura con el resumen del equipo y «Cambiar»", async () => {
    show(newDraft({ userId: "u-1", kind: "P", vehicleId: null }))
    expect(screen.getByText(/Paso 1 de 5/)).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: /^KA-141 ·/ }))
    expect(await screen.findByText(/Paso 2 de 5/)).toBeTruthy()
    expect(screen.getByLabelText("Odómetro actual")).toBeTruthy()
    expect(screen.getByText(/SRCJ-47/)).toBeTruthy()
    expect(screen.queryByRole("heading", { name: "¿Qué equipo vas a mantener?" })).toBeNull()
  })

  it("«Cambiar» en Lectura vuelve al paso Equipo, y elegir otro equipo vuelve a avanzar", async () => {
    show({ ...newDraft({ userId: "u-1", kind: "C", vehicleId: "veh-1" }), step: 0 })
    // Un borrador sin OT que se retoma en Equipo con uno ya elegido: se elige el mismo y se sigue.
    fireEvent.click(screen.getByRole("button", { name: /^KA-140 ·/ }))
    expect(await screen.findByText(/Paso 2 de 5/)).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: "Cambiar equipo" }))
    expect(await screen.findByRole("heading", { name: "¿Qué equipo vas a mantener?" })).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: /^KA-141 ·/ }))
    expect(await screen.findByText(/Paso 2 de 5/)).toBeTruthy()
    expect(screen.getByText(/SRCJ-47/)).toBeTruthy()
  })

  it("con fotos que se perderían pregunta «¿Cambiar de equipo?» y sólo avanza al confirmar", async () => {
    await putPhoto(photo(UUID(11)))
    show({ ...newDraft({ userId: "u-1", kind: "P", vehicleId: "veh-1" }), step: 0, photos: { filtros: UUID(11), sticker: null, correctiva: [] } })
    fireEvent.click(screen.getByRole("button", { name: /^KA-141 ·/ }))
    expect(screen.getByRole("alertdialog", { name: "¿Cambiar de equipo?" })).toBeTruthy()
    expect(screen.getByText(/Paso 1 de 5/)).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: "Cambiar y descartar" }))
    await waitFor(() => expect(screen.getByText(/Paso 2 de 5/)).toBeTruthy())
  })

  it("registro desde una OT: el equipo viene fijo, abre en Lectura y no hay paso Equipo", () => {
    show(newDraft({ userId: "u-1", kind: "P", vehicleId: "veh-1", workOrderId: "ot-1" }))
    expect(screen.getByText(/Paso 1 de 4/)).toBeTruthy()
    expect(screen.queryByRole("heading", { name: "¿Qué equipo vas a mantener?" })).toBeNull()
    expect(screen.queryByRole("button", { name: "Cambiar equipo" })).toBeNull()
  })
})
