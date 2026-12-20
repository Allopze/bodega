// @vitest-environment jsdom
import React from "react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { ShellHeaderProvider } from "@/components/layout/header-context"

const { setStatus, toastSuccess, toastError } = vi.hoisted(() => ({
  setStatus: vi.fn(),
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
}))

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), replace: vi.fn() }), usePathname: () => "/admin/flota-catalogos/estanques-combustible", useSearchParams: () => new URLSearchParams() }))
vi.mock("@/lib/toast", () => ({ toast: { error: toastError, success: toastSuccess } }))
vi.mock("./actions", () => ({ createFuelStorageLocationAction: vi.fn(), updateFuelStorageLocationAction: vi.fn(), setFuelStorageLocationStatusAction: (...args: unknown[]) => setStatus(...args) }))

import { StorageCatalog } from "./storage-catalog"

afterEach(() => { cleanup(); vi.clearAllMocks() })

/**
 * TB4: editar y activar/desactivar viven en el menú «⋯» de la fila. El menú de
 * Radix no abre con un `click` sintético en jsdom: abre con teclado. La tabla y la tarjeta del
 * teléfono conviven en el DOM (el CSS decide cuál se ve), así que se usa el primero, el de la tabla.
 */
async function chooseRowAction(rowName: string, action: string) {
  const trigger = screen.getAllByRole("button", { name: `Acciones de estanque ${rowName}` })[0]!
  trigger.focus()
  fireEvent.keyDown(trigger, { key: "Enter" })
  fireEvent.click(await screen.findByRole("menuitem", { name: action }))
}

function renderCatalog(rows: React.ComponentProps<typeof StorageCatalog>["rows"] = []) {
  return render(<ShellHeaderProvider><StorageCatalog rows={rows} worksites={[{ id: "w1", name: "Masisa" }]} products={[{ id: "p1", name: "Petróleo Diésel" }]} /></ShellHeaderProvider>)
}

const activeRow = {
  id: "s1", name: "Estanque Norte", worksiteId: "w1", productId: "p1", capacityLiters: 5000,
  taeCardNumber: null, notes: null, isActive: true,
  worksite: { name: "Masisa" }, product: { name: "Petróleo Diésel" },
}

describe("StorageCatalog", () => {
  // El botón era un <Link href="?nuevo=1"> y la ficha leía ese parámetro sólo al
  // montarse: desde la misma página la navegación no remontaba el componente,
  // así que la URL cambiaba y la ficha no se abría.
  it("«Nuevo estanque» abre la ficha, también después de cerrarla", () => {
    renderCatalog()
    // Con la lista vacía el alta está en el encabezado y en el estado vacío: se usa el del encabezado.
    fireEvent.click(screen.getAllByRole("button", { name: "Nuevo estanque" })[0]!)
    expect(screen.getByRole("dialog", { name: "Nuevo estanque" })).toBeTruthy()

    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }))
    expect(screen.queryByRole("dialog")).toBeNull()

    fireEvent.click(screen.getAllByRole("button", { name: "Nuevo estanque" })[0]!)
    expect(screen.getByRole("dialog", { name: "Nuevo estanque" })).toBeTruthy()
  })

  // UIUX-61: el botón de estado llamaba la acción y descartaba su resultado.
  // Desactivar saca el estanque de recepciones y entregas: debe confirmarse y
  // luego informar el desenlace.
  it("desactivar pide confirmación, espera la acción e informa el resultado", async () => {
    setStatus.mockResolvedValue({ ok: true, message: "Estanque desactivado" })
    renderCatalog([activeRow])

    await chooseRowAction("Estanque Norte", "Desactivar")
    expect(await screen.findByRole("dialog", { name: "Desactivar estanque" })).toBeTruthy()
    expect(setStatus).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole("button", { name: "Desactivar" }))
    await waitFor(() => expect(setStatus).toHaveBeenCalledWith("s1", false))
    await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith("Estanque desactivado"))
  })

  it("si la acción falla, el error se muestra en vez de perderse", async () => {
    setStatus.mockResolvedValue({ ok: false, message: "No tienes permisos para administrar estanques" })
    renderCatalog([activeRow])

    await chooseRowAction("Estanque Norte", "Desactivar")
    fireEvent.click(await screen.findByRole("button", { name: "Desactivar" }))
    await waitFor(() => expect(toastError).toHaveBeenCalledWith("No tienes permisos para administrar estanques"))
  })

  it("activar no pide confirmación", async () => {
    setStatus.mockResolvedValue({ ok: true, message: "Estanque activado" })
    renderCatalog([{ ...activeRow, isActive: false }])

    await chooseRowAction("Estanque Norte", "Activar")
    expect(screen.queryByRole("dialog")).toBeNull()
    await waitFor(() => expect(setStatus).toHaveBeenCalledWith("s1", true))
  })

  it("TB4: las acciones de la fila van en un solo menú «⋯», no como botones sueltos", async () => {
    renderCatalog([activeRow])

    expect(screen.queryByRole("button", { name: "Editar Estanque Norte" })).toBeNull()
    expect(screen.queryByRole("button", { name: "Desactivar Estanque Norte" })).toBeNull()

    await chooseRowAction("Estanque Norte", "Editar")
    expect(await screen.findByRole("dialog", { name: "Editar estanque" })).toBeTruthy()
  })

  // Las tablas crudas se cortaban a 390 px sin indicio: ahora la fila tiene su tarjeta y las columnas ordenan.
  it("cada fila tiene su tarjeta para el teléfono y las columnas se pueden ordenar", () => {
    renderCatalog([activeRow])

    expect(screen.getAllByRole("button", { name: "Acciones de estanque Estanque Norte" })).toHaveLength(2)
    expect(screen.getByRole("button", { name: "Ordenar por Faena" })).toBeTruthy()
    expect(screen.getByRole("button", { name: "Ordenar por Capacidad" })).toBeTruthy()
  })

  it("sin estanques dice qué hacer y ofrece crear el primero", () => {
    renderCatalog()

    expect(screen.getAllByText("Aún no hay estanques").length).toBeGreaterThan(0)
    // El encabezado y el estado vacío ofrecen el mismo alta.
    expect(screen.getAllByRole("button", { name: "Nuevo estanque" }).length).toBeGreaterThanOrEqual(2)
  })

  // Faena y producto son obligatorios y no traen un valor puesto: hay que elegirlos.
  it("la ficha marca los obligatorios y no preselecciona faena ni producto", () => {
    renderCatalog()
    fireEvent.click(screen.getAllByRole("button", { name: "Nuevo estanque" })[0]!)

    const dialog = screen.getByRole("dialog", { name: "Nuevo estanque" })
    for (const label of ["Nombre", "Faena", "Producto"]) {
      expect(within(dialog).getByText(label, { selector: "label" }).textContent).toContain("*")
    }
    expect(within(dialog).getByRole("combobox", { name: /Faena/ }).textContent).toContain("Elige la faena")
    expect(within(dialog).getByRole("combobox", { name: /Producto/ }).textContent).toContain("Elige el producto")
  })
})
