// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, render, screen, within } from "@testing-library/react"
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
vi.mock("../pdtp-sheet-table-ui", () => ({ PdtpYearPicker: ({ years }: { years: number[] }) => <p>Años: {years.join(", ")}</p> }))

const PROGRAMS = [
  { id: "draft-1", title: "Programa", year: 2027, version: 2, status: "draft", elaboratedByName: "Ana", appliesToAllWorksites: true },
  { id: "active-1", title: "Programa", year: 2027, version: 1, status: "active", elaboratedByName: "Ana", appliesToAllWorksites: true },
]

async function renderPage(permissions: string[], programs: unknown[] = PROGRAMS, anio = "2027") {
  mockCan.mockImplementation((_session: unknown, permission: string) => permissions.includes(permission))
  mockList.mockResolvedValue(programs)
  render(await PdtpProgramasListPage({ searchParams: Promise.resolve({ anio }) }))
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
    expect(screen.getByText(/Revisa cada programa y sus actividades/)).toBeInTheDocument()
    expect(screen.queryByText(/gestiona versiones/i)).toBeNull()
  })

  it("quien administra conserva «Gestionar programa» sin un segundo enlace a la ficha", async () => {
    await renderPage(["prevention:pdtp:view", "prevention:pdtp:program:manage"])
    expect(screen.getAllByRole("link", { name: "Gestionar programa" })).toHaveLength(2)
    expect(screen.queryByRole("link", { name: "Ver programa" })).toBeNull()
  })
})

describe("Programas anuales — sin activar, de cualquier año", () => {
  const program = (year: number, status: string) => ({
    id: `${status}-${year}`, title: `Programa ${year}`, year, version: 1, status, elaboratedByName: "Ana", appliesToAllWorksites: true,
  })

  it("muestra todos los borradores y los que están en revisión aunque el año elegido sea otro", async () => {
    await renderPage(["prevention:pdtp:view"], [program(2028, "draft"), program(2027, "in_review"), program(2026, "active"), program(2025, "closed")], "2026")
    const unactivated = within(screen.getByRole("region", { name: "En borrador o en revisión" }))
    expect(unactivated.getAllByRole("link", { name: "Ver programa" }).map((link) => link.getAttribute("href")))
      .toEqual(["/prevencion/pdtp/draft-2028", "/prevencion/pdtp/in_review-2027"])
    const ofYear = within(screen.getByRole("region", { name: "Programas 2026" }))
    expect(ofYear.getAllByRole("link", { name: "Ver programa" }).map((link) => link.getAttribute("href")))
      .toEqual(["/prevencion/pdtp/active-2026"])
    // El selector sólo ofrece años con algo que mostrar debajo.
    expect(ofYear.getByText("Años: 2026, 2025")).toBeInTheDocument()
  })

  it("si ninguno está activado no hay año que elegir ni se ofrece crear otro", async () => {
    await renderPage(["prevention:pdtp:view", "prevention:pdtp:program:manage"], [program(2028, "draft"), program(2027, "in_review"), program(2026, "draft")], "2026")
    expect(screen.getAllByRole("link", { name: "Gestionar programa" })).toHaveLength(3)
    expect(screen.queryByText(/Años:/)).toBeNull()
    expect(screen.queryByRole("link", { name: "Crear programa" })).toBeNull()
  })

  it.each([["draft", "en borrador"], ["in_review", "en revisión"]])("un año que sólo tiene un programa %s no ofrece crearlo de nuevo", async (status, phrase) => {
    await renderPage(["prevention:pdtp:view", "prevention:pdtp:program:manage"], [program(2027, status), program(2026, "active")], "2027")
    expect(screen.getByText(`El programa 2027 sigue ${phrase}.`)).toBeInTheDocument()
    expect(screen.queryByRole("link", { name: "Crear programa" })).toBeNull()
  })

  it("sin ningún programa ofrece crear el del año", async () => {
    await renderPage(["prevention:pdtp:view", "prevention:pdtp:program:manage"], [], "2026")
    expect(screen.getByRole("link", { name: "Crear programa" })).toHaveAttribute("href", "/prevencion/pdtp/nuevo?anio=2026")
  })
})
