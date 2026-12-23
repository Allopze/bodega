// @vitest-environment jsdom
/**
 * PRV-02 (auditoría 2026-09-28): una ejecución que llegó de otro módulo sin
 * evidencia verificada no se aprueba con un clic. El ✓ abre un diálogo que
 * exige decir qué se revisó, y ese motivo viaja a la acción. Las demás se
 * siguen aprobando directo.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"

const approvePdtpExecutionAction = vi.fn(async (_id: string, _reason?: string) => ({ ok: true }))
vi.mock("./actions", () => ({
  approvePdtpExecutionAction: (id: string, reason?: string) => approvePdtpExecutionAction(id, reason),
  rejectPdtpExecutionAction: vi.fn(async () => ({ ok: true })),
}))
vi.mock("@/lib/toast", () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

import { PdtpApprovalButtons } from "./pdtp-approval-buttons"

afterEach(cleanup)
beforeEach(() => approvePdtpExecutionAction.mockClear())

describe("PdtpApprovalButtons", () => {
  it("una ejecución registrada por quien mira no se aprueba: dice por qué (FR-08)", () => {
    render(<PdtpApprovalButtons activityId="a-1" currentUserId="u-1" pendingApprovals={[
      { id: "e-own", activityId: "a-1", month: 3, week: 2, executedByUserId: "u-1" },
      { id: "e-other", activityId: "a-1", month: 3, week: 3, executedByUserId: "u-2" },
    ]} />)

    expect(screen.queryByRole("button", { name: "Aprobar ejecución Mar semana 2" })).toBeNull()
    expect(screen.getByText(/la registraste tú, la aprueba otra persona/)).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Aprobar ejecución Mar semana 3" })).toBeInTheDocument()
  })

  it("con contexto, el nombre del botón y el diálogo dicen de qué actividad y faena se trata", async () => {
    render(<PdtpApprovalButtons activityId="a-1" context="actividad N°4, Faena Norte" pendingApprovals={[{ id: "e-1", activityId: "a-1", month: 3, week: 2 }]} />)
    expect(screen.getByRole("button", { name: "Aprobar ejecución Mar semana 2, actividad N°4, Faena Norte" })).toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: "Rechazar ejecución Mar semana 2, actividad N°4, Faena Norte" }))
    const dialog = await screen.findByRole("dialog")
    expect(dialog.textContent).toContain("Mar semana 2, actividad N°4, Faena Norte")
    expect(screen.getByLabelText(/Motivo del rechazo/)).toBeInTheDocument()
  })

  it("al rechazar dice a quién le llega el motivo; si vino de otro módulo, no promete un aviso", async () => {
    render(<PdtpApprovalButtons activityId="a-1" currentUserId="u-1" pendingApprovals={[
      { id: "e-1", activityId: "a-1", month: 3, week: 2, executedByUserId: "u-2" },
      // PRV-02: lo integrado lleva el autor del hecho de origen, que no lo registró aquí.
      { id: "e-2", activityId: "a-1", month: 3, week: 3, executedByUserId: "u-2", origin: "integration" },
      { id: "e-3", activityId: "a-1", month: 3, week: 4, executedByUserId: null },
    ]} />)
    for (const [week, text] of [[2, "Quien la registró recibe un aviso con el motivo"], [3, "Llegó desde otro módulo: no se avisa"], [4, "No consta quién la registró"]] as const) {
      fireEvent.click(await screen.findByRole("button", { name: `Rechazar ejecución Mar semana ${week}` }))
      const dialog = await screen.findByRole("dialog")
      expect(dialog.textContent).toContain(text)
      if (week !== 2) expect(dialog.textContent).not.toContain("recibe un aviso")
      expect(within(dialog).getByRole("button", { name: week === 3 ? "Rechazar" : "Rechazar y devolver" })).toBeInTheDocument()
      fireEvent.click(screen.getByRole("button", { name: "Cancelar" }))
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
    }
  })

  it("aprueba directo una ejecución con evidencia verificada", async () => {
    render(<PdtpApprovalButtons activityId="a-1" pendingApprovals={[{ id: "e-1", activityId: "a-1", month: 3, week: 2 }]} />)
    fireEvent.click(screen.getByRole("button", { name: "Aprobar ejecución Mar semana 2" }))
    await waitFor(() => expect(approvePdtpExecutionAction).toHaveBeenCalledWith("e-1", undefined))
    expect(screen.queryByRole("dialog")).toBeNull()
  })

  it("pide el motivo antes de aprobar una integración sin evidencia verificada", async () => {
    render(<PdtpApprovalButtons activityId="a-1" pendingApprovals={[{ id: "e-2", activityId: "a-1", month: 4, week: 1, needsApprovalReason: true }]} />)
    fireEvent.click(screen.getByRole("button", { name: "Aprobar ejecución Abr semana 1" }))

    const dialog = await screen.findByRole("dialog")
    expect(dialog.textContent).toContain("sin evidencia verificada")
    expect(approvePdtpExecutionAction).not.toHaveBeenCalled()

    const confirm = screen.getByRole("button", { name: "Aprobar con motivo" })
    expect((confirm as HTMLButtonElement).disabled).toBe(true)
    fireEvent.change(screen.getByRole("textbox", { name: "Motivo de la aprobación" }), { target: { value: "Revisé el acta en el módulo CPHS." } })
    expect((confirm as HTMLButtonElement).disabled).toBe(false)
    fireEvent.click(confirm)
    await waitFor(() => expect(approvePdtpExecutionAction).toHaveBeenCalledWith("e-2", "Revisé el acta en el módulo CPHS."))
  })
})
