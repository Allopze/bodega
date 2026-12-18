import ExcelJS from "exceljs"
import { beforeEach, describe, expect, it, vi } from "vitest"
import type { MaintenanceWorkRow } from "@/lib/services/mantencion/maintenance-work"
import type { HoyPanelData } from "@/lib/services/mantencion/panel"

const mockRequirePermission = vi.hoisted(() => vi.fn())
const mockRequireAnyPermission = vi.hoisted(() => vi.fn())
const mockRecordAudit = vi.hoisted(() => vi.fn(async () => undefined))
const hoy = vi.hoisted(() => ({
  resolveHoyScope: vi.fn(),
  hoyFlags: vi.fn(),
  loadHoyPanelData: vi.fn(),
}))

vi.mock("@/db", () => ({ db: {} }))
vi.mock("@/lib/auth/can", () => ({ requirePermission: mockRequirePermission, requireAnyPermission: mockRequireAnyPermission }))
vi.mock("@/lib/audit", () => ({ recordAudit: mockRecordAudit }))
vi.mock("@/lib/services/mantencion/access", () => ({ viewerFromSession: () => ({ userId: "u1" }) }))
// La acción usa el mismo alcance y los mismos cargadores que la página: aquí se prueba sólo su orquestación.
vi.mock("./hoy-tab", () => ({
  resolveHoyScope: hoy.resolveHoyScope,
  hoyFlags: hoy.hoyFlags,
  loadHoyPanelData: hoy.loadHoyPanelData,
  createHoyTracker: () => ({ degraded: [] as string[], tracked: 0, track: <T,>(promise: Promise<T>) => promise }),
  hoyScopeLabels: () => ({ periodo: "01-10-2026 al 31-10-2026", faena: "Biodiversa", equipo: null, allLabel: "Todas las faenas" }),
}))

import { WORK_SHEET_COLUMN_FORMATS, WORK_SHEET_HEADERS, workSheetRow } from "@/lib/services/mantencion/maintenance-work-sheet"
import { buildHoyBoardTables } from "@/lib/services/mantencion/panel"
import { exportPanelBoardAction } from "./actions"

const session = { user: { id: "u1", email: "jefe@chome.cl", isGlobal: true, worksiteIds: [], permissions: ["mant:export"] } }
const row = (over: Partial<MaintenanceWorkRow> = {}): MaintenanceWorkRow => ({
  id: "h:1", source: "historial", reference: "MT-00001", date: "2026-10-05", vehicleId: "v-1", equipmentLabel: "KA-1 · AAAA-01",
  worksiteId: "ws-1", worksiteName: "Biodiversa", actionType: "correctiva", laborHours: 6, workshopDays: 4, inWorkshop: false, external: true, ...over,
})

/** Un «Hoy» completo: todas las secciones con datos (con equipo elegido, la fixture se achica en cada prueba). */
function hoyFixture(over: Partial<HoyPanelData> = {}): HoyPanelData {
  return {
    chartGranularity: "month",
    periodGranularity: "month",
    byFleet: true,
    formsInPeriod: true,
    canViewOrders: true,
    series: [{ key: "2026-10", partial: false, created: 2, closed: 1, backlog: 1, repairOnly: 1, maintenanceOnly: 0, both: 1 }],
    byStatus: [{ status: "en_ejecucion", count: 2 }],
    ranking: [{ vehicleId: "v-1", code: "KA-1", plate: "AAAA-01", count: 3 }],
    pautas: {
      counts: { vencida: 1, proxima: 2, sin_preventiva: 0, al_dia: 4, sin_lecturas: 0, sin_pauta: 1, baja: 0 },
      total: 8, inWorkshop: 1, inWorkshopByOrder: 1, dueIn7Days: 3,
      declaredPreventives: [{ vehicleId: "v-2", code: "KA-2", plate: "BBBB-02", state: "al_dia", date: "2026-09-01", reading: 1000, intervalValue: 500, evidence: "Hoja de ruta" }],
    },
    records: { points: [{ key: "2026-10", preventive: 2, corrective: 1, partial: false }], preventive: 2, preventivePrevious: 0 },
    outOfService: { points: [{ key: "2026-10", days: 2.5, partial: false }], total: 2.5, totalPrevious: 0 },
    work: {
      summary: {
        total: 1, byType: { preventiva: 0, correctiva: 1, predictiva: 0, sin_clasificar: 0 }, classified: 1, correctivePercent: 100,
        bySource: { historial: 1, ot: 0, registro: 0 }, workshopDays: { total: 4, withData: 1, withoutData: 0, inWorkshop: 0 },
        workshopDaysInPeriod: 4, laborHours: { total: 6, withData: 1, withoutData: 0 }, external: 1,
        series: [{ key: "2026-10", preventiva: 0, correctiva: 1, predictiva: 0, sin_clasificar: 0, partial: false }],
        byWorksite: [{ key: "ws-1", name: "Biodiversa", worksiteId: "ws-1", count: 1, correctives: 1, workshopDays: 4, laborHours: 6 }],
        topCorrective: [{ vehicleId: "v-1", label: "KA-1 · AAAA-01", count: 2 }],
      },
      includesOrders: true,
      rows: [row()],
    },
    findings: {
      days: 7, total: 3, withWork: 1, withoutWork: 2, inWindow: 0, unlinked: 0,
      byEquipment: [{ vehicleId: "v-3", label: "KA-3 · CCCC-03", worksiteName: "Santa Fe", count: 2, firstFoundOn: "2026-10-10", items: ["Motor: fuga"] }],
    } as unknown as HoyPanelData["findings"],
    reporte: {
      hasRuns: true,
      coverage: { expected: 4, received: 3, percent: 75, points: [{ key: "2026-10", expected: 4, received: 3, partial: false }] },
      signatures: { complete: 0, received: 0, percent: null },
      hours: { total: 10, measuredReports: 2, byEquipment: [{ vehicleId: "v-1", code: "KA-1", plate: "AAAA-01", hours: 10 }] },
      failures: { total: 1, safety: 0, byEquipment: [{ vehicleId: "v-1", code: "KA-1", plate: "AAAA-01", fresh: 1, week: 0, old: 0, total: 1, safety: 0 }] },
      bySystem: [{ label: "Hidráulico", count: 1 }],
    } as unknown as HoyPanelData["reporte"],
    ...over,
  }
}

const scopeFixture = {
  today: "2026-11-29",
  period: { from: "2026-10-01", to: "2026-10-31", granularity: "month", previous: { from: "2026-09-01", to: "2026-09-30" }, chart: { from: "2026-05-01", to: "2026-10-31", granularity: "month", isHistory: true }, requested: { from: "2026-10-01", to: "2026-10-31" }, invalid: false, isDefault: false },
  worksites: [{ id: "ws-1", name: "Biodiversa", isActive: true }],
  worksite: { id: "ws-1", name: "Biodiversa", isActive: true },
  worksiteId: "ws-1",
  equipment: null,
  equipmentElsewhereNotice: null,
  barFilters: {},
}

beforeEach(() => {
  mockRequirePermission.mockReset().mockResolvedValue(session)
  mockRequireAnyPermission.mockReset().mockResolvedValue(session)
  mockRecordAudit.mockClear()
  hoy.resolveHoyScope.mockReset().mockResolvedValue(scopeFixture)
  hoy.hoyFlags.mockReset().mockReturnValue({ canViewOrders: true, canViewInspections: true })
  hoy.loadHoyPanelData.mockReset().mockResolvedValue({ ...hoyFixture(), stats: null, compliance: null })
})

async function readSheets(base64: string): Promise<string[]> {
  const workbook = new ExcelJS.Workbook()
  await workbook.xlsx.load(Buffer.from(base64, "base64") as never)
  return workbook.worksheets.map((sheet) => sheet.name)
}

describe("hoja «Trabajos» del Excel del Panel", () => {
  it("una fila por trabajo; lo que el trabajo no trae queda vacío, nunca en cero", () => {
    expect(workSheetRow(row())).toEqual([new Date(Date.UTC(2026, 9, 5)), "KA-1 · AAAA-01", "Biodiversa", "Correctiva", 6, 4, "No", "Sí", "Historial de formularios", "MT-00001"])
    expect(workSheetRow(row({ laborHours: null, workshopDays: null, external: null, worksiteName: null, reference: "", actionType: "sin_clasificar", source: "ot" })))
      .toEqual([new Date(Date.UTC(2026, 9, 5)), "KA-1 · AAAA-01", "Sin faena", "Sin clasificar", null, null, "No", "No informado", "Orden de trabajo", null])
  })

  it("la fecha es una fecha de Excel, los días y las horas son números, «En taller» tiene su columna y el registro su rótulo", () => {
    expect(WORK_SHEET_HEADERS).toEqual(["Fecha", "Equipo", "Faena", "Tipo", "Horas hombre", "Días en taller", "En taller", "Taller externo", "Fuente", "Referencia"])
    const open = workSheetRow(row({ workshopDays: 9, inWorkshop: true, source: "registro" }))
    expect(open[0]).toBeInstanceOf(Date)
    expect(open[5]).toBe(9)
    expect(open[6]).toBe("Sí")
    expect(open[8]).toBe("Registro de la plataforma")
    expect(WORK_SHEET_COLUMN_FORMATS).toEqual({ 0: "dd-mm-yyyy" })
  })
})

describe("buildHoyBoardTables: las hojas salen de los mismos datos que la pantalla (UI-PAN-43)", () => {
  const labels = { periodo: "01-10-2026 al 31-10-2026", faena: "Biodiversa", equipo: null }

  it("una hoja por tabla «Ver datos», con el título y las columnas de la pantalla, después del Resumen", () => {
    const titles = buildHoyBoardTables(hoyFixture(), labels).map((table) => table.title)
    expect(titles).toEqual([
      "Resumen",
      "OT abiertas hoy, por estado",
      "Órdenes de trabajo: creadas, cerradas y en cola",
      "Reparación y mantención en las OT creadas",
      "Registros firmados: preventivos y correctivos",
      "Estado de las pautas hoy",
      "Preventivas declaradas",
      "Equipos con más OT de reparación",
      "Días detenidos",
      "Trabajos de mantención por tipo",
      "Días en taller por faena",
      "Horas hombre por faena",
      "Equipos con más correctivas",
      "Hallazgos «mal estado» sin trabajo, por equipo",
      "Reportes recibidos por mes",
      "Horas operadas por equipo",
      "Fallas abiertas por antigüedad",
      "Fallas reportadas por sistema",
    ])
  })

  it("los valores son los de la pantalla: estados con su rótulo, «Sin pauta definida», días con un decimal y el código primero", () => {
    const tables = buildHoyBoardTables(hoyFixture(), labels)
    const byTitle = (title: string) => tables.find((table) => table.title === title)!
    expect(byTitle("OT abiertas hoy, por estado").rows).toEqual([["En taller", 2]])
    expect(byTitle("Estado de las pautas hoy").rows).toEqual([
      ["Vencida", 1], ["Próxima", 2], ["Sin información de preventiva", 0], ["Al día", 4], ["Sin lecturas", 0], ["Sin pauta definida", 1],
    ])
    expect(byTitle("Equipos con más OT de reparación").rows).toEqual([["KA-1", "AAAA-01", 3]])
    // Los días y las horas son números (no texto con coma): el Excel los suma y los ordena (UI-PAN-43).
    expect(byTitle("Días detenidos").rows).toEqual([["oct 2026", 2.5]])
    expect(byTitle("Días en taller por faena").rows).toEqual([["Biodiversa", 4, 1]])
    expect(byTitle("Horas hombre por faena").rows).toEqual([["Biodiversa", 6, 1]])
    expect(byTitle("Órdenes de trabajo: creadas, cerradas y en cola").headers).toEqual(["Período", "Creadas", "Cerradas", "En cola al cierre"])
    expect(byTitle("Trabajos de mantención por tipo").headers).toEqual(["Período", "Preventiva", "Correctiva", "Predictiva", "Sin clasificar"])
    expect(byTitle("Hallazgos «mal estado» sin trabajo, por equipo").rows[0]).toEqual(["KA-3 · CCCC-03", "Santa Fe", 2, "10-10-2026", "Motor: fuga"])
  })

  it("el Resumen trae el período, la faena y las cifras de la franja", () => {
    const resumen = buildHoyBoardTables(hoyFixture(), labels)[0]!
    expect(resumen.rows).toContainEqual(["Período", "01-10-2026 al 31-10-2026"])
    expect(resumen.rows).toContainEqual(["Vencen en 7 días", 3])
    expect(resumen.rows).toContainEqual(["Mantenciones del período", 1])
  })

  // SIM-PAN-2: un período entero desde el corte sin hallazgos importados no lleva la cifra de formularios, como la pantalla.
  it("el Resumen omite los hallazgos de formularios si el período es posterior al corte y no hay ninguno", () => {
    const none = { days: 7, total: 0, withWork: 0, withoutWork: 0, inWindow: 0, unlinked: 0, byEquipment: [] } as unknown as HoyPanelData["findings"]
    const rowsOf = (over: Partial<HoyPanelData>) => buildHoyBoardTables(hoyFixture(over), labels)[0]!.rows.map((row) => row[0])
    expect(rowsOf({ formsInPeriod: false, findings: none })).not.toContain("Hallazgos «mal estado» sin trabajo")
    expect(rowsOf({ formsInPeriod: true, findings: none })).toContain("Hallazgos «mal estado» sin trabajo")
    expect(rowsOf({ formsInPeriod: false })).toContain("Hallazgos «mal estado» sin trabajo")
  })

  it("con un equipo elegido (sin flota) no sale ninguna hoja de flota ni de reportes, aunque los datos vengan", () => {
    const titles = buildHoyBoardTables(hoyFixture({ byFleet: false }), labels).map((table) => table.title)
    expect(titles).not.toContain("Estado de las pautas hoy")
    expect(titles).not.toContain("Registros firmados: preventivos y correctivos")
    expect(titles).not.toContain("Días en taller por faena")
    expect(titles).not.toContain("Reportes recibidos por mes")
    expect(titles).not.toContain("Equipos con más OT de reparación")
    expect(titles).toContain("Trabajos de mantención por tipo")
  })

  it("sin permiso de órdenes no sale ninguna hoja de órdenes, aunque el dato llegue", () => {
    const titles = buildHoyBoardTables(hoyFixture({ canViewOrders: false }), labels).map((table) => table.title)
    expect(titles).not.toContain("OT abiertas hoy, por estado")
    expect(titles).not.toContain("Equipos con más OT de reparación")
  })

  it("un gráfico sin datos no deja hoja vacía", () => {
    const empty = hoyFixture({
      series: [{ key: "2026-10", partial: false, created: 0, closed: 0, backlog: 0, repairOnly: 0, maintenanceOnly: 0, both: 0 }],
      byStatus: [],
      outOfService: { points: [{ key: "2026-10", days: 0, partial: false }], total: 0, totalPrevious: 0 },
      reporte: { ...hoyFixture().reporte!, hasRuns: false },
    })
    const titles = buildHoyBoardTables(empty, labels).map((table) => table.title)
    expect(titles).not.toContain("Órdenes de trabajo: creadas, cerradas y en cola")
    expect(titles).not.toContain("OT abiertas hoy, por estado")
    expect(titles).not.toContain("Días detenidos")
    expect(titles.some((title) => title.startsWith("Reportes") || title.startsWith("Fallas"))).toBe(false)
  })
})

describe("exportPanelBoardAction", () => {
  it("exige leer el Panel y `mant:export`: sin ellos no consulta nada ni audita", async () => {
    mockRequirePermission.mockRejectedValueOnce(new Error("Forbidden"))
    const result = await exportPanelBoardAction({ from: "2026-10-01", to: "2026-10-31" })
    expect(result).toEqual({ ok: false, message: "Sin permisos" })
    expect(hoy.loadHoyPanelData).not.toHaveBeenCalled()
    expect(mockRecordAudit).not.toHaveBeenCalled()
  })

  it("sin permiso para leer el Panel tampoco exporta", async () => {
    mockRequireAnyPermission.mockRejectedValueOnce(new Error("Forbidden"))
    expect(await exportPanelBoardAction({ from: "2026-10-01", to: "2026-10-31" })).toEqual({ ok: false, message: "Sin permisos" })
    expect(hoy.loadHoyPanelData).not.toHaveBeenCalled()
  })

  it("rechaza fechas inválidas antes de consultar la sesión", async () => {
    const result = await exportPanelBoardAction({ from: "01/10/2026", to: "2026-10-31" })
    expect(result.ok).toBe(false)
    expect(mockRequireAnyPermission).not.toHaveBeenCalled()
  })

  it("un rango al revés, futuro o de más de cinco años no se exporta (UI-PAN-38)", async () => {
    for (const [from, to] of [["2026-10-31", "2026-10-01"], ["2099-01-01", "2099-01-31"], ["2015-01-01", "2026-10-31"]] as const) {
      const result = await exportPanelBoardAction({ from, to })
      expect(result.ok, `${from}→${to}`).toBe(false)
    }
    expect(hoy.loadHoyPanelData).not.toHaveBeenCalled()
  })

  it("si una consulta falla, no sale un libro a medias: avisa y no audita", async () => {
    hoy.loadHoyPanelData.mockImplementationOnce(async (_viewer: unknown, _scope: unknown, _flags: unknown, tracker: { degraded: string[] }) => {
      tracker.degraded.push("trabajos de mantención")
      return { ...hoyFixture(), work: null, stats: null, compliance: null }
    })
    const result = await exportPanelBoardAction({ from: "2026-10-01", to: "2026-10-31" })
    expect(result).toMatchObject({ ok: false })
    expect(result.ok ? "" : result.message).toMatch(/no se pudieron leer/)
    expect(mockRecordAudit).not.toHaveBeenCalled()
  })

  it("arma el libro en el servidor: Resumen primero, las hojas del Panel y «Trabajos» al final, y deja auditoría", async () => {
    const result = await exportPanelBoardAction({ from: "2026-10-01", to: "2026-10-31", faena: "ws-1" })
    expect(result.ok).toBe(true)
    expect(hoy.resolveHoyScope).toHaveBeenCalledWith(expect.anything(), { desde: "2026-10-01", hasta: "2026-10-31", faena: "ws-1" }, expect.any(String))
    if (!result.ok || !result.data) return
    const sheets = await readSheets(result.data.base64)
    expect(sheets[0]).toBe("Resumen")
    // «Trabajos» va después de las hojas del Panel; «Metadatos» lo agrega el generador del libro al final.
    expect(sheets.at(-2)).toBe("Trabajos")
    expect(sheets.at(-1)).toBe("Metadatos")
    expect(sheets).toContain("Estado de las pautas hoy")
    expect(sheets).toContain("Reportes recibidos por mes")
    expect(result.data.filename).toMatch(/\.xlsx$/)
    expect(mockRecordAudit).toHaveBeenCalledWith(expect.objectContaining({
      entityType: "board_data_export",
      newState: expect.objectContaining({ from: "2026-10-01", to: "2026-10-31", faena: "ws-1", permissions: ["mant:export", "prevention:inspections:view"] }),
    }))
  })

  it("los días salen como número en la celda, y un equipo elegido que se descartó queda dicho en Metadatos", async () => {
    hoy.resolveHoyScope.mockResolvedValueOnce({ ...scopeFixture, equipmentElsewhereNotice: "KA-1 · AAAA-01 ya no está en Biodiversa: ahora trabaja en Cholguán." })
    const result = await exportPanelBoardAction({ from: "2026-10-01", to: "2026-10-31", equipo: "v-1" })
    expect(result.ok).toBe(true)
    if (!result.ok || !result.data) return
    const workbook = new ExcelJS.Workbook()
    await workbook.xlsx.load(Buffer.from(result.data.base64, "base64") as never)
    expect(workbook.getWorksheet("Días detenidos")!.getRow(2).getCell(2).value).toBe(2.5)
    expect(JSON.stringify(workbook.getWorksheet("Metadatos")!.getSheetValues())).toContain("ya no está en Biodiversa")
  })

  it("sin permiso de Inspecciones el libro no trae los reportes de turno, aunque la consulta trajera datos", async () => {
    hoy.hoyFlags.mockReturnValue({ canViewOrders: true, canViewInspections: false })
    hoy.loadHoyPanelData.mockResolvedValueOnce({ ...hoyFixture({ reporte: null }), stats: null, compliance: null })
    const result = await exportPanelBoardAction({ from: "2026-10-01", to: "2026-10-31" })
    expect(result.ok).toBe(true)
    if (!result.ok || !result.data) return
    const sheets = await readSheets(result.data.base64)
    expect(sheets).not.toContain("Fallas reportadas por sistema")
    expect(sheets).not.toContain("Horas operadas por equipo")
    expect(mockRecordAudit).toHaveBeenCalledWith(expect.objectContaining({
      newState: expect.objectContaining({ permissions: ["mant:export"] }),
    }))
  })

  it("«Trabajos» sólo lleva los trabajos del período, aunque la consulta traiga la unión con la ventana del gráfico", async () => {
    hoy.loadHoyPanelData.mockResolvedValueOnce({
      ...hoyFixture({ work: { summary: hoyFixture().work!.summary, includesOrders: true, rows: [row({ date: "2026-10-05" }), row({ id: "h:2", date: "2026-05-02" })] } }),
      stats: null, compliance: null,
    })
    const result = await exportPanelBoardAction({ from: "2026-10-01", to: "2026-10-31" })
    expect(result.ok).toBe(true)
    if (!result.ok || !result.data) return
    const workbook = new ExcelJS.Workbook()
    await workbook.xlsx.load(Buffer.from(result.data.base64, "base64") as never)
    const trabajos = workbook.getWorksheet("Trabajos")!
    // Encabezado + una fila del período.
    expect(trabajos.rowCount).toBe(2)
  })
})
