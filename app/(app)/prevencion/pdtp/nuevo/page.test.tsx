// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, render, screen } from "@testing-library/react"
import PdtpCreateProgramPage from "./page"

const { mockList } = vi.hoisted(() => ({ mockList: vi.fn() }))

vi.mock("next/navigation", () => ({ redirect: vi.fn() }))
vi.mock("@/components/ui/page-header", () => ({
  PageHeader: ({ breadcrumb }: { breadcrumb?: React.ReactNode }) => <header>{breadcrumb}</header>,
  Breadcrumbs: ({ items }: { items: { label: string }[] }) => <nav>{items.map((item) => item.label).join(" / ")}</nav>,
}))
vi.mock("@/lib/auth/can", () => ({ requireAuth: vi.fn().mockResolvedValue({}), can: () => true }))
vi.mock("@/lib/auth/scope", () => ({ resolveWorksiteScope: () => ({ mode: "all" }) }))
vi.mock("@/lib/utils", async (original) => ({ ...await original<typeof import("@/lib/utils")>(), codeYear: () => 2026 }))
vi.mock("@/lib/services/pdtp/miper-coverage", () => ({ listCurrentMiperByWorksite: vi.fn().mockResolvedValue([]) }))
vi.mock("@/lib/services/prevention-pdtp", () => ({
  listPdtpPrograms: mockList,
  listPdtpCopySourceCandidates: vi.fn().mockResolvedValue([]),
  getCurrentPdtpBase2026Version: vi.fn().mockResolvedValue(null),
}))
vi.mock("@/lib/services/pdtp/annual-evaluation", () => ({ getPdtpAnnualEvaluation: vi.fn().mockResolvedValue(null) }))
vi.mock("./create-from-evaluation", () => ({ createPdtpProgramFromEvaluationAction: vi.fn() }))
vi.mock("./create-form", () => ({
  PdtpCreateProgramForm: ({ suggestedYear, yearNotice }: { suggestedYear: number; yearNotice?: string | null }) => (
    <p data-testid="form" data-year={suggestedYear}>{yearNotice}</p>
  ),
}))

const program = (year: number, status = "active") => ({ id: `p-${year}`, year, version: 1, status, creationMode: "blank" })

async function renderPage(params: Record<string, string>, years: number[], status = "active") {
  mockList.mockResolvedValue(years.map((year) => program(year, status)))
  render(await PdtpCreateProgramPage({ searchParams: Promise.resolve(params) }))
  return screen.getByTestId("form")
}

afterEach(() => cleanup())

describe("Nuevo programa: el año que se pide", () => {
  it("usa el año de la URL si está libre", async () => {
    const form = await renderPage({ anio: "2029" }, [2026])
    expect(form).toHaveAttribute("data-year", "2029")
    expect(form).toHaveTextContent("")
  })

  it("desde una evaluación anual propone el año siguiente al evaluado", async () => {
    const form = await renderPage({ desdeEvaluacion: "p-2028" }, [2028])
    expect(form).toHaveAttribute("data-year", "2029")
  })

  it("si el año pedido ya tiene programa, usa el siguiente libre y lo dice", async () => {
    const form = await renderPage({ anio: "2027" }, [2027, 2028])
    expect(form).toHaveAttribute("data-year", "2029")
    expect(form).toHaveTextContent("Los años 2027 y 2028 ya tienen programa. Se propone 2029.")
  })

  it("con borradores de este año y los siguientes abre en el de este año, no en el primero libre", async () => {
    expect(await renderPage({}, [2026, 2027, 2028], "draft")).toHaveAttribute("data-year", "2026")
  })

  it.each(["abc", "1900", "2027.5"])("ignora un año no válido (%s)", async (anio) => {
    expect(await renderPage({ anio }, [2026])).toHaveAttribute("data-year", "2027")
  })

  it("las migas pasan por Prevención", async () => {
    await renderPage({}, [])
    expect(screen.getByRole("navigation")).toHaveTextContent("Inicio / Prevención / Programa de trabajo / Nuevo")
  })
})
