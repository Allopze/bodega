// @vitest-environment jsdom
/** Plan de acción de una ejecución: textos, formatos y accesibilidad del seguimiento. */
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { ExecutionActionPlanPanel } from "./execution-action-plan-panel"

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }))
vi.mock("../../../actions/action-plan-actions", () => ({
  createPdtpActionPlanItemAction: vi.fn(),
  verifyPdtpActionPlanItemAction: vi.fn(),
  reopenPdtpActionPlanItemAction: vi.fn(),
  addPdtpFollowupAction: vi.fn(),
}))

afterEach(() => cleanup())

const item = {
  id: "a-1", n: 1, hallazgo: "Baranda suelta", accion: "Reapretar", responsable: "Ana", plazo: "2026-12-02",
  prioridad: "alta", estado: "pendiente", vencida: false,
}
const followup = { id: "f-1", fecha: "2026-12-01", estadoNuevo: "pendiente", observacion: "Acción creada", evidenciaUrl: null, evidenciaPhotos: [] }

function renderPanel(props: { items?: unknown[]; canManage?: boolean } = {}) {
  render(
    <ExecutionActionPlanPanel
      executionId="ex-1" worksiteId="ws-1" items={(props.items ?? [item]) as never}
      followupsByItem={{ "a-1": [followup] as never }} canManage={props.canManage ?? true} canVerify={false}
    />,
  )
}

describe("ExecutionActionPlanPanel", () => {
  it("vacío con permiso dice cómo agregar una acción", () => {
    renderPanel({ items: [] })
    expect(screen.getByText("Si algo quedó por corregir, pulsa «Agregar acción».")).toBeDefined()
  })

  it("vacío sin permiso sólo dice que no hay acciones", () => {
    renderPanel({ items: [], canManage: false })
    expect(screen.getByText("No hay acciones correctivas para esta ejecución.")).toBeDefined()
    expect(screen.queryByText(/Agregar acción/)).toBeNull()
  })

  it("muestra plazo, fecha de seguimiento y prioridad con su formato", () => {
    renderPanel()
    const row = screen.getByRole("button", { name: /Baranda suelta/ })
    expect(row.textContent).toContain("Plazo: 02-12-2026")
    expect(row.textContent).toContain("Alta")
    fireEvent.click(row)
    expect(screen.getByText(/01-12-2026/)).toBeDefined()
  })

  it("la fila anuncia si está desplegada y el seguimiento tiene etiquetas", () => {
    renderPanel()
    const row = screen.getByRole("button", { name: /Baranda suelta/ })
    expect(row.getAttribute("aria-expanded")).toBe("false")
    fireEvent.click(row)
    expect(row.getAttribute("aria-expanded")).toBe("true")
    expect(screen.getByRole("textbox", { name: "Observación" })).toBeDefined()
    expect(screen.getByRole("combobox", { name: "Estado" })).toBeDefined()
  })

  it("el error del seguimiento se anuncia", () => {
    renderPanel()
    fireEvent.click(screen.getByRole("button", { name: /Baranda suelta/ }))
    fireEvent.click(screen.getByRole("button", { name: "Registrar seguimiento" }))
    expect(screen.getByRole("alert").textContent).toContain("Ingresa una observación")
  })
})
