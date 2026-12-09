// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

vi.mock("@/lib/services/prevention-permits", () => ({ getPermitPrintData: vi.fn() }))
vi.mock("@/lib/services/system-settings", () => ({ ADMIN_ORGANIZATION_LABEL: { achs: "ACHS", mutual: "Mutual de Seguridad CChC", ist: "IST", isl: "ISL" } }))

import { PermitPrintDocument, type PermitPrintData } from "./document"

afterEach(cleanup)

function data(over: Record<string, unknown> = {}): PermitPrintData {
  return {
    permit: {
      id: "p1", code: "PT-2026-0001", status: "active", taskDescription: "Cambio de luminarias sobre 1,8 m.",
      location: "Nave de mantención", plannedStartAt: "2026-12-09T13:00:00.000Z", plannedEndAt: "2026-12-09T21:00:00.000Z",
      extendedUntilAt: null, approvedAt: "2026-12-09T12:00:00.000Z", activatedAt: "2026-12-09T13:05:00.000Z", closedAt: null,
      suspensionReason: null, closureSummary: null, rejectionReason: null, cancellationReason: null,
    },
    typeName: "Trabajo en altura", typeCode: "ALT", typeCategory: "altura",
    worksiteName: "Faena Cholguán", supervisorName: "Marta Díaz", requesterName: "Pedro Rojas",
    approverName: "Jefe de Prevención", activatorName: "Marta Díaz", closerName: null,
    adminOrganization: "achs",
    company: { name: "Chome SpA", rut: "76.000.000-0" },
    links: {
      risks: [{ id: "r1", hazard: "Caída de altura", levelLabel: "Intolerable", isPrimary: true }],
      pts: { id: "d1", title: "PTS trabajo en altura", internalCode: "PTS-ALT-01" },
    },
    jsaSteps: [{ stepOrder: 1, stepDescription: "Instalar la línea de vida", hazards: ["Caída"], controls: ["Arnés certificado"], residualRisk: "medium" }],
    controls: [
      { id: "c1", description: "Plan de rescate definido", isMandatory: true, verified: true, notApplicableReason: null },
      { id: "c2", description: "Extintor al alcance", isMandatory: true, verified: false, notApplicableReason: null },
    ],
    isolations: [], measurements: [],
    crew: [{ id: "m1", workerId: "w1", workerFirstName: "Ana", workerLastName: "Pérez", role: "executor", acknowledgedAt: "2026-12-09T12:30:00.000Z" }],
    competence: { rows: [{ workerId: "w1", label: "Pérez, Ana", art16: { label: "Curso vigente", tone: "ok" }, license: null, warnings: [] }], blockers: [] },
    liftingPlan: null,
    ...over,
  } as unknown as PermitPrintData
}

describe("impreso del permiso de trabajo", () => {
  it("identifica la empresa, la faena, el tipo, quién autoriza y la vigencia", () => {
    render(<PermitPrintDocument data={data()} qrSvg={null} fichaUrl="http://localhost/prevencion/permisos/p1" />)
    expect(screen.getByText("Chome SpA")).toBeTruthy()
    expect(screen.getByText(/Permiso de trabajo · Trabajo en altura/)).toBeTruthy()
    expect(screen.getAllByText("PT-2026-0001").length).toBeGreaterThan(0)
    expect(screen.getByText(/RUT 76.000.000-0/)).toBeTruthy()
    expect(screen.getByText(/Organismo administrador: ACHS/)).toBeTruthy()
    expect(screen.getByText(/Jefe de Prevención/)).toBeTruthy()
  })

  it("lista los peligros de la MIPER, el PTS, el AST, los controles y la cuadrilla con su acuse", () => {
    render(<PermitPrintDocument data={data()} qrSvg={null} fichaUrl="http://localhost/x" />)
    expect(screen.getByText(/Caída de altura \(principal\)/)).toBeTruthy()
    expect(screen.getByText(/PTS-ALT-01 · PTS trabajo en altura/)).toBeTruthy()
    expect(screen.getByText("Instalar la línea de vida")).toBeTruthy()
    const controls = screen.getByRole("heading", { name: "Controles" }).closest("section")!
    expect(within(controls).getByText("Plan de rescate definido")).toBeTruthy()
    expect(within(controls).getByText("Verificado")).toBeTruthy()
    expect(within(controls).getByText("Pendiente")).toBeTruthy()
    const crew = screen.getByRole("heading", { name: "Cuadrilla y acuses" }).closest("section")!
    expect(within(crew).getByText("Pérez, Ana")).toBeTruthy()
    expect(within(crew).getByText(/Curso vigente/)).toBeTruthy()
  })

  it("lleva la marca de listo para PDF y el QR a la ficha cuando hay dirección pública", () => {
    const { container } = render(<PermitPrintDocument data={data()} qrSvg="<svg data-qr></svg>" fichaUrl="http://localhost/prevencion/permisos/p1" />)
    expect(container.querySelector("[data-print-ready]")).not.toBeNull()
    expect(container.querySelector("svg[data-qr]")).not.toBeNull()
    expect(screen.getByRole("img", { name: /QR a la ficha/ })).toBeTruthy()
    expect(screen.getByText(/http:\/\/localhost\/prevencion\/permisos\/p1/)).toBeTruthy()
  })

  it("en un permiso de izaje imprime el plan", () => {
    const liftingPlan = {
      craneDescription: "Grúa móvil 25 t", craneIdentifier: "GR-25", loadWeightKg: 1200, riggingWeightKg: 80,
      radiusM: 9, chartCapacityKg: 4000, maxWindKmh: 30, hasAnemometer: true, powerLinesNearby: true, powerLineClearanceM: 6,
    }
    render(<PermitPrintDocument data={data({ typeCategory: "izaje", liftingPlan })} qrSvg={null} fichaUrl="http://localhost/x" />)
    const section = screen.getByRole("heading", { name: "Plan de izaje" }).closest("section")!
    expect(within(section).getByText(/Grúa móvil 25 t \(GR-25\)/)).toBeTruthy()
    expect(within(section).getByText(/30 km\/h \(con anemómetro\)/)).toBeTruthy()
    expect(within(section).getByText(/Sí, a 6 m/)).toBeTruthy()
  })

  it("sin plan de izaje ni mediciones no imprime esas secciones", () => {
    render(<PermitPrintDocument data={data()} qrSvg={null} fichaUrl="http://localhost/x" />)
    expect(screen.queryByRole("heading", { name: "Plan de izaje" })).toBeNull()
    expect(screen.queryByRole("heading", { name: "Mediciones" })).toBeNull()
  })
})
