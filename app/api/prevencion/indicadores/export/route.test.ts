import { beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"

const mockAuth = vi.hoisted(() => vi.fn())
const mockCan = vi.hoisted(() => vi.fn())
const mockGetCanonicalSafetyIndicatorYear = vi.hoisted(() => vi.fn())
const mockGetArt73Register = vi.hoisted(() => vi.fn())
const mockRecordAudit = vi.hoisted(() => vi.fn())

vi.mock("@/lib/auth/auth", () => ({ auth: mockAuth }))
vi.mock("@/lib/auth/can", () => ({ can: mockCan }))
vi.mock("@/lib/auth/scope", () => ({ resolveWorksiteScope: vi.fn(() => ({ mode: "all", ids: [] })) }))
vi.mock("@/lib/services/prevention-indicadores", () => ({ getCanonicalSafetyIndicatorYear: mockGetCanonicalSafetyIndicatorYear, getArt73Register: mockGetArt73Register }))
vi.mock("@/lib/audit", () => ({ recordAudit: mockRecordAudit }))
vi.mock("@/lib/logger", () => ({ logger: { error: vi.fn() } }))

function result(month: number) {
  return {
    formulaVersion: "ds44-art73-2026-v3",
    year: 2026, startMonth: month, endMonth: month, status: "non_calculable",
    confirmed: { accidents: 0, injuredPeople: 0, absenceDays: 0, chargeDays: 0, accidentabilityRate: null, frequencyRate: null, severityRate: null },
    provisional: { accidents: 0, injuredPeople: 0, absenceDays: 0, chargeDays: 0, accidentabilityRate: null, frequencyRate: null, severityRate: null },
    workerAverage: null, workedHours: 0, denominatorSlots: 0, expectedDenominatorSlots: 1,
    pendingCaseCount: 0, errors: [], reconciliationIssues: ["Falta denominador"],
    incidentIds: [], personCaseKeys: [], denominatorIds: [], denominatorVersions: [],
    eventCounts: { incidents: 0, materialDamage: 0, environmentalDamage: 0 }, sexBreakdown: [],
    legacyComparison: { legacyId: null, status: "missing_legacy", legacy: null, derived: { trabajadores: 0, horasHombre: 0, accConTiempoPerdido: 0, diasPerdidos: 0, incidentes: 0, danoMaterial: 0, danoAmbiental: 0 }, differences: {} },
  }
}

describe("GET /api/prevencion/indicadores/export", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockAuth.mockResolvedValue(null)
    mockCan.mockReturnValue(false)
    const months = Array.from({ length: 12 }, (_, index) => result(index + 1))
    mockGetArt73Register.mockResolvedValue([
      { incidentCode: "EV-2026-0001", date: "2026-03-04", worksiteName: "Faena Norte", location: "Patio", eventType: "work_accident", actualSeverity: "lost_time", status: "closed", sex: "female", noPeople: false, sexApplies: true, position: "Operadora", absenceDays: 5, chargeDays: 0, inclusionStatus: "included", immediateCauses: "Piso húmedo", basicCauses: "", immediateMeasures: "Se secó el piso", correctiveActions: 2 },
      { incidentCode: "EV-2026-0002", date: "2026-04-10", worksiteName: "Faena Norte", location: "Taller", eventType: "work_accident", actualSeverity: "medical_treatment", status: "reported", sex: null, noPeople: false, sexApplies: true, position: null, absenceDays: 0, chargeDays: 0, inclusionStatus: "pending", immediateCauses: "", basicCauses: "", immediateMeasures: "", correctiveActions: 0 },
    ])
    mockGetCanonicalSafetyIndicatorYear.mockResolvedValue({
      year: 2026,
      groups: [{
        worksiteId: "ws-1", worksiteName: "Faena Norte", monthly: months,
        semesters: [{ ...result(1), startMonth: 1, endMonth: 6 }, { ...result(7), startMonth: 7, endMonth: 12 }],
        annual: { ...result(1), startMonth: 1, endMonth: 12 },
      }],
      denominators: [], closedPeriods: [], snapshots: [],
      sexRates: [
        { sex: "female", cases: 1, workerAverage: 12, workedHours: 20_000, monthsWithData: 3, accidentabilityRate: 8.33, frequencyRate: 50, smallGroup: false },
        { sex: "male", cases: 0, workerAverage: 3, workedHours: 5_000, monthsWithData: 3, accidentabilityRate: null, frequencyRate: null, smallGroup: true },
      ],
    })
  })

  it("requiere una sesión autenticada", async () => {
    const { GET } = await import("./route")
    const response = await GET(new NextRequest("http://localhost/api/prevencion/indicadores/export?year=2026"))
    expect(response.status).toBe(401)
  })

  it("requiere prevention:indicadores:view", async () => {
    mockAuth.mockResolvedValue({ user: { id: "u-1", permissions: [] } })
    const { GET } = await import("./route")
    const response = await GET(new NextRequest("http://localhost/api/prevencion/indicadores/export?year=2026"))
    expect(response.status).toBe(403)
    expect(mockCan).toHaveBeenCalledWith(expect.anything(), "prevention:indicadores:view")
  })

  it("exporta el mismo motor canónico con fórmula, fuentes, no-calculable y conciliación", async () => {
    mockAuth.mockResolvedValue({ user: { id: "u-1", email: "prevencion@chome.cl", permissions: ["prevention:indicadores:view"], isGlobal: true, worksiteIds: [] } })
    mockCan.mockReturnValue(true)
    const { GET } = await import("./route")
    const response = await GET(new NextRequest("http://localhost/api/prevencion/indicadores/export?year=2026"))
    expect(response.status).toBe(200)
    expect(response.headers.get("x-chome-data-status")).toBe("canonical-mixed")
    expect(response.headers.get("cache-control")).toBe("no-store")

    const ExcelJS = await import("exceljs")
    const workbook = new ExcelJS.Workbook()
    await workbook.xlsx.load(await response.arrayBuffer())
    expect(workbook.worksheets.map((item) => item.name)).toEqual(expect.arrayContaining([
      "Resultados mensuales", "Gravedad semestral", "Accidentabilidad anual", "Denominadores",
      "Fuentes numerador", "Conciliación legado", "Snapshots de cierre", "Metadatos",
    ]))
    // GOB-06: registro del art. 73 con una fila por persona, sin nombres, y «Sin sexo registrado» visible.
    expect(workbook.worksheets.map((item) => item.name)).toEqual(expect.arrayContaining(["Registro art. 73", "Registro por sexo"]))
    const register = workbook.getWorksheet("Registro art. 73")!
    expect(register.rowCount).toBe(3)
    expect(register.getRow(1).values).toEqual(expect.arrayContaining(["Fecha", "Faena", "Tipo", "Gravedad", "Sexo", "Cargo (padrón)", "Días de ausencia"]))
    expect(register.getCell("G2").value).toBe("Mujer")
    expect(register.getCell("G3").value).toBe("Sin sexo registrado")
    const bySex = workbook.getWorksheet("Registro por sexo")!
    const rows = bySex.getSheetValues().filter(Boolean) as unknown[][]
    const unregistered = rows.find((row) => row[1] === "Accidente del trabajo" && row[2] === "Sin sexo registrado")
    expect(unregistered?.[3]).toBe(1)
    // GOB-06: las tasas por sexo ya se calculan; un grupo de menos de 5 personas sale rotulado «Verificar».
    const sexRates = workbook.getWorksheet("Tasas por sexo")!
    const rateRows = sexRates.getSheetValues().filter(Boolean) as unknown[][]
    expect(rateRows.find((row) => row[1] === "Mujer")?.[6]).toBe(8.33)
    expect(rateRows.find((row) => row[1] === "Hombre")?.[6]).toBe("Grupo pequeño · Verificar")
    const monthly = workbook.getWorksheet("Resultados mensuales")
    expect(monthly?.getCell("J2").value).toBe("No calculable")
    expect(String(monthly?.getCell("D2").value)).toContain("1.000.000")
    expect(mockRecordAudit).toHaveBeenCalledWith(expect.objectContaining({ action: "export", entityType: "prevention_safety_indicators" }))
  })
})
