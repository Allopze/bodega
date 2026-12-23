// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import type { pdtpActivities, pdtpPrograms } from "@/db/schema"
import { PdtpBuilderTabs } from "./builder-tabs"

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }) }))
vi.mock("../../actions", () => ({}))
vi.mock("./guided-activity-form", () => ({ GuidedActivityForm: () => null }))

afterEach(() => cleanup())

const PROGRAM = { id: "program-1", year: 2027, version: 1, periodStart: null, periodEnd: null, appliesToAllWorksites: true, title: "Programa" } as unknown as typeof pdtpPrograms.$inferSelect

const ACTIVITY = {
  id: "act-1", n: 7, activity: "Descripción larga de lo que hay que revisar en terreno", status: "active",
  responsibleSlugs: [], responsibleDisplay: "", scheduleMode: "scheduled", recurrenceRule: null,
} as unknown as typeof pdtpActivities.$inferSelect

function renderFaenas() {
  return render(
    <PdtpBuilderTabs
      program={PROGRAM} sheets={[]} activities={[ACTIVITY]} schedule={[]} objectives={[]} userId="user-1" canDelete={false}
      adoptedTitles={{ "act-1": "Inspección de extintores" }}
      responsibleCatalog={[]} catalogActivities={[]}
      visibleWorksites={[{ id: "ws-1", name: "Faena Norte", code: "FN" }]}
      canManageWorksiteMembership={false} memberWorksiteIds={[]} activityWorksiteExclusions={[]} activityWorksiteParams={[]}
      activityScheduleOverrides={[]} activityExecutionConfigs={[]} activityReminderRules={[]} baseComparison={null}
      coverageIssues={[]} executorAssignments={[]} executorRoleOptions={[]} revisionDiffDecisions={[]} connectors={[]}
      initialStep="faenas"
    />,
  )
}

describe("Ajustes por faena", () => {
  it("llama a la actividad por su título y cada «Configurar» dice cuál es", () => {
    renderFaenas()
    expect(screen.getByText("Inspección de extintores")).toBeInTheDocument()
    expect(screen.queryByText(/Descripción larga/)).not.toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Configurar actividad N°7" })).toBeInTheDocument()
  })

  it("dice que el motivo pide 10 caracteres", () => {
    renderFaenas()
    fireEvent.click(screen.getByRole("button", { name: "Configurar actividad N°7" }))
    expect(screen.getByLabelText(/Motivo del ajuste/)).toHaveAccessibleDescription(/al menos 10 caracteres/)
  })
})
