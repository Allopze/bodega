// @vitest-environment jsdom

import { render, screen } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"
import type { Re20WorkspaceApi } from "../../use-re20-workspace"

vi.mock("../../../../actions", () => ({ confirmIncidentDiffusionAction: vi.fn(), markIncidentDiffusionAction: vi.fn() }))

import { DiffusionLane } from "./diffusion-lane"

describe("DiffusionLane: quién confirma", () => {
  it("no ofrece como confirmador a quien marcó la difusión", () => {
    const ws = {
      readOnly: false,
      canRecordLateStages: true,
      currentUser: { id: "sup" },
      permissions: { canConfirmDiffusion: false },
      people: [
        { id: "jt", name: "JT Asignado", canDiffuse: true },
        { id: "otra", name: "Otra Persona", canDiffuse: true },
        { id: "sup", name: "Supervisor", canDiffuse: true },
      ],
      diffusions: [{ id: "d1", kind: "shift", status: "marked", summary: "Charla", markedAt: "2026-12-01T12:00:00.000Z", markedByUserId: "jt", markedByName: "JT Asignado" }],
    } as unknown as Re20WorkspaceApi
    render(<DiffusionLane ws={ws} kind="shift" markedHere={new Set()} onMarked={vi.fn()} id="x" />)
    expect(screen.getByText(/la confirma Otra Persona\./)).toBeTruthy()
    expect(screen.queryByText(/la confirma[^.]*JT Asignado/)).toBeNull()
  })

  it("con el caso cerrado sigue permitiendo marcar y confirmar: la difusión es de la etapa 6 (D17)", () => {
    const ws = {
      readOnly: true,
      canRecordLateStages: true,
      incident: { id: "inc-1", status: "closed" },
      currentUser: { id: "sup" },
      permissions: { canConfirmDiffusion: true },
      people: [],
      diffusions: [{ id: "d1", kind: "shift", status: "pending_confirmation", summary: "Charla de turno", markedAt: "2026-12-01T12:00:00.000Z", markedByUserId: "jt", markedByName: "JT Asignado" }],
    } as unknown as Re20WorkspaceApi
    render(<DiffusionLane ws={ws} kind="shift" markedHere={new Set()} onMarked={vi.fn()} id="x" />)
    expect(screen.getByRole("button", { name: "Confirmar que se difundió" })).toBeTruthy()
    expect(screen.getByRole("button", { name: /Marcar|Registrar|Difundir/i })).toBeTruthy()
  })
})
