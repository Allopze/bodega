// @vitest-environment jsdom
import { useState } from "react"
import { cleanup, fireEvent, render, screen, act, waitFor, within } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

vi.mock("next/navigation", () => {
  const params = new URLSearchParams()
  const router = { push: () => {}, replace: () => {} }
  return { usePathname: () => "/lista", useSearchParams: () => params, useRouter: () => router }
})

const { DataTable } = await import("./data-table")
const { ListingToolbar } = await import("./listing-toolbar")
type ActiveFilterChip = import("./listing-toolbar").ActiveFilterChip

describe("ListingToolbar · hoja de filtros", () => {
  afterEach(cleanup)

  it("el pie de la hoja dice «Listo» y sólo cierra: cada filtro ya se aplicó al cambiarlo (UI-REG-17)", async () => {
    const onClearAll = vi.fn()
    render(<ListingToolbar overflowFilters={<input aria-label="Extra" />} onClearAll={onClearAll}><button>Faena</button></ListingToolbar>)
    fireEvent.click(screen.getByRole("button", { name: "Más filtros" }))
    await screen.findByRole("dialog")
    expect(screen.queryByRole("button", { name: "Aplicar filtros" })).toBeNull()
    fireEvent.click(screen.getByRole("button", { name: "Listo" }))
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
    expect(onClearAll).not.toHaveBeenCalled()
  })

  it("el nombre accesible incluye el conteo (TIUX-57)", () => {
    render(<ListingToolbar overflowFilters={<div />} activeCount={1}><button>Faena</button></ListingToolbar>)
    expect(screen.getByRole("button", { name: "Más filtros (1 activo)" })).toBeTruthy()
    cleanup()
    render(<ListingToolbar overflowFilters={<div />} activeCount={3} />)
    expect(screen.getByRole("button", { name: "Filtros (3 activos)" })).toBeTruthy()
  })

  it("devuelve el foco al botón al cerrar con Escape (TIUX-24)", async () => {
    render(<ListingToolbar overflowFilters={<input aria-label="Extra" />} />)
    const button = screen.getByRole("button", { name: "Filtros" })
    button.focus()
    fireEvent.click(button)
    await screen.findByRole("dialog")
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" })
    await act(async () => { await new Promise((r) => setTimeout(r, 30)) })
    expect(document.activeElement).toBe(button)
  })
})

describe("ListingToolbar · zonas", () => {
  afterEach(cleanup)
  const root = () => document.querySelector<HTMLElement>("[data-listing-toolbar]")!

  it("una zona ausente no deja contenedor con contenido ni botones", () => {
    const { container } = render(<ListingToolbar />)
    expect(container.querySelectorAll("button, a, input")).toHaveLength(0)
    expect(root().textContent).toBe("")
    // El grupo de filtros vacío se oculta por CSS (`empty:hidden`): no puede tener nodos.
    expect(container.querySelector("[data-listing-filters]")!.childNodes).toHaveLength(0)
  })

  it("un criterio condicional en falso no cuenta como criterio a la vista: la hoja se llama «Filtros»", () => {
    render(<ListingToolbar overflowFilters={<div />}>{false}{null}</ListingToolbar>)
    expect(screen.getByRole("button", { name: "Filtros" })).toBeTruthy()
  })

  it("la búsqueda no cambia el rótulo; un selector a la vista sí", () => {
    render(<ListingToolbar search={<input aria-label="Buscar" />} overflowFilters={<div />} />)
    expect(screen.getByRole("button", { name: "Filtros" })).toBeTruthy()
    cleanup()
    render(<ListingToolbar search={<input aria-label="Buscar" />} overflowFilters={<div />}><button>Faena</button></ListingToolbar>)
    expect(screen.getByRole("button", { name: "Más filtros" })).toBeTruthy()
  })

  it("«Limpiar filtros» sólo aparece con algo puesto", () => {
    const onClearAll = vi.fn()
    const { rerender } = render(<ListingToolbar onClearAll={onClearAll} />)
    expect(screen.queryByRole("button", { name: "Limpiar filtros" })).toBeNull()
    rerender(<ListingToolbar onClearAll={onClearAll} hasActiveFilters />)
    fireEvent.click(screen.getByRole("button", { name: "Limpiar filtros" }))
    expect(onClearAll).toHaveBeenCalledOnce()
  })

  it("con chips a la vista «Limpiar filtros» va con ellos, una sola vez", () => {
    render(<ListingToolbar onClearAll={() => {}} activeChips={[{ key: "f", label: "Fotos", value: "1", displayValue: "Menos de 4" }]} />)
    const clear = screen.getAllByRole("button", { name: "Limpiar filtros" })
    expect(clear).toHaveLength(1)
    expect(clear[0]!.closest("[data-listing-filters]")).toBeNull()
  })

  it("la hoja con borrador cierra con `close` y no ofrece «Listo»", async () => {
    render(<ListingToolbar overflowFooter={false} overflowFilters={({ close }) => <button onClick={close}>Aplicar</button>} />)
    fireEvent.click(screen.getByRole("button", { name: "Filtros" }))
    await screen.findByRole("dialog")
    expect(screen.queryByRole("button", { name: "Listo" })).toBeNull()
    fireEvent.click(screen.getByRole("button", { name: "Aplicar" }))
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
  })
})

describe("ListingToolbar · condiciones activas", () => {
  afterEach(cleanup)
  const chip = (key: string, extra: Partial<ActiveFilterChip> = {}): ActiveFilterChip => ({ key, label: key, value: "1", displayValue: key, ...extra })

  it("no repite lo que ya se lee en un control, y lo que sólo se ve desde `sm` queda para el teléfono", () => {
    render(<ListingToolbar activeChips={[chip("Faena", { inBar: true }), chip("Período", { inBar: "sm" })]} onRemoveChip={() => {}} />)
    expect(screen.queryByRole("button", { name: "Eliminar filtro Faena" })).toBeNull()
    expect(screen.getByText("Filtros activos:").parentElement!.className).toContain("sm:hidden")
  })

  it("al quitar una condición el foco pasa a la que ocupa su lugar y, sin más, al botón de filtros", () => {
    function Example() {
      const [keys, setKeys] = useState(["Faena", "Contrato"])
      return (
        <ListingToolbar
          overflowFilters={<div />}
          activeChips={keys.map((key) => chip(key))}
          onRemoveChip={(key) => setKeys((current) => current.filter((item) => item !== key))}
        />
      )
    }
    render(<Example />)
    const first = screen.getByRole("button", { name: "Eliminar filtro Faena" })
    first.focus()
    fireEvent.click(first)
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Eliminar filtro Contrato" }))
    fireEvent.click(document.activeElement!)
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Filtros" }))
  })
})

describe("ListingToolbar · foco con otra condición en camino", () => {
  afterEach(cleanup)

  it("espera a que se vaya la condición quitada, aunque antes llegue otra", () => {
    const chip = (key: string): ActiveFilterChip => ({ key, label: key, value: "1", displayValue: key })
    const bar = (keys: string[]) => <ListingToolbar overflowFilters={<div />} activeChips={keys.map(chip)} onRemoveChip={() => {}} />
    const { rerender } = render(bar(["Faena"]))
    const remove = screen.getByRole("button", { name: "Eliminar filtro Faena" })
    remove.focus()
    fireEvent.click(remove)
    rerender(bar(["Faena", "Contrato"]))
    rerender(bar(["Contrato"]))
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Eliminar filtro Contrato" }))
  })
})

describe("ListingToolbar · la barra se va con su último chip", () => {
  afterEach(cleanup)

  it("el foco queda en el contenido y no en el documento", () => {
    function Example() {
      const [active, setActive] = useState(true)
      return (
        <main id="main-content" tabIndex={-1}>
          {active && <ListingToolbar activeChips={[{ key: "estado", label: "Estado", value: "1", displayValue: "Con falla" }]} onRemoveChip={() => setActive(false)} />}
        </main>
      )
    }
    render(<Example />)
    const remove = screen.getByRole("button", { name: "Eliminar filtro Estado" })
    remove.focus()
    fireEvent.click(remove)
    expect(document.activeElement?.id).toBe("main-content")
  })
})

describe("ListingToolbar · controles de la tabla", () => {
  afterEach(cleanup)
  type Row = { id: string; name: string }
  const rows = (count: number): Row[] => Array.from({ length: count }, (_, index) => ({ id: String(index), name: `Fila ${index}` }))
  const table = (props: Partial<React.ComponentProps<typeof DataTable<Row>>>) => (
    <DataTable<Row>
      caption="Prueba"
      columns={[{ key: "name", label: "Nombre" }]}
      rows={rows(10)}
      searchKeys={["name"]}
      renderRow={(row) => <tr><td>{row.name}</td></tr>}
      {...props}
    />
  )
  const toolbar = <ListingToolbar search={<input aria-label="Buscar" />} />

  it("la densidad y «Columnas» van en la barra, una sola vez", () => {
    render(table({ toolbar, enableColumnToggle: true }))
    const bar = within(document.querySelector<HTMLElement>("[data-listing-toolbar]")!)
    expect(bar.getByRole("group", { name: "Densidad de la tabla" })).toBeTruthy()
    expect(bar.getByRole("button", { name: "Columnas" })).toBeTruthy()
    expect(screen.getAllByRole("group", { name: "Densidad de la tabla" })).toHaveLength(1)
  })

  it("respeta el umbral de filas y `hideDensityToggle`", () => {
    render(table({ toolbar, rows: rows(3) }))
    expect(screen.queryByRole("group", { name: "Densidad de la tabla" })).toBeNull()
    cleanup()
    render(table({ toolbar, hideDensityToggle: true }))
    expect(screen.queryByRole("group", { name: "Densidad de la tabla" })).toBeNull()
  })

  it("con dos tablas, cambiar la densidad en una mueve a la otra", () => {
    render(<>{table({ toolbar })}{table({ caption: "Otra", toolbar })}</>)
    fireEvent.click(screen.getAllByRole("button", { name: "Compacto" })[0]!)
    for (const button of screen.getAllByRole("button", { name: "Compacto" })) expect(button.getAttribute("aria-pressed")).toBe("true")
    fireEvent.click(screen.getAllByRole("button", { name: "Cómodo" })[1]!)
    expect(localStorage.getItem("table-density")).toBe("comfortable")
  })

  it("al cambiar los criterios de afuera vuelve a la primera página sin remontar la barra", () => {
    const { rerender } = render(table({ toolbar, rows: rows(30), pageSize: 10, pageResetKey: "a" }))
    const input = screen.getByRole("textbox", { name: "Buscar" })
    fireEvent.click(screen.getByRole("button", { name: /siguiente/i }))
    expect(screen.queryByText("Fila 0")).toBeNull()
    rerender(table({ toolbar, rows: rows(30), pageSize: 10, pageResetKey: "b" }))
    expect(screen.getByText("Fila 0")).toBeTruthy()
    expect(screen.getByRole("textbox", { name: "Buscar" })).toBe(input)
  })

  it("la barra no se remonta cuando la tabla queda vacía: no se pierde lo que se escribe", () => {
    const { rerender } = render(table({ toolbar }))
    const input = screen.getByRole("textbox", { name: "Buscar" })
    rerender(table({ toolbar, rows: [] }))
    expect(screen.getByRole("textbox", { name: "Buscar" })).toBe(input)
  })
})
