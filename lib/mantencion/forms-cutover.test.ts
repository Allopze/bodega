import { describe, expect, it } from "vitest"
import { FORMS_LAST_COUNTED_DATE, formsCutoverDefinition, formsCutoverNote, periodIncludesForms } from "./forms-cutover"

describe("corte de los formularios: qué períodos hablan de ellos (SIM-PAN-2)", () => {
  it("el período que llega al último día contado incluye formularios; el que empieza en el corte, no", () => {
    expect(FORMS_LAST_COUNTED_DATE).toBe("2026-11-30")
    expect(periodIncludesForms({ from: "2026-11-30" })).toBe(true)
    expect(periodIncludesForms({ from: "2026-11-01" })).toBe(true)
    expect(periodIncludesForms({ from: "2026-12-01" })).toBe(false)
    expect(periodIncludesForms({ from: "2027-01-01" })).toBe(false)
  })

  it("la definición del corte sólo existe si el período incluye formularios", () => {
    expect(formsCutoverDefinition({ from: "2026-12-01" })).toBeNull()
    expect(formsCutoverDefinition({ from: "2026-11-15" })).toBe("Hasta el 30-11-2026 cuentan los formularios; desde el 01-12-2026, los registros firmados en la plataforma.")
  })

  it("la nota de las pestañas pide datos de ambos lados del corte", () => {
    expect(formsCutoverNote({ from: "2026-12-01", to: "2026-12-31" })).toBeNull()
    expect(formsCutoverNote({ from: "2026-10-01", to: "2026-11-30" })).toBeNull()
    expect(formsCutoverNote({ from: "2026-11-15", to: "2026-12-10" })).toContain("Hasta el 30-11-2026 cuentan los formularios importados")
  })
})
