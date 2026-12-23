// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, render, screen } from "@testing-library/react"
import { ExecutorAssignmentsPanel } from "./executor-assignments-panel"

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }))
vi.mock("../../actions", () => ({ setPdtpActivityExecutorAssignmentsAction: vi.fn() }))

afterEach(() => cleanup())

const ACTIVITY = { id: "act-1", n: 7, activity: "Inspección de extintores", status: "active" }

describe("ExecutorAssignmentsPanel", () => {
  it("no ocupa pantalla cuando no hay nada que resolver", () => {
    const { container } = render(<ExecutorAssignmentsPanel programId="p" activities={[ACTIVITY]} roleOptions={[]} assignments={[]} coverageIssues={[]} />)
    expect(container).toBeEmptyDOMElement()
  })

  it("dice en llano qué falta", () => {
    render(<ExecutorAssignmentsPanel programId="p" activities={[ACTIVITY]} roleOptions={[]} assignments={[]}
      coverageIssues={[{ n: 7, status: "executor_required", reason: "Se acredita en X; falta asignar", destinationModule: "Inspecciones" }]} />)
    expect(screen.getByRole("heading", { name: "Falta decidir quién registra estas actividades" })).toBeInTheDocument()
    expect(screen.getByText(/Falta elegir el rol que la registra/)).toBeInTheDocument()
    expect(screen.queryByText(/acredita/i)).not.toBeInTheDocument()
  })
})
