// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

vi.mock("../actions", () => ({
  recordCommitteeElectionAction: vi.fn(),
  recordCommitteeDtRegistrationAction: vi.fn(),
  recordMemberOrientationCourseAction: vi.fn(),
  adoptOrientationSessionAction: vi.fn(),
  dismissMeetingSuggestionAction: vi.fn(),
  registerCommitteeDeliveryAction: vi.fn(),
  scheduleCommitteeMeetingAction: vi.fn(),
}))

import { CommitteeElectionSection, type ElectionInfo } from "./committee-election"
import { CommitteeOrientationSection, type OrientationMember } from "./committee-orientation"
import { CommitteeSuggestions } from "./committee-suggestions"
import { CommitteeFunctionsChecklist } from "./committee-functions"
import { CommitteeReceivedDocuments } from "./committee-received-documents"

afterEach(cleanup)

const election = (over: Partial<ElectionInfo> = {}): ElectionInfo => ({
  id: "e-1", heldOn: "2026-03-02", minutesPath: "storage/cphs-evidence/acta.pdf", eligibleVoters: 30, votesCast: 25, results: [],
  dtRegistrationDueOn: "2026-03-23", dtRegisteredOn: null, dtReference: null,
  dtAssessment: { status: "vencido", label: "Plazo vencido", businessDaysLeft: -3, tone: "danger" },
  ...over,
})

describe("registro del acta en la DT", () => {
  it("muestra la fecha límite y la alerta en rojo cuando venció", () => {
    render(<CommitteeElectionSection committeeId="c-1" elections={[election()]} legacyDtRegisteredOn={null} legacyDtReference={null} eligibleWorkers={[]} canManage active />)
    const alert = screen.getByRole("alert")
    expect(alert).toHaveTextContent("Registrar el acta en la DT antes del")
    expect(alert).toHaveTextContent("venció")
    expect(screen.getByRole("button", { name: "Registrar en la DT" })).toBeInTheDocument()
  })

  it("con un vencimiento que no es fecha válida no inventa días ni «null»: lo dice y sigue ofreciendo registrar", () => {
    render(<CommitteeElectionSection
      committeeId="c-1"
      elections={[election({ dtRegistrationDueOn: "demo-1", dtAssessment: { status: "sin_plazo", label: "Plazo sin fecha válida", businessDaysLeft: null, tone: "warning" } })]}
      legacyDtRegisteredOn={null} legacyDtReference={null} eligibleWorkers={[]} canManage active
    />)
    const status = screen.getByRole("status")
    expect(status).toHaveTextContent("Registrar el acta en la DT")
    expect(status).not.toHaveTextContent("antes del")
    expect(status).toHaveTextContent("no es válida")
    expect(status).not.toHaveTextContent(/Quedan|venció/)
    expect(screen.getByText("Plazo sin fecha válida")).toBeInTheDocument()
    expect(screen.getByText("Sin fecha de vencimiento válida")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Registrar en la DT" })).toBeInTheDocument()
  })

  it("registrada en plazo no alerta y sin gestión no ofrece botones", () => {
    render(<CommitteeElectionSection
      committeeId="c-1"
      elections={[election({ dtRegisteredOn: "2026-03-20", dtReference: "DT-77", dtAssessment: { status: "en_plazo", label: "Registrado en plazo", businessDaysLeft: null, tone: "success" } })]}
      legacyDtRegisteredOn={null} legacyDtReference={null} eligibleWorkers={[]} canManage={false} active
    />)
    expect(screen.queryByRole("alert")).toBeNull()
    expect(screen.getByText("Registrado en plazo")).toBeInTheDocument()
    expect(screen.queryByRole("button")).toBeNull()
  })
})

describe("curso de orientación", () => {
  const member: OrientationMember = { id: "m-1", workerName: "Pérez, Ana", representation: "workers", seat: "titular", electedOn: "2020-01-01", orientationCourseOn: "2020-02-01", orientationCoursePath: null, session: null }

  it("la fecha sin certificado no marca cumplido", () => {
    render(<CommitteeOrientationSection members={[member]} constitutedOn="2020-01-01" canManage active />)
    expect(screen.getAllByText("Atrasado").length).toBeGreaterThan(0)
    expect(screen.queryByText("Cumplido")).toBeNull()
  })

  it("con sesión de Capacitación ofrece usarla como respaldo", () => {
    render(<CommitteeOrientationSection members={[{ ...member, session: { sessionId: "s-1", title: "Orientación", endsOn: "2026-02-03" } }]} constitutedOn="2020-01-01" canManage active />)
    expect(screen.getAllByRole("button", { name: /Usar sesión del/ }).length).toBeGreaterThan(0)
  })
})

describe("sugerencias de reunión extraordinaria", () => {
  it("lista el motivo, ofrece citar y descartar con motivo", () => {
    render(<CommitteeSuggestions committeeId="c-1" canManage active suggestions={[{ id: "sg-1", reason: "accidente_grave", sourceRef: "incident:ev-1", createdAt: "2026-08-10T12:00:00.000Z" }]} />)
    expect(screen.getByText("Accidente grave")).toBeInTheDocument()
    expect(screen.getByText(/Incidente reportado/)).toBeInTheDocument()
    expect(screen.queryByText(/incident:ev-1/)).toBeNull()
    expect(screen.getByRole("button", { name: "Citar reunión" })).toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: "Descartar" }))
    const dialog = screen.getByRole("dialog", { name: "Descartar la reunión extraordinaria" })
    expect(within(dialog).getByRole("button", { name: "Descartar" })).toBeDisabled()
  })

  it("sin sugerencias no pinta nada", () => {
    const { container } = render(<CommitteeSuggestions committeeId="c-1" canManage active suggestions={[]} />)
    expect(container).toBeEmptyDOMElement()
  })
})

describe("documentación y funciones", () => {
  it("el vacío de documentación ofrece registrar la entrega", () => {
    render(<CommitteeReceivedDocuments committeeId="c-1" deliveries={[]} canManage active />)
    expect(screen.getByRole("button", { name: "Registrar entrega" })).toBeInTheDocument()
  })

  it("las funciones del art. 47 ya no llevan notas internas y enlazan a su pantalla", () => {
    render(<CommitteeFunctionsChecklist committeeId="c-1" />)
    expect(screen.queryByText("Verificar")).not.toBeInTheDocument()
    expect(screen.getByRole("link", { name: "Registrar en un acta" })).toHaveAttribute("href", "/prevencion/cphs/c-1#sesiones")
    expect(screen.getByRole("link", { name: "Ir a Incidentes" })).toHaveAttribute("href", "/prevencion/incidentes")
  })
})
