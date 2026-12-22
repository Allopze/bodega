// @vitest-environment jsdom
/**
 * La bandeja mostraba las evidencias apiladas en una columna y los botones en
 * otra: con varias semanas pendientes no se sabía qué se estaba aprobando.
 */
import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react"

vi.mock("../actions", () => ({ approvePdtpExecutionAction: vi.fn(), rejectPdtpExecutionAction: vi.fn() }))

import { TooltipProvider } from "@/components/ui/tooltip"
import type { PendingPdtpExecution } from "@/lib/services/pdtp/executions"
import { PendingExecutionsList } from "./pending-executions-list"

afterEach(cleanup)

const base: PendingPdtpExecution = {
  id: "e1", activityId: "a4", activityN: 4, activityName: "Difundir el plan", worksiteId: "w1", worksiteName: "Faena Norte",
  year: 2026, month: 12, week: 3, executedQuantity: 1, evidenceText: "Acta de la semana 3", evidenceUrl: null, evidencePhotos: [],
  executedByUserId: "u-otra", executedByName: "Rosa Soto", executedAt: "2026-12-18T15:00:00.000Z",
  lacksEvidence: false, needsApprovalReason: false, origin: "manual",
}
const show = (rows: PendingPdtpExecution[]) => render(
  <TooltipProvider><PendingExecutionsList executions={rows} currentUserId="u-yo" /></TooltipProvider>,
)
const lineOf = (text: string) => screen.getByText(text).closest("li")!

describe("PendingExecutionsList", () => {
  it("cada semana va con su evidencia, quién la registró y sus propios botones", () => {
    show([base, { ...base, id: "e2", week: 4, evidenceText: "Acta de la semana 4" }])
    expect(screen.getAllByRole("heading", { level: 2 })).toHaveLength(1)
    expect(screen.getByText(/2 semanas por aprobar/)).toBeInTheDocument()

    const third = within(lineOf("Dic 2026 · semana 3"))
    expect(third.getByText(/Acta de la semana 3/)).toBeInTheDocument()
    expect(third.queryByText(/Acta de la semana 4/)).toBeNull()
    expect(third.getByText(/La registró Rosa Soto/)).toBeInTheDocument()
    expect(third.getByRole("button", { name: "Aprobar ejecución Dic semana 3, actividad N°4, Faena Norte" })).toHaveTextContent("✓ Aprobar")
    expect(third.getByRole("button", { name: "Rechazar ejecución Dic semana 3, actividad N°4, Faena Norte" })).toBeInTheDocument()
  })

  it("sin respaldo no ofrece aprobar, que el servidor siempre niega: dice qué hacer", () => {
    show([{ ...base, evidenceText: null, lacksEvidence: true }])
    expect(screen.queryByRole("button", { name: /^Aprobar/ })).toBeNull()
    expect(screen.getByRole("button", { name: /^Rechazar/ })).toBeInTheDocument()
    expect(screen.getByText(/Recházala para que lo adjunten/)).toBeInTheDocument()
  })

  it("con muchas actividades pagina, y al aprobarse las últimas muestra la página que queda", () => {
    const many = Array.from({ length: 16 }, (_, i) => ({ ...base, id: `e${i}`, activityId: `a${i}`, activityN: i + 1, activityName: `Actividad ${i + 1}` }))
    const { rerender } = show(many)
    expect(screen.getByText("16 semanas por aprobar en total.")).toBeInTheDocument()
    expect(screen.getAllByRole("heading", { level: 2 })).toHaveLength(15)

    fireEvent.click(screen.getByRole("button", { name: "Página siguiente" }))
    expect(screen.getAllByRole("heading", { level: 2 }).map((heading) => heading.textContent)).toEqual(["N°16 Actividad 16"])

    rerender(<TooltipProvider><PendingExecutionsList executions={many.slice(0, 15)} currentUserId="u-yo" /></TooltipProvider>)
    expect(screen.getAllByRole("heading", { level: 2 })).toHaveLength(15)
  })
})
