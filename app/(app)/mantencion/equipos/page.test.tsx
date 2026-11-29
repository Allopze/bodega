// @vitest-environment jsdom
import * as React from "react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { render, screen } from "@testing-library/react"

/*
 * «Falta completar» de la lista de Equipos (UI-EQ-4). La línea de las lecturas iniciales sólo manda a «Editar plan de
 * mantención» o a la ficha a quien puede administrar equipos; a los demás les dice que la carga la jefatura de mantención.
 * La página se arma como servidor: se prueba su árbol de elementos, con la base y la autorización simuladas.
 */

const { loadFleet, perms } = vi.hoisted(() => ({ loadFleet: vi.fn(), perms: { list: [] as string[] } }))

vi.mock("next/navigation", () => ({ redirect: vi.fn() }))
vi.mock("@/lib/auth/can", () => ({
  can: (_session: unknown, permission: string) => perms.list.includes(permission),
  requireAnyPermission: async () => ({ user: { id: "u-1", name: "Persona de prueba" } }),
}))
vi.mock("@/lib/auth/worksite-label", () => ({ allWorksitesLabel: () => "Todas las faenas" }))
vi.mock("@/lib/services/mantencion/access", () => ({ equipmentScope: () => "all", viewerFromSession: () => ({}) }))
vi.mock("@/lib/services/mantencion/fleet", () => ({ loadFleet }))
vi.mock("@/lib/services/mantencion/fleet-incorporation", () => ({ listIncorporationCandidates: async () => [] }))
// La cabecera escribe en la barra superior y los controles son de cliente: aquí sólo interesa el aviso.
vi.mock("@/components/ui/page-header", () => ({ PageHeader: () => null }))
vi.mock("@/components/mantencion/jefatura/equipos/add-equipment-button", () => ({ AddEquipmentButton: () => null }))
vi.mock("@/components/mantencion/jefatura/shared/mechanic-app-install-dialog", () => ({ MechanicAppInstallDialog: () => null }))
vi.mock("@/components/mantencion/jefatura/equipos/equipment-export-button", () => ({ EquipmentExportButton: () => null }))
vi.mock("@/components/mantencion/jefatura/equipos/equipment-filters", () => ({ EquipmentFilters: () => null }))
vi.mock("@/components/mantencion/jefatura/equipos/equipment-table", () => ({ EquipmentTable: () => null }))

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

async function renderPage() {
  const element = await EquipmentPage({ searchParams: Promise.resolve({}) })
  return render(element as React.ReactElement)
}

beforeEach(() => {
  loadFleet.mockReset()
  loadFleet.mockResolvedValue([fleetRow("KA-1", "sin_lecturas"), fleetRow("KA-2", "al_dia")])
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
    expect(screen.getByText(/Falta la lectura inicial\. La carga la jefatura de mantención\./)).toBeDefined()
    expect(screen.queryByText(/cárgala en su ficha/)).toBeNull()
    expect(screen.getByRole("link", { name: "Ver equipos sin lecturas" })).toBeDefined()
  })
})
