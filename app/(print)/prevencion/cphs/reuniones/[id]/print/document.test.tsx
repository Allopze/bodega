// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

vi.mock("@/lib/services/prevention-cphs", () => ({ getCommitteeMinutesDocument: vi.fn() }))

import { CommitteeMinutesDocument, type MinutesDocumentData } from "./document"

afterEach(cleanup)

function data(status: string): MinutesDocumentData {
  return {
    meeting: { id: "m1", code: "CPHS-0001", status, meetingType: "ordinaria", extraordinaryReason: null, scheduledFor: "2026-12-20T13:00:00.000Z", heldAt: null, agenda: "Revisión de accidentes", minutes: null, quorumReached: false },
    committee: { id: "c1", name: "CPHS Cholguán" },
    worksiteName: "Faena Cholguán",
    attendance: [{ name: "Pérez, Ana", isGuest: false, representation: "workers", seat: "titular", role: "presidente", attended: false, excuseReason: null }],
    agreements: [],
    signatures: [],
  } as unknown as MinutesDocumentData
}

describe("acta impresa del comité", () => {
  it("una sesión convocada sale como formulario en blanco para firmar", () => {
    render(<CommitteeMinutesDocument data={data("scheduled")} companyName="Chome SpA" />)
    expect(screen.getByText("☐ Presente ☐ Ausente", { normalizer: (s) => s.replace(/\s+/g, " ") })).toBeInTheDocument()
    expect(screen.getByText("Desarrollo de la sesión")).toBeInTheDocument()
    expect(screen.queryByText("La sesión no registra acuerdos.")).not.toBeInTheDocument()
    expect(screen.getByText("Presidente del comité")).toBeInTheDocument()
  })

  it("una sesión cerrada sin acuerdos conserva el texto de siempre", () => {
    render(<CommitteeMinutesDocument data={data("closed")} companyName="Chome SpA" />)
    expect(screen.getByText("La sesión no registra acuerdos.")).toBeInTheDocument()
    expect(screen.queryByText("Desarrollo de la sesión")).not.toBeInTheDocument()
  })
})
