// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { DropdownMenuItem } from "@/components/ui/dropdown-menu"

vi.mock("./editar/import-excel-section", () => ({ ImportExcelSection: ({ programId }: { programId: string }) => <p>Carga de {programId}</p> }))

import { ProgramMoreMenu } from "./program-more-menu"

afterEach(cleanup)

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
