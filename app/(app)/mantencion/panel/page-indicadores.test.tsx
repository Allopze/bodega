/**
 * Indicadores del Panel de mantención: la ventana de los gráficos de evolución, los reportes de equipos, las secciones
 * de trabajos y de pautas, y el estado vacío sin equipos. Mocks idénticos a `page.test.tsx`.
 */
import type { ReactNode } from "react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { PageHeader } from "@/components/ui/page-header"
import { PanelEmptyState } from "@/components/mantencion/jefatura/panel/panel-empty"
import { PanelExcelButton, PanelPdfLink } from "@/components/mantencion/jefatura/panel/panel-export"
import { PanelToday } from "@/components/mantencion/jefatura/panel/panel-today"
import { PautasSection, WorkOrdersSection } from "./indicators-sections"
import { FormsIndicatorsSection, MaintenanceWorkSection } from "./trinorma-sections"
import { ReporteEquiposSection } from "./reporte-equipos-section"
import { findElement, page } from "./panel-test-support"

const session = vi.hoisted(() => ({ permissions: ["mant:records:view_all"] as string[] }))
const scope = vi.hoisted(() => ({ equipment: 3, records: 5, inWorkshop: 1 }))
const unassigned = vi.hoisted(() => vi.fn(async () => 2))
const partsNotes = vi.hoisted(() => vi.fn(async (..._args: unknown[]) => ({ rows: [], total: 0, counts: { por_aprobar: 0, por_revisar: 5, en_compra: 1, en_recepcion: 2, cerradas: 9 } })))
// Los cargadores de series quedan como espías: la página debe pasarles la ventana de los gráficos (`chart`).
// El equipo que `resolvePanelEquipment` reconoce dentro del alcance (como el servicio real: uno ajeno devuelve null).
const equipmentInScope = vi.hoisted(() => ({ id: "v-1", code: "KA-1", plate: "AAAA-01", worksiteId: "ws-1", label: "KA-1 · AAAA-01" }))
const work = vi.hoisted(() => ({
  load: vi.fn(async (..._args: unknown[]) => ({ rows: [], includesOrders: true })),
  compliance: vi.fn(async (..._args: unknown[]) => ({ checks: 0, withCompliance: 0, averagePercent: null })),
  findings: vi.fn(async (..._args: unknown[]) => ({ days: 7, total: 0, withWork: 0, withoutWork: 0, inWindow: 0, unlinked: 0, byEquipment: [] })),
}))
const reporteEquipos = vi.hoisted(() => vi.fn(async (..._args: unknown[]) => ({ hasRuns: true })))
const loaders = vi.hoisted(() => ({
  series: vi.fn(async (..._args: unknown[]) => [{ key: "2026-10", created: 1, closed: 0, backlog: 1 }]),
  records: vi.fn(async (..._args: unknown[]) => ({ points: [{ key: "2026-10", preventive: scope.records, corrective: 0, partial: false }], preventive: scope.records, preventivePrevious: 0 })),
  outOfService: vi.fn(async (..._args: unknown[]) => ({ points: [], total: 0, totalPrevious: 0 })),
}))

const remembered = vi.hoisted(() => ({ faena: undefined as string | undefined }))
vi.mock("next/navigation", () => ({ redirect: (href: string) => { throw new Error(`redirect:${href}`) } }))
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (name: string) => (name === "chome_mant_panel_faena" && remembered.faena ? { name, value: remembered.faena } : undefined) }),
}))
vi.mock("@/lib/auth/can", () => ({
  requireAnyPermission: async () => ({ user: { id: "u-1", permissions: session.permissions } }),
  can: (current: { user?: { permissions?: string[] } } | null, permission: string) => Boolean(current?.user?.permissions?.includes(permission)),
}))
// El alcance de equipos sale de los permisos, como en el servicio real: `view_all` abre todas las faenas.
vi.mock("@/lib/services/mantencion/access", () => ({
  viewerFromSession: () => ({ userId: "u-1" }),
  equipmentScope: () => (session.permissions.includes("mant:records:view_all") ? "all" : ["ws-1"]),
}))
vi.mock("@/lib/services/mantencion/panel", () => ({
  // Por visor: `u-ws1` sólo ve ws-1 (como un alcance limitado); el resto ve las dos faenas.
  loadPanelWorksites: async (viewer: { userId: string }) => (viewer.userId === "u-ws1"
    ? [{ id: "ws-1", name: "Biodiversa", isActive: true }]
    : [{ id: "ws-1", name: "Biodiversa", isActive: true }, { id: "ws-2", name: "Cholguán", isActive: true }]),
  countPendingReview: async () => 4,
  // Lo que le toca a quien mira según la cola (la definición del menú): 3 de los 4 pendientes, 1 propio.
  loadPanelQueueCounts: async () => ({ reviewable: 3, ownPending: 1, orders: { assign: 2, receive: 1, conform: 0, start: 0, work: 0 } }),
}))
vi.mock("@/lib/services/mantencion/work-orders/query", () => ({ countUnassignedWorkOrders: unassigned }))
// La franja «Hoy» lee los equipos Cat (VisionLink) de la base: aquí no hay base ni nada que avisar.
vi.mock("@/lib/services/mantencion/equipment-telematics", () => ({ countTelematicsAlerts: async () => ({ notReporting: 0, withAlerts: 0 }) }))
vi.mock("@/lib/services/mantencion/parts-notes/query", () => ({ listPartsNotes: partsNotes }))
vi.mock("@/lib/services/mantencion/indicators", () => ({
  loadWorkOrderSeries: loaders.series,
  loadWorkOrderPeriodStats: async () => ({}),
  loadOpenWorkOrdersByStatus: async () => [],
  loadTopRepairEquipment: async () => [],
  loadPautaState: async () => ({ counts: {}, total: scope.equipment, inWorkshop: scope.inWorkshop, inWorkshopByOrder: scope.inWorkshop, dueIn7Days: 2 }),
  loadRecordIndicators: loaders.records,
  loadOutOfService: loaders.outOfService,
}))
vi.mock("@/lib/services/mantencion/maintenance-work", () => ({
  loadMaintenanceWork: work.load,
  loadScheduleCompliance: work.compliance,
  loadFindingsWithoutWork: work.findings,
  loadPanelEquipment: async () => [{ id: "v-1", label: "KA-1 · AAAA-01" }],
  resolvePanelEquipment: async (_viewer: unknown, _worksite: unknown, id: string | undefined) => (id === equipmentInScope.id ? equipmentInScope : null),
  // Como el servicio real: el equipo del alcance del visor, con la faena donde trabaja hoy.
  resolvePanelEquipmentInScope: async (viewer: { userId: string }, id: string | undefined) => (viewer.userId !== "u-ws1" && id === equipmentInScope.id ? { ...equipmentInScope, currentWorksiteId: equipmentInScope.worksiteId } : null),
  summarizeMaintenanceWork: (rows: unknown[]) => ({ total: rows.length, series: [] as Array<Record<string, number>> }),
}))
vi.mock("@/lib/services/mantencion/reporte-equipos", () => ({ loadReporteEquipos: reporteEquipos }))
vi.mock("@/components/ui/page-header", () => ({ PageHeader: () => null, Breadcrumbs: () => null }))
vi.mock("./indicators-sections", () => ({ WorkOrdersSection: () => null, PautasSection: () => null }))
vi.mock("./reporte-equipos-section", () => ({ ReporteEquiposSection: () => null }))
vi.mock("./trinorma-sections", () => ({ MaintenanceWorkSection: () => null, FormsIndicatorsSection: () => null }))
vi.mock("@/components/mantencion/jefatura/panel/panel-export", () => ({ PanelExcelButton: () => null, PanelPdfLink: () => null, PanelExportRowPhone: ({ children }: { children: unknown }) => children }))
// Las tres pestañas nuevas leen su contexto (filtros, opciones y filtros cruzados) con `loadLookerContext`.
vi.mock("@/lib/services/mantencion/looker/resolve", () => ({
  // «Hoy» monta la misma barra que las otras pestañas: sus opciones salen de aquí (UI-PAN-12).
  loadLookerOptions: async () => ({
    worksites: [{ id: "ws-1", name: "Biodiversa" }, { id: "ws-2", name: "Cholguán" }],
    equipment: [{ id: "v-1", code: "KA-1", plate: "AAAA-01", label: "KA-1 · AAAA-01", worksiteId: "ws-1", worksiteName: "Biodiversa" }],
    frequencies: [],
  }),
  loadLookerContext: async (_viewer: unknown, raw: Record<string, string>) => ({
    filters: {
      tab: raw.pestana, unit: raw.unidad === "h" ? "h" : "km", from: "2026-11-01", to: "2026-11-10", requestedFrom: "2026-11-01", requestedTo: "2026-11-10", invalidPeriod: false,
      worksiteIds: [], equipmentIds: [], frequencies: [], page: 1, cross: {},
      planningState: null, dateField: "proxima", dateFrom: null, dateTo: null, invalidDateRange: raw.fecha_hasta === "malo",
      sheetVehicleId: null, sheetCheckId: null,
    },
    options: { worksites: [], equipment: [], frequencies: [] },
    cross: {},
  }),
}))
vi.mock("@/components/mantencion/panel/looker/looker-export-button", () => ({ LookerExcelButton: () => null }))
// Las pestañas consultan la base al renderizarse; aquí se prueba sólo el despacho.
vi.mock("./planificacion-tab", () => ({ PlanificacionTab: () => null }))
vi.mock("./correctivo-tab", () => ({ CorrectivoTab: () => null }))
vi.mock("./preventivo-tab", () => ({ PreventivoTab: () => null }))
vi.mock("@/components/mantencion/panel/looker/planning-date-filter", () => ({ PlanningDateFilter: () => null }))
vi.mock("@/components/mantencion/jefatura/panel/panel-equipment-filter", () => ({ PanelEquipmentFilter: () => null }))

afterEach(() => {
  vi.useRealTimers()
  session.permissions = ["mant:records:view_all"]
  Object.assign(scope, { equipment: 3, records: 5, inWorkshop: 1 })
  unassigned.mockClear()
  partsNotes.mockClear()
  // Un «una vez» que una prueba no consume (p. ej. sin permiso no se llama al cargador) no puede colarse en la siguiente.
  reporteEquipos.mockReset().mockResolvedValue({ hasRuns: true })
  work.load.mockReset().mockResolvedValue({ rows: [], includesOrders: true })
  work.findings.mockReset().mockResolvedValue({ days: 7, total: 0, withWork: 0, withoutWork: 0, inWindow: 0, unlinked: 0, byEquipment: [] })
})

describe("/mantencion/panel · ventana de los gráficos", () => {
  it("el mes en curso pide las series sobre los seis meses que terminan en él y las secciones reciben el pie de la ventana", async () => {
    session.permissions = ["mant:records:view_all", "mant:ot:view_all"]
    // Fecha fija: el mes «en curso» se corta en hoy y la ventana se cuenta hacia atrás desde ahí.
    vi.useFakeTimers({ toFake: ["Date"] })
    vi.setSystemTime(new Date("2026-11-15T15:00:00Z"))
    const tree = await page({ desde: "2026-11-01", hasta: "2026-11-30" })
    const query = loaders.series.mock.calls.at(-1)![1] as { from: string; to: string; chart: { from: string; to: string; granularity: string; isHistory: boolean } }
    // El período sigue siendo el mes (cortado en hoy); la serie mira seis meses, por mes.
    expect(query.from).toBe("2026-11-01")
    expect(query.to).toBe("2026-11-15")
    expect(query.chart).toMatchObject({ granularity: "month", isHistory: true })
    expect(query.chart.from).toBe("2026-06-01")
    expect(query.chart.to).toBe(query.to)
    expect(loaders.records.mock.calls.at(-1)![1]).toMatchObject({ chart: query.chart })
    expect(loaders.outOfService.mock.calls.at(-1)![1]).toMatchObject({ chart: query.chart })
    const props = findElement(tree, WorkOrdersSection)!.props
    expect(props.chart).toMatchObject({ isHistory: true })
    expect(props.chartNote).toMatch(/^Últimos 6 meses, hasta noviembre de 2026 · /)
    expect(String(props.scopeNote)).not.toMatch(/Últimos/)
  })
})

describe("/mantencion/panel · reportes de equipos", () => {
  // UI-PAN-39: los reportes de turno son de Inspecciones de Prevención; sin ese permiso ni se leen ni se pintan.
  it("sin `prevention:inspections:view` los reportes de equipos no se consultan ni se pintan", async () => {
    reporteEquipos.mockClear()
    const tree = await page({ desde: "2026-11-01", hasta: "2026-11-10", faena: "ws-2" })
    expect(reporteEquipos).not.toHaveBeenCalled()
    expect(findElement(tree, ReporteEquiposSection)).toBeNull()
  })

  it("con `prevention:inspections:view` se consulta con el período y la faena de la pantalla y la sección recibe los datos", async () => {
    session.permissions = ["mant:records:view_all", "prevention:inspections:view"]
    const tree = await page({ desde: "2026-11-01", hasta: "2026-11-10", faena: "ws-2" })
    expect(reporteEquipos).toHaveBeenLastCalledWith(expect.anything(), expect.objectContaining({ from: "2026-11-01", to: "2026-11-10", worksiteId: "ws-2" }))
    const section = findElement(tree, ReporteEquiposSection)!
    expect(section.props).toMatchObject({ data: { hasRuns: true }, worksiteId: "ws-2", canViewInspections: true })
  })

  it("si la consulta falla, la sección recibe null (la página avisa por el banner) y el resto del Panel sigue", async () => {
    session.permissions = ["mant:records:view_all", "prevention:inspections:view"]
    reporteEquipos.mockRejectedValueOnce(new Error("sin base"))
    const tree = await page()
    expect(findElement(tree, ReporteEquiposSection)!.props.data).toBeNull()
    expect(findElement(tree, PanelToday)).not.toBeNull()
  })
})

describe("/mantencion/panel · sin equipos en el alcance", () => {
  it("sin equipos ni registros muestra un solo estado vacío y no la franja ni los gráficos", async () => {
    Object.assign(scope, { equipment: 0, records: 0, inWorkshop: 0 })
    reporteEquipos.mockResolvedValueOnce({ hasRuns: false })
    const tree = await page()
    expect(findElement(tree, PanelEmptyState)).not.toBeNull()
    expect(findElement(tree, PanelToday)).toBeNull()
  })

  it("PANN-1: sin equipos pero con trabajos del historial, hallazgos o reportes de turno el Panel se dibuja", async () => {
    Object.assign(scope, { equipment: 0, records: 0, inWorkshop: 0 })
    // Trabajos del historial / OT.
    work.load.mockResolvedValueOnce({ rows: [{}] as never[], includesOrders: true })
    expect(findElement(await page(), PanelEmptyState)).toBeNull()
    // Hallazgos de inspecciones (aunque su equipo no esté vinculado).
    work.findings.mockResolvedValueOnce({ days: 7, total: 0, withWork: 0, withoutWork: 0, inWindow: 0, unlinked: 2, byEquipment: [] })
    expect(findElement(await page(), PanelEmptyState)).toBeNull()
    // Reportes de turno de equipos: sólo con `prevention:inspections:view` se leen (UI-PAN-39).
    session.permissions = ["mant:records:view_all", "prevention:inspections:view"]
    reporteEquipos.mockResolvedValueOnce({ hasRuns: true })
    expect(findElement(await page(), PanelEmptyState)).toBeNull()
  })

  it("con registros el panel se dibuja aunque la flota activa sea cero", async () => {
    Object.assign(scope, { equipment: 0, records: 2, inWorkshop: 0 })
    expect(findElement(await page(), PanelEmptyState)).toBeNull()
  })
})

describe("/mantencion/panel · trabajos de mantención y equipo elegido", () => {
  it("la sección de trabajos y la de pautas de formularios se pintan con el período y la faena de la pantalla", async () => {
    const tree = await page({ desde: "2026-11-01", hasta: "2026-11-10", faena: "ws-2" })
    expect(work.load).toHaveBeenLastCalledWith(expect.anything(), expect.objectContaining({ worksiteId: "ws-2", to: "2026-11-10" }))
    expect(findElement(tree, MaintenanceWorkSection)!.props).toMatchObject({ includesOrders: true, summary: { total: 0 } })
    expect(findElement(tree, FormsIndicatorsSection)).not.toBeNull()
    expect(findElement(tree, PautasSection)).not.toBeNull()
  })

  it("un equipo del alcance acota las consultas por equipo y deja fuera lo que se mide por faena", async () => {
    session.permissions = ["mant:records:view_all", "mant:ot:view_all"]
    const tree = await page({ equipo: "v-1" })
    expect(work.load).toHaveBeenLastCalledWith(expect.anything(), expect.objectContaining({ vehicleId: "v-1" }))
    expect(work.findings).toHaveBeenLastCalledWith(expect.anything(), expect.objectContaining({ vehicleId: "v-1" }))
    expect(loaders.series.mock.calls.at(-1)![1]).toMatchObject({ vehicleId: "v-1" })
    expect(findElement(tree, MaintenanceWorkSection)!.props).toMatchObject({ equipment: { id: "v-1" } })
    expect(findElement(tree, PanelToday)).toBeNull()
    expect(findElement(tree, PautasSection)).toBeNull()
    expect(findElement(tree, ReporteEquiposSection)).toBeNull()
    expect(findElement(tree, WorkOrdersSection)).not.toBeNull()
  })

  it("PANN-5: las secciones reciben el equipo elegido para llevarlo a sus enlaces; sin equipo, null", async () => {
    session.permissions = ["mant:records:view_all", "mant:ot:view_all"]
    expect(findElement(await page({ equipo: "v-1" }), WorkOrdersSection)!.props).toMatchObject({ equipmentId: "v-1" })
    expect(findElement(await page(), WorkOrdersSection)!.props).toMatchObject({ equipmentId: null })
    expect(findElement(await page({ equipo: "otro-equipo" }), WorkOrdersSection)!.props).toMatchObject({ equipmentId: null })
  })

  it("un equipo fuera del alcance o inventado se ignora, como una faena ajena", async () => {
    const tree = await page({ equipo: "otro-equipo" })
    expect(findElement(tree, MaintenanceWorkSection)!.props.equipment).toBeNull()
    expect(findElement(tree, PanelToday)).not.toBeNull()
    expect(work.load.mock.calls.at(-1)![1]).not.toHaveProperty("vehicleId")
  })

  it("el Excel y el PDF llevan el equipo elegido", async () => {
    session.permissions = ["mant:records:view_all", "mant:export"]
    const actions = findElement(await page({ equipo: "v-1" }), PageHeader)!.props.actions as ReactNode
    expect(findElement(actions, PanelExcelButton)!.props).toMatchObject({ equipo: "v-1" })
    expect(findElement(actions, PanelPdfLink)!.props).toMatchObject({ equipo: "v-1" })
  })

  it("si una consulta de trabajos falla, su sección recibe null y el resto del Panel sigue", async () => {
    work.findings.mockRejectedValueOnce(new Error("sin base"))
    const tree = await page()
    expect(findElement(tree, FormsIndicatorsSection)!.props.findings).toBeNull()
    expect(findElement(tree, MaintenanceWorkSection)).not.toBeNull()
  })
})
