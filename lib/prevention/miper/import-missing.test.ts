import { describe, expect, it } from "vitest"
import { measuresWithoutDeadline, missingImportData, MISSING_REPRESENTATIVE_LABEL } from "./import-missing"
import type { MeasureAnalysis } from "./re04-measures"

const analysis = {
  measures: [
    { rowNumber: 1, text: "A", phraseKey: "a", prefix: null, labeled: false, responsibleKey: "r", deadlineKey: "sin fecha" },
    { rowNumber: 2, text: "B", phraseKey: "b", prefix: null, labeled: false, responsibleKey: "r", deadlineKey: "con fecha" },
    { rowNumber: 3, text: "C", phraseKey: "c", prefix: null, labeled: false, responsibleKey: "r", deadlineKey: "existente" },
  ],
  phrases: [], responsibles: [], deadlines: [],
} as MeasureAnalysis
const deadlines = { "sin fecha": { kind: "pending", dueDate: null }, "con fecha": { kind: "pending", dueDate: "2026-12-31" }, existente: { kind: "existing", frequency: "Mensual" } } as const

describe("datos de la ficha que faltan al importar (RIE-25 / FR-01)", () => {
  it("cuenta las medidas por implementar sin fecha, sólo en las filas que se cargan", () => {
    expect(measuresWithoutDeadline(analysis, deadlines)).toBe(1)
    expect(measuresWithoutDeadline(analysis, deadlines, new Set([2, 3]))).toBe(0)
  })
  it("sin representante, con dotación sin sexo y con plazos pendientes lista tres datos con su enlace o paso", () => {
    const missing = missingImportData({ site: { siteRepresentativeName: null, headcount: { total: 10, male: 6, female: 2, other: 2, unrecorded: 2 } }, withoutDeadline: 3 })
    expect(missing.map((item) => item.key)).toEqual(["representante", "dotacion", "plazos"])
    expect(missing[0]).toMatchObject({ label: MISSING_REPRESENTATIVE_LABEL, href: "/admin/usuarios" })
    expect(missing[1]!.detail).toContain("2 personas trabajadoras sin sexo registrado")
    expect(missing[2]).toMatchObject({ step: "medidas" })
    expect(missing[2]!.detail).toContain("3 medidas por implementar")
  })
  it("con todo en orden no avisa nada", () => {
    expect(missingImportData({ site: { siteRepresentativeName: "Ana Soto", headcount: { total: 10, male: 6, female: 4, other: 0, unrecorded: 0 } }, withoutDeadline: 0 })).toEqual([])
    expect(missingImportData({ site: undefined, withoutDeadline: 0 })).toEqual([])
  })
  it("una faena sin dotación registrada lo dice", () => {
    expect(missingImportData({ site: { siteRepresentativeName: "Ana", headcount: { total: 0, male: 0, female: 0, other: 0, unrecorded: 0 } }, withoutDeadline: 0 })[0]!.detail).toContain("no tiene personas trabajadoras activas")
  })
})
