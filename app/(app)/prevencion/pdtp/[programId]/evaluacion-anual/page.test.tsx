// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

/** Evaluación anual: lo que se ofrece a cada perfil y lo que se pide confirmar antes de firmar. */
const state = vi.hoisted(() => ({
  permissions: [] as string[],
  view: null as unknown,
  nextPrograms: [] as Array<{ id: string; year: number; status: string }>,
  currentActivities: 3,
  holders: [{ id: "u2", name: "Ana Jefa" }],
  sign: vi.fn(async () => ({ ok: true })),
}))

vi.mock("@/lib/auth/can", () => ({
  requireAuth: async () => ({ user: { id: "u1", permissions: state.permissions } }),
  can: (_session: unknown, permission: string) => state.permissions.includes(permission),
}))
vi.mock("@/lib/auth/scope", () => ({ resolveWorksiteScope: () => ({ mode: "all" }) }))
vi.mock("next/navigation", () => ({ notFound: vi.fn(), redirect: vi.fn(), useRouter: () => ({ refresh: vi.fn() }), usePathname: () => "/x", useSearchParams: () => new URLSearchParams() }))
vi.mock("@/lib/services/prevention-pdtp", () => ({
  getPdtpProgram: async () => ({ id: "p2025", year: 2025, title: "PDTP 2025" }),
  listPdtpPrograms: async () => state.nextPrograms,
}))
const indicators = {
  year: 2025, target: 0.8, planned: 10, executed: 7, percent: 0.7, worksites: [],
  counts: { total: 3, current: 3, retired: 0 }, generatedAt: "2025-12-31T12:00:00.000Z",
}
vi.mock("@/lib/services/pdtp/annual-evaluation", () => ({
  PDTP_EVALUATION_SIGN_PERMISSION: "prevention:pdtp:lifecycle:manage",
  PDTP_EVALUATION_NO_ACTIVITIES_MESSAGE: "No se puede firmar: el programa no tiene actividades que evaluar.",
  getPdtpAnnualEvaluationView: async () => state.view,
  buildPdtpAnnualEvaluationSuggestion: async () => ({ indicators: { ...indicators, executed: 9, percent: 0.9 }, objectives: [] }),
}))
vi.mock("@/lib/services/pdtp/management-report", () => ({
  getPdtpActivityCounts: async () => ({ total: state.currentActivities, current: state.currentActivities, retired: 0 }),
  pdtpActivityCountsLabel: () => "3 actividades",
}))
vi.mock("@/lib/services/prevention-experts", () => ({ getActiveExpert: async () => null }))
vi.mock("@/lib/services/permission-holders", () => ({
  listPermissionHolders: async () => ({ holders: state.holders, othersCount: state.holders.length }),
}))
vi.mock("@/components/ui/page-header", () => ({ PageHeader: () => null, Breadcrumbs: () => null }))
vi.mock("./actions", () => ({ savePdtpAnnualEvaluationAction: vi.fn(), signPdtpAnnualEvaluationAction: state.sign }))
vi.mock("@/components/prevention/evidence-field", () => ({ EvidenceField: () => null }))

import Page from "./page"

const SIGN = "prevention:pdtp:lifecycle:manage"
const evaluation = (signedAt: string | null) => ({
  evaluation: {
    signedAt, objectives: [], conclusions: "Se cumplió el programa del año completo.",
    improvements: [{ description: "Reforzar capacitación", ownerName: null, dueOn: null }],
    indicatorsSnapshot: indicators, signedBackupPath: null,
  },
  signerName: "Ana Jefa", expertName: null,
})
const open = async () => render(await Page({ params: Promise.resolve({ programId: "p2025" }) }))

beforeEach(() => {
  state.permissions = ["prevention:pdtp:view", SIGN]
  state.view = null
  state.nextPrograms = []
  state.currentActivities = 3
  state.sign.mockClear()
})
afterEach(cleanup)

describe("firma", () => {
  it("pide confirmación que nombra el año y dice que no se puede deshacer", async () => {
    state.view = evaluation(null)
    await open()
    fireEvent.click(screen.getByRole("button", { name: "Firmar evaluación 2025" }))
    expect(state.sign).not.toHaveBeenCalled()
    expect(screen.getByRole("dialog").textContent).toMatch(/2025.*no se puede modificar/i)
    fireEvent.click(screen.getByRole("button", { name: "Firmar 2025" }))
    expect(state.sign).toHaveBeenCalledTimes(1)
  })

  it("sin actividades no ofrece firmar y dice por qué", async () => {
    state.currentActivities = 0
    await open()
    expect(screen.queryByRole("button", { name: "Firmar evaluación 2025" })).toBeNull()
    expect(screen.getByText(/no tiene actividades que evaluar/)).toBeTruthy()
  })

  it("en borrador muestra las cifras de hoy, no la foto guardada", async () => {
    state.view = evaluation(null)
    await open()
    expect(screen.getByText("9 / 10")).toBeTruthy()
    expect(screen.queryByText(/congeladas el/i)).toBeNull()
    expect(screen.getByText(/Quedan fijas al firmar/)).toBeTruthy()
  })

  it("firmada muestra la foto guardada", async () => {
    state.view = evaluation("2026-01-10T12:00:00.000Z")
    await open()
    expect(screen.getByText("7 / 10")).toBeTruthy()
    expect(screen.getByText(/Cifras congeladas el/)).toBeTruthy()
  })
})

describe("lo que se ofrece a cada perfil", () => {
  it("a quien no firma le dice quién lo hace y no le ofrece abrir el Departamento", async () => {
    state.permissions = ["prevention:pdtp:view"]
    await open()
    expect(screen.getByText(/La completa y firma: Ana Jefa/)).toBeTruthy()
    expect(screen.queryByRole("link", { name: /Departamento de Prevención/ })).toBeNull()
    expect(screen.getByText(/Pide a Prevención que lo registre/)).toBeTruthy()
  })

  it("enlaza al Departamento a quien puede abrirlo", async () => {
    state.permissions.push("prevention:department:manage")
    await open()
    expect(screen.getByRole("link", { name: "Ir al Departamento de Prevención" })).toBeTruthy()
  })

  it("no ofrece crear el año siguiente sin permiso del programa", async () => {
    state.view = evaluation("2026-01-10T12:00:00.000Z")
    await open()
    expect(screen.queryByRole("link", { name: /Crear el programa/ })).toBeNull()
  })

  it("con permiso y sin programa del año siguiente, ofrece crearlo", async () => {
    state.permissions.push("prevention:pdtp:program:manage")
    state.view = evaluation("2026-01-10T12:00:00.000Z")
    await open()
    expect(screen.getByRole("link", { name: "Crear el programa 2026" })).toBeTruthy()
  })

  it("si el año siguiente ya existe, lo abre en vez de crear otro", async () => {
    state.permissions.push("prevention:pdtp:program:manage")
    state.nextPrograms = [{ id: "p2026", year: 2026, status: "active" }]
    state.view = evaluation("2026-01-10T12:00:00.000Z")
    await open()
    expect(screen.queryByRole("link", { name: /Crear el programa/ })).toBeNull()
    expect(screen.getByRole("link", { name: "Abrir el programa 2026" }).getAttribute("href")).toBe("/prevencion/pdtp/p2026")
  })
})
