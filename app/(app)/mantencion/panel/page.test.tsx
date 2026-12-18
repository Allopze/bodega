/**
 * El Panel de mantención es los Indicadores con la franja «Hoy» arriba (decisión del usuario
 * 2026-11-14). Se prueba el cableado de la página: qué se consulta según los permisos, el
 * estado vacío único y el Excel sólo con `mant:export`.
 */
import type { ReactNode } from "react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { PageHeader } from "@/components/ui/page-header"
import { PanelTabs } from "@/components/mantencion/panel/looker/panel-tabs"
import { LookerFilterBar, LookerRegion } from "@/components/mantencion/panel/looker/filter-bar"
import { LookerNavigationProvider } from "@/components/mantencion/panel/looker/use-cross-filter"
import { LookerExcelButton } from "@/components/mantencion/panel/looker/looker-export-button"
import { PanelEmptyState } from "@/components/mantencion/jefatura/panel/panel-empty"
import { CorrectivoTab } from "./correctivo-tab"
import { PlanificacionTab } from "./planificacion-tab"
import { PreventivoTab } from "./preventivo-tab"
import { PlanningDateFilter } from "@/components/mantencion/panel/looker/planning-date-filter"
import { Callout } from "@/components/ui/callout"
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
// Los equipos y vencidas de cada unidad que lee Planificación: por defecto, 14 por km sin vencidas y 114 por horas con 7.
const planningCounts = vi.hoisted(() => ({
  load: vi.fn(async (..._args: unknown[]) => ({ km: { total: 14, overdue: 0 }, h: { total: 114, overdue: 7 } })),
}))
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
  loadPlanningUnitCounts: planningCounts.load,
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
  planningCounts.load.mockReset().mockResolvedValue({ km: { total: 14, overdue: 0 }, h: { total: 114, overdue: 7 } })
  // Un «una vez» que una prueba no consume (p. ej. sin permiso no se llama al cargador) no puede colarse en la siguiente.
  reporteEquipos.mockReset().mockResolvedValue({ hasRuns: true })
  work.load.mockReset().mockResolvedValue({ rows: [], includesOrders: true })
  work.findings.mockReset().mockResolvedValue({ days: 7, total: 0, withWork: 0, withoutWork: 0, inWindow: 0, unlinked: 0, byEquipment: [] })
})

describe("/mantencion/panel · menú de pestañas", () => {
  // Sin este menú, desde el Panel por defecto no se llega a Planificación, Correctivo ni Preventivo
  // si no es escribiendo la URL (verificado en navegador el 2026-11-24).
  it("la pestaña Hoy, por defecto y con ?pestana=hoy, ofrece el menú para llegar a las otras tres", async () => {
    const cases: Array<Record<string, string>> = [{}, { pestana: "hoy" }]
    for (const params of cases) {
      const tabs = findElement(await page(params), PanelTabs)
      expect(tabs, JSON.stringify(params)).not.toBeNull()
      expect(tabs!.props).toMatchObject({ active: "hoy" })
    }
  })

  // PAN4-9 (2026-11-26): los enlaces llevaban sólo `pestana` y cambiar de pestaña borraba el período y la faena.
  it("el menú recibe los parámetros de la URL en las cuatro pestañas, para conservar la unidad, el período y la faena", async () => {
    const params = { unidad: "h", desde: "2026-01-01", hasta: "2026-10-31", faena: "ws-1", x_equipo: "v-1" }
    for (const pestana of [undefined, "hoy", "planificacion", "correctivo", "preventivo"]) {
      const tabs = findElement(await page({ ...params, ...(pestana ? { pestana } : {}) }), PanelTabs)
      expect(tabs, String(pestana)).not.toBeNull()
      expect(tabs!.props.params, String(pestana)).toMatchObject(params)
    }
  })

  it("la miga es la misma en las cuatro pestañas y la pregunta va bajo las pestañas (no en la descripción de la cabecera)", async () => {
    for (const pestana of ["hoy", "planificacion", "correctivo", "preventivo"] as const) {
      const header = findElement(await page({ pestana, unidad: "km" }), PageHeader)!
      const items = (header.props.breadcrumb as { props: { items: Array<{ label: string }> } }).props.items
      expect(items.map((item) => item.label), pestana).toEqual(["Control operacional", "Mantención", "Panel"])
      expect(header.props.description, pestana).toBeUndefined()
    }
  })

  it("despacha cada pestaña a su componente con el contexto y la URL", async () => {
    const cases = [["planificacion", PlanificacionTab], ["correctivo", CorrectivoTab], ["preventivo", PreventivoTab]] as const
    for (const [pestana, component] of cases) {
      const tree = await page({ pestana, unidad: "h" })
      const found = findElement(tree, component)
      expect(found, pestana).not.toBeNull()
      // Planificación lee todo de `context`: no recibe la URL (sólo Correctivo y Preventivo la usan para paginar y abrir la ficha).
      if (pestana !== "planificacion") expect(found!.props).toMatchObject({ rawParams: { pestana, unidad: "h" } })
      for (const [other, otherComponent] of cases) if (other !== pestana) expect(findElement(tree, otherComponent), `${pestana}→${other}`).toBeNull()
    }
  })

  // UI-PAN-10: los atajos quedan a la vista y la fecha de referencia con el rango van en «Más filtros de planificación».
  it("el filtro por fechas de Planificación se reparte: atajos a la vista y fecha de referencia con el rango en la hoja; sólo en Planificación", async () => {
    const planning = findElement(await page({ pestana: "planificacion", unidad: "km" }), LookerFilterBar)!
    expect(findElement(planning.props.children as ReactNode, PlanningDateFilter)!.props).toMatchObject({ part: "shortcuts" })
    expect(findElement(planning.props.overflow as ReactNode, PlanningDateFilter)!.props).toMatchObject({ part: "range" })
    const correctivo = findElement(await page({ pestana: "correctivo", unidad: "km" }), LookerFilterBar)!
    expect(findElement(correctivo.props.children as ReactNode, PlanningDateFilter)).toBeNull()
    expect(correctivo.props.overflow).toBeUndefined()
  })

  it("un rango malo en Planificación se avisa, y sin rango malo no hay aviso", async () => {
    expect(findElement(await page({ pestana: "planificacion", unidad: "km", fecha_hasta: "malo" }), Callout)).not.toBeNull()
    expect(findElement(await page({ pestana: "planificacion", unidad: "km" }), Callout)).toBeNull()
  })

  // UI-PAN-13: la barra y el contenido comparten un proveedor, y el contenido va en una región que se atenúa al recalcular.
  it("las tres pestañas Looker ponen la barra y el contenido bajo el mismo proveedor de carga (UI-PAN-13)", async () => {
    const cases = [["planificacion", PlanificacionTab], ["correctivo", CorrectivoTab], ["preventivo", PreventivoTab]] as const
    for (const [pestana, component] of cases) {
      const provider = findElement(await page({ pestana, unidad: "km" }), LookerNavigationProvider)!
      expect(findElement(provider.props.children as ReactNode, LookerFilterBar), pestana).not.toBeNull()
      const region = findElement(provider.props.children as ReactNode, LookerRegion)!
      expect(findElement(region.props.children as ReactNode, component), pestana).not.toBeNull()
    }
  })

  // UI-PAN-35: sin pozo gris. `.mant-looker` sólo lleva la paleta; el fondo y el relleno se fueron.
  it("el contenedor de las pestañas Looker no lleva fondo, borde redondeado ni relleno (UI-PAN-35)", async () => {
    const boxes = collectElements(await page({ pestana: "correctivo" }), "div").filter((item) => String(item.props.className).includes("mant-looker"))
    expect(boxes).toHaveLength(1)
    expect(boxes[0]!.props.className).toBe("mant-looker")
  })

  it("un enlace guardado con `pestana=camiones|maquinas` redirige a Correctivo con su unidad y el resto de los parámetros", async () => {
    await expect(page({ pestana: "camiones", desde: "2026-10-01", faena: "ws-1" })).rejects.toThrow("redirect:/mantencion/panel?desde=2026-10-01&faena=ws-1&pestana=correctivo")
    await expect(page({ pestana: "maquinas", x_conductor: "JUAN" })).rejects.toThrow("redirect:/mantencion/panel?x_conductor=JUAN&pestana=correctivo&unidad=h")
  })

  it("el menú también se ofrece cuando no hay equipos en el alcance", async () => {
    Object.assign(scope, { equipment: 0, records: 0, inWorkshop: 0 })
    reporteEquipos.mockResolvedValueOnce({ hasRuns: false })
    const tree = await page()
    expect(findElement(tree, PanelEmptyState)).not.toBeNull()
    expect(findElement(tree, PanelTabs)!.props).toMatchObject({ active: "hoy" })
  })
})

// R1 (crítica 2026-12-01, tercera tanda): Planificación abría siempre en kilómetros: 14 equipos y «Vencidas 0», mientras los 114 por
// horas (7 vencidas) quedaban detrás de un segmento sin cifras. Sin `unidad` abre en la que tiene vencidas y deja la URL escrita.
describe("/mantencion/panel · Planificación sin `unidad`", () => {
  it("redirige a la misma URL con la unidad que tiene vencidas, y conserva el resto de los parámetros", async () => {
    await expect(page({ pestana: "planificacion" })).rejects.toThrow("redirect:/mantencion/panel?pestana=planificacion&unidad=h")
    await expect(page({ pestana: "planificacion", faena: "ws-1", estado: "vencida", fecha_hasta: "2026-12-27" }))
      .rejects.toThrow("redirect:/mantencion/panel?pestana=planificacion&faena=ws-1&estado=vencida&fecha_hasta=2026-12-27&unidad=h")
  })

  it("si km es la unidad con vencidas, o las dos empatan, abre en kilómetros y lo deja escrito", async () => {
    planningCounts.load.mockResolvedValue({ km: { total: 10, overdue: 3 }, h: { total: 90, overdue: 0 } })
    await expect(page({ pestana: "planificacion" })).rejects.toThrow("redirect:/mantencion/panel?pestana=planificacion&unidad=km")
    planningCounts.load.mockResolvedValue({ km: { total: 0, overdue: 0 }, h: { total: 0, overdue: 0 } })
    await expect(page({ pestana: "planificacion" })).rejects.toThrow("redirect:/mantencion/panel?pestana=planificacion&unidad=km")
  })

  it("un valor inválido de `unidad` también deja que la pestaña elija, y lo reemplaza", async () => {
    await expect(page({ pestana: "planificacion", unidad: "horas" })).rejects.toThrow("redirect:/mantencion/panel?pestana=planificacion&unidad=h")
  })

  it("respeta la unidad explícita, aunque la otra tenga las vencidas: no redirige y la barra recibe las cifras de las dos", async () => {
    for (const unidad of ["km", "h"]) {
      const tree = await page({ pestana: "planificacion", unidad })
      const bar = findElement(tree, LookerFilterBar)!
      expect(bar.props.filters).toMatchObject({ tab: "planificacion", unit: unidad })
      expect(bar.props.unitCounts).toEqual({ km: { total: 14, overdue: 0 }, h: { total: 114, overdue: 7 } })
    }
  })

  it("las cifras de los segmentos se cuentan con la faena de la URL (varias, como las deja la barra), nada más", async () => {
    await page({ pestana: "planificacion", unidad: "h", faena: "ws-1,ws-2", equipo: "v-1", frecuencia: "900" })
    expect(planningCounts.load).toHaveBeenCalledTimes(1)
    expect(planningCounts.load).toHaveBeenCalledWith(expect.anything(), ["ws-1", "ws-2"], expect.any(String))
  })

  it("si las cifras no se pueden leer la pestaña sigue, sin cifras en los segmentos y, sin `unidad`, en kilómetros como antes", async () => {
    planningCounts.load.mockRejectedValue(new Error("db caída"))
    const tree = await page({ pestana: "planificacion" })
    expect(findElement(tree, LookerFilterBar)!.props).toMatchObject({ unitCounts: null, filters: { unit: "km" } })
    expect(findElement(tree, PlanificacionTab)).not.toBeNull()
  })

  it("Correctivo y Preventivo no cambian: sin `unidad` abren en kilómetros, sin redirigir y sin pedir las cifras", async () => {
    for (const pestana of ["correctivo", "preventivo"]) {
      const tree = await page({ pestana })
      const bar = findElement(tree, LookerFilterBar)!
      expect(bar.props.filters, pestana).toMatchObject({ unit: "km" })
      expect(bar.props.unitCounts, pestana).toBeNull()
    }
    expect(planningCounts.load).not.toHaveBeenCalled()
  })

  it("las pestañas conservan la unidad elegida: a Planificación viaja también kilómetros, para que no vuelva a elegir sola", async () => {
    const tabs = findElement(await page({ pestana: "planificacion", unidad: "km" }), PanelTabs)!
    expect(tabs.props.params).toMatchObject({ unidad: "km" })
  })
})

describe("/mantencion/panel · Exportar Excel de Planificación, Correctivo y Preventivo", () => {
  const tabs = ["planificacion", "correctivo", "preventivo"] as const

  it("«Exportar Excel» sólo aparece con `mant:export`: sin él, la cabecera de las tres pestañas no lo trae", async () => {
    for (const pestana of tabs) {
      const header = findElement(await page({ pestana, unidad: "km" }), PageHeader)!
      expect(findElement(header.props.actions as ReactNode, LookerExcelButton), pestana).toBeNull()
    }
  })

  it("con `mant:export` el botón está en la cabecera de las tres pestañas y lleva la pestaña y los filtros de la URL", async () => {
    session.permissions = ["mant:records:view_all", "mant:export"]
    for (const pestana of tabs) {
      const header = findElement(await page({ pestana, unidad: "km" }), PageHeader)!
      const button = findElement(header.props.actions as ReactNode, LookerExcelButton)
      expect(button, pestana).not.toBeNull()
      expect(button!.props).toMatchObject({ tab: pestana, params: { unidad: "km" } })
    }
  })

  it("el botón recibe sólo los parámetros que mueven la pantalla (no `pestana` ni `page`), tal como están en la URL", async () => {
    session.permissions = ["mant:records:view_worksite", "mant:export"]
    const tree = await page({ pestana: "correctivo", unidad: "h", desde: "2026-11-01", hasta: "2026-11-10", faena: "ws-1", x_conductor: "JUAN PEREZ", page: "3", ficha: "v-1" })
    const button = findElement(findElement(tree, PageHeader)!.props.actions as ReactNode, LookerExcelButton)!
    expect(button.props.params).not.toHaveProperty("ficha")
    expect(button.props).toMatchObject({ tab: "correctivo", params: { unidad: "h", desde: "2026-11-01", hasta: "2026-11-10", faena: "ws-1", x_conductor: "JUAN PEREZ" } })
    expect(button.props.params).not.toHaveProperty("page")
    expect(button.props.params).not.toHaveProperty("pestana")
  })

  it("la pestaña Hoy no lo trae: tiene su propio «Exportar Excel»", async () => {
    session.permissions = ["mant:records:view_all", "mant:export"]
    const header = findElement(await page({ pestana: "hoy" }), PageHeader)!
    expect(findElement(header.props.actions as ReactNode, LookerExcelButton)).toBeNull()
  })

  describe("faena recordada (punto 8)", () => {
    it("sin `faena` en la URL abre con la que se recordó, si está en el alcance de quien mira", async () => {
      remembered.faena = "ws-2"
      try {
        await expect(page({ pestana: "planificacion", unidad: "km" })).rejects.toThrow("redirect:/mantencion/panel?pestana=planificacion&unidad=km&faena=ws-2")
      } finally {
        remembered.faena = undefined
      }
    })

    it("una faena recordada fuera del alcance se ignora: no redirige", async () => {
      remembered.faena = "ws-fuera"
      try {
        const tree = await page({ pestana: "planificacion", unidad: "km" })
        expect(tree).toBeTruthy()
      } finally {
        remembered.faena = undefined
      }
    })

    it("con `faena` en la URL no mira la cookie: no redirige aunque haya una recordada", async () => {
      remembered.faena = "ws-2"
      try {
        const tree = await page({ faena: "ws-1", pestana: "planificacion", unidad: "km" })
        expect(tree).toBeTruthy()
      } finally {
        remembered.faena = undefined
      }
    })
  })
})
