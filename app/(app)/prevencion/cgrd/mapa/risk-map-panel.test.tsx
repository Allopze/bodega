// @vitest-environment jsdom
/**
 * El marcador se ubica con un clic sobre el plano, y esa posición se calcula con
 * dos decimales (`handleClick`: `Math.round(pct * 10_000) / 100`). Los campos de
 * posición declaraban `step={0.5}`, así que cualquier punto fuera de los medios
 * puntos quedaba con `stepMismatch`: el navegador bloqueaba el envío del
 * formulario y «Ubicar» no hacía nada, sin mensaje. Por eso el input acepta
 * cualquier valor del rango (`step="any"`) y los límites viven en `min`/`max`.
 */
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({ addRiskMapMarker: vi.fn() }))

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => "/prevencion/cgrd/mapa",
}))
// La hoja «Catalogar»/las acciones de servidor no se ejercitan aquí: sólo importa
// que el formulario pueda enviarse.
vi.mock("./actions", () => ({
  addRiskMapMarkerAction: mocks.addRiskMapMarker,
  removeRiskMapMarkerAction: vi.fn(),
  confirmRiskMapUpToDateAction: vi.fn(),
}))

const { RiskMapPanel } = await import("./risk-map-panel")

const PROPS = {
  worksites: [{ id: "ws-e2e", name: "Faena E2E" }],
  layouts: [{
    worksiteId: "ws-e2e",
    worksiteName: "Faena E2E",
    layoutId: "riskmaplayout-e2e",
    imagePath: "plano-e2e.png",
    title: "Planta principal E2E",
    miperVersionId: null,
    miperVersionNumber: null,
    miperVersionApprovedAt: null,
    createdAt: "2026-12-12T00:00:00.000Z",
    updatedAt: "2026-12-12T00:00:00.000Z",
    markers: [],
  }],
  entriesByWorksite: {
    "ws-e2e": [{ id: "riskentry-e2e", hazard: "Caída de altura E2E", riskLevel: "high", group: "Proceso E2E" }],
  },
  miperByWorksite: { "ws-e2e": { hasPublished: true, versionId: "v1", versionNumber: 1, approvedAt: "2026-12-01" } },
  canEdit: true,
}

afterEach(cleanup)

describe("mapa de riesgos — posición del marcador", () => {
  beforeEach(() => vi.clearAllMocks())

  it("acepta posiciones con decimales, como las que produce el clic sobre el plano", () => {
    render(<RiskMapPanel {...PROPS} />)

    fireEvent.click(screen.getByRole("button", { name: "Ubicar un riesgo" }))
    const dialogo = screen.getByRole("dialog", { name: "Ubicar marcador" })
    const horizontal = within(dialogo).getByLabelText("Posición horizontal (%)")
    const vertical = within(dialogo).getByLabelText("Posición vertical (%)")

    expect(horizontal).toHaveAttribute("step", "any")
    expect(vertical).toHaveAttribute("step", "any")
    // El rango no se pierde: 0 es el borde y 100 el otro.
    expect(horizontal).toHaveAttribute("min", "0")
    expect(horizontal).toHaveAttribute("max", "100")

    // Un punto real del plano (no múltiplo de 0,5) tiene que poder guardarse.
    fireEvent.change(horizontal, { target: { value: "50.13" } })
    fireEvent.change(vertical, { target: { value: "50.01" } })
    expect(horizontal).toHaveValue(50.13)
    expect(vertical).toHaveValue(50.01)
  })
})
