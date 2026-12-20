// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

const url = vi.hoisted(() => ({ search: "" }))
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(url.search),
  usePathname: () => "/admin/inventario-faena",
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
}))

const actionMocks = vi.hoisted(() => ({ createWorksiteResourceAction: vi.fn() }))
vi.mock("./actions", () => ({
  assignEmergencyResourceAction: vi.fn(),
  confirmEmergencyInventoryImportAction: vi.fn(),
  createWorksiteResourceAction: actionMocks.createWorksiteResourceAction,
  deleteWorksiteResourceAction: vi.fn(),
  exportEmergencyInventoryAction: vi.fn(),
  previewEmergencyInventoryImportAction: vi.fn(),
}))

import { InventoryList, InventoryPageActions, type CoveragePointRow, type InventoryRow } from "./inventory-list"

afterEach(() => { cleanup(); vi.clearAllMocks(); url.search = "" })

const worksites = [{ id: "ws-a", name: "Biodiversa" }, { id: "ws-b", name: "Cholguán" }]

describe("encabezado del inventario", () => {
  it("deja a la vista sólo «Nuevo recurso» y manda importar y exportar a «Más acciones»", () => {
    render(<InventoryPageActions worksites={worksites} canManage />)
    expect(screen.getByRole("button", { name: "Nuevo recurso" })).toBeVisible()
    expect(screen.queryByRole("button", { name: "Importar" })).toBeNull()
    expect(screen.queryByRole("button", { name: "Exportar Excel" })).toBeNull()

    fireEvent.pointerDown(screen.getByRole("button", { name: "Más acciones" }), { button: 0, ctrlKey: false })
    expect(screen.getByRole("menuitem", { name: "Importar inventario" })).toBeVisible()
    expect(screen.getByRole("menuitem", { name: "Exportar Excel" })).toBeVisible()
  })

  it("no muestra nada a quien sólo puede pedir recargas", () => {
    const { container } = render(<InventoryPageActions worksites={worksites} canManage={false} />)
    expect(container).toBeEmptyDOMElement()
  })
})

describe("Nuevo recurso", () => {
  function openDialog(defaultWorksiteId?: string) {
    render(<InventoryPageActions worksites={worksites} canManage defaultWorksiteId={defaultWorksiteId} />)
    fireEvent.click(screen.getByRole("button", { name: "Nuevo recurso" }))
    return screen.getByRole("dialog", { name: "Nuevo recurso" })
  }

  it("deja la faena vacía si la persona no tiene una, y la preselecciona si la tiene", () => {
    const empty = openDialog()
    expect(within(empty).getByRole("combobox", { name: /Faena/ })).toHaveTextContent("Selecciona una faena")
    cleanup()
    const own = openDialog("ws-b")
    expect(within(own).getByRole("combobox", { name: /Faena/ })).toHaveTextContent("Cholguán")
  })

  it("al enviar vacío marca todos los campos obligatorios a la vez y trae «Cancelar»", () => {
    const dialog = openDialog()
    expect(within(dialog).getByRole("button", { name: "Cancelar" })).toBeVisible()
    fireEvent.click(within(dialog).getByRole("button", { name: "Crear recurso" }))

    const alerts = within(dialog).getAllByRole("alert").map((alert) => alert.textContent)
    expect(alerts).toEqual(["Selecciona una faena", "Completa este campo", "Completa este campo", "Completa este campo"])
    expect(actionMocks.createWorksiteResourceAction).not.toHaveBeenCalled()
  })
})

describe("puntos de cobertura", () => {
  const point = (overrides: Partial<CoveragePointRow> = {}): CoveragePointRow => ({
    id: "pt-1", worksiteId: "ws-a", code: "PT-01", label: "Bodega de insumos", pointKind: "fixed", requiredTypeId: "t-1",
    vehiclePlate: null, vehicleBrand: null, vehicleCategory: null,
    assignedResourceId: null, assignedAssetCode: null, assignedResourceName: null,
    state: "uncovered", reasons: ["Sin extintor asignado"], ...overrides,
  })

  function renderPoints(points: CoveragePointRow[]) {
    url.search = "vista=puntos"
    render(<InventoryList rows={[] as InventoryRow[]} points={points} worksites={worksites} canManage canService today="2026-12-19" />)
  }

  it("cuenta las pestañas sin paréntesis", () => {
    renderPoints([point()])
    expect(screen.getByRole("tab", { name: "Activos 0" })).toBeVisible()
    expect(screen.getByRole("tab", { name: "Puntos de cobertura 1" })).toBeVisible()
  })

  it("dice una brecha sin activo una sola vez y ofrece «Asignar activo», no «reemplazo»", () => {
    renderPoints([point()])
    const row = screen.getByRole("row", { name: /Bodega de insumos/ })
    expect(within(row).getByText("Sin activo")).toBeVisible()
    // «Sin extintor asignado» era la tercera vez que se decía lo mismo (y fijo, aunque el recurso fuera un botiquín).
    expect(within(row).queryByText(/Sin extintor asignado/)).toBeNull()
    expect(within(row).getByRole("button", { name: "Asignar activo" })).toBeVisible()
  })

  it("con un activo asignado que no cubre, explica por qué y ofrece «Reasignar»", () => {
    renderPoints([point({
      assignedResourceId: "r-1", assignedAssetCode: "EXT-014", assignedResourceName: "Extintor 14",
      state: "uncovered", reasons: ["Extintor no operativo"],
    })])
    const row = screen.getByRole("row", { name: /Bodega de insumos/ })
    expect(within(row).getByText("EXT-014")).toBeVisible()
    expect(within(row).getByText("Extintor no operativo")).toBeVisible()
    expect(within(row).getByRole("button", { name: "Reasignar" })).toBeVisible()
  })
})
