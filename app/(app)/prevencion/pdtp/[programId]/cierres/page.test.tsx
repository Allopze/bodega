/**
 * «Ver datos» del calendario de cierres mensuales del PDTP → Excel: opt-in con `prevention:pdtp:export`.
 * Quien ve el programa (`prevention:pdtp:view`) no recibe por eso la descarga: la página pasa `excel` al
 * calendario sólo con el permiso de exportar.
 */
import type { ReactNode } from "react"
import { isValidElement } from "react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  permissions: ["prevention:pdtp:view"] as string[],
  closures: [] as unknown[],
  years: { primary: 2026, closing: null as number | null },
}))

vi.mock("next/navigation", () => ({
  notFound: () => { throw new Error("notFound") },
  redirect: (href: string) => { throw new Error(`redirect:${href}`) },
}))
vi.mock("@/lib/auth/can", () => ({
  requireAuth: async () => ({ user: { id: "u-1", permissions: mocks.permissions } }),
  can: (session: { user: { permissions: string[] } }, permission: string) => session.user.permissions.includes(permission),
}))
vi.mock("@/lib/auth/scope", () => ({ resolveWorksiteScope: () => ({ mode: "all" }) }))
vi.mock("@/lib/services/prevention-pdtp", () => ({
  getPdtpProgram: async (id: string) => ({ id, year: id === "prog-2025" ? 2025 : 2026, title: "Programa" }),
  resolveActivePdtpProgramId: async () => "prog-1",
}))
vi.mock("@/lib/services/pdtp/operational-years", () => ({ getPdtpOperationalYears: async () => mocks.years }))
vi.mock("@/lib/services/pdtp/period-closures", () => ({ listPdtpPeriodClosures: async () => mocks.closures }))
vi.mock("@/lib/services/pdtp/closure-calendar", () => ({ getPdtpClosureCalendarData: async () => null }))
vi.mock("@/lib/services/pdtp/period", () => ({ currentPdtpPeriod: () => ({ year: 2026, month: 11, week: 3 }) }))
vi.mock("@/components/prevention/program-compliance-section", () => ({ ProgramComplianceSection: () => null }))
vi.mock("@/components/ui/page-header", () => ({ PageHeader: () => null, Breadcrumbs: () => null }))
vi.mock("@/components/states/state-badge", () => ({ MetaBadge: () => null }))
vi.mock("@/lib/services/prevention-experts", () => ({ getActiveExpert: async () => null }))
vi.mock("./closure-row-actions", () => ({ PdtpClosureReopenButton: () => null, PdtpClosureResendButton: () => null, PdtpClosureSignButton: () => null }))

import PdtpPeriodClosuresPage from "./page"
import { ProgramComplianceSection } from "@/components/prevention/program-compliance-section"

beforeEach(() => {
  mocks.permissions = ["prevention:pdtp:view"]
  mocks.closures = []
  mocks.years = { primary: 2026, closing: null }
})
afterEach(() => vi.clearAllMocks())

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

async function excelOfCalendar() {
  const tree = await PdtpPeriodClosuresPage({ params: Promise.resolve({ programId: "prog-1" }) })
  const calendar = findElement(tree, ProgramComplianceSection)
  if (!calendar) throw new Error("no se encontró el calendario de cierres")
  return calendar.props.excel
}

describe("PDTP · «Ver datos» → Excel del calendario de cierres", () => {
  it("sin `prevention:pdtp:export` el calendario no ofrece Excel", async () => {
    expect(await excelOfCalendar()).toBeUndefined()
  })

  it("`prevention:pdtp:close_period` tampoco lo da: exportar es un permiso aparte", async () => {
    mocks.permissions = ["prevention:pdtp:view", "prevention:pdtp:close_period"]
    expect(await excelOfCalendar()).toBeUndefined()
  })

  it("con `prevention:pdtp:export` el calendario recibe el permiso y el alcance de las cifras", async () => {
    mocks.permissions = ["prevention:pdtp:view", "prevention:pdtp:export"]
    expect(await excelOfCalendar()).toMatchObject({ permission: "prevention:pdtp:export", notes: [expect.stringContaining("2026")] })
  })
})

/** Todo lo que el árbol diría y enlazaría, sin montarlo. */
function flatten(node: ReactNode, out: { text: string[]; hrefs: string[] } = { text: [], hrefs: [] }) {
  if (typeof node === "string" || typeof node === "number") out.text.push(String(node))
  else if (Array.isArray(node)) node.forEach((child) => flatten(child, out))
  else if (isValidElement(node)) {
    const props = node.props as { children?: ReactNode; action?: ReactNode; href?: string; title?: ReactNode; description?: ReactNode }
    if (typeof props.href === "string") out.hrefs.push(props.href)
    for (const part of [props.title, props.description, props.children, props.action]) flatten(part, out)
  }
  return out
}

async function render(programId = "prog-1") {
  const page = flatten(await PdtpPeriodClosuresPage({ params: Promise.resolve({ programId }) }))
  return { text: page.text.join(""), hrefs: page.hrefs }
}

describe("PDTP · pantalla de informes mensuales", () => {
  it("un año anterior sin cierre anual lo dice y ofrece el año en curso", async () => {
    mocks.years = { primary: 2026, closing: 2025 }
    const page = await render("prog-2025")
    expect(page.text).toContain("Estás viendo 2025, que sigue sin cierre anual.")
    expect(page.text).toContain("Ir a los cierres de 2026")
    expect(page.hrefs).toContain("/prevencion/pdtp/prog-1/cierres")
  })

  it("otro año que no está en cierre sólo dice cuál se mira; el año en curso no dice nada", async () => {
    const other = await render("prog-2025")
    expect(other.text).toContain("Estás viendo 2025.")
    expect(other.text).not.toContain("sin cierre anual")
    expect((await render()).text).not.toContain("Estás viendo")
  })

  it("a quien no puede cerrar no se le pide que cierre", async () => {
    expect((await render()).text).not.toContain("Cierra un mes desde")
    mocks.permissions = ["prevention:pdtp:view", "prevention:pdtp:close_period"]
    expect((await render()).text).toContain("Cierra un mes desde")
  })

  it("sin experto, el enlace al Departamento sólo aparece a quien puede abrirlo", async () => {
    const page = await render()
    expect(page.text).toContain("Pide a Prevención que lo registre.")
    expect(page.hrefs).not.toContain("/prevencion/departamento")
    mocks.permissions = ["prevention:pdtp:view", "prevention:cphs:view"]
    expect((await render()).hrefs).toContain("/prevencion/departamento")
  })

  it("un mes reabierto ofrece volver a cerrar y no reenviar", async () => {
    mocks.permissions = ["prevention:pdtp:view", "prevention:pdtp:close_period"]
    mocks.closures = [{
      id: "c-1", year: 2026, month: 5, worksiteId: "ws-1", worksiteName: "Faena Uno", version: 1, status: "reopened",
      closedByName: "X", closedAt: "2026-06-01T12:00:00.000Z", expertId: null, expertName: null, expertSignedAt: null,
      distributedAt: null, distributionJson: [], deliveredToCphsAt: null,
    }]
    const page = await render()
    expect(page.text).toContain("Volver a cerrar")
    expect(page.hrefs).toContain("/prevencion/pdtp/prog-1?faena=ws-1&cerrarMes=5")
  })
})
