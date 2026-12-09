// @vitest-environment jsdom

import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { RiohsFilingCard, type RiohsFilingCardFiling } from "./riohs-filing-card"

vi.mock("../actions", () => ({
  saveRiohsConsultationAction: vi.fn(),
  saveRiohsObservationsAction: vi.fn(),
  saveRiohsDtFilingAction: vi.fn(),
  saveRiohsReviewAction: vi.fn(),
}))

afterEach(() => cleanup())

const filing: RiohsFilingCardFiling = {
  consultationSentOn: "2026-12-01",
  consultationRecipients: ["cphs_delegado", "sindicatos"],
  consultationMedium: "correo_electronico",
  observationsDueOn: "2026-12-11",
  observationsSummary: null,
  observationsResolution: null,
  effectiveFrom: "2026-12-15",
  dtFiledOn: null,
  dtFilingReference: null,
  dtEvidencePath: null,
  nextReviewDueOn: "2027-01-10",
}

describe("RiohsFilingCard", () => {
  it("lista los cuatro pasos con su estado", () => {
    render(<RiohsFilingCard documentId="sdoc-1" versionNumber={3} filing={filing} today="2026-12-20" canEdit={false} />)
    expect(screen.getByRole("heading", { name: /Tramitación del reglamento · versión 3/ })).toBeTruthy()
    for (const title of [/1\. Remisión para observaciones/, /2\. Observaciones/, /3\. Ingreso a la Dirección del Trabajo/, /4\. Próxima revisión anual/]) {
      expect(screen.getByRole("heading", { name: title })).toBeTruthy()
    }
    // Remisión hecha; observaciones vencidas sin resultado; ingreso pendiente; revisión por vencer.
    expect(screen.getAllByText("Listo")).toHaveLength(1)
    expect(screen.getAllByText("Atención")).toHaveLength(2)
    expect(screen.getAllByText("Pendiente")).toHaveLength(1)
  })

  it("muestra las fechas calculadas y advierte que rige antes de los 30 días", () => {
    render(<RiohsFilingCard documentId="sdoc-1" versionNumber={3} filing={filing} today="2026-12-20" canEdit={false} />)
    expect(screen.getByText("Observaciones hasta:")).toBeTruthy()
    expect(screen.getByText("11-12-2026")).toBeTruthy()
    // 1 dic + 30 días.
    expect(screen.getByText("31-12-2026")).toBeTruthy()
    expect(screen.getByText("Rige antes de los 30 días de remisión (art. 57 DS 44).")).toBeTruthy()
  })

  it("alerta cuando la revisión anual vence dentro de 30 días", () => {
    render(<RiohsFilingCard documentId="sdoc-1" versionNumber={3} filing={filing} today="2026-12-20" canEdit={false} />)
    expect(screen.getByText("La revisión vence en 21 día(s)")).toBeTruthy()
  })

  it("sin remisión, las observaciones esperan y el ingreso aclara que vale también para la SEREMI", () => {
    render(<RiohsFilingCard documentId="sdoc-1" versionNumber={1} filing={null} today="2026-12-20" canEdit={false} />)
    expect(screen.getByText("Todavía no se registra la remisión.")).toBeTruthy()
    expect(screen.getByText(/vale también como ingreso en la SEREMI de Salud/)).toBeTruthy()
    expect(screen.queryByRole("button", { name: /Guardar/ })).toBeNull()
  })

  it("quien puede editar ve los formularios, y las observaciones quedan bloqueadas hasta la remisión", () => {
    render(<RiohsFilingCard documentId="sdoc-1" versionNumber={1} filing={null} today="2026-12-20" canEdit />)
    expect(screen.getByRole("button", { name: "Guardar remisión" })).toBeTruthy()
    expect(screen.getByRole("button", { name: "Guardar ingreso" })).toBeTruthy()
    expect(screen.getByRole("button", { name: "Guardar fecha" })).toBeTruthy()
    expect(screen.queryByRole("button", { name: "Guardar observaciones" })).toBeNull()
    expect(screen.getByText("Registra primero la remisión.")).toBeTruthy()
  })
})
