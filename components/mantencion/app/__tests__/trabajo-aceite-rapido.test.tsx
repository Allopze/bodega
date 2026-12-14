// @vitest-environment jsdom
import "fake-indexeddb/auto"
import { useReducer } from "react"
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { account, freshDb } from "@/lib/mantencion/client/__tests__/fixtures"
import { STORE, idbPut } from "@/lib/mantencion/client/db"
import { resetHistoryStatusForTests } from "@/lib/mantencion/client/history-sync"
import { flowReducer } from "@/lib/mantencion/client/flow"
import { newDraft, type FlowDraft } from "@/lib/mantencion/client/flow-types"
import { AppDataProvider, type AppData } from "../app-context"
import { OilField } from "../trabajo-oil"

const OILS = [{ id: "o-1", name: "Motor" }, { id: "o-2", name: "Transmisión" }]
const HISTORY = [
  { oilChanges: [{ component: "Motor", liters: 38 }] },
  { oilChanges: [{ component: "Motor", liters: 40 }, { component: "Transmisión", liters: 12.5 }] },
  { oilChanges: [{ component: "Motor", liters: 40 }] },
]

function Harness({ vehicleId = "veh-1" }: { vehicleId?: string }) {
  const [draft, dispatch] = useReducer(flowReducer, newDraft({ userId: "u-1", kind: "C", vehicleId: "veh-1", workOrderId: "ot-1" }) as FlowDraft)
  return (
    <AppDataProvider value={{ account: account("u-1") } as unknown as AppData}>
      <OilField draft={draft} dispatch={dispatch} oils={OILS} vehicleId={vehicleId} />
      <output data-testid="liters">{JSON.stringify(draft.oilLiters ?? {})}</output>
    </AppDataProvider>
  )
}

const seedHistory = () => idbPut(STORE.history, { userId: "u-1", etag: '"h1"', fetchedAt: "2026-12-01T12:00:00.000Z", data: { version: "h1", generatedAt: "2026-12-01T12:00:00.000Z", byVehicle: { "veh-1": HISTORY } } })
const liters = () => JSON.parse(screen.getByTestId("liters").textContent ?? "{}") as Record<string, string>
const open = () => { fireEvent.click(screen.getByRole("button", { name: "Sí, se cambió" })) }

beforeEach(async () => { await freshDb(); resetHistoryStatusForTests() })
afterEach(cleanup)

describe("F62: los litros del cambio de aceite van junto a su casilla", () => {
  it("al marcar un componente, sus litros aparecen pegados a él y no después de toda la lista", () => {
    render(<Harness />)
    open()
    const group = screen.getByRole("group", { name: "Aceites cambiados" })
    expect(within(group).queryByLabelText("Litros de motor")).toBeNull()
    fireEvent.click(within(group).getByRole("button", { name: "Motor" }))
    const motor = within(group).getByLabelText("Litros de motor")
    // El campo cuelga del mismo bloque que la casilla de Motor, no del de Transmisión.
    expect(motor.closest(".oil")).toBe(within(group).getByRole("button", { name: "Motor" }).closest(".oil"))
    expect(within(group).queryByLabelText("Litros de transmisión")).toBeNull()
    fireEvent.change(motor, { target: { value: "40" } })
    expect(liters()).toEqual({ "o-1": "40" })
  })

  it("ofrece los litros de otras veces de ESTE equipo y ESE componente, y un toque los pone", async () => {
    await seedHistory()
    render(<Harness />)
    open()
    fireEvent.click(screen.getByRole("button", { name: "Motor" }))
    const suggestions = await screen.findByRole("group", { name: "Litros de otras veces de motor" })
    // El 40 se repite (2 veces) y va primero; el 38 después.
    expect(within(suggestions).getAllByRole("button").map((button) => button.textContent)).toEqual(["40 L", "38 L"])
    fireEvent.click(within(suggestions).getByRole("button", { name: "38 L" }))
    expect(liters()).toEqual({ "o-1": "38" })
    expect(within(suggestions).getByRole("button", { name: "38 L" }).getAttribute("aria-pressed")).toBe("true")
    expect((screen.getByLabelText("Litros de motor") as HTMLInputElement).value).toBe("38")
    // Lo escrito a mano sigue mandando.
    fireEvent.change(screen.getByLabelText("Litros de motor"), { target: { value: "41" } })
    expect(liters()).toEqual({ "o-1": "41" })
    expect(within(suggestions).getByRole("button", { name: "38 L" }).getAttribute("aria-pressed")).toBe("false")

    fireEvent.click(screen.getByRole("button", { name: "Transmisión" }))
    const transmission = await screen.findByRole("group", { name: "Litros de otras veces de transmisión" })
    fireEvent.click(within(transmission).getByRole("button", { name: "12,5 L" }))
    expect(liters()).toEqual({ "o-1": "41", "o-2": "12,5" })
  })

  it("sin historial de ese equipo no hay sugerencias: los litros se escriben a mano", async () => {
    await seedHistory()
    render(<Harness vehicleId="veh-otro" />)
    open()
    fireEvent.click(screen.getByRole("button", { name: "Motor" }))
    await waitFor(() => expect(screen.getByLabelText("Litros de motor")).toBeTruthy())
    expect(screen.queryByRole("group", { name: /Litros de otras veces/ })).toBeNull()
  })
})
