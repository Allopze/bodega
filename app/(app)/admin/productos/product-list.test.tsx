// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
}))
vi.mock("@/lib/toast", () => ({ toast: { success: vi.fn(), error: vi.fn() } }))
vi.mock("./actions", () => ({
  toggleProductActive: vi.fn(),
  getProductForEdit: vi.fn(),
  prepareAddVariantForProduct: vi.fn(),
  bulkToggleProductActiveAction: vi.fn(),
  createProduct: vi.fn(),
  updateProduct: vi.fn(),
  createProductVariantBatch: vi.fn(),
  createCategory: vi.fn(),
  updateCategory: vi.fn(),
}))

import { ProductList } from "./product-list"

afterEach(cleanup)

const attrs = (size: string) => [{ name: "Talla", sortOrder: 0, options: JSON.stringify([size]), isRequired: true }]
const product = (id: string, name: string, overrides: Record<string, unknown> = {}) => ({
  id, sku: `SKU-${id}`, name, familyId: null, categoryId: "cat-1", categoryName: "EPP",
  isEpp: true, requiresPrevencion: false, referencePrice: 1000, hasPreferredSupplier: true,
  isActive: true, createdAt: "2026-01-01", attributes: attrs("M"), ...overrides,
})

const categories = [
  { id: "cat-1", name: "EPP", slug: "epp", isEpp: true, requiresPrevencion: false, sortOrder: 0 },
  { id: "cat-2", name: "Herramientas", slug: "herramientas", isEpp: false, requiresPrevencion: false, sortOrder: 1 },
]

function renderList(products = [
  product("s", "Casco azul", { familyId: "fam-a", attributes: attrs("S"), referencePrice: 1000 }),
  product("m", "Casco azul", { familyId: "fam-a", attributes: attrs("M"), referencePrice: 1200 }),
  product("g", "Guante", { referencePrice: null, hasPreferredSupplier: false }),
]) {
  return render(<ProductList products={products} categories={categories} allSuppliers={[]} sizeFamilies={[]} />)
}

describe("catálogo de productos", () => {
  it("agrupa las variantes en una fila que las despliega, sin un selector dentro de la celda", () => {
    renderList()
    expect(screen.queryByRole("combobox", { name: /Características/ })).toBeNull()

    const toggle = screen.getAllByRole("button", { name: /las 2 variantes de Casco azul/ })[0]!
    expect(toggle).toHaveAttribute("aria-expanded", "false")
    expect(screen.queryByText("SKU-s")).toBeNull()

    fireEvent.click(toggle)
    expect(toggle).toHaveAttribute("aria-expanded", "true")
    // Cada variante, con su SKU, queda a la vista con sus propias acciones.
    expect(screen.getAllByText("SKU-s").length).toBeGreaterThan(0)
    expect(screen.getAllByText("SKU-m").length).toBeGreaterThan(0)
  })

  it("dice qué falta en palabras, no con un triángulo", () => {
    renderList()
    const row = screen.getByRole("row", { name: /Guante/ })
    expect(within(row).getByText("Sin precio referencial y 1 más")).toBeVisible()
  })

  it("«Gestionar categorías» abre la lista de categorías, no el alta", () => {
    renderList()
    fireEvent.click(screen.getByRole("button", { name: /Gestionar categorías/ }))

    const dialog = screen.getByRole("dialog", { name: "Categorías del catálogo" })
    expect(within(dialog).getByRole("button", { name: "Editar categoría Herramientas" })).toBeVisible()
    expect(within(dialog).getByRole("button", { name: "Nueva categoría" })).toBeVisible()
    expect(screen.queryByRole("dialog", { name: "Nueva categoría" })).toBeNull()
  })

  it("elegir una categoría de la lista abre su edición", () => {
    renderList()
    fireEvent.click(screen.getByRole("button", { name: /Gestionar categorías/ }))
    fireEvent.click(screen.getByRole("button", { name: "Editar categoría Herramientas" }))
    expect(screen.getByRole("dialog", { name: "Editar categoría" })).toBeVisible()
  })

  it("no ofrece «Seleccionar todo» en una pestaña vacía", () => {
    renderList()
    expect(screen.getByText("Seleccionar todo")).toBeVisible()
    fireEvent.click(screen.getByRole("button", { name: /^Inactivos/ }))
    expect(screen.queryByText("Seleccionar todo")).toBeNull()
  })

  it("deja editar y activar en el «⋯» de cada fila, con texto, y «Agregar tallas» aparte", () => {
    renderList()
    const row = screen.getByRole("row", { name: /Guante/ })

    // Ya no hay un lápiz ni un interruptor sueltos: la fila trae un solo «⋯» y, aparte, el botón de tallas.
    expect(within(row).queryByRole("button", { name: "Editar producto Guante" })).toBeNull()
    expect(within(row).queryByRole("button", { name: "Desactivar producto Guante" })).toBeNull()
    expect(within(row).getByRole("button", { name: "Agregar tallas a Guante" })).toBeVisible()
    fireEvent.pointerDown(within(row).getByRole("button", { name: "Acciones de producto Guante" }), { button: 0, ctrlKey: false })
    expect(screen.getAllByRole("menuitem").map((item) => item.textContent)).toEqual(["Editar", "Desactivar"])
  })

  it("mantiene alineadas las acciones: la fila de una familia y la de un producto sin tallas reservan el mismo hueco que las demás", () => {
    renderList([
      product("s", "Casco azul", { familyId: "fam-a", attributes: attrs("S") }),
      product("m", "Casco azul", { familyId: "fam-a", attributes: attrs("M") }),
      product("g", "Guante"),
      product("t", "Taladro", { isEpp: false }),
    ])
    const slotsOf = (name: RegExp) => {
      const cell = screen.getByRole("row", { name }).lastElementChild!
      return Array.from(cell.firstElementChild!.children)
    }

    // Siempre dos huecos, en el mismo orden: «⋯» (o su espacio) y «Agregar tallas» (o su espacio).
    const family = slotsOf(/Casco azul/)
    expect(family).toHaveLength(2)
    expect(family[0]!.getAttribute("aria-hidden")).toBe("true")
    expect(family[1]!.matches("button")).toBe(true)

    const single = slotsOf(/Guante/)
    expect(single).toHaveLength(2)
    expect(single[0]!.getAttribute("aria-label")).toBe("Acciones de producto Guante")
    expect(single[1]!.getAttribute("aria-label")).toBe("Agregar tallas a Guante")

    const noVariants = slotsOf(/Taladro/)
    expect(noVariants).toHaveLength(2)
    expect(noVariants[0]!.getAttribute("aria-label")).toBe("Acciones de producto Taladro")
    expect(noVariants[1]!.getAttribute("aria-hidden")).toBe("true")

    // El hueco del «⋯» de la familia mide lo mismo que el botón que reemplaza.
    expect(family[0]!.className).toContain("w-[30px]")
  })

  it("cuenta las pestañas sin paréntesis", () => {
    renderList()
    expect(screen.getByRole("button", { name: /^Activos\s*2$/ })).toBeVisible()
    expect(screen.getByRole("button", { name: /^Inactivos\s*0$/ })).toBeVisible()
  })
})
