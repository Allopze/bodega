// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { cleanup, render, screen } from "@testing-library/react"
import { ShellHeaderProvider } from "@/components/layout/header-context"
import PdtpManagementReportPage from "./page"

const mock = vi.hoisted(() => ({ canView: true, report: vi.fn(), redirect: vi.fn((url: string) => { throw new Error(url) }) }))

vi.mock("next/navigation", () => ({ redirect: mock.redirect, notFound: vi.fn(), useRouter: () => ({ replace: vi.fn(), push: vi.fn() }), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }))
vi.mock("@/lib/auth/can", () => ({ requireAuth: async () => ({ user: { id: "u1" } }), can: () => mock.canView }))
vi.mock("@/lib/auth/scope", () => ({ resolveWorksiteScope: () => ({ mode: "some", ids: ["ws-1"] }) }))
vi.mock("@/lib/services/prevention-pdtp", () => ({
  getPdtpProgram: async () => ({ id: "prog-1", title: "PDTP 2026", year: 2026 }),
  getPdtpManagementReport: mock.report,
}))
vi.mock("@/lib/services/pdtp", () => ({ listAccessiblePdtpProgramWorksites: async () => [{ id: "ws-1", name: "Horcones" }] }))
vi.mock("@/lib/services/pdtp/management-report", () => ({
  getPdtpActivityIdsByNumber: async () => new Map([[7, "act-7"]]),
  pdtpActivityCountsLabel: () => "1 actividad",
}))

const open = async (query: Record<string, string> = {}) => render(await PdtpManagementReportPage({
  params: Promise.resolve({ programId: "prog-1" }),
  searchParams: Promise.resolve(query),
}), { wrapper: ShellHeaderProvider })

beforeEach(() => {
  mock.canView = true
  mock.report.mockReset()
  mock.report.mockResolvedValue({
    programId: "prog-1", year: 2026, counts: {}, responsibleOptions: [], activityOptions: [], indicatorDefinitions: [],
    activities: [{ activityNumber: 7, activity: "Charla", planned: 1, executed: 0, percent: 0, meetsTarget: false, retired: false, responsibles: [], deviations: { notPerformed: 0, notApplicable: 0, reprogrammed: 0 } }],
  })
})
afterEach(cleanup)

describe("Reporte de gestión", () => {
  it("«Ver registros» lleva a esa actividad", async () => {
    await open()
    const links = screen.getAllByRole("link", { name: "Ver registros de la actividad N°7" })
    expect(links).toHaveLength(2)
    for (const link of links) {
      const url = new URL(link.getAttribute("href")!, "https://x.test")
      expect(url.pathname).toBe("/prevencion/pdtp/actividades")
      expect(Object.fromEntries(url.searchParams)).toEqual({ programa: "prog-1", anio: "2026", faena: "ws-1", vista: "anual", actividad: "act-7" })
    }
  })

  it("nombra la única faena y avisa si se pidió otra", async () => {
    const { container } = await open({ faena: "ws-ajena" })
    expect(container.textContent).toContain("Faena Horcones.")
    expect(screen.getByRole("status").textContent).toBe("No tienes acceso a la faena pedida: ves Horcones.")
  })

  it("ordena un rango de meses al revés y lo dice", async () => {
    await open({ desde: "12", hasta: "1" })
    expect(mock.report).toHaveBeenCalledWith(expect.objectContaining({ filters: expect.objectContaining({ monthFrom: 1, monthTo: 12 }) }))
    expect(screen.getByText("El rango estaba al revés: se muestra de Ene a Dic.")).toBeTruthy()
  })

  it("sin permiso, el regreso apunta a una página que existe", async () => {
    mock.canView = false
    await expect(open()).rejects.toThrow(`/forbidden?desde=${encodeURIComponent("/prevencion/pdtp")}`)
  })
})
