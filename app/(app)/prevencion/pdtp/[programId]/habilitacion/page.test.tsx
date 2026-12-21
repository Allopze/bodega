/**
 * El Centro de vinculaciones y la pestaña «Problemas» salen del mismo informe de
 * cobertura (`getPdtpCoverageReport`): la página lo carga una sola vez y se lo
 * pasa al cargador de estados, para que una actividad histórica no diga
 * «Configurada» mientras «Problemas» la cuenta como problema.
 */
import type { ReactNode } from "react"
import { isValidElement } from "react"
import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  getPdtpCoverageReport: vi.fn(),
  getPdtpProgram: vi.fn(),
  loadPdtpProgramLinkOverview: vi.fn(),
  listAccessiblePdtpProgramWorksites: vi.fn(),
  order: [] as string[],
}))

vi.mock("next/navigation", () => ({
  notFound: () => { throw new Error("notFound") },
  redirect: (href: string) => { throw new Error(`redirect:${href}`) },
}))
vi.mock("@/lib/auth/can", () => ({
  requireAuth: async () => ({ user: { id: "u-1", permissions: ["prevention:pdtp:view", "prevention:pdtp:program:manage"], worksiteIds: [] } }),
  can: (session: { user: { permissions: string[] } }, permission: string) => session.user.permissions.includes(permission),
}))
vi.mock("@/lib/auth/scope", () => ({
  resolveWorksiteScope: () => ({ mode: "some", ids: ["ws-1"] }),
  serviceWorksiteScope: () => ["ws-1"],
}))
vi.mock("@/lib/services/prevention-pdtp", () => ({
  getPdtpCoverageReport: mocks.getPdtpCoverageReport,
  getPdtpProgram: mocks.getPdtpProgram,
}))
vi.mock("@/lib/services/pdtp", () => ({ listAccessiblePdtpProgramWorksites: mocks.listAccessiblePdtpProgramWorksites }))
vi.mock("@/lib/services/pdtp/link-state", () => ({ loadPdtpProgramLinkOverview: mocks.loadPdtpProgramLinkOverview }))
vi.mock("@/components/ui/page-header", () => ({ PageHeader: () => null, Breadcrumbs: () => null }))
vi.mock("./link-center", () => ({ LinkCenter: () => null }))

import PdtpLinkCenterPage from "./page"
import { LinkCenter } from "./link-center"

const issue = (activityId: string, n: number, status: string, reason: string) => ({ activityId, n, activity: `Actividad ${n}`, status, reason })

const REPORT = {
  total: 3,
  ready: 1,
  groups: [
    { status: "destination_not_configured", blocks: true, issues: [issue("a1", 1, "destination_not_configured", "Sin destino operativo configurado.")] },
    { status: "config_required", blocks: false, issues: [issue("a2", 2, "config_required", "Su número no está declarado."), issue("a3", 3, "config_required", "Su número no está declarado.")] },
  ],
}

function findElement(node: ReactNode, type: unknown): { props: Record<string, unknown> } | null {
  if (!isValidElement(node)) return null
  if (node.type === type) return node as unknown as { props: Record<string, unknown> }
  const children = (node.props as { children?: ReactNode }).children
  for (const child of Array.isArray(children) ? children : [children]) {
    const found = findElement(child as ReactNode, type)
    if (found) return found
  }
  return null
}

beforeEach(() => {
  vi.clearAllMocks()
  mocks.order.length = 0
  mocks.getPdtpProgram.mockResolvedValue({ id: "p1", title: "PDTP 2026", year: 2026, version: 1, status: "active" })
  mocks.getPdtpCoverageReport.mockImplementation(async () => { mocks.order.push("report"); return REPORT })
  mocks.loadPdtpProgramLinkOverview.mockImplementation(async () => { mocks.order.push("overview"); return [] })
  mocks.listAccessiblePdtpProgramWorksites.mockResolvedValue([])
})

describe("página del Centro de vinculaciones", () => {
  it("pasa al cargador de estados los problemas del mismo informe que alimenta «Problemas», sin consultarlo dos veces", async () => {
    const tree = await PdtpLinkCenterPage({ params: Promise.resolve({ programId: "p1" }) })

    expect(mocks.getPdtpCoverageReport).toHaveBeenCalledTimes(1)
    expect(mocks.getPdtpCoverageReport).toHaveBeenCalledWith("p1", { worksiteIds: ["ws-1"] })
    expect(mocks.loadPdtpProgramLinkOverview).toHaveBeenCalledTimes(1)
    const [programId, scope, options] = mocks.loadPdtpProgramLinkOverview.mock.calls[0]!
    expect(programId).toBe("p1")
    expect(scope).toEqual(["ws-1"])
    expect(options.permissions).toContain("prevention:pdtp:view")
    // Todos los problemas de todos los grupos, en el orden del informe.
    expect(options.coverageIssues.map((item: { activityId: string; status: string }) => [item.activityId, item.status])).toEqual([
      ["a1", "destination_not_configured"],
      ["a2", "config_required"],
      ["a3", "config_required"],
    ])
    // Primero el informe y después los estados: los estados necesitan el informe.
    expect(mocks.order).toEqual(["report", "overview"])
    // Y las filas de «Problemas» salen de ese mismo informe.
    const center = findElement(tree, LinkCenter)
    expect(center?.props.problemRows).toHaveLength(3)
  })
})
