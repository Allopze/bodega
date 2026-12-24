// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { WorksiteScopePanel } from "./builder-tabs"

const { mockSetWorksites, mockRefresh } = vi.hoisted(() => ({
  mockSetWorksites: vi.fn(),
  mockRefresh: vi.fn(),
}))

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: mockRefresh, push: vi.fn() }) }))
vi.mock("../../actions/worksites-actions", () => ({
  setPdtpProgramWorksitesAction: mockSetWorksites,
}))

const WORKSITES = [
  { id: "ws-1", name: "Faena Uno", code: "F1" },
  { id: "ws-2", name: "Faena Dos", code: "F2" },
]

beforeEach(() => {
  mockSetWorksites.mockResolvedValue({ ok: true })
})

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

describe("WorksiteScopePanel", () => {
  it("saves the toggled worksite selection as the new program membership", async () => {
    render(<WorksiteScopePanel programId="program-1" visibleWorksites={WORKSITES} memberWorksiteIds={[]} appliesToAllWorksites />)

    expect(screen.getByText("Se aplica en todas las faenas (2).")).toBeDefined()
    fireEvent.click(screen.getByRole("checkbox", { name: /Faena Uno/ }))
    fireEvent.click(screen.getByRole("button", { name: "Guardar faenas" }))

    await vi.waitFor(() => expect(mockSetWorksites).toHaveBeenCalledWith({ programId: "program-1", worksiteIds: ["ws-1"] }))
    await vi.waitFor(() => expect(mockRefresh).toHaveBeenCalled())
  })

  it("sin definir dice que no se puede enviar, y ofrece aplicarlo en todas con ese nombre", async () => {
    render(<WorksiteScopePanel programId="program-1" visibleWorksites={WORKSITES} memberWorksiteIds={["ws-1"]} appliesToAllWorksites={false} />)
    fireEvent.click(screen.getByRole("checkbox", { name: /Faena Uno/ }))
    fireEvent.click(screen.getByRole("button", { name: "Aplicar en todas las faenas" }))
    await vi.waitFor(() => expect(mockSetWorksites).toHaveBeenCalledWith(expect.objectContaining({ programId: "program-1", worksiteIds: [] })))
    cleanup()

    render(<WorksiteScopePanel programId="program-1" visibleWorksites={WORKSITES} memberWorksiteIds={[]} appliesToAllWorksites={false} />)
    expect(screen.getByText("Aún no está definido: el programa no se puede enviar a revisión.")).toBeInTheDocument()
  })

  it("shows an action error without refreshing", async () => {
    mockSetWorksites.mockResolvedValueOnce({ ok: false, message: "Sin alcance global." })
    render(<WorksiteScopePanel programId="program-1" visibleWorksites={WORKSITES} memberWorksiteIds={[]} appliesToAllWorksites />)

    fireEvent.click(screen.getByRole("checkbox", { name: /Faena Uno/ }))
    fireEvent.click(screen.getByRole("button", { name: "Guardar faenas" }))

    expect(await screen.findByText("Sin alcance global.")).toBeDefined()
    expect(mockRefresh).not.toHaveBeenCalled()
  })
})
