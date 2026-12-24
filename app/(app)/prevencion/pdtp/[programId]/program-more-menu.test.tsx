// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { DropdownMenuItem } from "@/components/ui/dropdown-menu"

vi.mock("./editar/import-excel-section", () => ({ ImportExcelSection: ({ programId }: { programId: string }) => <p>Carga de {programId}</p> }))

const { mockDelete, mockReplace } = vi.hoisted(() => ({ mockDelete: vi.fn(), mockReplace: vi.fn() }))
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: mockReplace }) }))
vi.mock("../actions", () => ({ deletePdtpProgramAction: mockDelete }))

import { ProgramMoreMenu } from "./program-more-menu"

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

const abrir = () => fireEvent.keyDown(screen.getByRole("button", { name: "Más acciones" }), { key: "Enter" })

describe("ProgramMoreMenu", () => {
  it("en un programa activo ofrece «Importar Excel» dentro del menú y abre su diálogo", async () => {
    render(<ProgramMoreMenu importExcel={{ programId: "p1", visibleWorksites: [] }}><DropdownMenuItem>Evaluación anual</DropdownMenuItem></ProgramMoreMenu>)
    // Fuera del menú no queda un botón que haga lo mismo.
    expect(screen.queryByRole("button", { name: "Importar Excel" })).toBeNull()

    abrir()
    expect(screen.getByRole("menuitem", { name: "Evaluación anual" })).toBeInTheDocument()
    fireEvent.click(screen.getByRole("menuitem", { name: "Importar Excel" }))

    expect(await screen.findByRole("dialog", { name: "Importar programa desde Excel" })).toHaveTextContent("Carga de p1")
    expect(screen.queryByRole("menu")).toBeNull()
  })

  it("sin importación disponible sólo muestra los demás ítems", () => {
    render(<ProgramMoreMenu><DropdownMenuItem>Evaluación anual</DropdownMenuItem></ProgramMoreMenu>)
    abrir()
    expect(screen.getAllByRole("menuitem").map((item) => item.textContent)).toEqual(["Evaluación anual"])
  })
})

describe("ProgramMoreMenu — «Eliminar borrador»", () => {
  const draft = { id: "p1", title: "Programa 2028", version: 1, activityCount: 87 }

  async function abrirConfirmacion() {
    render(<ProgramMoreMenu deleteDraft={draft}><DropdownMenuItem>Evaluación anual</DropdownMenuItem></ProgramMoreMenu>)
    abrir()
    fireEvent.click(screen.getByRole("menuitem", { name: "Eliminar borrador" }))
    return screen.findByRole("dialog", { name: "Eliminar el programa completo" })
  }

  it("va al final del menú y dice qué se borra antes de borrar", async () => {
    render(<ProgramMoreMenu deleteDraft={draft}><DropdownMenuItem>Evaluación anual</DropdownMenuItem></ProgramMoreMenu>)
    abrir()
    expect(screen.getAllByRole("menuitem").map((item) => item.textContent)).toEqual(["Evaluación anual", "Eliminar borrador"])
    fireEvent.click(screen.getByRole("menuitem", { name: "Eliminar borrador" }))
    expect(await screen.findByRole("dialog")).toHaveTextContent("«Programa 2028» v1, sus 87 actividades")
    expect(mockDelete).not.toHaveBeenCalled()
  })

  it("al confirmar borra ese programa y vuelve al listado", async () => {
    mockDelete.mockResolvedValue({ ok: true })
    await abrirConfirmacion()
    fireEvent.click(screen.getByRole("button", { name: "Eliminar definitivamente" }))
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith("/prevencion/pdtp/programas"))
    expect(mockDelete.mock.calls[0]![1].get("programId")).toBe("p1")
  })

  it("si el servicio se niega, el motivo queda en el diálogo y no navega", async () => {
    mockDelete.mockResolvedValue({ ok: false, message: "No se puede eliminar el programa: tiene 1 ejecución aprobada." })
    await abrirConfirmacion()
    fireEvent.click(screen.getByRole("button", { name: "Eliminar definitivamente" }))
    expect(await screen.findByRole("alert")).toHaveTextContent("tiene 1 ejecución aprobada")
    expect(mockReplace).not.toHaveBeenCalled()
  })
})
