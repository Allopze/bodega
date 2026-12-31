// @vitest-environment jsdom
/**
 * UIUX-78 — `/compras/dte`.
 *
 * Tres defectos concretos: la emisión se pintaba como la cadena ISO que guarda
 * la base (`2026-11-04`) en vez de `formatDate`; el filtro `?tipo=` llegaba a la
 * lista sin rótulo ni forma de quitarlo; y las filas «Sin vínculo» y con
 * «Discrepancia» eran pastillas sin salida.
 */
import { fireEvent, render, screen } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({ documents: [] as Record<string, unknown>[], invoices: [] as Record<string, unknown>[], replace: vi.fn() }))

vi.mock("next/navigation", () => ({
  redirect: vi.fn(),
  usePathname: () => "/compras/dte",
  useRouter: () => ({ replace: mocks.replace, push: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams("periodo=2026-11&tipo=61"),
}))
vi.mock("@/lib/auth/can", () => ({ can: () => true, requirePermission: vi.fn() }))
vi.mock("@/lib/services/dte-portal/require-cod-emp", () => ({
  requireDteCodEmp: () => Promise.resolve("433"),
  DteCodEmpMissingError: class extends Error {},
  DTE_COD_EMP_MISSING_MESSAGE: "sin codEmp",
}))
vi.mock("@/lib/services/purchasing-module/reconciliation-overview", () => ({
  getOrderReconciliationByMonth: () => Promise.resolve([]),
  getDteCoverageByPeriod: () => Promise.resolve([]),
}))
vi.mock("@/db", () => ({
  db: {
    query: {
      dteDocuments: { findMany: () => Promise.resolve(mocks.documents) },
      purchaseOrderInvoices: { findMany: () => Promise.resolve(mocks.invoices) },
      fuelLoads: { findMany: () => Promise.resolve([]) },
    },
  },
}))
vi.mock("./dte-charts", () => ({ DteCharts: () => null }))
vi.mock("@/components/ui/period-picker", () => ({ PeriodPicker: () => null }))
vi.mock("@/components/ui/page-header", () => ({ PageHeader: () => null, Breadcrumbs: () => null }))

const { default: DteListPage } = await import("./page")

function documento(overrides: Record<string, unknown> = {}) {
  return {
    id: "dte-1",
    tipoDte: "61",
    folio: 1234,
    rutEmisor: "78023530-6",
    razonSocialEmisor: "Combustibles Andes",
    fechaEmision: "2026-11-04",
    montoTotal: -50_000,
    estadoPlataforma: null,
    purchaseOrderInvoiceId: null,
    fuelLoadId: null,
    ...overrides,
  }
}

async function renderPage(searchParams: Record<string, string>) {
  render(await DteListPage({ searchParams: Promise.resolve({ periodo: "2026-11", ...searchParams }) }))
}

beforeEach(() => {
  mocks.documents = []
  mocks.invoices = []
})

describe("UIUX-78 — /compras/dte", () => {
  it("la emisión sale en dd-mm-aaaa, no como la cadena ISO de la base", async () => {
    mocks.documents = [documento()]
    await renderPage({ tipo: "33" })

    expect(screen.getByText("04-11-2026")).toBeTruthy()
    expect(screen.queryByText("2026-11-04")).toBeNull()
  })

  it("el filtro `tipo` se nombra y se puede quitar", async () => {
    mocks.documents = [documento()]
    await renderPage({ tipo: "61" })

    expect(screen.getByText("Nota de crédito")).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: "Eliminar filtro Tipo" }))
    expect(mocks.replace).toHaveBeenCalledWith("/compras/dte?periodo=2026-11", { scroll: false })
  })

  it("una fila «Sin vínculo» ofrece el camino a la OC donde se vincula", async () => {
    mocks.documents = [documento()]
    await renderPage({ vinculo: "sin_oc" })

    // jsdom no aplica CSS: la salida existe dos veces (la celda de escritorio y
    // la copia de móvil) y las dos tienen que apuntar al mismo sitio.
    const enlaces = screen.getAllByRole("link", { name: "Buscar OC" })
    expect(enlaces.length).toBeGreaterThan(0)
    for (const enlace of enlaces) {
      expect(enlace.getAttribute("href")).toBe("/compras?q=Combustibles%20Andes")
    }
  })

  it("una fila con «Discrepancia» ofrece «Revisar factura» hacia la facturación de la OC", async () => {
    mocks.documents = [documento({ purchaseOrderInvoiceId: "inv-1", montoTotal: 100_000 })]
    mocks.invoices = [{ id: "inv-1", amount: 90_000, purchaseOrderId: "oc-9" }]
    await renderPage({})

    const enlaces = screen.getAllByRole("link", { name: "Revisar factura" })
    expect(enlaces.length).toBeGreaterThan(0)
    for (const enlace of enlaces) {
      expect(enlace.getAttribute("href")).toBe("/compras/oc-9?tab=facturacion")
    }
  })
})
