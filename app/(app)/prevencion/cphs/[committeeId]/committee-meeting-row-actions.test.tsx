// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const { markAgenda, toast } = vi.hoisted(() => ({
  markAgenda: vi.fn(),
  toast: { success: vi.fn(), error: vi.fn() },
}))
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
  markAgendaSentAction: markAgenda,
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
vi.mock("@/lib/toast", () => ({ toast }))
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }))

import { CommitteeDetail } from "./committee-detail"

beforeEach(() => vi.clearAllMocks())
afterEach(cleanup)

const meeting = (id: string, status: string, extra: Record<string, unknown> = {}) => ({
  id, code: `CPHS-2026-000${id}`, legacyCode: null, meetingType: "ordinary", scheduledFor: "2026-12-01T13:00:00.000Z", agenda: "Tabla", status,
  quorumReached: true, convened: 6, attended: 6, guests: 0, agreements: 0, agendaSentAt: null, sentToManagementAt: null, extraordinaryReason: null, version: 1,
  ...extra,
})

const member = {
  id: "m-1", workerName: "Pérez, Ana", representation: "company", seat: "titular", role: null, status: "active", hasFuero: false, sex: null,
  electedOn: null, workerId: "w-1", orientationCourseOn: null, orientationCoursePath: null,
}

function renderDetail(meetings: ReturnType<typeof meeting>[], suggestions: Array<{ id: string; reason: "accidente_grave"; sourceRef: string; createdAt: string }> = []) {
  return render(<CommitteeDetail
    committee={{ id: "c-1", name: "CPHS", status: "active", constitutedOn: "2026-01-01", mandateEndsOn: "2028-01-01", meetingDayOfMonth: null, dtRegisteredOn: null, dtRegistrationReference: null, version: 1 }}
    worksiteName="Faena" parity={{ valid: true, issues: [] }} parityNote={null} mandateExpired={false} cadence={{ monthsWithoutMeeting: 0, overdue: false }}
    members={[member]} meetings={meetings} eligibleWorkers={[]} assignees={[]} commissions={[]} canManage
    elections={[]} suggestions={suggestions} deliveries={[]} agreements={[]} orientationSessions={{}} workerOptions={[]} userId="u-1"
  />)
}

/** El menú de Radix no abre con un `click` sintético en jsdom: abre con teclado. */
function openMenu(name: RegExp) {
  const trigger = screen.getByRole("button", { name })
  trigger.focus()
  fireEvent.keyDown(trigger, { key: "Enter" })
}

describe("CPHS-3: una acción principal por fila de sesión (F56, TB4)", () => {
  it("la sesión convocada muestra «Cerrar acta» y el resto va al menú, con «Cancelar sesión» al final", async () => {
    renderDetail([meeting("1", "scheduled")])
    const row = within(screen.getByRole("row", { name: /CPHS-2026-0001/ }))
    // A la vista: sólo la principal y el «⋯».
    expect(row.getAllByRole("button").map((button) => button.getAttribute("aria-label") ?? button.textContent)).toEqual(["Cerrar acta", "Acciones de sesión CPHS-2026-0001"])
    expect(row.queryByRole("button", { name: "Agregar invitado" })).toBeNull()
    expect(row.queryByRole("button", { name: "Marcar tabla enviada" })).toBeNull()

    openMenu(/^Acciones de sesión CPHS-2026-0001/)
    const items = (await screen.findAllByRole("menuitem")).map((item) => item.textContent)
    expect(items).toEqual(["Marcar tabla enviada", "Agregar invitado", "Cancelar sesión"])
  })

  it("con la tabla ya enviada el menú no la ofrece otra vez", async () => {
    renderDetail([meeting("1", "scheduled", { agendaSentAt: "2026-11-30T10:00:00.000Z" })])
    openMenu(/^Acciones de sesión/)
    expect((await screen.findAllByRole("menuitem")).map((item) => item.textContent)).toEqual(["Agregar invitado", "Cancelar sesión"])
  })

  it("«Agregar invitado» y «Cancelar sesión» abren su cuadro desde el menú", async () => {
    renderDetail([meeting("1", "scheduled")])
    openMenu(/^Acciones de sesión/)
    fireEvent.click(await screen.findByRole("menuitem", { name: "Agregar invitado" }))
    expect(await screen.findByRole("dialog", { name: "Agregar invitado" })).toBeTruthy()
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" })
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())

    openMenu(/^Acciones de sesión/)
    fireEvent.click(await screen.findByRole("menuitem", { name: "Cancelar sesión" }))
    expect(await screen.findByRole("dialog", { name: "Cancelar CPHS-2026-0001" })).toBeTruthy()
  })

  it("«Marcar tabla enviada» avisa que quedó, y si falla lo dice (antes el error se perdía)", async () => {
    markAgenda.mockResolvedValueOnce({ ok: true })
    renderDetail([meeting("1", "scheduled")])
    openMenu(/^Acciones de sesión/)
    fireEvent.click(await screen.findByRole("menuitem", { name: "Marcar tabla enviada" }))
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Tabla marcada como enviada."))
    expect(markAgenda).toHaveBeenCalledWith({ meetingId: "1" })

    markAgenda.mockResolvedValueOnce({ ok: false, message: "La sesión cambió." })
    openMenu(/^Acciones de sesión/)
    fireEvent.click(await screen.findByRole("menuitem", { name: "Marcar tabla enviada" }))
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("La sesión cambió."))
  })

  it("la sesión cerrada sin entregar ofrece sólo «Entregar acta a gerencia»; entregada, ninguna acción", () => {
    renderDetail([meeting("2", "closed"), meeting("3", "closed", { sentToManagementAt: "2026-12-02T10:00:00.000Z" })])
    const pending = within(screen.getByRole("row", { name: /CPHS-2026-0002/ }))
    expect(pending.getAllByRole("button").map((button) => button.textContent)).toEqual(["Entregar acta a gerencia"])
    expect(within(screen.getByRole("row", { name: /CPHS-2026-0003/ })).queryAllByRole("button")).toHaveLength(0)
  })
})

describe("CPHS-3: la ficha pone lo que se decide primero", () => {
  it("las sesiones van antes que los integrantes y la orientación", () => {
    renderDetail([meeting("1", "scheduled")])
    const headings = screen.getAllByRole("heading", { level: 2 }).map((heading) => heading.textContent ?? "")
    const at = (pattern: RegExp) => headings.findIndex((text) => pattern.test(text))
    expect(at(/^Sesiones/)).toBeGreaterThanOrEqual(0)
    expect(at(/^Sesiones/)).toBeLessThan(at(/^Integrantes/))
    expect(at(/^Sesiones/)).toBeLessThan(at(/orientaci/i))
  })
})

describe("la ficha ofrece resolver la reunión extraordinaria al registrar una sesión realizada", () => {
  it("«Registrar sesión realizada» trae la sugerencia por decidir; sin ninguna no hay selector", async () => {
    const { unmount } = renderDetail([meeting("1", "scheduled")], [{ id: "s1", reason: "accidente_grave", sourceRef: "incident:inc-1", createdAt: "2026-12-01T15:00:00.000Z" }])
    fireEvent.click(screen.getByRole("button", { name: "Registrar sesión realizada" }))
    const dialog = await screen.findByRole("dialog", { name: "Registrar sesión realizada" })
    expect(within(dialog).getByRole("combobox", { name: /Reunión extraordinaria por decidir/ })).toHaveTextContent(/Accidente grave/)
    unmount()

    renderDetail([meeting("1", "scheduled")])
    fireEvent.click(screen.getByRole("button", { name: "Registrar sesión realizada" }))
    const plain = await screen.findByRole("dialog", { name: "Registrar sesión realizada" })
    expect(within(plain).queryByRole("combobox", { name: /Reunión extraordinaria por decidir/ })).toBeNull()
  })
})
