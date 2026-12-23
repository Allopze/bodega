// @vitest-environment jsdom
import * as React from "react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { render, screen } from "@testing-library/react"

/*
 * «Falta completar» de la lista de Equipos (UI-EQ-4). La línea de las lecturas iniciales sólo manda a «Editar plan de
 * mantención» o a la ficha a quien puede administrar equipos; a los demás les dice que la carga la jefatura de mantención.
 * La página se arma como servidor: se prueba su árbol de elementos, con la base y la autorización simuladas.
 */

const { loadFleet, candidates, perms, tableProps, exportProps, loadTelematicsAlertVehicleIds, orderLoaders } = vi.hoisted(() => ({
  loadFleet: vi.fn(),
  candidates: { list: [] as Array<{ blocker: string | null }> },
  perms: { list: [] as string[] },
  tableProps: { last: null as null | Record<string, unknown> },
  exportProps: { last: null as null | Record<string, unknown> },
  loadTelematicsAlertVehicleIds: vi.fn(),
  orderLoaders: {
    listWorkOrderEquipmentOptions: vi.fn(async () => [{ id: "v-KA-3", code: "KA-3" }]),
    listAssignableMechanics: vi.fn(async () => []),
    listWorksiteMechanics: vi.fn(async () => []),
    listExecutionWorksiteOptions: vi.fn(async () => []),
    loadOpenWorkOrdersByVehicle: vi.fn(async () => ({ "v-KA-4": { id: "ot-1", folio: "OT-STF-0001", count: 1 } })),
  },
}))

vi.mock("next/navigation", () => ({ redirect: vi.fn() }))
vi.mock("@/lib/auth/can", () => ({
  can: (_session: unknown, permission: string) => perms.list.includes(permission),
  requireAnyPermission: async () => ({ user: { id: "u-1", name: "Persona de prueba" } }),
}))
vi.mock("@/lib/auth/worksite-label", () => ({ allWorksitesLabel: () => "Todas las faenas" }))
vi.mock("@/lib/services/mantencion/access", () => ({ equipmentScope: () => "all", viewerFromSession: () => ({}) }))
vi.mock("@/lib/services/mantencion/fleet", () => ({ loadFleet }))
vi.mock("@/lib/services/mantencion/fleet-incorporation", () => ({ listIncorporationCandidates: async () => candidates.list }))
// La cabecera escribe en la barra superior y los controles son de cliente: aquí sólo interesa el aviso.
// Sólo se dibujan las acciones de la cabecera: ahí vive el botón de Excel, cuyos props se miran.
vi.mock("@/components/ui/page-header", () => ({ PageHeader: ({ actions }: { actions?: React.ReactNode }) => <>{actions}</> }))
vi.mock("@/components/mantencion/jefatura/equipos/add-equipment-button", () => ({ AddEquipmentButton: () => null }))
vi.mock("@/components/mantencion/jefatura/shared/mechanic-app-install-dialog", () => ({ MechanicAppInstallDialog: () => null }))
vi.mock("@/components/mantencion/jefatura/equipos/equipment-export-button", () => ({
  EquipmentExportButton: (props: Record<string, unknown>) => { exportProps.last = props; return null },
}))
vi.mock("@/lib/services/mantencion/equipment-telematics", () => ({ loadTelematicsAlertVehicleIds }))
vi.mock("@/components/mantencion/jefatura/equipos/equipment-filters", () => ({ EquipmentFilters: () => null }))
vi.mock("@/components/mantencion/jefatura/equipos/equipment-table", () => ({
  EquipmentTable: (props: Record<string, unknown>) => { tableProps.last = props; return null },
}))
vi.mock("@/lib/services/mantencion/work-orders/query", () => orderLoaders)
vi.mock("@/lib/services/mantencion/equipment", () => ({ loadOpenWorkOrdersByVehicle: orderLoaders.loadOpenWorkOrdersByVehicle }))
vi.mock("@/lib/services/system-settings", () => ({ getOperationalSettings: async () => ({ mantencionActionTypeRequired: 0 }) }))

const { default: EquipmentPage } = await import("./page")

/** Un equipo activo con pauta y sin lectura inicial: cuenta en «sin lecturas». Los campos son los que lee la lista. */
function fleetRow(code: string, state: string) {
  return {
    vehicleId: `v-${code}`, code, plate: "BCDF12", noPlate: false, typeId: "t-1", typeName: "Camión", brandName: "Ford", model: null, year: 2011,
    worksiteId: "w-1", worksiteName: "Santa Fe", scheduleId: "s-1", scheduleName: "Camiones y tractos", unit: "km", retired: false,
    retiredReason: null, workshop: null, gpsStatus: null, gpsReadingAt: null, gpsReadingSource: null, reading: null, intervals: [],
    status: { state, currentReading: null, nextReading: null, remaining: null, nextIntervalValue: null, lastPreventive: null },
  }
}

async function renderPage(search: Record<string, string> = {}) {
  const element = await EquipmentPage({ searchParams: Promise.resolve(search) })
  return render(element as React.ReactElement)
}

beforeEach(() => {
  vi.clearAllMocks()
  tableProps.last = null
  exportProps.last = null
  loadFleet.mockReset()
  loadFleet.mockResolvedValue([fleetRow("KA-1", "sin_lecturas"), fleetRow("KA-2", "al_dia")])
  candidates.list = []
})

describe("«Falta completar» de Equipos: la lectura inicial", () => {
  it("con permiso para administrar equipos, dice dónde cargarla", async () => {
    perms.list = ["mant:records:view_worksite", "mant:equipment:manage"]
    await renderPage()
    expect(screen.getByText(/Falta su lectura inicial: cárgala en su ficha o espera la primera firma\./)).toBeDefined()
    expect(screen.getByRole("link", { name: "Ver equipos sin lecturas" }).getAttribute("href")).toBe("/mantencion/equipos?estado=sin_lecturas")
  })

  it("sin ese permiso, no manda a la ficha: dice que la carga la jefatura de mantención", async () => {
    perms.list = ["mant:records:view_worksite"]
    await renderPage()
    expect(screen.getByText(/Falta la lectura inicial\. La carga el administrador de contrato\./)).toBeDefined()
    expect(screen.queryByText(/cárgala en su ficha/)).toBeNull()
    expect(screen.getByRole("link", { name: "Ver equipos sin lecturas" })).toBeDefined()
  })
})

describe("«Falta completar» de Equipos: la flota sin incorporar (SIM-EQ-1)", () => {
  beforeEach(() => { perms.list = ["mant:records:view_worksite", "mant:equipment:manage"] })

  it("funde incorporables y bloqueados en una sola línea con un solo enlace a /incorporar", async () => {
    candidates.list = [{ blocker: null }, { blocker: null }, { blocker: "No tiene código interno" }]
    await renderPage()
    expect(screen.getByText(/2 vehículos de la flota aún no están en Mantención \(1 necesita un arreglo en Flota\)\. Elige marca, unidad y pauta; el resto viene de la flota\./)).toBeDefined()
    expect(screen.getAllByRole("link", { name: "Incorporar desde la flota" })).toHaveLength(1)
    expect(screen.queryByRole("link", { name: "Ver cuáles" })).toBeNull()
  })

  it("con sólo bloqueados conserva su línea, que lleva a ver cuáles", async () => {
    candidates.list = [{ blocker: "No tiene código interno" }]
    await renderPage()
    expect(screen.getByText(/1 vehículo necesita arreglo en Flota \(código o patente\) antes de incorporarse\./)).toBeDefined()
    expect(screen.getByRole("link", { name: "Ver cuáles" }).getAttribute("href")).toBe("/mantencion/equipos/incorporar")
  })
})

describe("«Crear OT» en la fila: lo que la página le entrega a la tabla", () => {
  beforeEach(() => {
    loadFleet.mockResolvedValue([fleetRow("KA-1", "al_dia"), fleetRow("KA-3", "vencida"), fleetRow("KA-4", "proxima")])
  })

  it("con permiso de crear OT carga el formulario una vez y pide la OT abierta sólo de los vencidos y próximos", async () => {
    perms.list = ["mant:records:view_worksite", "mant:ot:create"]
    await renderPage()
    expect(orderLoaders.listWorkOrderEquipmentOptions).toHaveBeenCalledTimes(1)
    expect(orderLoaders.loadOpenWorkOrdersByVehicle).toHaveBeenCalledWith(expect.anything(), ["v-KA-3", "v-KA-4"])
    // Sin `mant:ot:manage`: los mecánicos de la faena, no todos los asignables (la misma regla de la lista de OT).
    expect(orderLoaders.listAssignableMechanics).not.toHaveBeenCalled()
    expect(orderLoaders.listWorksiteMechanics).toHaveBeenCalledTimes(1)
    const actions = tableProps.last?.orderActions as { newOrder: { equipment: unknown[]; defaultRequesterName: string }; openByVehicle: Record<string, unknown> }
    expect(actions.newOrder.equipment).toHaveLength(1)
    expect(actions.newOrder.defaultRequesterName).toBe("Persona de prueba")
    expect(Object.keys(actions.openByVehicle)).toEqual(["v-KA-4"])
  })

  it("sin permiso de crear OT no consulta nada de OT y la tabla no recibe la acción", async () => {
    perms.list = ["mant:records:view_worksite", "mant:ot:view_worksite"]
    await renderPage()
    expect(orderLoaders.listWorkOrderEquipmentOptions).not.toHaveBeenCalled()
    expect(orderLoaders.loadOpenWorkOrdersByVehicle).not.toHaveBeenCalled()
    expect(tableProps.last?.orderActions).toBeNull()
  })

  it("sin equipos vencidos ni próximos tampoco consulta", async () => {
    loadFleet.mockResolvedValue([fleetRow("KA-1", "al_dia")])
    perms.list = ["mant:records:view_worksite", "mant:ot:create"]
    await renderPage()
    expect(orderLoaders.listWorkOrderEquipmentOptions).not.toHaveBeenCalled()
    expect(tableProps.last?.orderActions).toBeNull()
  })
})

// La celda «Equipos Cat» del Panel enlaza con `?telemetria=alerta`: la lista (y su Excel) son los equipos en alerta.
describe("«telemetria=alerta»: Equipos Cat con alerta", () => {
  beforeEach(() => {
    loadFleet.mockResolvedValue([fleetRow("KA-1", "al_dia"), fleetRow("KA-2", "vencida"), fleetRow("KA-3", "proxima")])
    loadTelematicsAlertVehicleIds.mockResolvedValue(new Set(["v-KA-2", "v-KA-3"]))
    perms.list = ["mant:records:view_worksite", "mant:export"]
  })

  const ids = (props: Record<string, unknown> | null) => (props?.rows as Array<{ id: string }>).map((row) => row.id)

  it("deja en la tabla sólo los equipos del conjunto, que se calcula con el alcance de quien mira", async () => {
    await renderPage({ telemetria: "alerta" })
    expect(loadTelematicsAlertVehicleIds).toHaveBeenCalledWith("all")
    expect(ids(tableProps.last)).toEqual(["v-KA-2", "v-KA-3"])
    expect(tableProps.last?.filtered).toBe(true)
  })

  it("el Excel exporta los mismos equipos que se ven y lleva el filtro en su hoja de metadatos", async () => {
    await renderPage({ telemetria: "alerta" })
    expect(ids(exportProps.last)).toEqual(["v-KA-2", "v-KA-3"])
    expect(exportProps.last?.filterLabels).toEqual({ "telemetría": "Cat con alerta" })
  })

  it("sin el parámetro no consulta la telemetría y la lista queda entera", async () => {
    await renderPage()
    expect(loadTelematicsAlertVehicleIds).not.toHaveBeenCalled()
    expect(ids(tableProps.last)).toHaveLength(3)
    expect(exportProps.last?.filterLabels).toEqual({})
  })

  it("un valor que no es «alerta» se ignora, como los demás filtros", async () => {
    await renderPage({ telemetria: "todos" })
    expect(loadTelematicsAlertVehicleIds).not.toHaveBeenCalled()
    expect(ids(tableProps.last)).toHaveLength(3)
  })

  it("se combina con los otros filtros: sólo achican", async () => {
    await renderPage({ telemetria: "alerta", estado: "vencida" })
    expect(ids(tableProps.last)).toEqual(["v-KA-2"])
  })
})
