/**
 * Cabecera del Panel de mantención: el Excel (sólo con `mant:export`) y el rótulo de «todas las faenas». Mocks
 * idénticos a `page.test.tsx`.
 */
import type { ReactNode } from "react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { PageHeader } from "@/components/ui/page-header"
import { LookerFilterBar } from "@/components/mantencion/panel/looker/filter-bar"
import { PanelExcelButton, PanelPdfLink } from "@/components/mantencion/jefatura/panel/panel-export"
import { PanelToday } from "@/components/mantencion/jefatura/panel/panel-today"
import { Callout } from "@/components/ui/callout"
import { MaintenanceWorkSection } from "./trinorma-sections"
import { collectElements, findElement, page } from "./panel-test-support"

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

describe("/mantencion/panel · Excel", () => {
  // UI-PAN-12: la faena y el período de «Hoy» van en la barra de filtros (la misma de las otras pestañas); la cabecera
  // sólo lleva las exportaciones.
  it("la cabecera sólo lleva las exportaciones, con `mant:export`; la faena y el período van en la barra", async () => {
    const without = findElement(await page(), PageHeader)!.props.actions as ReactNode
    expect(findElement(without, PanelExcelButton)).toBeNull()
    expect(findElement(without, PanelPdfLink)).toBeNull()
    session.permissions = ["mant:records:view_all", "mant:export"]
    const tree = await page({ faena: "ws-1", desde: "2026-11-01", hasta: "2026-11-10" })
    const actions = findElement(tree, PageHeader)!.props.actions as ReactNode
    // Excel (con la hoja «Trabajos») y PDF reciben la misma faena y el mismo período que la pantalla.
    // El libro lo arma el servidor con estos tres filtros: el navegador no manda filas (UI-PAN-43).
    expect(findElement(actions, PanelExcelButton)!.props).toMatchObject({ from: "2026-11-01", to: "2026-11-10", faena: "ws-1", equipo: null })
    expect(findElement(actions, PanelPdfLink)!.props).toMatchObject({ from: "2026-11-01", to: "2026-11-10", faena: "ws-1", equipo: null })
    expect(findElement(tree, LookerFilterBar)!.props).toMatchObject({ filters: { tab: "hoy", worksiteIds: ["ws-1"], requestedFrom: "2026-11-01", requestedTo: "2026-11-10" } })
  })

  // Hoy lee una sola faena y un solo equipo (SIM-PAN-5): su barra los ofrece en selección única, y una URL con varios
  // se lee por el primero, sin aviso.
  it("con varias faenas en la URL, «Hoy» mira la primera que se ve, la barra la muestra sola y no hay aviso", async () => {
    const tree = await page({ faena: "ws-2,ws-1" })
    expect(findElement(tree, PanelToday)!.props.worksiteId).toBe("ws-2")
    expect(findElement(tree, LookerFilterBar)!.props.filters).toMatchObject({ worksiteIds: ["ws-2"] })
    const notices = collectElements(tree, Callout).map((item) => item.props.children)
    expect(notices.flat().join(" ")).not.toMatch(/una sola faena/)
  })

  it("con varios equipos en la URL, «Hoy» mira el primero que se ve, la barra lo muestra solo y no hay aviso", async () => {
    // Con un equipo elegido la franja no se pinta (sólo se mide por equipo), así que se mira la sección de trabajos.
    const tree = await page({ equipo: "v-1,otro" })
    expect(findElement(tree, MaintenanceWorkSection)!.props).toMatchObject({ equipment: { id: "v-1" } })
    expect(findElement(tree, LookerFilterBar)!.props.filters).toMatchObject({ equipmentIds: ["v-1"] })
    const notices = collectElements(tree, Callout).map((item) => item.props.children)
    expect(notices.flat().join(" ")).not.toMatch(/un solo equipo/)
  })

  it("«Hoy» no lleva frecuencia: la barra la descarta, así que tampoco aparece en los chips", async () => {
    const tree = await page({ frecuencia: "40000" })
    expect(findElement(tree, LookerFilterBar)!.props.filters).toMatchObject({ tab: "hoy", frequencies: [] })
  })
})

describe("/mantencion/panel · rótulo de «todas las faenas»", () => {
  it("quien ve todas las faenas lee «Todas las faenas»; con alcance limitado, «Todas tus faenas»", async () => {
    session.permissions = ["mant:records:view_all", "mant:export"]
    // El rótulo viaja a la barra de «Hoy» (UI-PAN-12): la faena sin elegir dice el alcance de quien mira.
    const global = findElement(await page(), LookerFilterBar)!
    expect(global.props.worksiteAllLabel).toBe("Todas las faenas")
    session.permissions = ["mant:records:view_worksite", "mant:export"]
    const limited = findElement(await page(), LookerFilterBar)!
    expect(limited.props.worksiteAllLabel).toBe("Todas tus faenas")
  })
})
