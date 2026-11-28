// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"
import type { OperationalGpsCross } from "@/lib/services/operational-control"
import { GpsCrossChecks } from "./gps-cross-checks"

afterEach(cleanup)

const data: OperationalGpsCross = {
  totalVehicles: 10,
  reporting24h: 8,
  withoutReport24h: 2,
  byProvider: { onway: 4, wialon: 4, both: 0 },
  meterMismatches: 0,
  fuelPerformance: { calculated: 6, insufficient: 4 },
  maintenance: { overdue: 0, upcoming: 0, estimated: 0 },
  purchases: { calculated: 0, insufficient: 10 },
  prevention: { overdueCapaAssets: 0, overdueCapaTotal: 0, operatingWithOverdueCapa: 0 },
}

function renderCostRow(degradedSources: string[]) {
  render(
    <GpsCrossChecks
      data={data}
      period={{ from: "2026-08-01", to: "2026-10-31" }}
      canViewFuel={false}
      canViewMaintenance={false}
      canViewPurchaseCosts
      canViewCosts
      canViewCapa={false}
      canViewInspections={false}
      degradedSources={degradedSources}
    />,
  )
}

describe("GpsCrossChecks: costo por km u hora (PAN-11)", () => {
  it("sin fuentes degradadas, la falta de cifra se explica por cobertura GPS", () => {
    renderCostRow([])

    expect(screen.getByText(/10 sin cobertura GPS suficiente/)).toBeTruthy()
  })

  it("si falló la consulta de compras, lo dice y no culpa al GPS", () => {
    renderCostRow(["compras"])

    expect(screen.getByText(/No se pudo consultar: compras\./)).toBeTruthy()
    expect(screen.queryByText(/cobertura GPS suficiente/)).toBeNull()
    expect(screen.queryByText(/serie de medidores GPS/)).toBeNull()
  })

  it("nombra todas las fuentes degradadas que alimentan la cifra", () => {
    renderCostRow(["combustible", "medidores GPS", "documentos de flota"])

    expect(screen.getByText(/No se pudo consultar: medidores GPS, combustible\./)).toBeTruthy()
  })
})
