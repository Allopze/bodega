// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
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
  it("offers a route to complete missing evidence declarations from review", () => {
    render(
      <ReviewTab
        program={PROGRAM}
        activities={[
          makeActivity(),
          makeActivity({ id: "activity-2", n: 8, evidenceRequirement: "Acta firmada" }),
        ]}
        responsibleCatalog={[]}
        visibleWorksites={[]}
        memberWorksiteIds={[]}
        appliesToAllWorksites
        activityWorksiteExclusions={[]}
        baseComparison={null}
        revisionDiffDecisions={[]}
      />,
    )

    expect(screen.getByText("Evidencia mínima")).toBeInTheDocument()
    expect(screen.getByText(/Aquí defines qué respaldo mínimo debe quedar/)).toBeInTheDocument()
    expect(screen.getByText(/El archivo, registro u observación se incorpora al registrar la ejecución/)).toBeInTheDocument()
    expect(screen.getByText("1 sin requisito de evidencia declarado")).toBeInTheDocument()
    expect(screen.getByText(/Faltan: N°7/)).toBeInTheDocument()
    const link = screen.getByRole("link", { name: "Definir evidencia en Actividades" })
    expect(link).toHaveAttribute("href", "/prevencion/pdtp/program-1/editar?seccion=actividades")
  })

  const base = {
    program: PROGRAM, responsibleCatalog: [], visibleWorksites: [], memberWorksiteIds: [],
    appliesToAllWorksites: true, activityWorksiteExclusions: [], baseComparison: null, revisionDiffDecisions: [],
  }

  it("dice cuáles faltan por programar y dónde se corrigen", () => {
    render(<ReviewTab {...base} activities={[
      makeActivity({ evidenceRequirement: "Acta", recurrenceRule: null, sourceSheetRow: 0 }),
      makeActivity({ id: "activity-2", n: 9, evidenceRequirement: "Acta", scheduleClassificationStatus: "needs_review" }),
    ]} />)
    expect(screen.getByText("Faltan: N°7")).toBeInTheDocument()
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
