/**
 * El Excel de reportes TI escribe las fechas calendario como celdas de fecha (`Date` en UTC
 * medianoche + `columnFormats`), no como el texto «YYYY-MM-DD» de la base: así se ordenan y
 * filtran como fechas en Excel.
 */
import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  rows: [] as unknown[],
  requirePermission: vi.fn(),
  buildXlsxBuffer: vi.fn(),
}))

vi.mock("@/db", () => {
  // Toda consulta encadenada (`select().from().where()...`) resuelve con `mocks.rows`.
  const node: Record<string, unknown> = new Proxy({}, {
    get: (_target, prop) => {
      if (prop === "then") {
        return (resolve: (value: unknown[]) => unknown, reject?: (reason: unknown) => unknown) =>
          Promise.resolve(mocks.rows).then(resolve, reject)
      }
      return () => node
    },
  })
  return { db: node }
})
vi.mock("@/lib/auth/can", () => ({ requirePermission: mocks.requirePermission }))
vi.mock("@/lib/auth/scope", () => ({ serviceWorksiteScope: vi.fn(), worksiteScopeSql: vi.fn() }))
vi.mock("@/lib/reports/export-module/excel-builder", () => ({ buildXlsxBuffer: mocks.buildXlsxBuffer }))
vi.mock("@/lib/audit", () => ({ recordAudit: vi.fn() }))
vi.mock("@/lib/logger", () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }))

import { exportTiReport, type TiReportType } from "./actions"
import type { ReportSheet } from "@/lib/reports/export-module/types"

async function sheetsOf(type: TiReportType): Promise<ReportSheet[]> {
  const result = await exportTiReport(type)
  expect(result.ok).toBe(true)
  return mocks.buildXlsxBuffer.mock.calls.at(-1)![0].sheets as ReportSheet[]
}

function isoOf(cell: unknown): string {
  expect(cell).toBeInstanceOf(Date)
  return (cell as Date).toISOString()
}

beforeEach(() => {
  vi.clearAllMocks()
  mocks.rows = []
  mocks.requirePermission.mockResolvedValue({ user: { id: "u1", email: "a@b.cl" } })
  mocks.buildXlsxBuffer.mockResolvedValue(new Uint8Array([1]))
})

describe("exportTiReport: fechas calendario como celdas de fecha", () => {
  it("inventario: «Fecha compra» y «Garantía» son Date sin desfase y con formato dd-mm-yyyy", async () => {
    mocks.rows = [
      { code: "A-1", type: "Notebook", brand: "X", model: "Y", serialNumber: "S", status: "disponible",
        workerName: "", worksiteName: "Faena", location: "", purchaseDate: "2026-07-14", supplierName: null,
        cost: null, warrantyEndDate: "2027-07-14" },
      { code: "A-2", type: "Notebook", brand: "X", model: "Y", serialNumber: "S", status: "disponible",
        workerName: "", worksiteName: "Faena", location: "", purchaseDate: null, supplierName: null,
        cost: null, warrantyEndDate: null },
    ]
    const [sheet] = await sheetsOf("inventario_general")

    expect(sheet!.headers[9]).toBe("Fecha compra")
    expect(sheet!.headers[12]).toBe("Garantía")
    expect(isoOf(sheet!.rows[0]![9])).toBe("2026-07-14T00:00:00.000Z")
    expect(isoOf(sheet!.rows[0]![12])).toBe("2027-07-14T00:00:00.000Z")
    // Sin fecha: celda vacía, no una fecha inventada.
    expect(sheet!.rows[1]![9]).toBe("")
    expect(sheet!.rows[1]![12]).toBe("")
    expect(sheet!.columnFormats).toEqual({ 9: "dd-mm-yyyy", 12: "dd-mm-yyyy" })
  })

  it("garantías: «Vencimiento» es Date y los días restantes siguen siendo número", async () => {
    mocks.rows = [{
      code: "A-1", brand: "X", model: "Y", warrantyEndDate: "2026-07-14", supplierName: "Prov", status: "disponible",
    }]
    const [sheet] = await sheetsOf("garantias")

    expect(sheet!.headers[2]).toBe("Vencimiento")
    expect(isoOf(sheet!.rows[0]![2])).toBe("2026-07-14T00:00:00.000Z")
    expect(typeof sheet!.rows[0]![3]).toBe("number")
    expect(sheet!.columnFormats).toEqual({ 2: "dd-mm-yyyy" })
  })

  it("antigüedad: «Fecha compra» es Date", async () => {
    mocks.rows = [{ code: "A-1", brand: "X", model: "Y", status: "disponible", purchaseDate: "2024-02-29" }]
    const [sheet] = await sheetsOf("antiguedad")

    expect(sheet!.headers[3]).toBe("Fecha compra")
    expect(isoOf(sheet!.rows[0]![3])).toBe("2024-02-29T00:00:00.000Z")
    expect(sheet!.columnFormats).toEqual({ 3: "dd-mm-yyyy" })
  })

  it("costo de reparación: «Última mantención» es Date", async () => {
    mocks.rows = [{ code: "A-1", brand: "X", model: "Y", count: 2, total: "1500", last: "2026-07-14" }]
    const [sheet] = await sheetsOf("costo_reparacion")

    expect(sheet!.headers[4]).toBe("Última mantención")
    expect(isoOf(sheet!.rows[0]![4])).toBe("2026-07-14T00:00:00.000Z")
    expect(sheet!.columnFormats).toEqual({ 4: "dd-mm-yyyy" })
  })
})
