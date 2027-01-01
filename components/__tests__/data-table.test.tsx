// @vitest-environment jsdom
import * as React from "react"
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest"
import { render, screen, cleanup, fireEvent, act, waitFor } from "@testing-library/react"

const mockReplace = vi.fn()
let mockSearchParams = new URLSearchParams()
vi.mock("next/navigation", () => ({
  useSearchParams: () => mockSearchParams,
  useRouter: () => ({ replace: mockReplace }),
}))

import { DataTable, type DataTableProps } from "@/components/ui/data-table"
import { HIGHLIGHT_MS } from "@/lib/motion"
import { ShellHeaderProvider } from "@/components/layout/header-context"
import { TableRow, TableCell, TableRoot, Table, TableBody } from "@/components/ui/table"

const COLUMNS = [
  { key: "name", label: "Nombre", sortable: true },
  { key: "email", label: "Email", sortable: true },
  { key: "role", label: "Rol" },
]

const ROWS = [
  { id: "1", name: "Ana López", email: "ana@chome.cl", role: "Admin" },
  { id: "2", name: "Juan Pérez", email: "juan@chome.cl", role: "Usuario" },
  { id: "3", name: "María García", email: "maria@chome.cl", role: "Editor" },
]

function withProvider(ui: React.ReactElement) {
  return <ShellHeaderProvider>{ui}</ShellHeaderProvider>
}

describe("DataTable", () => {
  afterEach(() => {
    cleanup()
    mockSearchParams = new URLSearchParams()
  })

  it("renders table with headers and rows", () => {
    render(
      withProvider(
        <DataTable
          caption="Usuarios de prueba"
          columns={COLUMNS}
          rows={ROWS}
          searchKeys={["name", "email"]}
          renderRow={(row) => (
            <TableRow key={row.id as string}>
              <TableCell>{row.name as string}</TableCell>
              <TableCell>{row.email as string}</TableCell>
              <TableCell>{row.role as string}</TableCell>
            </TableRow>
          )}
        />,
      ),
    )

    expect(screen.getByText("Nombre")).toBeDefined()
    expect(screen.getByText("Email")).toBeDefined()
    expect(screen.getByText("Rol")).toBeDefined()
    expect(screen.getByText("Ana López")).toBeDefined()
    expect(screen.getByText("Juan Pérez")).toBeDefined()
    expect(screen.getByText("María García")).toBeDefined()
  })

  it("con `serverSort` no reordena la página: marca la columna y avisa el orden que sigue", () => {
    const onChange = vi.fn()
    const table = (key: string | null, dir: "asc" | "desc" | null) => withProvider(
      <DataTable
        caption="Usuarios de prueba"
        columns={COLUMNS}
        rows={[...ROWS].reverse()}
        searchKeys={["name"]}
        serverSort={{ key, dir, onChange }}
        renderRow={(row) => <TableRow key={row.id}><TableCell>{row.name}</TableCell></TableRow>}
      />,
    )
    const { rerender } = render(table("name", "asc"))
    expect(screen.getAllByRole("cell").map((cell) => cell.textContent)).toEqual(["María García", "Juan Pérez", "Ana López"])
    expect(screen.getByRole("columnheader", { name: /Nombre/ })).toHaveAttribute("aria-sort", "ascending")
    fireEvent.click(screen.getByRole("button", { name: /Ordenar por Nombre/ }))
    expect(onChange).toHaveBeenLastCalledWith("name", "desc")
    rerender(table("name", "desc"))
    fireEvent.click(screen.getByRole("button", { name: /Ordenar por Nombre/ }))
    expect(onChange).toHaveBeenLastCalledWith(null, null)
    fireEvent.click(screen.getByRole("button", { name: /Ordenar por Email/ }))
    expect(onChange).toHaveBeenLastCalledWith("email", "asc")
  })

  it("keeps showing real rows if the dataset shrinks while on a later page (UIUX-009)", () => {
    const renderRow = (row: (typeof ROWS)[number]) => (
      <TableRow key={row.id}>
        <TableCell>{row.name}</TableCell>
      </TableRow>
    )

    const { rerender } = render(
      withProvider(
        <DataTable
          caption="Usuarios de prueba"
          columns={COLUMNS}
          rows={ROWS}
          searchKeys={["name", "email"]}
          pageSize={1}
          renderRow={renderRow}
          emptyTitle="Sin resultados"
        />,
      ),
    )

    // Cada fila ocupa su propia página (pageSize=1): ir a la página 3.
    fireEvent.click(screen.getByLabelText("Ir a página 3"))
    expect(screen.getByText("María García")).toBeDefined()

    // El dataset se reduce (p. ej. el buscador del TopBar filtra) mientras el
    // usuario sigue en la página 3, que ya no existe.
    rerender(
      withProvider(
        <DataTable
          caption="Usuarios de prueba"
          columns={COLUMNS}
          rows={ROWS.slice(0, 1)}
          searchKeys={["name", "email"]}
          pageSize={1}
          renderRow={renderRow}
          emptyTitle="Sin resultados"
        />,
      ),
    )

    expect(screen.getByText("Ana López")).toBeDefined()
    expect(screen.queryByText("Sin resultados")).toBeNull()
  })

  it("shows empty state when no rows", () => {
    render(
      withProvider(
        <DataTable
          caption="Usuarios de prueba"
          columns={COLUMNS}
          rows={[]}
          searchKeys={["name"]}
          renderRow={() => null}
          emptyTitle="Sin resultados"
          emptyDescription="No hay datos disponibles"
        />,
      ),
    )

    expect(screen.getByText("Sin resultados")).toBeDefined()
    expect(screen.getByText("No hay datos disponibles")).toBeDefined()
  })

  it("renders skeleton rows when loading", () => {
    const { container } = render(
      withProvider(
        <DataTable
          caption="Usuarios de prueba"
          columns={COLUMNS}
          rows={[]}
          searchKeys={["name"]}
          renderRow={() => null}
          loading
        />,
      ),
    )

    const skeletonDivs = container.querySelectorAll("[data-skeleton]")
    expect(skeletonDivs.length).toBeGreaterThan(0)
  })

  it("filters rows via explicit search prop", () => {
    const { container } = render(
      withProvider(
        <DataTable
          caption="Usuarios de prueba"
          columns={COLUMNS}
          rows={ROWS}
          searchKeys={["name"]}
          search="Ana"
          onSearchChange={() => {}}
          renderRow={(row) => (
            <TableRow key={row.id as string}>
              <TableCell>{row.name as string}</TableCell>
            </TableRow>
          )}
        />,
      ),
    )

    const rows = container.querySelectorAll("tbody tr")
    expect(rows.length).toBe(1)
    expect(screen.getByText("Ana López")).toBeDefined()
    expect(screen.queryByText("Juan Pérez")).toBeNull()
    expect(screen.queryByText("María García")).toBeNull()
  })

  it("busca sin fijarse en tildes ni mayúsculas, se escriban o falten", () => {
    for (const [search, found] of [["garcia", "María García"], ["PEREZ ", "Juan Pérez"], ["ána", "Ana López"]] as const) {
      const { container, unmount } = render(
        withProvider(
          <DataTable
            caption="Usuarios de prueba"
            columns={COLUMNS}
            rows={ROWS}
            searchKeys={["name"]}
            search={search}
            onSearchChange={() => {}}
            renderRow={(row) => (
              <TableRow key={row.id as string}>
                <TableCell>{row.name as string}</TableCell>
              </TableRow>
            )}
          />,
        ),
      )
      expect([...container.querySelectorAll("tbody tr")].map((row) => row.textContent), search).toEqual([found])
      unmount()
    }
  })

  it("shows search input when explicit search prop is provided", () => {
    render(
      withProvider(
        <DataTable
          caption="Usuarios de prueba"
          columns={COLUMNS}
          rows={ROWS}
          searchKeys={["name"]}
          search=""
          onSearchChange={() => {}}
          renderRow={() => null}
        />,
      ),
    )

    const searchInput = document.querySelector("input[aria-label='Buscar en la tabla']")
    expect(searchInput).not.toBeNull()
  })

  it("renders sortable column headers with aria-sort attribute", () => {
    render(
      withProvider(
        <DataTable
          caption="Usuarios de prueba"
          columns={COLUMNS}
          rows={ROWS}
          searchKeys={["name"]}
          renderRow={() => null}
        />,
      ),
    )

    const sortButtons = screen.getAllByRole("button")
    expect(sortButtons.length).toBeGreaterThanOrEqual(2)
  })

  it("sorts by the column's sortValue when the column key is a presentation key absent from the row", () => {
    const rows = [
      { id: "1", typeName: "Notebook" },
      { id: "2", typeName: "Celular" },
      { id: "3", typeName: "Monitor" },
    ]
    render(
      withProvider(
        <DataTable
          caption="Activos de prueba"
          columns={[{ key: "type", label: "Tipo", sortable: true, sortValue: (row: { typeName: string }) => row.typeName }]}
          rows={rows}
          searchKeys={["typeName"]}
          renderRow={(row) => (
            <TableRow key={row.id}>
              <TableCell>{row.typeName}</TableCell>
            </TableRow>
          )}
        />,
      ),
    )

    fireEvent.click(screen.getByRole("button", { name: /Tipo/ }))
    const cells = screen.getAllByRole("cell").map((cell) => cell.textContent)
    expect(cells).toEqual(["Celular", "Monitor", "Notebook"])
    expect(screen.getByRole("columnheader", { name: /Tipo/ })).toHaveAttribute("aria-sort", "ascending")
  })

  /*
   * Revisión UI/UX 2026-12-08 (Baja): el texto se comparaba con `numeric: false`
   * («TR-10» antes de «TR-9»), las celdas vacías encabezaban el ascendente y la
   * columna dejaba de ordenarse si la primera fila no traía el campo.
   */
  describe("orden por columna", () => {
    type Equipo = { id: string; code: string; plate?: string | null }

    function renderEquipos(rows: Equipo[]) {
      return render(
        withProvider(
          <DataTable
            caption="Equipos de prueba"
            columns={[
              { key: "code", label: "Código", sortable: true },
              { key: "plate", label: "Patente", sortable: true },
            ]}
            rows={rows}
            searchKeys={["code"]}
            renderRow={(row) => (
              <TableRow key={row.id}>
                <TableCell>{row.code}</TableCell>
                <TableCell>{row.plate ?? "—"}</TableCell>
              </TableRow>
            )}
          />,
        ),
      )
    }

    const columna = (index: number) =>
      screen.getAllByRole("row").slice(1).map((row) => row.querySelectorAll("td")[index]!.textContent)

    it("compara el texto en orden natural: «TR-9» antes que «TR-10»", () => {
      renderEquipos([
        { id: "1", code: "TR-10" },
        { id: "2", code: "TR-9" },
        { id: "3", code: "tr-1" },
        { id: "4", code: "TR-100" },
      ])

      fireEvent.click(screen.getByRole("button", { name: /Ordenar por Código/ }))
      expect(columna(0)).toEqual(["tr-1", "TR-9", "TR-10", "TR-100"])

      fireEvent.click(screen.getByRole("button", { name: /Ordenar por Código/ }))
      expect(columna(0)).toEqual(["TR-100", "TR-10", "TR-9", "tr-1"])
    })

    it("las celdas vacías van al final en ascendente y en descendente", () => {
      renderEquipos([
        { id: "1", code: "A", plate: null },
        { id: "2", code: "B", plate: "KCHW-21" },
        { id: "3", code: "C", plate: undefined },
        { id: "4", code: "D", plate: "BBXZ-10" },
      ])

      fireEvent.click(screen.getByRole("button", { name: /Ordenar por Patente/ }))
      expect(columna(1)).toEqual(["BBXZ-10", "KCHW-21", "—", "—"])

      fireEvent.click(screen.getByRole("button", { name: /Ordenar por Patente/ }))
      expect(columna(1)).toEqual(["KCHW-21", "BBXZ-10", "—", "—"])
    })

    it("sigue ordenando aunque la primera fila no traiga el campo", () => {
      renderEquipos([
        { id: "1", code: "A" },
        { id: "2", code: "B", plate: "KCHW-21" },
        { id: "3", code: "C", plate: "BBXZ-10" },
      ])

      fireEvent.click(screen.getByRole("button", { name: /Ordenar por Patente/ }))
      expect(screen.getByRole("columnheader", { name: /Patente/ })).toHaveAttribute("aria-sort", "ascending")
      expect(columna(1)).toEqual(["BBXZ-10", "KCHW-21", "—"])
    })
  })

  it("lets dense catalog tables opt into a fixed layout that uses the available width", () => {
    const { container } = render(
      withProvider(
        <DataTable
          caption="Usuarios de prueba"
          columns={COLUMNS}
          rows={ROWS}
          searchKeys={["name"]}
          tableClassName="table-fixed min-w-0"
          renderRow={() => null}
        />,
      ),
    )

    expect(container.querySelector("table")).toHaveClass("table-fixed", "min-w-0")
  })

  it("does not call router.replace on mount when viewKey is set and parameters match defaults", () => {
    mockReplace.mockClear()
    render(
      withProvider(
        <DataTable
          caption="Usuarios de prueba"
          columns={COLUMNS}
          rows={ROWS}
          searchKeys={["name"]}
          viewKey="test_view"
          renderRow={() => null}
        />,
      ),
    )

    expect(mockReplace).not.toHaveBeenCalled()
  })

  // El cuerpo lo emite `renderRow`, que es del llamador: al ocultar una columna
  // desaparecía su encabezado pero no sus celdas, y la fila entera se corría un
  // lugar, dejando cada valor bajo el encabezado equivocado.
  it("oculta también las celdas de la columna que el usuario apaga", () => {
    // La visibilidad se restaura desde la URL (`<viewKey>_cols`), que es el mismo
    // estado que escribe el selector "Columnas"; se entra por ahí porque el menú
    // de Radix no se despliega en jsdom.
    mockSearchParams = new URLSearchParams("usuarios_cols=name,role")

    render(withProvider(
      <DataTable
        caption="Usuarios"
        columns={COLUMNS}
        rows={ROWS}
        searchKeys={["name"]}
        enableColumnToggle
        viewKey="usuarios"
        renderRow={(row) => (
          <TableRow>
            <TableCell>{row.name as string}</TableCell>
            <TableCell>{row.email as string}</TableCell>
            <TableCell>{row.role as string}</TableCell>
          </TableRow>
        )}
      />,
    ))

    expect(screen.queryByRole("columnheader", { name: /email/i })).not.toBeInTheDocument()

    // La regla se aplica por posición y sobre esta tabla, no globalmente.
    const scope = document.querySelector("table[data-dt]")?.getAttribute("data-dt")
    const style = document.querySelector("style")?.textContent ?? ""
    expect(style).toContain(`[data-dt="${scope}"] tbody td:nth-child(2)`)
    expect(style).toContain("display:none")
    expect(style).not.toContain("nth-child(1)")
    expect(style).not.toContain("nth-child(3)")
  })

  it("sin `scrollHint`, la tabla no cambia: la región es la raíz, sin envoltorio ni pista", () => {
    const { container } = render(
      withProvider(<DataTable caption="Usuarios de prueba" columns={COLUMNS} rows={ROWS} searchKeys={["name"]} renderRow={() => null} />),
    )
    const region = screen.getByRole("region")
    expect(region.parentElement?.hasAttribute("data-scroll-hint-root")).toBe(false)
    expect(container.querySelector("[data-scroll-hint-edge]")).toBeNull()
    expect(document.head.querySelector('style[data-href="table-scroll-hint"]')).toBeNull()
  })

  it("con `scrollHint`, DataTable la pasa a TableRoot: pista en ambos bordes, oculta a lectores, y la región intacta", () => {
    const { container } = render(
      withProvider(
        <DataTable caption="Usuarios de prueba" columns={COLUMNS} rows={ROWS} searchKeys={["name"]} renderRow={() => null} scrollHint stickyFirstColumn framed={false} />,
      ),
    )
    const region = screen.getByRole("region")
    const root = region.parentElement!
    expect(root.hasAttribute("data-scroll-hint-root")).toBe(true)
    // Sin marco, la pista no se recorta al radio del borde.
    expect(root.hasAttribute("data-framed")).toBe(false)
    // La región sigue siendo la que desplaza, con la primera columna fija.
    expect(region).toHaveAttribute("data-sticky-col", "true")
    expect(region.className).toContain("overflow-x-auto")
    // UIUX-144: sin desborde no es parada de Tab ni repite el nombre de la región.
    expect(region).not.toHaveAttribute("tabindex")
    expect(region).not.toHaveAttribute("aria-label")
    Object.defineProperty(region, "scrollWidth", { configurable: true, value: 1600 })
    Object.defineProperty(region, "clientWidth", { configurable: true, value: 900 })
    act(() => { window.dispatchEvent(new Event("resize")) })
    expect(region).toHaveAttribute("tabindex", "0")
    expect(region).toHaveAttribute("aria-label", "Tabla con desplazamiento horizontal")
    expect(region).toHaveAttribute("data-scrollable")
    const edges = Array.from(container.querySelectorAll("[data-scroll-hint-edge]"))
    expect(edges.map((edge) => edge.getAttribute("data-scroll-hint-edge"))).toEqual(["start", "end"])
    for (const edge of edges) expect(edge).toHaveAttribute("aria-hidden", "true")
  })

  it("`TableRoot scrollHint` sin JS: una sola hoja de reglas por documento, con la línea de tiempo del desplazamiento", () => {
    const ref = React.createRef<HTMLDivElement>()
    render(
      <>
        <TableRoot ref={ref} scrollHint aria-label="Primera" className="mt-2"><Table><TableBody /></Table></TableRoot>
        <TableRoot scrollHint aria-label="Segunda"><Table><TableBody /></Table></TableRoot>
      </>,
    )
    // `ref` y `className` siguen yendo a la región desplazable, no al envoltorio.
    expect(ref.current).toBe(screen.getByRole("region", { name: "Primera" }))
    expect(ref.current?.className).toContain("mt-2")
    expect(screen.getByRole("region", { name: "Segunda" }).parentElement).toHaveAttribute("data-framed", "")
    const sheets = document.querySelectorAll('style[data-href="table-scroll-hint"]')
    expect(sheets).toHaveLength(1)
    const css = sheets[0]!.textContent ?? ""
    expect(css).toContain("@supports (animation-timeline: scroll())")
    expect(css).toContain("scroll-timeline: --table-scroll-x x")
    // Colores del tema, no literales.
    expect(css).toContain("var(--color-overlay)")
  })

  describe("resaltado de la fila recién guardada (?resaltar=)", () => {
    const scrollIntoView = vi.fn()
    const original = Element.prototype.scrollIntoView

    function renderTable(extra: Partial<DataTableProps<(typeof ROWS)[number]>> = {}) {
      return render(
        withProvider(
          <DataTable
            caption="Usuarios de prueba"
            columns={COLUMNS}
            rows={ROWS}
            searchKeys={["name"]}
            renderRow={(row) => (
              <TableRow key={row.id as string}>
                <TableCell>{row.name as string}</TableCell>
                <TableCell>{row.email as string}</TableCell>
                <TableCell>{row.role as string}</TableCell>
              </TableRow>
            )}
            {...extra}
          />,
        ),
      )
    }

    function arriveWith(query: string) {
      window.history.replaceState(null, "", `/x${query}`)
      mockSearchParams = new URLSearchParams(query.split("#")[0])
    }

    beforeEach(() => {
      scrollIntoView.mockClear()
      Element.prototype.scrollIntoView = scrollIntoView
    })
    afterEach(() => {
      vi.useRealTimers()
      Element.prototype.scrollIntoView = original
      window.history.replaceState(null, "", "/")
    })

    it("marca con data-highlight la fila cuyo id viene en la URL, la trae a la vista y limpia el parámetro", async () => {
      arriveWith("?estado=abierta&resaltar=2#lista")
      const { container } = renderTable()
      const rows = Array.from(container.querySelectorAll("tbody tr"))
      expect(rows.map((row) => row.hasAttribute("data-highlight"))).toEqual([false, true, false])
      expect(scrollIntoView).toHaveBeenCalledTimes(1)
      expect(scrollIntoView).toHaveBeenCalledWith({ block: "nearest" })
      expect(scrollIntoView.mock.contexts[0]).toBe(rows[1])
      // Sólo cambia el parámetro (un tick después, cuando el router ya parchó `replaceState`): el resto de la URL queda como estaba.
      await waitFor(() => expect(window.location.search).toBe("?estado=abierta"))
      expect(window.location.hash).toBe("#lista")
    })

    it("quita la marca cuando termina el resaltado (no queda tapando el hover)", () => {
      vi.useFakeTimers()
      arriveWith("?resaltar=1")
      const { container } = renderTable()
      const row = container.querySelectorAll("tbody tr")[0]!
      expect(row).toHaveAttribute("data-highlight")
      act(() => { vi.advanceTimersByTime(HIGHLIGHT_MS + 150) })
      expect(row).not.toHaveAttribute("data-highlight")
    })

    it("usa getRowKey cuando la clave de la fila no es `id`", () => {
      arriveWith("?resaltar=maria@chome.cl")
      const { container } = renderTable({ getRowKey: (row) => row.email })
      const rows = Array.from(container.querySelectorAll("tbody tr"))
      expect(rows.map((row) => row.hasAttribute("data-highlight"))).toEqual([false, false, true])
    })

    it("si la fila no está en la página actual, no marca nada ni toca la URL", () => {
      arriveWith("?resaltar=3")
      const { container } = renderTable({ pageSize: 2 })
      expect(container.querySelectorAll("[data-highlight]")).toHaveLength(0)
      expect(scrollIntoView).not.toHaveBeenCalled()
      expect(window.location.search).toBe("?resaltar=3")
    })

    it("un id que ninguna fila tiene no marca nada", () => {
      arriveWith("?resaltar=999")
      const { container } = renderTable()
      expect(container.querySelectorAll("[data-highlight]")).toHaveLength(0)
    })

    it("sin el parámetro, la tabla no marca ni toca la URL", () => {
      arriveWith("?estado=abierta")
      const { container } = renderTable()
      expect(container.querySelectorAll("[data-highlight]")).toHaveLength(0)
      expect(window.location.search).toBe("?estado=abierta")
    })

    it("no marca la fila equivocada si una fila emite dos <tr> (el índice ya no coincide)", () => {
      arriveWith("?resaltar=2")
      const { container } = renderTable({
        renderRow: (row) => (
          <React.Fragment key={row.id as string}>
            <TableRow><TableCell>{row.name as string}</TableCell></TableRow>
            <TableRow><TableCell>detalle</TableCell></TableRow>
          </React.Fragment>
        ),
      })
      expect(container.querySelectorAll("[data-highlight]")).toHaveLength(0)
    })

    it("marca también la tarjeta móvil de esa fila", () => {
      arriveWith("?resaltar=3")
      const { container } = renderTable({
        renderMobileCard: (row) => <article key={row.id as string}>{row.name as string}</article>,
      })
      const cards = Array.from(container.querySelectorAll("article"))
      expect(cards.map((card) => card.hasAttribute("data-highlight"))).toEqual([false, false, true])
      expect(container.querySelectorAll("tbody tr[data-highlight]")).toHaveLength(1)
    })
  })
})
