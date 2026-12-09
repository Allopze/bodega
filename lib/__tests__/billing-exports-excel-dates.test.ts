/**
 * Los dos Excel de Facturación escriben Emisión y Vencimiento como celdas de fecha
 * (`excelPlainDate` + `columnFormats`), no como el texto «YYYY-MM-DD», que Excel no
 * ordena ni filtra como fecha.
 */
import { describe, it, expect, vi, beforeEach } from "vitest"

const queries = vi.hoisted(() => ({
  listInvoices: vi.fn(),
  getBillingSummary: vi.fn(),
  todayIso: vi.fn(() => "2026-12-08"),
}))
vi.mock("@/lib/services/billing/queries", () => queries)

import { buildInvoicesExport } from "@/lib/services/billing/export"
import { billingCobranza } from "@/lib/reports/export-module/billing-cobranza"
import { EXCEL_DATE_FORMAT } from "@/lib/reports/excel-dates"
import type { ReportCell, ReportData } from "@/lib/reports/export"

const INVOICE = {
  folio: 101, docType: "33", counterpartyName: "Cliente SA", counterpartyTaxId: "76.000.000-0",
  issueDate: "2026-11-30", dueDate: "2026-12-30", dueDateSource: "contract", currency: "CLP",
  netAmount: 100, taxAmount: 19, totalAmount: 119, paidAmount: 0, outstandingAmount: 119,
  documentStatus: "accepted", paymentStatus: "pending", collectionStatus: "pending", source: "manual",
  clientName: "Cliente", contractCode: "C-1", worksiteName: "Faena", daysOverdue: null,
  agingBucket: null, ownerName: null,
}

const EMPTY_SUMMARY = {
  aging: [], topClients: [], byWorksite: [], invoicedByCurrency: [], collectedByCurrency: [],
  outstandingByCurrency: [], overdueByCurrency: [], invoiceCount: 0, overdueCount: 0, averageDaysToPay: null,
}

function cell(report: ReportData, header: string, rowIndex = 0): ReportCell {
  return report.rows[rowIndex]![report.headers.indexOf(header)]
}

function expectPlainDate(report: ReportData, header: string, iso: string, rowIndex = 0) {
  const value = cell(report, header, rowIndex)
  expect(value).toBeInstanceOf(Date)
  expect((value as Date).toISOString()).toBe(`${iso}T00:00:00.000Z`)
  expect(report.columnFormats?.[report.headers.indexOf(header)]).toBe(EXCEL_DATE_FORMAT)
}

beforeEach(() => {
  vi.clearAllMocks()
  queries.getBillingSummary.mockResolvedValue(EMPTY_SUMMARY)
})

describe("buildInvoicesExport", () => {
  it("Emisión y Vencimiento salen como fechas, y un vencimiento vacío queda vacío", async () => {
    queries.listInvoices.mockResolvedValue({ total: 2, rows: [INVOICE, { ...INVOICE, folio: 102, dueDate: null }] })
    const report = await buildInvoicesExport(null, {})
    expectPlainDate(report, "Emisión", "2026-11-30")
    expectPlainDate(report, "Vencimiento", "2026-12-30")
    expect(cell(report, "Vencimiento", 1)).toBeNull()
  })
})

describe("billingCobranza", () => {
  it("Emisión y Vencimiento salen como fechas, y un vencimiento vacío queda vacío", async () => {
    queries.listInvoices.mockResolvedValue({ total: 2, rows: [INVOICE, { ...INVOICE, folio: 102, dueDate: null }] })
    const report = await billingCobranza(null, {}, 100)
    expectPlainDate(report, "Emisión", "2026-11-30")
    expectPlainDate(report, "Vencimiento", "2026-12-30")
    expect(cell(report, "Vencimiento", 1)).toBeNull()
  })
})
