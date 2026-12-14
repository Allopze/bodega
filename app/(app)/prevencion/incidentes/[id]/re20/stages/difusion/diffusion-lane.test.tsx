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
})
