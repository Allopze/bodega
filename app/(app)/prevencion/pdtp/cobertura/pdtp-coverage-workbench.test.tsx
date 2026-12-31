// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import type { PropsWithChildren } from "react"
import type { getPdtpCoverage } from "@/lib/services/prevention-risk-legal"

vi.mock("next/link", () => ({
  default: ({ children, href, ...props }: PropsWithChildren<{ href: string }>) => <a href={href} {...props}>{children}</a>,
}))
const { nav } = vi.hoisted(() => ({ nav: { params: new URLSearchParams(), replace: vi.fn() } }))
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: nav.replace, push: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/prevencion/pdtp/cobertura",
  useSearchParams: () => nav.params,
}))
const { search } = vi.hoisted(() => ({ search: { query: "" } }))
vi.mock("@/components/layout/header-context", () => ({
  useSafeShellHeader: () => ({ searchQuery: search.query, setSearchQuery: vi.fn() }),
}))
vi.mock("./actions", () => ({
  linkPdtpActivitySourceAction: vi.fn(),
  resolvePdtpUpdateObligationAction: vi.fn(),
}))

import { PdtpCoverageWorkbench } from "./pdtp-coverage-workbench"

type Coverage = Awaited<ReturnType<typeof getPdtpCoverage>>

afterEach(() => {
  cleanup()
  nav.params = new URLSearchParams()
  nav.replace.mockReset()
  search.query = ""
})

function manyActivities(count: number) {
  return {
    program: { id: "program-1", year: 2026, version: 3 },
    coverage: { sourcedActivities: 1, totalActivities: count, unsourcedActivities: count - 1, pendingUpdates: 0 },
    obligations: [],
    activities: Array.from({ length: count }, (_, i) => ({
      id: `activity-${i + 1}`, n: i + 1, activity: i === 34 ? "Revisión de extintores" : `Actividad ${i + 1}`,
      sources: i === 0 ? [{ id: "link", sourceType: "cphs", sourceId: "c1", sourceVersionSnapshot: "v1" }] : [],
    })),
  } as unknown as Coverage
}

describe("PdtpCoverageWorkbench", () => {
  it("shows unsourced work as a blocker and links every supported source to its exact record", () => {
    const coverage = {
      program: { id: "program-1", year: 2026, version: 3 },
      coverage: { sourcedActivities: 1, totalActivities: 2, unsourcedActivities: 1, pendingUpdates: 0 },
      obligations: [],
      activities: [
        {
          id: "activity-1", n: "1", activity: "Verificar control crítico",
          sources: [
            { id: "link-risk", sourceType: "risk_control", sourceId: "control-1", sourceVersionSnapshot: "MIPER v2" },
            { id: "link-legal", sourceType: "legal_requirement", sourceId: "requirement-1", sourceVersionSnapshot: "DS44 v1" },
            { id: "link-capa", sourceType: "incident_capa", sourceId: "capa-1", sourceVersionSnapshot: "CAPA v4" },
          ],
        },
        { id: "activity-2", n: "2", activity: "Actividad huérfana", sources: [] },
      ],
    } as unknown as Coverage

    render(<PdtpCoverageWorkbench coverage={coverage} worksites={[]} canManage={false} />)

    expect(screen.getByRole("status")).toHaveTextContent("actividades sin fuente demostrable")
    expect(screen.getByText("Sin fuente", { ignore: "script, style, [data-listing-views] *" })).toBeDefined()
    expect(screen.getByRole("link", { name: /Control MIPER · MIPER v2/ })).toHaveAttribute("href", "/prevencion/miper/controles/control-1")
    expect(screen.getByRole("link", { name: /Requisito legal · DS44 v1/ })).toHaveAttribute("href", "/prevencion/requisitos-legales/requirement-1")
    expect(screen.getByRole("link", { name: /Incidente\/CAPA · CAPA v4/ })).toHaveAttribute("href", "/prevencion/capa/capa-1")
  })

  it("shows each pending update deadline in the shared Chilean date format", () => {
    const coverage = {
      program: { id: "program-1", year: 2026, version: 3 },
      coverage: { sourcedActivities: 1, totalActivities: 1, unsourcedActivities: 0, pendingUpdates: 1 },
      obligations: [{ id: "obligation-1", sourceVersionSnapshot: "MIPER v2", sourceType: "risk_matrix", dueAt: "2026-08-14", status: "pending" }],
      activities: [],
    } as unknown as Coverage

    render(<PdtpCoverageWorkbench coverage={coverage} worksites={[]} canManage={false} />)

    expect(screen.getByText("Vence 14-08-2026")).toBeDefined()
  })

  it("PRG-07: el reloj de la MIPER muestra faena, versión, plazo y cuántos riesgos exigidos ya están cubiertos", () => {
    const coverage = {
      program: { id: "program-1", year: 2026, version: 3 },
      coverage: { sourcedActivities: 1, totalActivities: 1, unsourcedActivities: 0, pendingUpdates: 1 },
      obligations: [{ id: "obligation-1", sourceVersionSnapshot: "MIPER 2026 v1 · 4712d91f1db2c0", sourceType: "risk_matrix", dueAt: "2099-01-31", status: "pending" }],
      miperClocks: [{
        obligationId: "obligation-1", worksiteId: "ws-1", worksiteName: "Faena Uno", matrixId: "m1", matrixLabel: "MIPER 2026 v1",
        dueAt: "2099-01-31", required: 4, covered: 1, status: "pending",
      }],
      activities: [],
    } as unknown as Coverage

    render(<PdtpCoverageWorkbench coverage={coverage} worksites={[]} canManage={false} />)

    // Se lee la faena y la versión, no el hash.
    expect(screen.getByText("Faena Uno · MIPER 2026 v1")).toBeDefined()
    expect(screen.queryByText(/4712d91f1db2c0/)).toBeNull()
    expect(screen.getByText(/Plazo para actualizar el programa: 31-01-2099/)).toHaveTextContent("1 de 4 riesgos Importantes e Intolerables con medida vinculada")
  })

  it("offers a populated CAPA picker scoped to the selected worksite when linking a new source", () => {
    const coverage = {
      program: { id: "program-1", year: 2026, version: 3 },
      coverage: { sourcedActivities: 0, totalActivities: 1, unsourcedActivities: 1, pendingUpdates: 0 },
      obligations: [],
      activities: [{ id: "activity-1", n: "1", activity: "Actividad", sources: [] }],
    } as unknown as Coverage
    const capaActions = [
      { id: "capa-1", worksiteId: "ws-1", label: "CAPA-001 · Hallazgo en faena 1" },
      { id: "capa-2", worksiteId: "ws-2", label: "CAPA-002 · Hallazgo en faena 2" },
    ]

    render(
      <PdtpCoverageWorkbench
        coverage={coverage}
        sourceOptions={{ incident_capa: capaActions }}
        worksites={[{ id: "ws-1", name: "Faena Uno" }, { id: "ws-2", name: "Faena Dos" }]}
        canManage
      />,
    )

    fireEvent.click(screen.getByRole("button", { name: /^Vincular fuente/ }))
    fireEvent.click(screen.getByRole("combobox", { name: "Tipo" }))
    fireEvent.click(screen.getByRole("option", { name: "Incidente / CAPA" }))
    fireEvent.click(screen.getByRole("combobox", { name: "Fuente" }))

    expect(screen.getByRole("option", { name: "CAPA-001 · Hallazgo en faena 1" })).toBeDefined()
    expect(screen.queryByRole("option", { name: "CAPA-002 · Hallazgo en faena 2" })).toBeNull()
    expect(screen.queryByPlaceholderText("Identificador de la fuente")).toBeNull()
  })

  it("offers a populated picker for the newer source domains (capacitación) scoped by faena", () => {
    const coverage = {
      program: { id: "program-1", year: 2026, version: 3 },
      coverage: { sourcedActivities: 0, totalActivities: 1, unsourcedActivities: 1, pendingUpdates: 0 },
      obligations: [],
      activities: [{ id: "activity-1", n: "1", activity: "Actividad", sources: [] }],
    } as unknown as Coverage
    const trainingSessions = [
      { id: "train-1", worksiteId: "ws-1", label: "SES-001 · Trabajo en altura" },
      { id: "train-2", worksiteId: "ws-2", label: "SES-002 · Espacios confinados" },
    ]

    render(
      <PdtpCoverageWorkbench
        coverage={coverage}
        sourceOptions={{ capacitacion: trainingSessions }}
        worksites={[{ id: "ws-1", name: "Faena Uno" }, { id: "ws-2", name: "Faena Dos" }]}
        canManage
      />,
    )

    fireEvent.click(screen.getByRole("button", { name: /^Vincular fuente/ }))
    fireEvent.click(screen.getByRole("combobox", { name: "Tipo" }))
    fireEvent.click(screen.getByRole("option", { name: "Capacitación" }))
    fireEvent.click(screen.getByRole("combobox", { name: "Fuente" }))

    expect(screen.getByRole("option", { name: "SES-001 · Trabajo en altura" })).toBeDefined()
    expect(screen.queryByRole("option", { name: "SES-002 · Espacios confinados" })).toBeNull()
  })

  it("sin registros del tipo en la faena lo dice y no deja crear el vínculo", () => {
    render(<PdtpCoverageWorkbench coverage={manyActivities(1)} worksites={[{ id: "ws-1", name: "Faena Uno" }]} canManage />)

    fireEvent.click(screen.getByRole("button", { name: /^Vincular fuente/ }))
    fireEvent.click(screen.getByRole("combobox", { name: "Tipo" }))
    fireEvent.click(screen.getByRole("option", { name: "EPP" }))

    expect(screen.getByText("No hay registros de este tipo en esta faena.")).toBeInTheDocument()
    expect(screen.queryByPlaceholderText("Identificador de la fuente")).toBeNull()
    expect(screen.getByRole("button", { name: "Crear vínculo" })).toBeDisabled()
    expect(screen.getByLabelText(/^Justificación/)).toBeRequired()
    expect(screen.getByText("Mínimo 10 caracteres.")).toBeInTheDocument()
  })

  it("cada botón de vincular dice de qué actividad es", () => {
    render(<PdtpCoverageWorkbench coverage={manyActivities(2)} worksites={[]} canManage />)
    expect(screen.getByRole("button", { name: "Vincular fuente a la actividad N° 2" })).toBeInTheDocument()
  })

  it("pagina de a 30 y guarda la página en la URL", () => {
    render(<PdtpCoverageWorkbench coverage={manyActivities(40)} worksites={[]} canManage={false} />)
    expect(screen.queryByText("N°31 · Actividad 31")).toBeNull()

    fireEvent.click(screen.getByRole("button", { name: "Página siguiente" }))

    expect(screen.getByText("N°31 · Actividad 31")).toBeInTheDocument()
    expect(nav.replace).toHaveBeenCalledWith("/prevencion/pdtp/cobertura?page=2", { scroll: false })
  })

  it("el buscador del TopBar filtra por texto sin importar tildes, en todas las páginas", () => {
    search.query = "revision de extin"
    render(<PdtpCoverageWorkbench coverage={manyActivities(40)} worksites={[]} canManage={false} />)
    expect(screen.getByText("N°35 · Revisión de extintores")).toBeInTheDocument()
    expect(screen.queryByText("N°2 · Actividad 2")).toBeNull()
  })

  it("«Sin fuente» deja sólo las que no tienen, y el indicador «Sin origen» lleva a ese filtro", () => {
    nav.params = new URLSearchParams("fuente=sin")
    render(<PdtpCoverageWorkbench coverage={manyActivities(3)} worksites={[]} canManage={false} />)

    expect(screen.queryByText("N°1 · Actividad 1")).toBeNull()
    expect(screen.getByText("N°2 · Actividad 2")).toBeInTheDocument()
    expect(screen.getByRole("link", { name: /^Sin fuente\s*2$/ })).toHaveAttribute("aria-current", "page")
    expect(screen.getByRole("link", { name: /^Todas\s*3$/ })).toHaveAttribute("href", "/prevencion/pdtp/cobertura")
    expect(screen.getByRole("link", { name: /Sin origen/ })).toHaveAttribute("href", "/prevencion/pdtp/cobertura?fuente=sin#actividades")
  })
})
