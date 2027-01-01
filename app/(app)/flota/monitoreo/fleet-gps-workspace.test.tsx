// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import type { FleetGpsPosition } from "@/lib/services/fleet-gps"

/**
 * Monitoreo GPS abierto desde la ficha: el equipo en la URL deja su posición
 * elegida en el mapa y en la lista, en vez de la flota entera sin señalar.
 */

const mocks = vi.hoisted(() => ({
  refresh: vi.fn(),
  push: vi.fn(),
}))

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: mocks.refresh, push: mocks.push, replace: vi.fn() }) }))
vi.mock("./use-gps-live-refresh", () => ({
  useGpsLiveRefresh: () => ({ refreshing: false, status: { onway: { kind: "ok" }, wialon: { kind: "ok" } } }),
}))
vi.mock("./actions", () => ({
  runOnwaySyncAction: vi.fn(),
  runWialonSyncAction: vi.fn(),
  saveOnwaySettingsAction: vi.fn(),
  clearOnwaySettingsAction: vi.fn(),
  saveWialonSettingsAction: vi.fn(),
  clearWialonSettingsAction: vi.fn(),
  testWialonConnectionAction: vi.fn(),
  linkGpsDeviceAction: vi.fn(),
  unlinkGpsDeviceAction: vi.fn(),
  excludeGpsDeviceAction: vi.fn(),
  restoreGpsDeviceAction: vi.fn(),
}))
vi.mock("./fleet-gps-map", () => ({
  FleetGpsMap: ({ selectedId }: { selectedId?: string | null }) => <div data-testid="mapa-gps">{selectedId ?? "ninguno"}</div>,
}))

Element.prototype.scrollIntoView = function scrollIntoView() {}

import { FleetGpsWorkspace } from "./fleet-gps-workspace"

const position = (over: Partial<FleetGpsPosition>) => ({
  id: "p1",
  vehicleId: "veh-1",
  plate: "AB1234",
  code: "KA-1",
  brand: "Volvo",
  model: "FH",
  typeName: "Camión",
  worksiteName: "Pacifico",
  latitude: -37.1,
  longitude: -73.15,
  speedKph: 0,
  headingDegrees: 0,
  ignition: true,
  ignitionKnown: true,
  sourceStatus: "A",
  gpsReportedAt: "2026-11-16T12:00:00.000Z",
  gprsReportedAt: null,
  gpsStatus: null,
  gprsStatus: null,
  movementState: null,
  odometer: null,
  odometerAt: null,
  hourMeter: null,
  hourMeterAt: null,
  meterProvider: null,
  fuelLevel: null,
  fuelLevelAt: null,
  driverName: null,
  gpsIsStale: false,
  observedAt: "2026-11-16T12:00:00.000Z",
  provider: "onway",
  providers: ["onway"],
  primaryProvider: "onway",
  sources: [],
  ...over,
}) as FleetGpsPosition

const baseProps = (positions: FleetGpsPosition[], initialVehicleId?: string | null) => ({
  positions,
  alerts: [],
  adminStatus: null,
  wialonStatus: null,
  gpsDevices: [],
  excludedDevices: [],
  linkableVehicles: [],
  initialVehicleId,
})

afterEach(() => { cleanup(); vi.clearAllMocks() })

describe("FleetGpsWorkspace: equipo inicial en la URL", () => {
  const positions = [
    position({ id: "p1", vehicleId: "veh-1", plate: "AB1234", code: "KA-1" }),
    position({ id: "p2", vehicleId: "veh-2", plate: "CD5678", code: "GR-2" }),
  ]

  it("con el equipo en la URL, el mapa y la lista parten en su posición", () => {
    render(<FleetGpsWorkspace {...baseProps(positions, "veh-1")} />)
    expect(screen.getByTestId("mapa-gps").textContent).toBe("p1")
    expect(screen.getByRole("button", { name: "Ubicar KA-1 en el mapa" }).getAttribute("aria-pressed")).toBe("true")
    expect(screen.getByRole("button", { name: "Ubicar GR-2 en el mapa" }).getAttribute("aria-pressed")).toBe("false")
  })

  it("con uno que no está entre las posiciones, ninguna queda elegida", () => {
    render(<FleetGpsWorkspace {...baseProps(positions, "veh-inexistente")} />)
    expect(screen.getByTestId("mapa-gps").textContent).toBe("ninguno")
    expect(screen.getByRole("button", { name: "Ubicar KA-1 en el mapa" }).getAttribute("aria-pressed")).toBe("false")
    expect(screen.getByRole("button", { name: "Ubicar GR-2 en el mapa" }).getAttribute("aria-pressed")).toBe("false")
  })
})
