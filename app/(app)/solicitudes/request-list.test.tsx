// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, render, screen } from "@testing-library/react"
import type { RequestProgress } from "@/lib/work-queue.types"
import { RequestList, type RequestRow } from "./request-list"

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/solicitudes",
  useSearchParams: () => new URLSearchParams(),
}))

vi.mock("./actions", () => ({ deleteRequestAction: vi.fn() }))

const progress: RequestProgress = { currentStage: "aprobacion", completedStages: [], nextAction: "Esperando aprobación", items: [] }

const row: RequestRow = {
  id: "req-1",
  code: "SOL-0001",
  requestType: "epp",
  worksiteName: "Faena Santa Fe",
  urgency: "normal",
  status: "submitted",
  itemCount: 2,
  submittedAt: null,
  createdAt: "2026-12-10T12:00:00.000Z",
  requesterId: "user-1",
  requesterName: "Persona Solicitante",
  progress,
}

afterEach(cleanup)

describe("RequestList — alcance de la lista (F46)", () => {
  it("con todas las solicitudes muestra quién solicita", () => {
    render(<RequestList requests={[row]} currentUserId="user-1" />)
    expect(screen.getAllByText("Solicita").length).toBeGreaterThan(0)
    expect(screen.getAllByText("Persona Solicitante").length).toBeGreaterThan(0)
  })

  it("con sólo las propias no repite quién solicita, ni en la tabla ni en la tarjeta", () => {
    render(<RequestList requests={[row]} currentUserId="user-1" ownOnly />)
    expect(screen.queryByText("Solicita")).toBeNull()
    expect(screen.queryByText("Persona Solicitante")).toBeNull()
    // El resto de la fila no cambia.
    expect(screen.getAllByText("Faena").length).toBeGreaterThan(0)
    expect(screen.getAllByText("SOL-0001").length).toBeGreaterThan(0)
  })
})
