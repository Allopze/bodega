import ExcelJS from "exceljs"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"

const mockAuth = vi.hoisted(() => vi.fn())
const mockReport = vi.hoisted(() => vi.fn())
const mockResolveProgram = vi.hoisted(() => vi.fn())
const mockAudit = vi.hoisted(() => vi.fn())
const mockIsActiveWorksite = vi.hoisted(() => vi.fn(async () => true))

vi.mock("@/lib/auth/auth", () => ({ auth: mockAuth }))
vi.mock("@/lib/audit", () => ({ recordAudit: mockAudit }))
vi.mock("@/lib/email/smtp", () => ({ getAppBaseUrl: () => "https://plataforma.test" }))
vi.mock("@/lib/services/pdtp/management-report", () => ({ getPdtpActivityIdsByNumber: async () => new Map([[1, "act-1"]]) }))
vi.mock("@/lib/logger", () => ({ logger: { error: vi.fn() } }))
vi.mock("@/lib/services/prevention-pdtp", () => ({
  getPdtpManagementReport: mockReport,
  resolveActivePdtpProgramId: mockResolveProgram,
  isActivePdtpWorksite: mockIsActiveWorksite,
  assertWorksiteAccess: (worksiteId: string, scope: string[] | "all") => {
    if (scope !== "all" && !scope.includes(worksiteId)) throw new Error("Sin acceso")
  },
}))

import { GET } from "./route"

function session({
  permissions = ["prevention:pdtp:view"],
  worksiteIds = ["w1"],
  isGlobal = false,
  roleSlug = isGlobal ? "administrador" : "prevencionista_faena",
}: {
  permissions?: string[]
  worksiteIds?: string[]
  isGlobal?: boolean
  roleSlug?: string
} = {}) {
  return { user: { id: "u1", permissions, roles: [roleSlug], worksiteIds, isGlobal } }
}

function request(query = "") {
  return new NextRequest(`http://localhost/api/prevencion/pdtp/reporte-gestion${query}`)
}

const BASE_REPORT = {
  programId: "p1", programTitle: "Programa 2026", year: 2026, worksiteId: "w1", target: 0.9,
  activities: [
    // `deviations` no es opcional en `PdtpManagementReportActivityRow`: la
    // columna "Desvíos declarados" la lee sin guarda, igual que el resto de
    // las columnas, así que un fixture sin ella deja la ruta en 500.
    { activityNumber: 1, activity: "Liderazgo preventivo", planned: 10, executed: 8, percent: 0.8, meetsTarget: false, responsibles: ["PRF"], deviations: { notPerformed: 2, notApplicable: 0, reprogrammed: 1 } },
  ],
  indicatorDefinitions: [{ code: "avance_actividad", label: "Avance por actividad", formula: "ejecutado/planificado" }],
}

beforeEach(() => {
  vi.resetAllMocks()
  mockReport.mockResolvedValue(BASE_REPORT)
  mockResolveProgram.mockResolvedValue("p1")
  mockIsActiveWorksite.mockResolvedValue(true)
})

describe("GET PDTP reporte de gestión", () => {
  it("returns 401 without a session", async () => {
    mockAuth.mockResolvedValue(null)
    expect((await GET(request())).status).toBe(401)
  })

  it("returns 403 without PDTP view permission", async () => {
    mockAuth.mockResolvedValue(session({ permissions: [] }))
    expect((await GET(request())).status).toBe(403)
    expect(mockReport).not.toHaveBeenCalled()
  })

  it("returns 403 when the session has no worksite scope", async () => {
    mockAuth.mockResolvedValue(session({ worksiteIds: [] }))
    expect((await GET(request())).status).toBe(403)
    expect(mockReport).not.toHaveBeenCalled()
  })

  it("requires an explicit worksite when a scoped user has several", async () => {
    mockAuth.mockResolvedValue(session({ worksiteIds: ["w1", "w2"] }))
    expect((await GET(request())).status).toBe(400)
    expect(mockReport).not.toHaveBeenCalled()
  })

  it("returns 403 for a worksite outside the authorized scope", async () => {
    mockAuth.mockResolvedValue(session({ worksiteIds: ["w1"] }))
    expect((await GET(request("?faena=w-ajena"))).status).toBe(403)
    expect(mockReport).not.toHaveBeenCalled()
  })

  it("derives the only authorized worksite, resolves the active program, and returns a signed Excel", async () => {
    mockAuth.mockResolvedValue(session())

    const response = await GET(request("?year=2026"))

    expect(response.status).toBe(200)
    expect(response.headers.get("cache-control")).toBe("no-store")
    expect(response.headers.get("x-content-type-options")).toBe("nosniff")
    expect(response.headers.get("content-disposition")).toContain("pdtp-reporte-gestion-2026.xlsx")
    expect(mockResolveProgram).toHaveBeenCalledWith(2026)
    expect(mockReport).toHaveBeenCalledWith({ programId: "p1", worksiteId: "w1", scope: ["w1"], filters: {} })
    expect(mockAudit).toHaveBeenCalledWith(expect.objectContaining({ action: "export", entityType: "prevention_pdtp_program" }))

    // El Excel real generado por la ruta (no mockeado) debe reabrir sin errores.
    const reopened = new ExcelJS.Workbook()
    await reopened.xlsx.load(await response.arrayBuffer())
    expect(reopened.worksheets.map((ws) => ws.name)).toEqual(expect.arrayContaining(["Resumen por actividad", "Indicadores"]))

    // Los desvíos se describen en castellano, nunca con el enum crudo: la
    // columna explica el avance, no lo corrige.
    const summary = reopened.getWorksheet("Resumen por actividad")!
    expect(summary.getRow(1).getCell(8).value).toBe("Desvíos declarados")
    expect(summary.getRow(2).getCell(8).value).toBe("2 no realizadas · 1 reprogramada")
  })

  it("agrega «Meta de personas» sólo cuando el reporte trae una", async () => {
    mockAuth.mockResolvedValue(session())
    const headersAndRow = async () => {
      const reopened = new ExcelJS.Workbook()
      await reopened.xlsx.load(await (await GET(request("?year=2026"))).arrayBuffer())
      const summary = reopened.getWorksheet("Resumen por actividad")!
      const headers = (summary.getRow(1).values as unknown[]).slice(1)
      return Object.fromEntries(headers.map((header, index) => [header, summary.getRow(2).getCell(index + 1).value]))
    }
    expect(await headersAndRow()).not.toHaveProperty("Meta de personas")

    mockReport.mockResolvedValue({ ...BASE_REPORT, activities: [{ ...BASE_REPORT.activities[0], planned: 1, executed: 0, peopleGoal: { counted: 4, needed: 9 } }] })
    expect(await headersAndRow()).toMatchObject({ Ejecutado: 0, "Meta de personas": "4 de 9 personas", "Ver registros": expect.anything() })
  })

  it("la columna «Estado» dice lo mismo que la pantalla: sin plan y retirada no son desviación", async () => {
    mockAuth.mockResolvedValue(session())
    const row = BASE_REPORT.activities[0]!
    mockReport.mockResolvedValue({ ...BASE_REPORT, activities: [
      row,
      { ...row, activityNumber: 2, planned: 0, executed: 0, percent: null },
      { ...row, activityNumber: 3, retired: true },
      { ...row, activityNumber: 4, executed: 10, percent: 1, meetsTarget: true },
    ] })
    const reopened = new ExcelJS.Workbook()
    await reopened.xlsx.load(await (await GET(request("?year=2026"))).arrayBuffer())
    const summary = reopened.getWorksheet("Resumen por actividad")!
    expect(summary.getRow(1).getCell(6).value).toBe("Estado")
    expect([2, 3, 4, 5].map((index) => summary.getRow(index).getCell(6).value))
      .toEqual(["En desviación", "Sin plan en el período", "Retirada", "Cumple meta"])
  })

  // PREV-C05-C (T6): el reporte es de UNA versión; el archivo y su hoja de
  // indicadores dicen cuál y qué semanas cubre.
  it("rotula el Excel con la versión y su ventana", async () => {
    mockAuth.mockResolvedValue(session())
    mockReport.mockResolvedValue({
      ...BASE_REPORT,
      programVersion: 1,
      versionLabel: "v1 (desde el 01-01-2026, hasta la activación de v2 el 06-07-2026)",
    })
    const response = await GET(request("?year=2026"))
    expect(response.status).toBe(200)
    expect(response.headers.get("content-disposition")).toContain("pdtp-reporte-gestion-2026-v1.xlsx")
    const reopened = new ExcelJS.Workbook()
    await reopened.xlsx.load(await response.arrayBuffer())
    const values = reopened.getWorksheet("Indicadores")!.getSheetValues().flat().map(String)
    expect(values.some((value) => value.includes("hasta la activación de v2"))).toBe(true)
  })

  it("escapes activity/responsible text that looks like a formula so Excel never evaluates it", async () => {
    mockAuth.mockResolvedValue(session())
    mockReport.mockResolvedValue({
      ...BASE_REPORT,
      activities: [{ ...BASE_REPORT.activities[0], activity: "=SUM(A1:A10)", responsibles: ["+2+5"] }],
    })

    const response = await GET(request("?year=2026"))
    const reopened = new ExcelJS.Workbook()
    await reopened.xlsx.load(await response.arrayBuffer())
    const summary = reopened.getWorksheet("Resumen por actividad")!

    const activityCell = summary.getRow(2).getCell(2)
    const responsiblesCell = summary.getRow(2).getCell(7)
    expect(activityCell.type).not.toBe(ExcelJS.ValueType.Formula)
    expect(activityCell.value).toBe("'=SUM(A1:A10)")
    expect(responsiblesCell.type).not.toBe(ExcelJS.ValueType.Formula)
    expect(responsiblesCell.value).toBe("'+2+5")
  })

  it("parses cut filters from the query string", async () => {
    mockAuth.mockResolvedValue(session())
    await GET(request("?programId=p1&responsable=prf&estado=deviates&desde=1&hasta=6"))

    expect(mockReport).toHaveBeenCalledWith({
      programId: "p1", worksiteId: "w1", scope: ["w1"],
      filters: { responsibleSlug: "prf", status: "deviates", monthFrom: 1, monthTo: 6 },
    })
  })

  // `url.origin` en el servidor es `http://0.0.0.0:puerto` (HOSTNAME): el enlace no abría.
  it("«Ver registros» usa la URL pública y lleva a la actividad", async () => {
    mockAuth.mockResolvedValue(session())
    const reopened = new ExcelJS.Workbook()
    await reopened.xlsx.load(await (await GET(request("?year=2026"))).arrayBuffer())
    const summary = reopened.getWorksheet("Resumen por actividad")!
    const url = new URL(String(summary.getRow(2).getCell(summary.columnCount).value))
    expect(url.origin).toBe("https://plataforma.test")
    expect(url.pathname).toBe("/prevencion/pdtp/actividades")
    expect(Object.fromEntries(url.searchParams)).toEqual({ programa: "p1", anio: "2026", faena: "w1", vista: "anual", actividad: "act-1" })
  })

  it("ordena un rango de meses al revés, igual que la pantalla", async () => {
    mockAuth.mockResolvedValue(session())
    await GET(request("?programId=p1&desde=12&hasta=1"))
    expect(mockReport).toHaveBeenCalledWith(expect.objectContaining({ filters: { monthFrom: 1, monthTo: 12 } }))
  })

  it("returns 404 when no active program can be resolved", async () => {
    mockAuth.mockResolvedValue(session())
    mockResolveProgram.mockResolvedValue(null)

    const response = await GET(request())
    expect(response.status).toBe(404)
    expect(mockReport).not.toHaveBeenCalled()
  })
})
