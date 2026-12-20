// @vitest-environment jsdom
/**
 * La fila de escritorio comunicaba MENOS que la tarjeta móvil justo del dato
 * más importante (familia sin clasificar), los SKU se veían truncados y sin
 * salida, y "No vence" afirmaba una decisión que nadie había tomado.
 */
import { fireEvent, render, screen, within } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"

// La DataTable se conecta al buscador del TopBar vía router (regla de búsqueda
// del repo), así que necesita el router montado. Mismo patrón que
// `deliveries-table.test.tsx`.
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ replace: vi.fn() }),
}))

const actionMocks = vi.hoisted(() => ({ applyEppTypeSuggestionsAction: vi.fn() }))

vi.mock("./actions", () => ({
  setEppFamilyTypeAction: vi.fn(),
  updateEppFamilyAction: vi.fn(),
  mergeEppFamiliesAction: vi.fn(),
  applyEppTypeSuggestionsAction: actionMocks.applyEppTypeSuggestionsAction,
}))

import { EppFamilyList, type EppFamilyRow } from "./epp-family-list"

const family = (overrides: Partial<EppFamilyRow> = {}): EppFamilyRow => ({
  id: "fam-1",
  canonicalName: "Casco Activex I",
  brand: null,
  model: null,
  certification: null,
  lifespanMonths: null,
  lifespanNotApplicable: false,
  pictogramUrl: null,
  eppTypeId: null,
  eppTypeLabel: null,
  categoryName: "EPP",
  categoryId: "cat-epp",
  totalVariants: 2,
  activeVariants: 2,
  variants: [
    { id: "p-1", sku: "EPP-036", name: "Casco Activex I talla M" },
    { id: "p-2", sku: "EPP-037", name: "Casco Activex I talla L" },
  ],
  ...overrides,
})

const props = {
  eppTypes: [{ id: "t-cabeza", code: "cabeza", label: "Cabeza" }],
  categories: [{ id: "cat-epp", name: "EPP" }],
}

describe("catálogo de familias EPP", () => {
  it("says what is missing on the desktop row in words, not with an unlabeled triangle", () => {
    render(<EppFamilyList families={[family()]} {...props} />)
    const row = screen.getByRole("link", { name: "EPP-036" }).closest("tr")!
    // La primera advertencia y cuántas más hay: se lee sin pasar el mouse.
    expect(within(row).getByText("Sin tipo de EPP: sus entregas no acreditan cobertura y 3 más")).toBeVisible()
    expect(within(row).getByText("Sin clasificar")).toBeVisible()
  })

  it("does not warn about a fully configured family", () => {
    render(<EppFamilyList families={[family({
      eppTypeId: "t-cabeza", eppTypeLabel: "Cabeza", certification: "NCh 461",
      brand: "3M", model: "H-700", lifespanMonths: 24,
    })]} {...props} />)
    expect(screen.queryByText(/Sin tipo de EPP/)).toBeNull()
    expect(screen.queryByText("Sin clasificar")).toBeNull()
  })

  it("says «Sin definir» for an unset lifespan and «No vence» only when it was decided", () => {
    const { unmount } = render(<EppFamilyList families={[family()]} {...props} />)
    expect(screen.getAllByText("Sin definir").length).toBeGreaterThan(0)
    expect(screen.queryByText("No vence")).toBeNull()
    unmount()

    render(<EppFamilyList families={[family({ lifespanNotApplicable: true })]} {...props} />)
    expect(screen.getAllByText("No vence").length).toBeGreaterThan(0)
  })

  it("links every SKU to its own variant instead of truncating at four", () => {
    const many = Array.from({ length: 8 }, (_, i) => ({
      id: `p-${i}`, sku: `EPP-10${i}`, name: `Traje PU variante ${i}`,
    }))
    render(<EppFamilyList families={[family({ variants: many, totalVariants: 8 })]} {...props} />)

    for (const variant of many) {
      const link = screen.getByRole("link", { name: variant.sku })
      expect(link).toHaveAttribute("href", `/admin/productos/${variant.id}`)
    }
    // El "+N" que no llevaba a ninguna parte ya no existe.
    expect(screen.queryByText("+4")).toBeNull()
  })

  it("offers merging in the row menu, which the identity-collision error already instructed", () => {
    render(<EppFamilyList families={[family()]} {...props} />)
    fireEvent.pointerDown(screen.getAllByRole("button", { name: "Acciones de familia Casco Activex I" })[0]!, { button: 0, ctrlKey: false })
    expect(screen.getByRole("menuitem", { name: "Fusionar con otra familia" })).toBeVisible()
    expect(screen.getByRole("menuitem", { name: "Editar familia" })).toBeVisible()
  })

  it("keeps the family searchable by the SKU the row displays", () => {
    render(<EppFamilyList families={[family()]} {...props} />)
    const row = screen.getByRole("link", { name: "EPP-036" }).closest("tr")!
    expect(within(row).getByText("Casco Activex I")).toBeVisible()
  })
})

describe("sugerencias de tipo", () => {
  it("does not edit the type inside the table: the cell only says what is saved", () => {
    render(<EppFamilyList families={[family()]} {...props} />)
    expect(screen.queryByRole("combobox", { name: /Tipo de EPP para/ })).toBeNull()
    expect(screen.queryByLabelText(/Aplicar tipo sugerido/)).toBeNull()
  })

  it("offers the review of the types deduced from the names, explaining what a type is", () => {
    render(<EppFamilyList families={[family()]} {...props} />)
    expect(screen.getByText(/sin tipo de EPP \(la zona del cuerpo que protege\)/)).toBeVisible()
    expect(screen.getByRole("button", { name: /Revisar sugerencias/ })).toBeVisible()
  })

  it("never suggests over a family somebody already classified", () => {
    render(<EppFamilyList families={[family({ eppTypeId: "t-cabeza", eppTypeLabel: "Cabeza" })]} {...props} />)
    expect(screen.queryByRole("button", { name: /Revisar sugerencias/ })).toBeNull()
  })

  it("does not offer a bulk review when no name is deducible", () => {
    render(<EppFamilyList families={[family({ canonicalName: "BORDADO ESPALDA" })]} {...props} />)
    expect(screen.queryByRole("button", { name: /Revisar sugerencias/ })).toBeNull()
  })

  it("opens the review dialog listing each family with its suggested type", () => {
    render(<EppFamilyList families={[family()]} {...props} />)
    fireEvent.click(screen.getByRole("button", { name: /Revisar sugerencias/ }))

    expect(screen.getByRole("dialog")).toHaveTextContent(/Revisar sugerencias de tipo/)
    expect(screen.getByRole("button", { name: /Clasificar 1/ })).toBeEnabled()
  })

  it("applies the confirmed suggestions in one go", () => {
    actionMocks.applyEppTypeSuggestionsAction.mockResolvedValue({ ok: true })
    render(<EppFamilyList families={[family()]} {...props} />)
    fireEvent.click(screen.getByRole("button", { name: /Revisar sugerencias/ }))
    fireEvent.click(screen.getByRole("button", { name: /Clasificar 1/ }))

    expect(actionMocks.applyEppTypeSuggestionsAction).toHaveBeenCalledWith([{ familyId: "fam-1", eppTypeId: "t-cabeza" }])
  })
})
