// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

vi.mock("../actions", () => ({
  addCommitteeMemberAction: vi.fn(),
  addMeetingGuestAction: vi.fn(),
  adoptOrientationSessionAction: vi.fn(),
  assignCommissionMemberAction: vi.fn(),
  cancelCommitteeMeetingAction: vi.fn(),
  closeCommitteeMeetingAction: vi.fn(),
  createCommissionAction: vi.fn(),
  dismissMeetingSuggestionAction: vi.fn(),
  dissolveCommitteeAction: vi.fn(),
  markAgendaSentAction: vi.fn(),
  markMinutesSentToManagementAction: vi.fn(),
  recordCommitteeDtRegistrationAction: vi.fn(),
  recordCommitteeElectionAction: vi.fn(),
  recordCommitteeParityNoteAction: vi.fn(),
  recordMemberOrientationCourseAction: vi.fn(),
  registerCommitteeDeliveryAction: vi.fn(),
  replaceCommitteeMemberAction: vi.fn(),
  resignCommitteeMemberAction: vi.fn(),
  scheduleCommitteeMeetingAction: vi.fn(),
}))
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }))

import { CommitteeDetail } from "./committee-detail"

afterEach(cleanup)

const meeting = (id: string, status: string) => ({
  id, code: `CPHS-2026-000${id}`, legacyCode: null, meetingType: "ordinary", scheduledFor: "2026-12-01T13:00:00.000Z", agenda: "Tabla", status,
  quorumReached: true, convened: 6, attended: 6, guests: 0, agreements: 0, agendaSentAt: null, sentToManagementAt: null, extraordinaryReason: null, version: 1,
})

function renderDetail(canManage: boolean) {
  return render(<CommitteeDetail
    committee={{ id: "c-1", name: "CPHS", status: "active", constitutedOn: "2026-01-01", mandateEndsOn: "2028-01-01", meetingDayOfMonth: null, dtRegisteredOn: null, dtRegistrationReference: null, version: 1 }}
    worksiteName="Faena" parity={{ valid: true, issues: [] }} parityNote={null} mandateExpired={false} cadence={{ monthsWithoutMeeting: 0, overdue: false }}
    members={[]} meetings={[meeting("1", "scheduled"), meeting("2", "closed")]} eligibleWorkers={[]} assignees={[]} commissions={[]} canManage={canManage}
    elections={[]} suggestions={[]} deliveries={[]} agreements={[]} orientationSessions={{}} workerOptions={[]}
  />)
}

describe("acta imprimible desde la ficha", () => {
  it("la sesión convocada ofrece imprimir para firmar y la cerrada, ver el acta; ambas al mismo impreso", () => {
    renderDetail(false)
    expect(screen.getByRole("link", { name: "Imprimir acta para firmar" })).toHaveAttribute("href", "/prevencion/cphs/reuniones/1/print")
    expect(screen.getByRole("link", { name: "Ver acta" })).toHaveAttribute("href", "/prevencion/cphs/reuniones/2/print")
  })

  it("al cerrar el acta se pide teclear lo mismo que quedó en el papel", () => {
    renderDetail(true)
    fireEvent.click(screen.getByRole("button", { name: "Cerrar acta" }))
    expect(screen.getByText("Mínimo 20 caracteres. Teclea lo mismo que quedó en el papel.")).toBeInTheDocument()
  })
})
