// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"

const mockReviewEppImportRowAction = vi.hoisted(() => vi.fn())

vi.mock("@/lib/toast", () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}))

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
  // La revisión va en `DataTable`, que lee la URL para sus vistas guardadas.
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => "/admin/productos/importar/batch-1",
}))

vi.mock("../../actions", () => ({
  cancelEppImportBatchAction: vi.fn(async () => ({ ok: false })),
  confirmEppImportBatchAction: vi.fn(async () => ({ ok: false })),
  reviewEppImportRowAction: mockReviewEppImportRowAction,
}))

import { EppImportReview, rowMatchesFilter } from "./epp-import-review"
import { toast } from "@/lib/toast"

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

// Fila tal como la deja `stageEppImportXlsx` para un guante de una planilla con encabezados libres.
const normalized = {
  sourceCode: "QA-1", name: "Guante QA", canonicalName: "Guante QA", description: null, supplierName: null, price: null,
  categoryName: "Elementos de Protección Personal", unitOfMeasure: "par",
  attributes: [{ name: "Color", value: "Negro" }, { name: "Talla guantes", value: "L", sizeFamily: "guantes" }],
  eppType: "guante", brand: null, model: null, material: null,
  identityKey: "elementos de proteccion personal|guante qa|||color=negro|talla guantes=l",
  familyIdentityKey: "elementos de proteccion personal|guante qa||", issues: [],
}

function renderReview() {
  return render(
    <EppImportReview
      batch={{
        id: "batch-1",
        status: "uploaded",
        fileName: "epp.xlsx",
        rows: [{
          id: "row-1", rowNumber: 2,
          originalJson: JSON.stringify({ name: "Guante QA", color: "Negro", size: "L", unitOfMeasure: "par" }),
          normalizedJson: JSON.stringify(normalized),
          severity: "warning", decision: "pending", targetProductId: null, reviewReason: null,
          corrections: [], matches: [],
        }],
      }}
    />,
  )
}

// `DataTable` dibuja la fila dos veces (tabla y tarjeta del teléfono): la primera es la de la tabla.
function saveButton() {
  const [first] = screen.getAllByRole("button", { name: "Guardar" })
  if (!first) throw new Error("Sin botón «Guardar»")
  return first
}

function saveRow() {
  fireEvent.submit(saveButton().closest("form")!)
}

describe("EppImportReview · aviso al guardar una fila", () => {
  it("con «Todas» la fila sigue a la vista: check en su botón y sin toast", async () => {
    mockReviewEppImportRowAction.mockResolvedValue({ ok: true, message: "Fila revisada" })
    renderReview()

    saveRow()

    await waitFor(() => {
      expect(saveButton().querySelector("span[aria-hidden].opacity-100")).not.toBeNull()
    })
    expect(toast.success).not.toHaveBeenCalled()
  })

  it("con un filtro que la fila deja de cumplir, la fila sale de la lista y avisa un toast", async () => {
    mockReviewEppImportRowAction.mockResolvedValue({ ok: true, message: "Fila revisada" })
    renderReview()
    fireEvent.click(screen.getByRole("button", { name: /^Por revisar/ }))

    saveRow()

    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Fila revisada"))
    expect(screen.queryAllByRole("button", { name: "Guardar" })).toHaveLength(0)
  })
})

describe("rowMatchesFilter", () => {
  it("cada filtro conserva sólo su decisión", () => {
    expect(rowMatchesFilter("create", "all")).toBe(true)
    expect(rowMatchesFilter("blocked", "blocking")).toBe(true)
    expect(rowMatchesFilter("create", "blocking")).toBe(false)
    expect(rowMatchesFilter("pending", "review")).toBe(true)
    expect(rowMatchesFilter("skip", "review")).toBe(false)
    expect(rowMatchesFilter("create", "ready")).toBe(true)
    expect(rowMatchesFilter("update", "ready")).toBe(false)
  })
})
