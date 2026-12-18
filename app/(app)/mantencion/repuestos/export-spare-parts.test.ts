import ExcelJS from "exceljs"
import type { Session } from "next-auth"
import { describe, expect, it, vi } from "vitest"

vi.mock("@/lib/services/spare-parts-catalog", () => ({
  listSpareParts: vi.fn(async () => [
    {
      id: "rpt-1", sku: "RPT-001", name: "Filtro de aceite", partNumber: "1R-0750", partBrand: "Caterpillar",
      unitOfMeasure: "bidon", isActive: true, preferredSupplierId: null, preferredSupplierName: null,
      lastSupplierName: "Repuestos del Sur", lastPrice: 14_000, referencePrice: 12_000,
      lastPurchasedAt: null, vehicleCount: 1, purchasedForVehicleIds: ["v-1"], vehicleMatch: null,
    },
    {
      id: "rpt-2", sku: "RPT-002", name: "Correa", partNumber: null, partBrand: null,
      unitOfMeasure: "juego", isActive: false, preferredSupplierId: null, preferredSupplierName: null,
      lastSupplierName: null, lastPrice: null, referencePrice: null,
      lastPurchasedAt: null, vehicleCount: 0, purchasedForVehicleIds: [], vehicleMatch: null,
    },
  ]),
}))
vi.mock("./unit-options", () => ({
  loadSparePartUnits: vi.fn(() => [{ code: "bidon", label: "Bidón" }, { code: "juego", label: "Juego" }]),
}))
vi.mock("@/lib/audit", () => ({ recordAudit: vi.fn(async () => undefined) }))
vi.mock("@/lib/reports/export-metadata", () => ({ addExportMetadataSheet: vi.fn(async () => undefined) }))

const { exportSpareParts } = await import("./export-spare-parts")

describe("exportSpareParts", () => {
  const SESSION = { user: { id: "u-1", email: "a@b.cl" } } as unknown as Session
  async function readRows(base64: string) {
    const workbook = new ExcelJS.Workbook()
    await workbook.xlsx.load(Buffer.from(base64, "base64") as unknown as ArrayBuffer)
    const sheet = workbook.getWorksheet("Repuestos")!
    const headers = (sheet.getRow(1).values as unknown[]).slice(1)
    return Array.from({ length: sheet.rowCount - 1 }, (_, index) =>
      Object.fromEntries(headers.map((header, column) => [header, sheet.getRow(index + 2).getCell(column + 1).value])))
  }

  it("lleva el precio de referencia, el último proveedor y la unidad con su nombre", async () => {
    const result = await exportSpareParts(SESSION)
    const [first] = await readRows(result.base64)
    expect(first).toMatchObject({
      SKU: "RPT-001",
      Unidad: "Bidón",
      "Último proveedor": "Repuestos del Sur",
      "Último precio (CLP)": 14_000,
      "Precio de referencia (CLP)": 12_000,
    })
  })

  it("exporta activos e inactivos en un solo archivo, activos primero, y «Estado» dice cuál es cuál (SIM-CFG-2)", async () => {
    const result = await exportSpareParts(SESSION)
    expect(result.rowCount).toBe(2)
    expect(result.filename).toMatch(/^catalogo-repuestos_\d{4}-\d{2}-\d{2}\.xlsx$/)
    const rows = await readRows(result.base64)
    expect(rows.map((row) => [row.SKU, row.Estado])).toEqual([["RPT-001", "Activo"], ["RPT-002", "Inactivo"]])
  })
})
