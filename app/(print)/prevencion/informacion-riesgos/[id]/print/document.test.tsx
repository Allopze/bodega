// @vitest-environment jsdom
import { render, screen } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"

// El documento importa sólo tipos del servicio; se evita arrastrar la base de datos.
vi.mock("@/lib/services/prevention-risk-information", () => ({}))

import { RiskInformationDocument } from "./document"
import type { RiskInformationDetail } from "@/lib/services/prevention-risk-information"

function record(over: Partial<RiskInformationDetail> = {}): RiskInformationDetail {
  return {
    id: "rir-1", workerId: "w-1", worksiteId: "ws-1", workerPositionId: null, riskPositionId: null, matrixId: "mx-1", matrixHashSha256: "e".repeat(64),
    reason: "ingreso", status: "firmado", dueOn: null, workStartedOn: "2026-12-01", workStartedSource: "talana",
    informedAt: "2026-12-09T15:00:00.000Z", informerUserId: "u-1", informerName: "Prevencionista Uno", informerRole: "Prevencionista de faena", medium: "presencial",
    contentSnapshot: null, sstEvaluationId: null, triggerRef: null, voidedAt: null, voidedByUserId: null, voidReason: null, createdByUserId: "u-1",
    createdAt: "2026-12-09T15:00:00.000Z", updatedAt: "2026-12-09T15:00:00.000Z",
    content: {
      version: 1,
      lugar: { worksiteName: "Faena A", address: "Camino km 4", positionName: "Operador de grúa" },
      riesgos: {
        linked: true, matrixVersion: 3, riskPositionName: "Operador de grúa",
        items: [{ hazard: "Carga suspendida", risk: "Caída de carga", probableDamage: "Aplastamiento", level: "intolerable", controls: ["Señalero"] }],
        emergencyPlan: { code: "PE-2026-0001", title: "Plan de emergencia Faena A", version: 2 },
      },
      pts: [{ documentId: "d1", title: "PTS izaje con grúa", internalCode: "PTS-01" }],
      sustancias: { delivered: true, notes: "HDS de diésel", items: [] },
      checks: { lugar: true, riesgos: true, pts: true, sustancias: true },
    },
    signatures: [
      { id: "s1", subjectType: "risk_information", subjectId: "rir-1", role: "trabajador", signerName: "Juana Pérez", signerWorkerId: "w-1", signerUserId: null, method: "pantalla", imagePath: "storage/signature-evidence/abc.png", imageSha256: "a".repeat(64), paperEvidencePath: null, unableReason: null, worksiteId: "ws-1", signedAt: "2026-12-09T15:01:00.000Z", capturedByUserId: "u-1", voidedAt: null, voidedByUserId: null, voidReason: null, createdAt: "2026-12-09T15:01:00.000Z" },
      { id: "s2", subjectType: "risk_information", subjectId: "rir-1", role: "informante", signerName: "Prevencionista Uno", signerWorkerId: null, signerUserId: "u-1", method: "no_pudo_firmar", imagePath: null, imageSha256: null, paperEvidencePath: null, unableReason: "Sin conexión al momento", worksiteId: "ws-1", signedAt: "2026-12-09T15:02:00.000Z", capturedByUserId: "u-1", voidedAt: null, voidedByUserId: null, voidReason: null, createdAt: "2026-12-09T15:02:00.000Z" },
    ],
    timing: "a_tiempo",
    workerName: "Juana Pérez", workerRut: "11111111-1", worksiteName: "Faena A",
    ...over,
  } as RiskInformationDetail
}

describe("RiskInformationDocument", () => {
  it("imprime los cuatro contenidos congelados, la MIPER usada y las firmas capturadas", () => {
    render(<RiskInformationDocument record={record()} companyName="Servicios Industriales Chome" />)
    expect(screen.getByText(/N°1 · Características del lugar/)).toBeTruthy()
    expect(screen.getByText(/N°2 · Riesgos y medidas del puesto/)).toBeTruthy()
    expect(screen.getByText("Carga suspendida")).toBeTruthy()
    expect(screen.getByText(/Plan de emergencia de la faena: Plan de emergencia Faena A/)).toBeTruthy()
    expect(screen.getByText(/PTS-01 · PTS izaje con grúa/)).toBeTruthy()
    expect(screen.getByText("HDS de diésel")).toBeTruthy()
    expect(screen.getByText(/Versión 3 · huella eeeeeeeeeeee/)).toBeTruthy()
    expect(screen.getByAltText("Firma de Juana Pérez").getAttribute("src")).toBe("/api/prevencion/firmas/abc.png")
    expect(screen.getByText(/Firma pendiente: Sin conexión al momento/)).toBeTruthy()
    expect(screen.queryByRole("alert")).toBeNull()
  })

  it("marca en rojo la entrega posterior al inicio de labores", () => {
    render(<RiskInformationDocument record={record({ timing: "despues_inicio" })} companyName="Chome" />)
    expect(screen.getByRole("alert").textContent).toMatch(/Entregada después del inicio de labores.*01-12-2026/)
  })

  it("un cargo sin puesto en la MIPER lo dice, y una firma que falta deja el espacio para firmar a mano", () => {
    const base = record()
    render(<RiskInformationDocument record={record({ content: { ...base.content!, riesgos: { ...base.content!.riesgos, linked: false, items: [], matrixVersion: null } }, signatures: [], status: "firma_pendiente" })} companyName="Chome" />)
    expect(screen.getByText(/no tiene puesto en la MIPER vigente/)).toBeTruthy()
    expect(screen.getByText(/La faena no tenía MIPER vigente/)).toBeTruthy()
    expect(screen.getByText(/sube el escaneo a la plataforma/)).toBeTruthy()
  })
})
