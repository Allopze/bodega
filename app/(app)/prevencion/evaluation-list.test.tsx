// @vitest-environment jsdom

import { render, screen } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }),
}))

const { EvaluationList } = await import("./evaluation-list")

const { EVALUATIONS_PAGE_SIZE } = await import("./evaluation-list-constants")

function grupo(index: number) {
  return {
    workerId: `worker-${index}`,
    workerName: `Trabajador ${index}`,
    workerRut: `11.111.11${index}-1`,
    worksiteId: "ws-1",
    worksiteName: "Faena Norte",
    evaluations: [{
      id: `eval-${index}`,
      evaluatorRole: "prevencionista_faena" as const,
      estado: "cerrado",
      resultadoFinal: "habilitado_autonomo",
    }],
  }
}

const props = { canCreate: false, canDelete: false }

describe("EvaluationList", () => {
  it("declara el recorte por página y ofrece ir a la página siguiente", () => {
    render(<EvaluationList {...props} workerGroups={Array.from({ length: EVALUATIONS_PAGE_SIZE }, (_, i) => grupo(i)) as never} page={1} hasMore />)

    const aviso = screen.getByTestId("evaluations-page-notice")
    expect(aviso.textContent).toContain("Se muestran hasta 50 trabajadores por página")
    expect(aviso.textContent).toContain("Hay más trabajadores")
    expect(screen.getByRole("link", { name: "Siguientes" }).getAttribute("href")).toBe("/prevencion/evaluaciones?page=2")
  })

  it("en la última página no promete más trabajadores y ofrece volver", () => {
    render(<EvaluationList {...props} workerGroups={[grupo(1)] as never} page={2} />)

    expect(screen.getByTestId("evaluations-page-notice").textContent).not.toContain("Hay más trabajadores")
    expect(screen.queryByRole("link", { name: "Siguientes" })).toBeNull()
    expect(screen.getByRole("link", { name: "Anteriores" }).getAttribute("href")).toBe("/prevencion/evaluaciones")
  })

  it("en el teléfono muestra una tarjeta por trabajador con faena y estados", () => {
    render(<EvaluationList {...props} workerGroups={[grupo(1)] as never} />)
    // La tabla de seis columnas obligaba a desplazarse de lado; bajo `md` hay tarjeta.
    expect(screen.getAllByRole("link", { name: "Trabajador 1" })).toHaveLength(2)
    expect(screen.getByText("RUT 11.111.111-1")).toBeTruthy()
    expect(screen.getAllByText("Faena Norte").length).toBeGreaterThanOrEqual(1)
    expect(screen.getAllByText("Habilitado autónomo").length).toBeGreaterThanOrEqual(1)
  })

  it("una evaluación legada sin rol cuenta como del prevencionista, no como pendiente", () => {
    const { unmount } = render(<EvaluationList {...props} workerGroups={[grupo(1)] as never} />)
    const pendientesConRol = screen.getAllByText("Pendiente").length
    unmount()

    const legada = grupo(1)
    legada.evaluations[0]!.evaluatorRole = null as never
    render(<EvaluationList {...props} workerGroups={[legada] as never} />)

    // Sólo «Admin. de contrato» y «Conductor líder» siguen pendientes, igual que con rol.
    expect(screen.getAllByText("Pendiente")).toHaveLength(pendientesConRol)
    expect(screen.getAllByText("Habilitado autónomo").length).toBeGreaterThanOrEqual(1)
  })
})
