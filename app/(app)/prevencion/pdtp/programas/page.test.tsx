// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, render, screen } from "@testing-library/react"
import PdtpProgramasListPage from "./page"

const { mockCan, mockList } = vi.hoisted(() => ({ mockCan: vi.fn(), mockList: vi.fn() }))

vi.mock("next/navigation", () => ({ redirect: vi.fn() }))
vi.mock("@/components/ui/page-header", () => ({ PageHeader: ({ description }: { description?: string }) => <p>{description}</p>, Breadcrumbs: () => null }))
vi.mock("@/lib/auth/can", () => ({ requireAuth: vi.fn().mockResolvedValue({}), can: mockCan }))
vi.mock("@/lib/auth/scope", () => ({ resolveWorksiteScope: () => ({ mode: "all" }) }))
vi.mock("@/lib/services/ppa", () => ({ listScopedWorksites: vi.fn().mockResolvedValue([]) }))
vi.mock("@/lib/services/prevention-pdtp", () => ({
  listPdtpPrograms: mockList,
  listPdtpProgramWorksites: vi.fn().mockResolvedValue([]),
  resolveProgramWorksiteIds: () => [],
  getPdtpComplianceIndicatorsForScope: vi.fn().mockResolvedValue(null),
}))
vi.mock("../pdtp-sheet-table-ui", () => ({ PdtpYearPicker: () => null }))

const PROGRAMS = [
  { id: "draft-1", title: "Programa", year: 2027, version: 2, status: "draft", elaboratedByName: "Ana", appliesToAllWorksites: true },
  { id: "active-1", title: "Programa", year: 2027, version: 1, status: "active", elaboratedByName: "Ana", appliesToAllWorksites: true },
]

async function renderPage(permissions: string[]) {
  mockCan.mockImplementation((_session: unknown, permission: string) => permissions.includes(permission))
  mockList.mockResolvedValue(PROGRAMS)
  render(await PdtpProgramasListPage({ searchParams: Promise.resolve({}) }))
}

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

describe("Programas anuales — «Agregar actividades»", () => {
  it("se ofrece sólo en el borrador y lleva al editor con el formulario abierto", async () => {
    await renderPage(["prevention:pdtp:view", "prevention:pdtp:program:manage"])
    const links = screen.getAllByRole("link", { name: /Agregar actividades/ })
    expect(links).toHaveLength(1)
    expect(links[0]).toHaveAttribute("href", "/prevencion/pdtp/draft-1/editar?agregar=1")
  })

  it("no se ofrece a quien no administra el programa", async () => {
    await renderPage(["prevention:pdtp:view"])
    expect(screen.queryByRole("link", { name: /Agregar actividades/ })).toBeNull()
  })
})

describe("Programas anuales — quien sólo puede ver", () => {
  it("puede abrir la ficha de cada programa: ahí firma quien revisa lo legal", async () => {
    await renderPage(["prevention:pdtp:view"])
    const links = screen.getAllByRole("link", { name: "Ver programa" })
    expect(links).toHaveLength(2)
    expect(links[0]).toHaveAttribute("href", "/prevencion/pdtp/draft-1")
  })

  it("el subtítulo no le ofrece gestionar versiones ni plantillas", async () => {
    await renderPage(["prevention:pdtp:view"])
    expect(screen.getByText(/revisa cada programa y sus actividades/)).toBeInTheDocument()
    expect(screen.queryByText(/gestiona versiones/)).toBeNull()
  })

  it("quien administra conserva «Gestionar programa» sin un segundo enlace a la ficha", async () => {
    await renderPage(["prevention:pdtp:view", "prevention:pdtp:program:manage"])
    expect(screen.getAllByRole("link", { name: "Gestionar programa" })).toHaveLength(2)
    expect(screen.queryByRole("link", { name: "Ver programa" })).toBeNull()
  })
})
