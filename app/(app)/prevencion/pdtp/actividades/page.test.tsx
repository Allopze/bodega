// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { cleanup, render, screen } from "@testing-library/react"
import { ShellHeaderProvider } from "@/components/layout/header-context"
import PdtpActivitiesPage from "./page"

const mock = vi.hoisted(() => ({
  program: { id: "prog-1", year: 2026, version: 1, title: "PDTP", status: "active", yearClosedAt: null as string | null, appliesToAllWorksites: true },
  worksites: [{ id: "ws-1", name: "Horcones", code: "H" }],
  permissions: [] as string[],
  table: vi.fn(),
  ownDeviations: vi.fn(async (_input: unknown) => ["dev-1"]),
  sheetView: vi.fn(),
}))

vi.mock("next/navigation", () => ({ redirect: vi.fn(), usePathname: () => "/", useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }), useSearchParams: () => new URLSearchParams() }))
vi.mock("@/lib/auth/can", () => ({
  requireAuth: async () => ({ user: { id: "u1", roles: ["prevencionista_faena"] } }),
  can: (_session: unknown, permission: string) => permission === "prevention:pdtp:view" || permission === "prevention:pdtp:execute" || mock.permissions.includes(permission),
}))
vi.mock("@/lib/auth/scope", () => ({ resolveWorksiteScope: () => ({ mode: "some", ids: mock.worksites.map((w) => w.id) }) }))
vi.mock("@/lib/auth/pdtp-registration", () => ({ pdtpRegistrationActorFromSession: () => ({ canRegisterAnyActivity: true }) }))
vi.mock("@/lib/services/pdtp/registration-authority", () => ({ listPdtpRegistrableActivityIds: async () => [] }))
vi.mock("@/lib/services/pdtp/scheduled-outcome-options", () => ({ listPdtpOccurrenceOutcomes: async () => [] }))
vi.mock("@/lib/services/prevention-pdtp", () => ({
  getActivePdtpProgram: async () => (mock.program.status === "active" ? mock.program : null),
  getPdtpAggregatedSheetViewByProgram: async () => null,
  getPdtpSheetViewByProgram: mock.sheetView,
  listPdtpProgramWorksites: async () => [],
  listPdtpProgramSheets: async () => [{ code: "pdtp_general", label: "General" }, { code: "pdtp_gruas", label: "Grúas" }],
  listPdtpPrograms: async () => [mock.program],
  listPdtpObjectives: async () => [],
  listPdtpActivityAssignees: async () => [],
  listOwnPdtpDeviationIds: mock.ownDeviations,
  resolveProgramWorksiteIds: (_members: unknown, _scope: unknown, ids: string[]) => ids,
}))
vi.mock("@/lib/services/ppa", () => ({ listScopedWorksites: async () => mock.worksites }))
vi.mock("@/lib/services/pdtp/operational-years", () => ({ getPdtpOperationalYears: async () => ({ primary: 2026, closing: null }) }))
vi.mock("@/lib/services/pdtp/management-report", () => ({ getPdtpActivityCounts: async () => ({}), pdtpActivityCountsLabel: () => "1 actividad" }))
vi.mock("../pdtp-sheet-table", () => ({ PdtpSheetTable: (props: Record<string, unknown>) => { mock.table(props); return <div /> } }))
vi.mock("./pdtp-activities-filters", () => ({ PdtpActivitiesFilters: () => null }))
vi.mock("../[programId]/create-pdtp-revision-button", () => ({ CreatePdtpRevisionButton: () => null }))

const open = async (query: Record<string, string> = {}) => render(await PdtpActivitiesPage({ searchParams: Promise.resolve(query) }), { wrapper: ShellHeaderProvider })

beforeEach(() => {
  mock.program.status = "active"
  mock.program.yearClosedAt = null
  mock.permissions = []
  mock.table.mockClear()
  mock.sheetView.mockReset()
  mock.sheetView.mockResolvedValue({ activities: [{ id: "a1" }], program: { year: 2026 } })
})
afterEach(cleanup)

describe("Actividades: cuándo se puede registrar", () => {
  it("con el programa vigente, ofrece registrar", async () => {
    await open()
    expect(mock.table).toHaveBeenLastCalledWith(expect.objectContaining({ canExecute: true }))
  })

  it("retirar un desvío se limita a los propios, salvo quien administra el programa", async () => {
    await open()
    expect(mock.ownDeviations).toHaveBeenCalledWith({ activityIds: ["a1"], year: 2026, userId: "u1" })
    expect(mock.table.mock.lastCall![0].ownDeviationIds).toEqual(["dev-1"])
    cleanup()
    mock.permissions = ["prevention:pdtp:override:manage"]
    await open()
    expect(mock.table.mock.lastCall![0].ownDeviationIds).toBeUndefined()
  })

  it("en borrador no ofrece registrar y lo dice", async () => {
    mock.program.status = "draft"
    await open()
    expect(mock.table).toHaveBeenLastCalledWith(expect.objectContaining({ canExecute: false }))
    expect(screen.getByText("Borrador: todavía no se registra.")).toBeTruthy()
  })

  it("quien administra el programa puede aquí lo mismo que en la ficha, mientras se admitan registros", async () => {
    mock.permissions = ["prevention:pdtp:program:manage"]
    await open()
    expect(mock.table).toHaveBeenLastCalledWith(expect.objectContaining({ canManageProgram: true }))
    mock.program.status = "draft"
    await open()
    expect(mock.table).toHaveBeenLastCalledWith(expect.objectContaining({ canManageProgram: false }))
  })

  it("con el año cerrado no ofrece registrar", async () => {
    mock.program.status = "closed"
    mock.program.yearClosedAt = "2027-01-10"
    await open()
    expect(mock.table).toHaveBeenLastCalledWith(expect.objectContaining({ canExecute: false }))
  })
})

describe("Actividades: la faena", () => {
  it("nombra la única faena", async () => {
    const { container } = await open()
    expect(container.textContent).toContain("Horcones")
    expect(screen.queryByText(/No tienes acceso/)).toBeNull()
  })

  it("avisa cuando se pidió una faena ajena, sin nombrarla", async () => {
    await open({ faena: "ws-ajena" })
    expect(screen.getByRole("status").textContent).toBe("No tienes acceso a la faena pedida: ves Horcones.")
  })
})

describe("Actividades: enlace a una actividad", () => {
  it("abre la hoja que la contiene cuando no está en la general", async () => {
    mock.sheetView.mockImplementation(async (_program: string, sheet: string) => ({ activities: sheet === "pdtp_gruas" ? [{ id: "a4" }] : [{ id: "a1" }], program: { year: 2026 } }))
    await open({ actividad: "a4", vista: "anual" })
    expect(mock.table).toHaveBeenLastCalledWith(expect.objectContaining({ sheetCode: "pdtp_gruas" }))
  })
})
