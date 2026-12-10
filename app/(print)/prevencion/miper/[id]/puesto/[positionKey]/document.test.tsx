// @vitest-environment jsdom
import { render, screen } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"

// El documento importa sólo tipos del servicio; se evita arrastrar la base de datos.
vi.mock("@/lib/services/miper/position-sheet", () => ({}))

import { MiperPositionDocument } from "./document"
import type { MiperPositionSheet } from "@/lib/services/miper/position-sheet"

const sheet = {
  matrixId: "mx-1", worksiteName: "Faena A", period: 2026, versionNumber: 2, approvedAt: "2026-06-10T12:00:00.000Z", sha256: "a".repeat(64), positionName: "Operador de grúa",
  entries: [{
    id: "e1", rowNumber: 3, hazard: "Carga suspendida", risk: "Caída de carga", probableDamage: "Aplastamiento", classification: "intolerable",
    controls: [{ id: "c1", hierarchy: "administrative", description: "Señalero en el izaje" }],
  }],
} as unknown as MiperPositionSheet

describe("MiperPositionDocument (RIE-08)", () => {
  it("muestra el puesto, la versión sellada y los riesgos con sus medidas", () => {
    render(<MiperPositionDocument sheet={sheet} companyName="Chome" />)
    expect(screen.getByText("Información por puesto: Operador de grúa")).toBeTruthy()
    expect(screen.getByText("2026 · v2")).toBeTruthy()
    expect(screen.getByText("Carga suspendida")).toBeTruthy()
    expect(screen.getByText("Caída de carga · Aplastamiento")).toBeTruthy()
    expect(screen.getByText(/Señalero en el izaje/)).toBeTruthy()
  })
})
