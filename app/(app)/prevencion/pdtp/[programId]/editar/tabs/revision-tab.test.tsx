// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import type { pdtpActivities, pdtpPrograms } from "@/db/schema"
import { ReviewTab } from "./revision-tab"
import type { PdtpActivityRow } from "./types"

function makeActivity(overrides: Partial<typeof pdtpActivities.$inferSelect> = {}): PdtpActivityRow {
  return {
    id: "activity-1",
    n: 7,
    activity: "Verificar controles preventivos",
    responsibleDisplay: "Equipo de Prevención",
    responsibleSlugs: ["prevencionista"],
    audienceRoles: [],
    status: "active",
    scheduleMode: "scheduled",
    scheduleClassificationStatus: "confirmed",
    recurrenceRule: { frequency: "monthly", interval: 1, plannedQuantity: 1, weekOfMonth: 1 },
    sourceSheetRow: 1,
    triggerDescription: null,
    evidenceRequirement: null,
    ...overrides,
  } as unknown as PdtpActivityRow
}

const PROGRAM = {
  id: "program-1",
  title: "Programa preventivo 2027",
  appliesToAllWorksites: true,
} as unknown as typeof pdtpPrograms.$inferSelect

afterEach(() => cleanup())

describe("ReviewTab", () => {
  const base = {
    program: PROGRAM, responsibleCatalog: [], visibleWorksites: [], memberWorksiteIds: [],
    appliesToAllWorksites: true, activityWorksiteExclusions: [], baseComparison: null, revisionDiffDecisions: [],
  }

  it("sin evidencia en las periódicas el programa igual está listo: queda como opcional", () => {
    render(<ReviewTab {...base} activities={[makeActivity(), makeActivity({ id: "activity-2", n: 8, evidenceRequirement: "Acta firmada" })]} />)
    expect(screen.getByText("Listo para enviar")).toBeInTheDocument()
    const optional = screen.getByRole("region", { name: "Opcional: no impide enviar" })
    expect(within(optional).getByText("Evidencia mínima")).toBeInTheDocument()
    expect(within(optional).getByText("1 sin definir")).toBeInTheDocument()
    expect(within(optional).getByText("Sin definir: N°7")).toBeInTheDocument()
    expect(within(optional).getByRole("link", { name: "Definir evidencia en Actividades" }))
      .toHaveAttribute("href", "/prevencion/pdtp/program-1/editar?seccion=actividades")
  })

  it("con todo definido no muestra la parte opcional", () => {
    render(<ReviewTab {...base} activities={[makeActivity({ evidenceRequirement: "Acta" })]} />)
    expect(screen.getByText("Listo para enviar")).toBeInTheDocument()
    expect(screen.queryByRole("region", { name: "Opcional: no impide enviar" })).not.toBeInTheDocument()
  })

  it("a demanda sin plazo ni evidencia sí falta: el envío la exige", () => {
    render(<ReviewTab {...base} activities={[makeActivity({ scheduleMode: "on_demand", dueDays: null, dueHours: null })]} />)
    expect(screen.getByText("Faltan datos")).toBeInTheDocument()
    expect(screen.getByText("Faltan: N°7")).toBeInTheDocument()
    expect(screen.queryByRole("region", { name: "Opcional: no impide enviar" })).not.toBeInTheDocument()
  })

  it("sin faenas no está listo, y a quien puede elegirlas lo lleva a hacerlo", () => {
    const onOpenWorksites = vi.fn()
    const props = { ...base, appliesToAllWorksites: false, activities: [makeActivity({ evidenceRequirement: "Acta" })] }
    render(<ReviewTab {...props} canChooseWorksites onOpenWorksites={onOpenWorksites} />)
    expect(screen.getByText("Faltan datos")).toBeInTheDocument()
    const link = screen.getByRole("link", { name: "Elegir las faenas" })
    expect(link).toHaveAttribute("href", "/prevencion/pdtp/program-1/editar?seccion=faenas")
    fireEvent.click(link)
    expect(onOpenWorksites).toHaveBeenCalled()
    cleanup()

    render(<ReviewTab {...props} />)
    expect(screen.getByText("Falta que quien ve todas las faenas elija en cuáles se aplica")).toBeInTheDocument()
    expect(screen.queryByRole("link", { name: "Elegir las faenas" })).not.toBeInTheDocument()
  })

  it("dice cuáles faltan por programar y dónde se corrigen", () => {
    render(<ReviewTab {...base} activities={[
      makeActivity({ evidenceRequirement: "Acta", recurrenceRule: null, sourceSheetRow: 0 }),
      makeActivity({ id: "activity-2", n: 9, evidenceRequirement: "Acta", scheduleClassificationStatus: "needs_review" }),
    ]} />)
    expect(screen.getByText("Sin definir: N°7")).toBeInTheDocument()
    expect(screen.getByText("Faltan: N°9")).toBeInTheDocument()
    for (const name of ["Completar la programación en Actividades", "Confirmar cuándo se hacen en Actividades"]) {
      expect(screen.getByRole("link", { name })).toHaveAttribute("href", "/prevencion/pdtp/program-1/editar?seccion=actividades")
    }
  })

  it("muestra lo que frena el envío y enlaza a «Problemas» y a la ficha", () => {
    render(<ReviewTab {...base} activities={[makeActivity({ evidenceRequirement: "Acta" })]}
      submitBlockers={["1 actividad sin responsable: N°7."]} canViewProgram />)
    expect(screen.getByText("1 actividad sin responsable: N°7.")).toBeInTheDocument()
    expect(screen.getByText("Faltan datos")).toBeInTheDocument()
    expect(screen.getByRole("link", { name: "Ver problemas por actividad" })).toHaveAttribute("href", "/prevencion/pdtp/program-1/habilitacion?pestana=problemas")
    expect(screen.getByRole("link", { name: "Enviar a revisión desde la ficha del programa" })).toHaveAttribute("href", "/prevencion/pdtp/program-1")
  })

  it("sin permiso para ver el programa no ofrece enlaces que no puede abrir", () => {
    render(<ReviewTab {...base} activities={[makeActivity({ evidenceRequirement: "Acta" })]} submitBlockers={["Falta algo."]} />)
    expect(screen.queryByRole("link", { name: /ficha del programa|problemas/i })).not.toBeInTheDocument()
  })

  it("no muestra el digest y la vista previa nombra la actividad antes del responsable", () => {
    render(<ReviewTab {...base}
      responsibleCatalog={[{ slug: "jefa", displayName: "Jefa" }]}
      activities={[makeActivity()]}
      baseComparison={{ sourceRevision: 1, sourceDigest: "eeeeeeeeeeeeeeee", missingActivities: 0 } as never}
    />)
    expect(screen.getByText("Revisión 1")).toBeInTheDocument()
    expect(screen.queryByText(/digest|eeee/)).not.toBeInTheDocument()
  })

  it("lista «N° · nombre» y después el responsable", () => {
    render(<ReviewTab {...base} activities={[
      makeActivity(),
      makeActivity({ id: "activity-2", n: 8, activity: "Charla", audienceRoles: ["operador"] }),
    ]} />)
    fireEvent.click(screen.getByLabelText("Audiencia"))
    fireEvent.click(screen.getByText("operador"))
    expect(screen.getByText("N°8 · Charla · Equipo de Prevención")).toBeInTheDocument()
  })
})
