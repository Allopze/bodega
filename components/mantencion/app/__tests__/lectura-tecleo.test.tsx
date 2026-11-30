// @vitest-environment jsdom
import "fake-indexeddb/auto"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { useReducer } from "react"
import { catalog, equipment, freshDb, UUID, workOrder, account } from "@/lib/mantencion/client/__tests__/fixtures"
import { buildRows } from "@/lib/mantencion/client/fleet-view"
import { flowReducer } from "@/lib/mantencion/client/flow"
import { newDraft } from "@/lib/mantencion/client/flow-types"
import { buildOtViews, type OtView } from "@/lib/mantencion/client/ot-model"
import type { StoredCatalog } from "@/lib/mantencion/client/types"
import type { CatalogWorkOrder } from "@/lib/mantencion/contracts"
import { AppActionsProvider, AppDataProvider, type AppActions, type AppData } from "../app-context"
import { StepLectura } from "../step-lectura"
import { OtSheet } from "../ot-sheet"

// Lo que pasa al teclear en el campo de lectura de la app del mecánico (UI-APP-1): el navegador entrega lo que el campo
// ya mostraba más la tecla, y el campo tiene que seguir mostrando «40.312», no «Lectura inválida».
const DIGITS = ["4", "0", "3", "1", "2"]
const USER = { id: "u-1", name: "Javier Roa" }

function stored(workOrders: CatalogWorkOrder[]): StoredCatalog {
  return {
    userId: "u-1", etag: '"v1"', fetchedAt: "2026-10-28T12:00:00.000Z",
    catalog: { ...catalog("u-1", [equipment()]), workOrders }, others: null,
  }
}

function dataFor(catalogStored: StoredCatalog): AppData {
  return {
    deviceId: UUID(900), appVersion: "test", account: account("u-1"), accounts: [account("u-1")], stored: catalogStored,
    rows: buildRows(catalogStored, []), queue: [], online: true, now: Date.now(),
  }
}

const actions = (): AppActions => ({ syncNow: vi.fn(), refreshCatalog: vi.fn(async () => "unchanged" as const), toast: vi.fn() })

/** El paso «Lectura y fecha» de una correctiva, con el reductor real del registro. */
function LecturaHarness({ base }: { base: StoredCatalog }) {
  const [draft, dispatch] = useReducer(flowReducer, newDraft({ userId: "u-1", kind: "C", vehicleId: "veh-1" }))
  const row = buildRows(base, [])[0]!
  return (
    <AppDataProvider value={dataFor(base)}>
      <StepLectura draft={draft} dispatch={dispatch} row={row} onConfirm={() => {}} />
    </AppDataProvider>
  )
}

function renderOtSheet(view: OtView, base: StoredCatalog) {
  render(
    <AppDataProvider value={dataFor(base)}>
      <AppActionsProvider value={actions()}>
        <OtSheet view={view} onClose={() => {}} onRegister={vi.fn()} />
      </AppActionsProvider>
    </AppDataProvider>,
  )
}

const views = (base: StoredCatalog): OtView[] => buildOtViews(base.catalog, [], USER).mine

beforeEach(async () => {
  await freshDb()
  document.body.replaceChildren()
  for (const id of ["mant-content", "mant-modals"]) {
    const host = document.createElement("div")
    host.id = id
    document.body.appendChild(host)
  }
})
afterEach(cleanup)

describe("lectura de la preventiva y la correctiva en la app (UI-APP-1)", () => {
  it("teclear «4», «0», «3», «1», «2» uno por uno da «40.312», sin «Lectura inválida»", () => {
    const base = stored([])
    render(<LecturaHarness base={base} />)
    const field = screen.getByLabelText("Odómetro actual") as HTMLInputElement
    for (const digit of DIGITS) fireEvent.change(field, { target: { value: field.value + digit } })
    expect(field.value).toBe("40.312")
    expect(screen.queryByText("Lectura inválida: revisa los puntos y comas.")).toBeNull()
  })

  it("pegar una lectura mal escrita sigue marcándola como inválida", () => {
    const base = stored([])
    render(<LecturaHarness base={base} />)
    const field = screen.getByLabelText("Odómetro actual") as HTMLInputElement
    fireEvent.change(field, { target: { value: "5.4005" } })
    expect(screen.getByText("Lectura inválida: revisa los puntos y comas.")).toBeTruthy()
  })
})

describe("«Registrar ingreso a taller» de la app (UI-APP-1)", () => {
  it("teclear «4», «0», «3», «1», «2» uno por uno da «40.312», sin «Lectura inválida»", () => {
    const base = stored([workOrder()])
    renderOtSheet(views(base)[0]!, base)
    fireEvent.click(screen.getByRole("button", { name: "Registrar ingreso a taller" }))
    const field = screen.getByLabelText("Odómetro al ingresar") as HTMLInputElement
    for (const digit of DIGITS) fireEvent.change(field, { target: { value: field.value + digit } })
    expect(field.value).toBe("40.312")
    expect(screen.queryByText("Lectura inválida: revisa los puntos y comas.")).toBeNull()
  })
})
