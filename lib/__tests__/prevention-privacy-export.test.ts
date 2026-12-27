import { beforeEach, describe, expect, it, vi } from "vitest"

const mockGetDataset = vi.hoisted(() => vi.fn())
const mockRecordDelivery = vi.hoisted(() => vi.fn(async () => ({ id: "delivery-1" })))

vi.mock("@/lib/services/prevention-privacy", () => ({
  getPreventionPrivacyExportDataset: mockGetDataset,
  recordPreventionPrivacyDelivery: mockRecordDelivery,
}))

import { buildPreventionPrivacySubjectExport } from "@/lib/services/prevention-privacy-export"

function dataset(includesClinical: boolean, includesFitness = true, includesHrReserved = true) {
  return {
    request: {
      id: "ppr-1",
      rightType: "access",
      requestScope: "Todos mis antecedentes preventivos",
    },
    worker: {
      id: "worker-1",
      rut: "11111111-1",
      firstName: "=INJECT",
      lastName: "Titular",
      sex: "female",
      position: "Operador",
      worksiteId: "ws-1",
    },
    worksite: { id: "ws-1", name: "Faena Norte" },
    healthRecords: [{
      id: "phr-1",
      recordType: "aptitud",
      status: "vigente",
      fitnessStatus: "apto_con_restricciones",
      restrictionsSummary: "No levantar más de 10 kg",
      validFrom: "2026-01-01",
      validUntil: "2026-12-31",
      issuerName: "Médico autorizado",
      providerName: "Prestador",
    }],
    clinicalPayloads: includesClinical ? [{
      recordId: "phr-1",
      payload: { diagnosis: "contenido clínico", nested: { value: "=FORMULA" } },
    }] : [],
    hr: {
      person: null,
      contracts: [],
      absences: [{
        type: includesHrReserved ? "licencia_medica" : null, reserved: true, legalKind: null, vacationBucket: null,
        startsOn: "2026-03-02", endsOn: "2026-03-06", unit: "dias", businessDays: 5, calendarDays: 5, status: "aprobada",
        comment: null, sourceReason: null, decisionReason: null, cancelReason: null,
      }],
      vacationEntries: [],
      documents: [],
    },
    includesClinical,
    includesFitness,
    includesHrReserved,
    purpose: "respuesta a derecho de acceso",
  }
}

describe("privacy subject Excel", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockGetDataset.mockResolvedValue(dataset(false))
  })

  it("exports only the subject projection by default and records a checksum", async () => {
    const result = await buildPreventionPrivacySubjectExport({
      requestId: "ppr-1",
      includeClinical: false,
      purpose: "respuesta a derecho de acceso",
      ctx: { userId: "privacy-admin" },
      scope: { mode: "all", ids: [] },
      permissions: ["prevention:privacy:export_subject"],
    })

    const Excel = await import("exceljs")
    const workbook = new Excel.Workbook()
    await workbook.xlsx.load(result.bytes.buffer.slice(
      result.bytes.byteOffset,
      result.bytes.byteOffset + result.bytes.byteLength,
    ) as ArrayBuffer)
    expect(workbook.getWorksheet("Clínico")).toBeUndefined()
    expect(workbook.getWorksheet("Titular")?.getCell("C2").value).toBe("'=INJECT")
    // El acceso entrega todo dato personal del padrón, con su etiqueta legible.
    expect(workbook.getWorksheet("Titular")?.getCell("E1").value).toBe("Sexo")
    expect(workbook.getWorksheet("Titular")?.getCell("E2").value).toBe("Mujer")
    expect(workbook.getWorksheet("Salud ocupacional")?.getCell("J2").value).toBe("sensitive_preventive")
    // Lo de Recursos Humanos va en sus hojas, y una licencia sale con su tipo y marcada como sensible.
    const absences = workbook.getWorksheet("Ausencias")
    expect(absences?.getCell("A2").value).toBe("Licencia médica")
    expect(absences?.getCell("L2").value).toBe("sensitive_preventive")
    expect(result.checksumSha256).toMatch(/^[a-f0-9]{64}$/)
    expect(mockRecordDelivery).toHaveBeenCalledWith(expect.objectContaining({
      requestId: "ppr-1",
      includesClinical: false,
      healthRecordCount: 1,
      checksumSha256: result.checksumSha256,
    }))
  })

  it("labels every explicitly authorized clinical value and neutralizes formulas", async () => {
    mockGetDataset.mockResolvedValue(dataset(true))
    const result = await buildPreventionPrivacySubjectExport({
      requestId: "ppr-1",
      includeClinical: true,
      purpose: "respuesta clínica al titular",
      ctx: { userId: "clinical-custodian" },
      scope: { mode: "all", ids: [] },
      permissions: ["prevention:privacy:export_subject", "prevention:health:view_clinical"],
    })

    const Excel = await import("exceljs")
    const workbook = new Excel.Workbook()
    await workbook.xlsx.load(result.bytes.buffer.slice(
      result.bytes.byteOffset,
      result.bytes.byteOffset + result.bytes.byteLength,
    ) as ArrayBuffer)
    const clinical = workbook.getWorksheet("Clínico")
    expect(clinical).toBeDefined()
    expect(clinical?.getColumn("D").values.slice(2)).toEqual(["clinical", "clinical"])
    expect(clinical?.getColumn("C").values).toContain("'=FORMULA")
    expect(mockRecordDelivery).toHaveBeenCalledWith(expect.objectContaining({ includesClinical: true }))
  })

  // FX-A (A8): sin `health:view_restrictions` el dataset llega sin aptitud; la
  // planilla lo dice en vez de dejar celdas vacías que parecen «sin datos».
  it("declares health data as not included when the exporter cannot read it", async () => {
    mockGetDataset.mockResolvedValue(dataset(false, false, false))
    const result = await buildPreventionPrivacySubjectExport({
      requestId: "ppr-1",
      includeClinical: false,
      purpose: "respuesta a derecho de acceso",
      ctx: { userId: "privacy-admin" },
      scope: { mode: "all", ids: [] },
      permissions: ["prevention:privacy:export_subject"],
    })
    const Excel = await import("exceljs")
    const workbook = new Excel.Workbook()
    await workbook.xlsx.load(result.bytes.buffer.slice(
      result.bytes.byteOffset,
      result.bytes.byteOffset + result.bytes.byteLength,
    ) as ArrayBuffer)
    const health = workbook.getWorksheet("Salud ocupacional")
    expect(health?.getCell("D2").value).toBe("No incluido")
    expect(health?.getCell("E2").value).toBe("No incluido")
    const scopeValues = workbook.getWorksheet("Alcance y custodia")?.getColumn("B").values ?? []
    expect(scopeValues.some((value) => String(value).startsWith("No: requiere permiso de aptitud"))).toBe(true)
    // Una licencia tampoco dice que lo es: sale la ausencia con sus fechas, sin tipo.
    const absences = workbook.getWorksheet("Ausencias")
    expect(absences?.getCell("A2").value).toBe("No incluido")
    expect(absences?.getCell("B2").value).toBe("2026-03-02")
    expect(scopeValues.some((value) => String(value).startsWith("No: requiere permiso de Recursos Humanos"))).toBe(true)
  })
})
