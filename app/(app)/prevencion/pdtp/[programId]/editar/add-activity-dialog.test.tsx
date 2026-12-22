// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import type { pdtpPrograms } from "@/db/schema"
import { PdtpBuilderTabs } from "./builder-tabs"

const { mockReplace } = vi.hoisted(() => ({ mockReplace: vi.fn() }))

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: mockReplace }) }))
vi.mock("../../actions", () => ({}))
vi.mock("./guided-activity-form", () => ({
  GuidedActivityForm: (props: { returnTo?: string; hideHeader?: boolean; initialCatalogActivityId?: string; onSaved: (saved: { activityId: string; title: string }) => void; onCancel: () => void }) => (
    <div data-testid="creator" data-return={props.returnTo} data-hide-header={String(props.hideHeader)} data-catalog={props.initialCatalogActivityId ?? ""}>
      <button type="button" onClick={() => props.onSaved({ activityId: "act-1", title: "Nueva" })}>Guardar actividad</button>
      <button type="button" onClick={props.onCancel}>Cancelar</button>
    </div>
  ),
}))

const PROGRAM = { id: "program-1", year: 2027, version: 1, periodStart: null, periodEnd: null } as unknown as typeof pdtpPrograms.$inferSelect

function renderEditor(props: Partial<React.ComponentProps<typeof PdtpBuilderTabs>> = {}) {
  return render(
    <PdtpBuilderTabs
      program={PROGRAM}
      sheets={[]}
      activities={[]}
      schedule={[]}
      objectives={[]}
      userId="user-1"
      canDelete={false}
      responsibleCatalog={[]}
      catalogActivities={[]}
      visibleWorksites={[]}
      canManageWorksiteMembership={false}
      memberWorksiteIds={[]}
      activityWorksiteExclusions={[]}
      activityWorksiteParams={[]}
      activityScheduleOverrides={[]}
      activityExecutionConfigs={[]}
      activityReminderRules={[]}
      baseComparison={null}
      coverageIssues={[]}
      executorAssignments={[]}
      executorRoleOptions={[]}
      revisionDiffDecisions={[]}
      connectors={[]}
      {...props}
    />,
  )
}

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
  window.sessionStorage.clear()
  window.history.pushState(null, "", "/")
})

describe("«Agregar actividad»", () => {
  it("muestra la lista primero y abre el formulario en un diálogo", () => {
    renderEditor()
    expect(screen.queryByTestId("creator")).toBeNull()
    // La cabecera y el estado vacío la ofrecen.
    const buttons = screen.getAllByRole("button", { name: "Agregar actividad" })
    expect(buttons).toHaveLength(2)
    fireEvent.click(buttons[0]!)
    expect(screen.getByRole("dialog", { name: "Agregar actividad" })).toBeInTheDocument()
    expect(screen.getByTestId("creator")).toHaveAttribute("data-hide-header", "true")
    expect(screen.getByTestId("creator")).toHaveAttribute("data-return", "/prevencion/pdtp/program-1/editar?agregar=1")
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }))
    expect(screen.queryByRole("dialog")).toBeNull()
    expect(mockReplace).not.toHaveBeenCalled()
  })

  it.each(["Cancelar", "Guardar actividad"])("llega abierto y «%s» limpia la URL para que no se reabra", (button) => {
    window.history.pushState(null, "", "/prevencion/pdtp/program-1/editar?agregar=1&catalogActivityId=cat-1&volver=%2Fx")
    renderEditor({ initialAddOpen: true, initialCatalogActivityId: "cat-1" })
    expect(screen.getByTestId("creator")).toHaveAttribute("data-catalog", "cat-1")
    fireEvent.click(screen.getByRole("button", { name: button }))
    expect(screen.queryByRole("dialog")).toBeNull()
    expect(mockReplace).toHaveBeenCalledWith("/prevencion/pdtp/program-1/editar?volver=%2Fx", { scroll: false })
  })
})
