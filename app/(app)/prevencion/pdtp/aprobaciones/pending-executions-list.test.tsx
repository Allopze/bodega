// @vitest-environment jsdom
/**
 * La bandeja mostraba las evidencias apiladas en una columna y los botones en
 * otra: con varias semanas pendientes no se sabía qué se estaba aprobando.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"

const approveMany = vi.hoisted(() => vi.fn())
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }))
vi.mock("../actions", () => ({ approvePdtpExecutionAction: vi.fn(), approvePdtpExecutionsAction: approveMany, rejectPdtpExecutionAction: vi.fn() }))
vi.mock("@/lib/toast", () => ({ toast }))

import { TooltipProvider } from "@/components/ui/tooltip"
import type { PendingPdtpExecution } from "@/lib/services/pdtp/executions"
import { PendingExecutionsList } from "./pending-executions-list"

afterEach(cleanup)

const base: PendingPdtpExecution = {
  id: "e1", activityId: "a4", activityN: 4, activityName: "Difundir el plan", worksiteId: "w1", worksiteName: "Faena Norte",
  year: 2026, month: 12, week: 3, executedQuantity: 1, evidenceText: "Acta de la semana 3", evidenceUrl: null, evidencePhotos: [],
  executedByUserId: "u-otra", executedByName: "Rosa Soto", executedAt: "2026-12-18T15:00:00.000Z",
  lacksEvidence: false, needsApprovalReason: false, allowsBatchApproval: true, origin: "manual",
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

describe("PendingExecutionsList — aprobar varias a la vez", () => {
  const box = (name: RegExp) => screen.getByRole("checkbox", { name }) as HTMLInputElement
  const bar = () => screen.queryByRole("region", { name: "Aprobar las semanas elegidas" })
  const week = (id: string, extra: Partial<PendingPdtpExecution> = {}) => ({ ...base, id, ...extra })

  beforeEach(() => {
    approveMany.mockReset()
    toast.success.mockClear()
    toast.error.mockClear()
  })

  it("sólo llevan casilla las que muestran evidencia y no son propias", () => {
    show([
      week("e1", { week: 1 }), week("e2", { week: 2 }),
      week("e3", { week: 3, allowsBatchApproval: false }), week("e4", { week: 4, executedByUserId: "u-yo" }),
    ])
    expect(screen.getAllByRole("checkbox").map((item) => item.closest("label")!.textContent)).toEqual([
      "Marcar las 2 semanas con evidencia",
      "Marcar Dic 2026 semana 1, actividad N°4, Faena Norte",
      "Marcar Dic 2026 semana 2, actividad N°4, Faena Norte",
    ])
    expect(bar()).toBeNull()
  })

  it("con una sola por faena no hay nada que juntar: no aparecen casillas", () => {
    show([week("e1"), week("e2", { worksiteId: "w2", worksiteName: "Faena Sur" })])
    expect(screen.queryByRole("checkbox")).toBeNull()
    expect(screen.queryByText(/Marca varias semanas/)).toBeNull()
  })

  it("aprueba las elegidas con un clic, sin confirmación, y limpia la selección", async () => {
    approveMany.mockResolvedValue({ ok: true, message: "Se aprobaron 2 semanas.", approvedIds: ["e1", "e2"], failures: [] })
    show([week("e1", { week: 1 }), week("e2", { week: 2 }), week("e3", { week: 3 })])
    fireEvent.click(box(/semana 1/))
    expect(box(/^Marcar las 3/).indeterminate).toBe(true)
    fireEvent.click(box(/semana 2/))
    expect(bar()).toHaveTextContent("2 semanas elegidas de Faena Norte")
    fireEvent.click(screen.getByRole("button", { name: "Aprobar 2" }))
    await waitFor(() => expect(approveMany).toHaveBeenCalledWith(["e1", "e2"]))
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Se aprobaron 2 semanas."))
    expect(bar()).toBeNull()
  })

  it("la casilla del bloque marca y desmarca todas las suyas", () => {
    show([week("e1", { week: 1 }), week("e2", { week: 2 })])
    fireEvent.click(box(/^Marcar las 2/))
    expect(bar()).toHaveTextContent("2 semanas elegidas")
    fireEvent.click(box(/^Marcar las 2/))
    expect(bar()).toBeNull()
  })

  it("de una faena a la vez: las otras se bloquean y la barra dice por qué", () => {
    show([
      week("e1", { week: 1 }), week("e2", { week: 2 }),
      week("e3", { worksiteId: "w2", worksiteName: "Faena Sur" }),
    ])
    fireEvent.click(box(/semana 1/))
    expect(box(/Faena Sur/).disabled).toBe(true)
    expect(bar()).toHaveTextContent("Para elegir de otra faena, aprueba éstas o quita la selección.")
    fireEvent.click(screen.getByRole("button", { name: "Quitar selección" }))
    expect(box(/Faena Sur/).disabled).toBe(false)
  })

  it("lo que no se pudo aprobar no se anuncia como éxito y queda escrito, con el foco en el motivo", async () => {
    approveMany.mockResolvedValue({ ok: false, message: "Se aprobó 1 semana. 1 no se pudo aprobar: revisa el motivo en la lista.", approvedIds: ["e1"], failures: [{ executionId: "e2", message: "La ejecución ya fue aprobada." }] })
    const { rerender } = show([week("e1", { week: 1 }), week("e2", { week: 2 })])
    fireEvent.click(box(/^Marcar las 2/))
    fireEvent.click(screen.getByRole("button", { name: "Aprobar 2" }))
    const alert = await screen.findByRole("alert")
    expect(alert).toHaveTextContent("1 semana sin aprobar")
    expect(alert).toHaveTextContent("N°4 Difundir el plan, Dic 2026 semana 2: La ejecución ya fue aprobada.")
    expect(alert.parentElement).toHaveFocus()
    await waitFor(() => expect(toast.error.mock.calls[0]![0]).toContain("1 no se pudo aprobar"))
    expect(toast.success).not.toHaveBeenCalled()
    expect(bar()).toBeNull()
    // Aunque la bandeja quede vacía, el motivo sigue a la vista.
    rerender(<TooltipProvider><PendingExecutionsList executions={[]} currentUserId="u-yo" /></TooltipProvider>)
    expect(screen.getByRole("alert")).toHaveTextContent("La ejecución ya fue aprobada.")
    expect(screen.getByText("Sin pendientes")).toBeInTheDocument()
  })

  it("sin señal conserva la selección para reintentar", async () => {
    approveMany.mockRejectedValue(new TypeError("Failed to fetch"))
    show([week("e1", { week: 1 }), week("e2", { week: 2 })])
    fireEvent.click(box(/^Marcar las 2/))
    fireEvent.click(screen.getByRole("button", { name: "Aprobar 2" }))
    await waitFor(() => expect(toast.error).toHaveBeenCalled())
    expect(bar()).toHaveTextContent("2 semanas elegidas")
  })

  it("lo que otra persona resolvió mientras tanto sale de la selección", () => {
    const rows = [week("e1", { week: 1 }), week("e2", { week: 2 }), week("e3", { week: 3 })]
    const { rerender } = show(rows)
    fireEvent.click(box(/^Marcar las 3/))
    rerender(<TooltipProvider><PendingExecutionsList executions={rows.slice(1)} currentUserId="u-yo" /></TooltipProvider>)
    expect(bar()).toHaveTextContent("2 semanas elegidas")
    // Corregida y reenviada vuelve con el mismo id: no puede volver marcada.
    rerender(<TooltipProvider><PendingExecutionsList executions={[...rows]} currentUserId="u-yo" /></TooltipProvider>)
    expect(bar()).toHaveTextContent("2 semanas elegidas")
    expect(box(/semana 1/).checked).toBe(false)
  })

  it("con más del tope no deja aprobar y dice cuántas sobran", () => {
    show(Array.from({ length: 101 }, (_, i) => week(`e${i}`, { year: 2000 + i, week: 1 })))
    fireEvent.click(box(/^Marcar las 101/))
    expect(bar()).toHaveTextContent("Se aprueban hasta 100 a la vez: desmarca 1.")
    expect(screen.getByRole("button", { name: "Aprobar 101" })).toBeDisabled()
  })

  it("dos casos de la misma actividad, faena y semana se distinguen", () => {
    show([week("e1"), week("e2")])
    expect(box(/registro 1 de 2/)).not.toBe(box(/registro 2 de 2/))
    expect(screen.getByRole("button", { name: /^Aprobar ejecución Dic semana 3.*registro 2 de 2$/ })).toBeInTheDocument()
  })

  it("lo que llegó de otro módulo no dice que alguien lo registró aquí", () => {
    show([week("e1", { origin: "integration" }), week("e2", { week: 4, executedByUserId: null, executedByName: null })])
    expect(within(lineOf("Dic 2026 · semana 3")).getByText(/^Llegó desde otro módulo, por Rosa Soto/)).toBeInTheDocument()
    expect(within(lineOf("Dic 2026 · semana 4")).getByText(/^No consta quién la registró/)).toBeInTheDocument()
  })

  it("dice la cantidad cuando no es 1, y que un 0 no suma", () => {
    show([week("e1", { week: 1 }), week("e2", { week: 2, executedQuantity: 3 }), week("e3", { week: 3, executedQuantity: 0, allowsBatchApproval: false })])
    expect(within(lineOf("Dic 2026 · semana 1")).queryByText(/Cantidad/)).toBeNull()
    expect(within(lineOf("Dic 2026 · semana 2")).getByText("Cantidad: 3")).toBeInTheDocument()
    expect(within(lineOf("Dic 2026 · semana 3")).getByText("Cantidad: 0 (no suma cumplimiento)")).toBeInTheDocument()
  })
})
