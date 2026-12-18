/**
 * Pestaña «Hoy» del Panel de mantención: la franja con las órdenes por asignar, la faena y el equipo que la acotan,
 * y el alcance que resuelve `resolveHoyScope` (el mismo que usa el libro). Mocks idénticos a `page.test.tsx`.
 */
import { afterEach, describe, expect, it, vi } from "vitest"
import { PanelToday } from "@/components/mantencion/jefatura/panel/panel-today"
import { WorkOrdersSection } from "./indicators-sections"
import { Callout } from "@/components/ui/callout"
import { DegradedDataBanner } from "@/components/ui/degraded-data-banner"
import { FormsIndicatorsSection, MaintenanceWorkSection } from "./trinorma-sections"
import { resolveHoyScope } from "./hoy-tab"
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
// Equipos Cat con una falla grave o repetida y equipos que dejaron de reportar (VisionLink): lo que lee la franja «Hoy».
const catAlerts = vi.hoisted(() => vi.fn(async (..._args: unknown[]) => ({ notReporting: 1, withAlerts: 1 })))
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
vi.mock("@/lib/services/mantencion/equipment-telematics", () => ({ countTelematicsAlerts: catAlerts }))
vi.mock("@/lib/services/mantencion/parts-notes/query", () => ({ listPartsNotes: partsNotes }))
vi.mock("@/lib/services/mantencion/indicators", () => ({
  loadWorkOrderSeries: loaders.series,
  loadWorkOrderPeriodStats: async () => ({}),
  loadOpenWorkOrdersByStatus: async () => [],
  loadTopRepairEquipment: async () => [],
  // 1 vencida y 2 vencidas o por vencer en 7 días: una más vence esta semana.
  loadPautaState: async () => ({ counts: { vencida: 1 }, total: scope.equipment, inWorkshop: scope.inWorkshop, inWorkshopByOrder: scope.inWorkshop, dueIn7Days: 2 }),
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
  catAlerts.mockReset().mockResolvedValue({ notReporting: 1, withAlerts: 1 })
  work.load.mockReset().mockResolvedValue({ rows: [], includesOrders: true })
  work.findings.mockReset().mockResolvedValue({ days: 7, total: 0, withWork: 0, withoutWork: 0, inWindow: 0, unlinked: 0, byEquipment: [] })
})

describe("/mantencion/panel · franja «Hoy» y gráficos", () => {
  it("con permiso de órdenes la franja trae las órdenes por asignar y se pintan los gráficos de OT", async () => {
    session.permissions = ["mant:records:view_all", "mant:ot:view_all"]
    const tree = await page()
    expect(findElement(tree, PanelToday)!.props).toMatchObject({ unassignedOrders: 2, inWorkshop: 1, pendingReview: 4, worksiteId: null })
    expect(findElement(tree, WorkOrdersSection)).not.toBeNull()
  })

  it("sin permiso de órdenes no se consultan ni se ofrecen", async () => {
    const tree = await page()
    expect(unassigned).not.toHaveBeenCalled()
    expect(findElement(tree, PanelToday)!.props.unassignedOrders).toBeNull()
    expect(findElement(tree, WorkOrdersSection)).toBeNull()
  })

  // UI-PAN-5 (2): la franja trae las mantenciones vencidas y las por vencer en lugar de las notas; el número de notas ya está en el menú (UI-NP-8).
  // P1 (crítica 2026-12-01): Planificación abre una unidad a la vez y la cifra mezcla km y horas; Equipos lista los mismos.
  // R2 (tercera tanda): «vencen en 7 días» incluía a las vencidas; la franja recibe las dos cuentas por separado.
  it("la franja recibe las vencidas y las vencidas o por vencer en 7 días, y sin notas de pedido", async () => {
    session.permissions = ["mant:records:view_all", "mant:np:view_worksite"]
    const today = findElement(await page({ faena: "ws-2" }), PanelToday)!.props
    expect(today).toMatchObject({ overdue: 1, dueIn7Days: 2, worksiteId: "ws-2" })
    expect(today).not.toHaveProperty("dueHref")
    expect(today).not.toHaveProperty("pendingPartsNotes")
    expect(partsNotes).not.toHaveBeenCalled()
  })

  it("la franja recibe a quien mira, para abrir sus OT con su mecánico", async () => {
    expect(findElement(await page(), PanelToday)!.props).toMatchObject({ userId: "u-1" })
  })

  // R3 (tercera tanda): «Por asignar» no se dice dos veces. Si la franja la trae como primera cifra, el gráfico de OT la omite.
  it("el gráfico de OT sabe cuántas por asignar dice la franja; si la franja no las trae, no hay nada que omitir", async () => {
    session.permissions = ["mant:records:view_all", "mant:ot:view_all", "mant:ot:manage"]
    expect(findElement(await page(), WorkOrdersSection)!.props).toMatchObject({ unassignedInStrip: 2 })
    // Quien no asigna y tiene OT que esperan su acción (la cola mockeada trae 1 por recibir) ve «OT que te esperan»: la barra se queda.
    session.permissions = ["mant:records:view_all", "mant:ot:view_all"]
    expect(findElement(await page(), WorkOrdersSection)!.props).toMatchObject({ unassignedInStrip: null })
    // Con un equipo elegido no hay franja.
    session.permissions = ["mant:records:view_all", "mant:ot:view_all", "mant:ot:manage"]
    expect(findElement(await page({ equipo: "v-1" }), WorkOrdersSection)!.props).toMatchObject({ unassignedInStrip: null })
  })

  it("«Registros por revisar» sólo lleva tono y enlace a quien tiene `mant:records:review` (UI-PAN-37)", async () => {
    expect(findElement(await page(), PanelToday)!.props).toMatchObject({ pendingReview: 4, canReview: false })
    session.permissions = ["mant:records:view_all", "mant:records:review"]
    expect(findElement(await page(), PanelToday)!.props).toMatchObject({ canReview: true })
  })

  // P1 (crítica 2026-12-01): la franja usa la definición del menú (la cola) para «por revisar» y aclara las OT.
  it("pasa a la franja lo que le toca a quien mira según la cola y si asigna OT", async () => {
    session.permissions = ["mant:records:view_all", "mant:records:review", "mant:ot:view_all", "mant:ot:manage", "operations:view_work"]
    expect(findElement(await page(), PanelToday)!.props).toMatchObject({
      canAssign: true,
      queue: { reviewable: 3, ownPending: 1, orders: { assign: 2, receive: 1 } },
    })
    session.permissions = ["mant:records:view_all", "mant:ot:view_worksite"]
    expect(findElement(await page(), PanelToday)!.props).toMatchObject({ canAssign: false })
  })

  // VisionLink: la franja avisa de los equipos Cat con fallas o sin reportar, con el alcance de faenas de quien mira.
  it("la franja recibe los equipos Cat con fallas y sin reportar del alcance de quien mira", async () => {
    const tree = await page()
    expect(findElement(tree, PanelToday)!.props.catAlerts).toEqual({ notReporting: 1, withAlerts: 1 })
    // `view_all` abre todas las faenas; quien no lo tiene cuenta sólo las suyas.
    expect(catAlerts).toHaveBeenLastCalledWith("all")
    session.permissions = ["mant:records:view_worksite"]
    await page()
    expect(catAlerts).toHaveBeenLastCalledWith(["ws-1"])
  })

  it("la faena elegida acota también los equipos Cat, y no se sale del alcance de quien mira", async () => {
    await page({ faena: "ws-2" })
    expect(catAlerts).toHaveBeenLastCalledWith(["ws-2"])
    // Una faena fuera de su alcance no se cuenta aunque la URL la nombre.
    session.permissions = ["mant:records:view_worksite"]
    await page({ faena: "ws-2" })
    expect(catAlerts).toHaveBeenLastCalledWith([])
  })

  it("si falla la lectura de los equipos Cat la franja sigue y el banner lo dice", async () => {
    catAlerts.mockRejectedValueOnce(new Error("sin tabla"))
    const tree = await page()
    expect(findElement(tree, PanelToday)!.props.catAlerts).toBeNull()
    expect(findElement(tree, PanelToday)!.props).toMatchObject({ inWorkshop: 1, pendingReview: 4 })
    expect(findElement(tree, DegradedDataBanner)!.props.degraded).toEqual(["equipos Cat con fallas o sin reportar"])
  })

  it("con un equipo elegido no se consultan los equipos Cat: la franja no se pinta", async () => {
    await page({ equipo: "v-1" })
    expect(catAlerts).not.toHaveBeenCalled()
  })

  it("con un equipo elegido la franja no se pinta y no se piden las pautas ni los días fuera de servicio (UI-PAN-33)", async () => {
    loaders.outOfService.mockClear()
    const tree = await page({ equipo: "v-1" })
    expect(findElement(tree, PanelToday)).toBeNull()
    expect(loaders.outOfService).not.toHaveBeenCalled()
    expect(partsNotes).not.toHaveBeenCalled()
  })

  it("la faena elegida acota la franja; una faena fuera del alcance se ignora", async () => {
    session.permissions = ["mant:records:view_all", "mant:ot:view_all"]
    expect(findElement(await page({ faena: "ws-2" }), PanelToday)!.props.worksiteId).toBe("ws-2")
    expect(unassigned).toHaveBeenLastCalledWith(expect.anything(), "ws-2")
    expect(findElement(await page({ faena: "otra" }), PanelToday)!.props.worksiteId).toBeNull()
  })
})

// SIM-PAN-2: los formularios dejaron de contar el 01-12-2026; un período entero posterior no consulta su cumplimiento.
describe("/mantencion/panel · corte de los formularios (SIM-PAN-2)", () => {
  it("un período entero desde el corte no pide el cumplimiento de formularios, pero sí los hallazgos importados", async () => {
    vi.useFakeTimers({ toFake: ["Date"] })
    vi.setSystemTime(new Date("2027-01-15T15:00:00Z"))
    work.compliance.mockClear()
    work.findings.mockClear()
    const tree = await page({ desde: "2026-12-01", hasta: "2026-12-31" })
    expect(work.compliance).not.toHaveBeenCalled()
    expect(work.findings).toHaveBeenCalledTimes(1)
    // Sin hallazgos importados la sección no sobra como bloque de «Sin dato»: la pantalla la deja en null.
    expect(findElement(tree, FormsIndicatorsSection)!.props.compliance).toBeNull()
  })

  it("un período que incluye noviembre sí pide el cumplimiento", async () => {
    work.compliance.mockClear()
    await page({ desde: "2026-11-01", hasta: "2026-11-10" })
    expect(work.compliance).toHaveBeenCalledTimes(1)
  })
})

describe("/mantencion/panel · equipo elegido en otra faena", () => {
  // UI-PAN-19: el equipo se valida contra el alcance de quien mira, no contra la faena elegida. Si trabaja hoy en otra,
  // no se pisa la faena con la suya: el Panel dice dónde está (en vez de vaciar la faena en silencio).
  it("no pisa la faena elegida con la del equipo y avisa dónde trabaja hoy", async () => {
    equipmentInScope.worksiteId = "ws-2"
    try {
      const tree = await page({ faena: "ws-1", equipo: "v-1" })
      expect(findElement(tree, MaintenanceWorkSection)!.props).toMatchObject({ worksiteId: "ws-1", equipment: null })
      const notices = collectElements(tree, Callout).map((item) => String(item.props.children))
      expect(notices.join(" ")).toContain("KA-1 · AAAA-01 ya no está en Biodiversa: ahora trabaja en Cholguán.")
    } finally {
      equipmentInScope.worksiteId = "ws-1"
    }
  })
})

describe("alcance de «Hoy» con la función que usa el libro (resolveHoyScope real)", () => {
  // El visor sólo ve ws-1: la faena ajena y el equipo fuera de su alcance no se aplican (UI-PAN-43, revisión 2026-11-29).
  const viewerWs1 = { userId: "u-ws1" } as unknown as Parameters<typeof resolveHoyScope>[0]
  const viewerAll = { userId: "u-1" } as unknown as Parameters<typeof resolveHoyScope>[0]

  it("quien sólo ve ws-1 y pide ws-2 no tiene faena elegida: worksiteId es null", async () => {
    const scope = await resolveHoyScope(viewerWs1, { faena: "ws-2" }, "2026-11-29")
    expect(scope.worksiteId).toBeNull()
    expect(scope.worksite).toBeUndefined()
  })

  it("quien sólo ve ws-1 y pide un equipo ajeno: equipment es null", async () => {
    const scope = await resolveHoyScope(viewerWs1, { faena: "ws-1", equipo: "v-1" }, "2026-11-29")
    expect(scope.equipment).toBeNull()
    expect(scope.worksiteId).toBe("ws-1")
  })

  it("con alcance completo, la faena y el equipo que pide se aplican", async () => {
    expect((await resolveHoyScope(viewerAll, { faena: "ws-2" }, "2026-11-29")).worksiteId).toBe("ws-2")
    expect((await resolveHoyScope(viewerAll, { faena: "ws-1", equipo: "v-1" }, "2026-11-29")).equipment?.id).toBe("v-1")
  })
})
