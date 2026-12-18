import ExcelJS from "exceljs"
import type { Session } from "next-auth"
import { describe, expect, it, vi } from "vitest"

vi.mock("@/db", () => ({ db: { select: () => ({ from: () => ({ where: async () => [] }) }) } }))

import { buildXlsxBuffer } from "./excel-builder"
import type { ReportData } from "./types"

const session = { user: { id: "u1", email: "auditor@chome.cl", name: "Auditor", isGlobal: true, worksiteIds: [] } } as unknown as Session

async function filasIncluidas(report: ReportData) {
  const workbook = new ExcelJS.Workbook()
  await workbook.xlsx.load(await buildXlsxBuffer(report, { session }))
  const meta = workbook.getWorksheet("Metadatos")!
  for (let line = 1; line <= meta.rowCount; line += 1) {
    if (meta.getCell(`A${line}`).value === "Filas incluidas") return String(meta.getCell(`B${line}`).value)
  }
  throw new Error("Falta «Filas incluidas»")
}

// SIM-TRV-10: «Filas incluidas» se coteja contra la lista en pantalla; sumaba las hojas de detalle y 21 OT salían como 212.
describe("buildXlsxBuffer · «Filas incluidas» de Metadatos", () => {
  it("cuenta sólo las filas de la hoja principal, no las de detalle", async () => {
    const report: ReportData = {
      filenameBase: "ot",
      worksheetName: "Órdenes",
      headers: ["Folio"],
      rows: [["OT-1"], ["OT-2"]],
      sheets: [{ worksheetName: "Ítems", headers: ["Ítem"], rows: [["a"], ["b"], ["c"], ["d"], ["e"]] }],
    }
    expect(await filasIncluidas(report)).toBe("2")
  })

  it("sin hoja primaria, la principal es la primera hoja declarada", async () => {
    const report: ReportData = {
      filenameBase: "multi",
      worksheetName: "x",
      headers: [],
      rows: [],
      sheets: [
        { worksheetName: "Uno", headers: ["A"], rows: [["1"], ["2"], ["3"]] },
        { worksheetName: "Dos", headers: ["B"], rows: [["1"]] },
      ],
    }
    expect(await filasIncluidas(report)).toBe("3")
  })
})
