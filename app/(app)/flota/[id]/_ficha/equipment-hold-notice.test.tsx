// @vitest-environment jsdom
import type * as React from "react"
import type { Session } from "next-auth"
import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

/** CTL-02: la ficha del equipo avisa del paro «No operar» abierto por Prevención. */

const mocks = vi.hoisted(() => ({ view: vi.fn() }))

vi.mock("next/link", () => ({ default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a> }))
vi.mock("@/lib/services/prevention-equipment-holds", () => ({
  getEquipmentHoldView: (...args: unknown[]) => mocks.view(...args),
  EQUIPMENT_HOLD_SOURCE_LABEL: { inspection_finding: "Falla en chequeo o inspección", imminent_risk: "Riesgo grave e inminente", manual: "Paro manual" },
}))

const { VehicleFichaEquipmentHold } = await import("./equipment-hold-notice")

const session = (permissions: string[]) => ({ user: { id: "u1", permissions, isGlobal: true, worksiteIds: [] } }) as unknown as Session
const hold = (source: string) => ({ id: "h1", vehicleId: "veh-1", source, sourceRef: "f1", reason: "Frenos: No cumple", heldAt: "2026-12-09T12:30:00.000Z" })

beforeEach(() => mocks.view.mockReset())
afterEach(cleanup)

describe("VehicleFichaEquipmentHold", () => {
  it("sin paro abierto no muestra nada", async () => {
    mocks.view.mockResolvedValue(null)
    expect(await VehicleFichaEquipmentHold({ vehicleId: "veh-1", session: session([]) })).toBeNull()
    expect(mocks.view).toHaveBeenCalledWith("veh-1")
  })

  it("con paro avisa «No operar», el origen, el motivo y las OT abiertas", async () => {
    mocks.view.mockResolvedValue({ hold: hold("inspection_finding"), runId: "run-1", runCode: "INSP-0007", openWorkOrders: [{ id: "ot1", folio: "OT-1", status: "abierta" }] })
    render(await VehicleFichaEquipmentHold({ vehicleId: "veh-1", session: session(["prevention:inspections:view"]) }) as React.ReactElement)
    const alert = screen.getByRole("alert")
    expect(alert).toHaveTextContent("No operar este equipo")
    expect(alert).toHaveTextContent("Falla en chequeo o inspección. Frenos: No cumple")
    expect(alert).toHaveTextContent("Tiene 1 OT correctiva abierta.")
    expect(screen.getByRole("link", { name: /Ver inspección INSP-0007/ })).toHaveAttribute("href", "/prevencion/inspecciones/run-1")
  })

  it("sin permiso de inspecciones no enlaza a la inspección", async () => {
    mocks.view.mockResolvedValue({ hold: hold("inspection_finding"), runId: "run-1", runCode: "INSP-0007", openWorkOrders: [] })
    render(await VehicleFichaEquipmentHold({ vehicleId: "veh-1", session: session(["flota:view"]) }) as React.ReactElement)
    expect(screen.queryByRole("link")).toBeNull()
    expect(screen.getByRole("alert")).toHaveTextContent("Se libera con firma desde una inspección del equipo.")
  })

  it("un paro por riesgo inminente no tiene inspección de origen", async () => {
    mocks.view.mockResolvedValue({ hold: hold("imminent_risk"), runId: null, runCode: null, openWorkOrders: [] })
    render(await VehicleFichaEquipmentHold({ vehicleId: "veh-1", session: session(["prevention:inspections:view"]) }) as React.ReactElement)
    expect(screen.getByRole("alert")).toHaveTextContent("Riesgo grave e inminente")
    expect(screen.queryByRole("link")).toBeNull()
  })
})
