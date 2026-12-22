// @vitest-environment jsdom
/**
 * Buscar algo que no está decía «Sin actividades · Crea una actividad…» aunque las había: el vacío de
 * la búsqueda no es el vacío de la tabla.
 */
import * as React from "react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { ShellHeaderProvider, useSafeShellHeader } from "@/components/layout/header-context"
import { TableCell, TableRow } from "@/components/ui/table"
import { DataTable } from "../data-table"

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}))

afterEach(() => cleanup())

const ROWS = [{ id: "1", name: "Inducción" }]

function table(props: Partial<React.ComponentProps<typeof DataTable<{ id: string; name: string }>>> = {}) {
  return (
    <DataTable
      caption="Actividades"
      columns={[{ key: "name", label: "Nombre" }]}
      rows={ROWS}
      searchKeys={["name"]}
      explainEmptySearch
      emptyTitle="Sin actividades"
      emptyDescription="Crea una actividad."
      renderRow={(row) => <TableRow><TableCell>{(row as { name: string }).name}</TableCell></TableRow>}
      {...props}
    />
  )
}

function TopBarSearch() {
  const { searchQuery, setSearchQuery } = useSafeShellHeader()
  return <input aria-label="Filtrar en esta página" value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} />
}

describe("DataTable: vacío por búsqueda", () => {
  it("dice «Sin resultados» con el término y deja limpiar la búsqueda del TopBar", () => {
    render(<ShellHeaderProvider><TopBarSearch />{table()}</ShellHeaderProvider>)
    fireEvent.change(screen.getByLabelText("Filtrar en esta página"), { target: { value: "zzzz" } })
    expect(screen.getByText("Sin resultados")).toBeInTheDocument()
    expect(screen.getByText("Nada coincide con «zzzz».")).toBeInTheDocument()
    expect(screen.queryByText("Sin actividades")).toBeNull()

    fireEvent.click(screen.getByRole("button", { name: "Limpiar búsqueda" }))
    expect(screen.getByRole("cell", { name: "Inducción" })).toBeInTheDocument()
    expect(screen.getByLabelText("Filtrar en esta página")).toHaveValue("")
  })

  it("con buscador propio, limpiar avisa al dueño de la búsqueda", () => {
    const onSearchChange = vi.fn()
    render(table({ search: "zzzz", onSearchChange }))
    fireEvent.click(screen.getByRole("button", { name: "Limpiar búsqueda" }))
    expect(onSearchChange).toHaveBeenCalledWith("")
  })

  it("sin pedirlo, manda el vacío de quien usa la tabla", () => {
    render(table({ explainEmptySearch: false, search: "zzzz", onSearchChange: () => {} }))
    expect(screen.getByText("Sin actividades")).toBeInTheDocument()
  })

  it("sin filas, el vacío es el de la tabla aunque haya algo escrito", () => {
    render(table({ rows: [], search: "zzzz", onSearchChange: () => {} }))
    expect(screen.getByText("Sin actividades")).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Limpiar búsqueda" })).toBeNull()
  })
})
