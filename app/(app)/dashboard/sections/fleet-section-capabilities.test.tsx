import { beforeEach, describe, expect, it, vi } from "vitest"
import type { Session } from "next-auth"

const getFuelControlOverview = vi.hoisted(() => vi.fn())
const getFuelMonthlyTrend = vi.hoisted(() => vi.fn())
const getFleetDashboardSnapshot = vi.hoisted(() => vi.fn())
const countPendingFuelCreditNotes = vi.hoisted(() => vi.fn())
const readDtePortalConfig = vi.hoisted(() => vi.fn())
const getWorkOrderGlobalMetrics = vi.hoisted(() => vi.fn())

vi.mock("@/lib/combustibles/fuel-control-overview", () => ({ getFuelControlOverview }))
vi.mock("@/lib/services/dashboard-fuel", () => ({ getFuelMonthlyTrend }))
vi.mock("@/lib/services/dashboard-domains-data", () => ({ getFleetDashboardSnapshot }))
vi.mock("@/lib/services/dte-portal/reconciliation", () => ({ countPendingFuelCreditNotes }))
vi.mock("@/lib/services/dte-portal/config", () => ({ readDtePortalConfig }))
// Sólo se simula la consulta; `workOrderMetricsScope` es el real, para que la capacidad sea la de verdad.
vi.mock("@/lib/services/mantencion/work-orders/metrics", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/services/mantencion/work-orders/metrics")>()),
  getWorkOrderGlobalMetrics,
}))

import { CoverageNotice } from "@/components/charts/coverage-notice"
import { ChartSlot } from "@/components/ui/dashboard-panel"
import { KpiCard } from "@/components/ui/kpi-card"
import { FleetSection } from "./fleet-section"
import type { DomainSectionsProps } from "./shared"

const scope = { worksiteId: "all", worksiteName: null, period: "mes", view: "flota" } as const

// CO-037: FleetSection ahora envuelve <DomainSection> en un Fragment junto al
// banner de degradación — el segundo hijo del Fragment es el DomainSection real.
function domainSectionOf(section: unknown): { props: { links: Array<{ href: string }> } } {
  return (section as { props: { children: unknown[] } }).props.children[1] as { props: { links: Array<{ href: string }> } }
}

function bannerOf(section: unknown): { props: { degraded: string[]; total: number } } {
  return (section as { props: { children: unknown[] } }).props.children[0] as { props: { degraded: string[]; total: number } }
}

function props(...permissions: string[]): DomainSectionsProps {
  return {
    session: { user: { id: "custom-role", permissions, isGlobal: true, worksiteIds: [] } } as unknown as Session,
    scope,
    worksiteScope: { mode: "all", ids: [] },
    pdtpScope: "all",
    worksiteIds: [],
    currentYear: 2026,
    moduleWorkload: [],
    queueTotal: 0,
  }
}

beforeEach(() => {
  vi.clearAllMocks()
  getFuelControlOverview.mockResolvedValue(null)
  getFuelMonthlyTrend.mockResolvedValue([])
  getFleetDashboardSnapshot.mockResolvedValue({ activeVehicles: 0, within30: 0, expired: 0 })
  countPendingFuelCreditNotes.mockResolvedValue(0)
  readDtePortalConfig.mockResolvedValue({ credentials: { codEmp: "empresa" } })
  getWorkOrderGlobalMetrics.mockResolvedValue({ openCount: 5, unassignedOpen: 2, estimateOverdue: 1, waitingParts: 0 })
})

describe("FleetSection capability matrix", () => {
  it("a flota-only role does not query fuel, TAE or DTE datasets", async () => {
    const section = await FleetSection(props("flota:view"))

    expect(getFleetDashboardSnapshot).toHaveBeenCalledOnce()
    expect(getFuelControlOverview).not.toHaveBeenCalled()
    expect(getFuelMonthlyTrend).not.toHaveBeenCalled()
    expect(readDtePortalConfig).not.toHaveBeenCalled()
    // flota:view abre el Panel operacional, así que la sección también lo enlaza.
    expect(domainSectionOf(section).props.links.map((link) => link.href)).toEqual(["/control-operacional", "/flota"])
  })

  it("a fuel-only role does not query fleet and does not include TAE implicitly", async () => {
    const section = await FleetSection(props("combustibles:view"))

    expect(getFuelControlOverview).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ includeTae: false }))
    expect(getFuelMonthlyTrend).toHaveBeenCalledOnce()
    expect(getFleetDashboardSnapshot).not.toHaveBeenCalled()
    expect(domainSectionOf(section).props.links.map((link) => link.href)).toEqual(["/control-operacional", "/combustibles/consumo"])
  })

  it("cost and purchasing permissions alone do not query fuel credit-note data", async () => {
    const section = await FleetSection(props("flota:view", "combustibles:view_costs", "purchasing:view"))

    expect(readDtePortalConfig).not.toHaveBeenCalled()
    expect(countPendingFuelCreditNotes).not.toHaveBeenCalled()
    expect(domainSectionOf(section).props.links.map((link) => link.href)).toEqual(["/control-operacional", "/flota"])
  })
})

// PAN-8: el filtro de combustible compara con `lte`, así que el fin de la ventana
// mensual (exclusivo) debe ser el último día del período, no el día 1 siguiente.
describe("FleetSection ventana de combustible", () => {
  it("termina el último día del período, no el primero del siguiente", async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date("2026-11-15T15:00:00Z"))
    try {
      await FleetSection(props("combustibles:view"))
    } finally {
      vi.useRealTimers()
    }

    expect(getFuelControlOverview).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ filters: expect.objectContaining({ fromDate: "2026-11-01", toDate: "2026-11-30" }) }),
    )
  })
})

// CO-037: antes 3 de las 7 consultas no tenían ningún catch — si cualquiera
// reventaba, el Promise.all completo rechazaba y tumbaba la sección entera.
describe("FleetSection degradation tracking", () => {
  it("no lanza cuando una consulta sin catch previo falla, y la marca como degradada", async () => {
    getFuelMonthlyTrend.mockRejectedValue(new Error("boom"))

    const section = await FleetSection(props("flota:view", "combustibles:view"))

    expect(bannerOf(section).props.degraded).toContain("fuelTrend")
    expect(bannerOf(section).props.total).toBeGreaterThan(0)
  })

  it("no reporta degradación cuando todas las consultas resuelven normalmente", async () => {
    const section = await FleetSection(props("flota:view", "combustibles:view"))

    expect(bannerOf(section).props.degraded).toEqual([])
  })
})

type Element = { type: unknown; props: Record<string, unknown> }

/** Recorre el árbol React sin renderizarlo, incluidas las props que llevan nodos. */
function find(node: unknown, match: (element: Element) => boolean, result: Element[] = []): Element[] {
  if (Array.isArray(node)) {
    node.forEach((child) => find(child, match, result))
    return result
  }
  if (!node || typeof node !== "object" || !("props" in node) || !("type" in node)) return result
  const element = node as Element
  if (match(element)) result.push(element)
  Object.values(element.props).forEach((value) => find(value, match, result))
  return result
}

function sectionOf(section: unknown) {
  return domainSectionOf(section).props as unknown as { kpis: unknown; charts: unknown; coverage?: Element }
}

describe("FleetSection · panel del tablero", () => {
  it("sólo conserva tendencias de combustible sin métricas de OT", async () => {
    getFleetDashboardSnapshot.mockResolvedValue({ activeVehicles: 1, within30: 0, expired: 0 })
    const { charts } = sectionOf(await FleetSection(props("flota:view", "combustibles:view", "combustibles:view_costs")))

    const slots = find(charts, (element) => element.type === ChartSlot)
    expect(slots).toHaveLength(1)
  })

  it("todos los tiles llevan la variante del tablero", async () => {
    const { kpis } = sectionOf(await FleetSection(props("flota:view", "combustibles:view")))
    const tiles = find(kpis, (element) => element.type === KpiCard)

    expect(tiles).toHaveLength(3)
    for (const tile of tiles) expect(tile.props).toMatchObject({ numerals: "sans", surface: "flat" })
  })

  it("«OT abiertas» sólo existe con mant:ot:view_*, enlaza a la pestaña «abiertas» y dice cuántas esperan mecánico", async () => {
    const withoutCapability = sectionOf(await FleetSection(props("flota:view", "combustibles:view")))
    expect(find(withoutCapability.kpis, (element) => element.type === KpiCard && element.props.label === "OT abiertas")).toHaveLength(0)
    expect(getWorkOrderGlobalMetrics).not.toHaveBeenCalled()

    const { kpis } = sectionOf(await FleetSection(props("flota:view", "combustibles:view", "mant:ot:view_worksite")))
    const tiles = find(kpis, (element) => element.type === KpiCard)
    const tile = tiles.find((element) => element.props.label === "OT abiertas")!
    expect(tiles).toHaveLength(4)
    expect(tile.props).toMatchObject({
      // El tile recibe el número: es `KpiCard` quien lo formatea (es-CL).
      value: 5,
      valueKind: "number",
      detail: "2 sin asignar · 1 con entrega vencida · ahora",
      tone: "signal",
      href: "/mantencion/ot?estado=abiertas",
      numerals: "sans",
      surface: "flat",
    })
    expect(getWorkOrderGlobalMetrics).toHaveBeenCalledOnce()
  })

  it("si la consulta de OT falla, el tile dice «Sin dato» y la sección lo marca como degradada", async () => {
    getWorkOrderGlobalMetrics.mockRejectedValue(new Error("boom"))
    const section = await FleetSection(props("flota:view", "mant:ot:view_all"))
    const tile = find(sectionOf(section).kpis, (element) => element.type === KpiCard && element.props.label === "OT abiertas")[0]!

    expect(tile.props).toMatchObject({ value: "Sin dato", valueKind: "text", detail: "No se pudo calcular" })
    expect(bannerOf(section).props.degraded).toContain("workOrders")
  })

  // C-9 / C-4: la serie viene del libro del proveedor. Un mes sin datos del proveedor no es «0 litros»:
  // el tile suma los meses con datos y apunta a la pantalla donde esa cifra se explica; el hueco lo
  // nombra el aviso de cobertura de la sección, una sola vez (A5), no el detalle del tile.
  it("«Litros (6 meses)» suma los meses con datos y apunta al consumo; el hueco lo nombra el aviso de cobertura", async () => {
    getFuelMonthlyTrend.mockResolvedValue([
      { month: "Ago", monthKey: "2026-08", liters: 1000, amount: 900_000, loads: 4, providerGap: false },
      { month: "Sep", monthKey: "2026-09", liters: null, amount: null, loads: null, providerGap: true },
      { month: "Oct", monthKey: "2026-10", liters: 2500, amount: 1_100_000, loads: 6, providerGap: false },
    ])
    const section = sectionOf(await FleetSection(props("flota:view", "combustibles:view")))
    const tile = find(section.kpis, (element) => element.type === KpiCard && element.props.label === "Litros (6 meses)")[0]!

    expect(tile.props.value).toBe("3.500 L")
    expect(tile.props.detail).toBe("Copec (tarjetas y estanques) · ahora")
    expect(tile.props.href).toBe("/combustibles/consumo/litros")
    expect(tile.props.empty).toBeUndefined()
    expect(section.coverage?.type).toBe(CoverageNotice)
    expect(section.coverage?.props).toMatchObject({ gapMonths: ["2026-09"], partialMonths: [], subject: "las cifras de combustible de los últimos 6 meses" })
  })

  it("sin huecos el aviso de cobertura no tiene meses que decir y el tile no agrega nada", async () => {
    getFuelMonthlyTrend.mockResolvedValue([{ month: "Oct", monthKey: "2026-10", liters: 2500, amount: null, loads: 6, providerGap: false }])
    const section = sectionOf(await FleetSection(props("flota:view", "combustibles:view")))
    const tile = find(section.kpis, (element) => element.type === KpiCard && element.props.label === "Litros (6 meses)")[0]!

    expect(String(tile.props.detail)).not.toContain("Sin datos")
    expect(section.coverage?.props).toMatchObject({ gapMonths: [], partialMonths: [] })
  })

  // La cifra suma 5 meses completos y el mes en curso a la fecha: «6 meses» sin más aviso se leería como seis meses completos.
  it("el mes en curso va al aviso de cobertura como parcial, sin tocar la suma", async () => {
    getFuelMonthlyTrend.mockResolvedValue([
      { month: "Oct", monthKey: "2026-10", liters: 2500, amount: 1_100_000, loads: 6, providerGap: false, partial: false },
      { month: "Nov", monthKey: "2026-11", liters: 90, amount: 40_000, loads: 1, providerGap: false, partial: true },
    ])
    const section = sectionOf(await FleetSection(props("flota:view", "combustibles:view")))
    const tile = find(section.kpis, (element) => element.type === KpiCard && element.props.label === "Litros (6 meses)")[0]!

    expect(tile.props.value).toBe("2.590 L")
    expect(tile.props.detail).toBe("Copec (tarjetas y estanques) · ahora")
    expect(section.coverage?.props).toMatchObject({ gapMonths: [], partialMonths: ["2026-11"] })
  })

  it("un hueco y un mes parcial llegan juntos al aviso de cobertura, que los dice en una sola línea", async () => {
    getFuelMonthlyTrend.mockResolvedValue([
      { month: "Sep", monthKey: "2026-09", liters: null, amount: null, loads: null, providerGap: true, partial: false },
      { month: "Oct", monthKey: "2026-10", liters: 2500, amount: 1_100_000, loads: 6, providerGap: false, partial: false },
      { month: "Nov", monthKey: "2026-11", liters: 90, amount: 40_000, loads: 1, providerGap: false, partial: true },
    ])
    const section = sectionOf(await FleetSection(props("flota:view", "combustibles:view")))

    expect(section.coverage?.props).toMatchObject({ gapMonths: ["2026-09"], partialMonths: ["2026-11"] })
  })

  it("sin combustibles:view no hay aviso de cobertura: no hay cifras de combustible que advertir", async () => {
    const section = sectionOf(await FleetSection(props("flota:view")))

    expect(section.coverage).toBeUndefined()
  })

  it("el gráfico de consumo recibe el mes parcial tal como lo entrega el servicio", async () => {
    getFuelMonthlyTrend.mockResolvedValue([
      { month: "Oct", monthKey: "2026-10", liters: 2500, amount: 1_100_000, loads: 6, providerGap: false, partial: false },
      { month: "Nov", monthKey: "2026-11", liters: 90, amount: 40_000, loads: 1, providerGap: false, partial: true },
    ])
    const section = sectionOf(await FleetSection(props("flota:view", "combustibles:view")))
    const chart = find(section.charts, (element) => element.props.periodLabel === "últimos 6 meses")[0]!

    expect((chart.props.data as Array<{ partial: boolean }>).map((point) => point.partial)).toEqual([false, true])
  })

  it("«Equipos por vencer» usa el snapshot por equipo y enlaza a su subconjunto, sin repetir los vencidos", async () => {
    getFleetDashboardSnapshot.mockResolvedValue({ activeVehicles: 4, within30: 1, expired: 1 })
    const { kpis } = sectionOf(await FleetSection(props("flota:view")))
    const tile = find(kpis, (element) => element.type === KpiCard && element.props.label === "Equipos por vencer")[0]!

    expect(tile.props).toMatchObject({
      value: 1,
      detail: "Próximos 30 días",
      tone: "signal",
      href: "/flota?vencimiento=proximos",
    })
  })

  // F104: «Equipos por vencer 0» con «4 ya vencido(s)» en letra chica. Los vencidos tienen su propia cifra, en rojo y con su enlace.
  it("los equipos vencidos son una cifra propia, roja y accionable, aunque no haya ninguno por vencer", async () => {
    getFleetDashboardSnapshot.mockResolvedValue({ activeVehicles: 12, within30: 0, expired: 4 })
    const section = domainSectionOf(await FleetSection(props("flota:view"))).props as unknown as { kpis: unknown; summary: Element }
    const tile = find(section.kpis, (element) => element.type === KpiCard && element.props.label === "Equipos por vencer")[0]!
    const stats = (section.summary.props as { stats: Array<Record<string, unknown>> }).stats

    // El tile ya no esconde los vencidos en el detalle ni cambia de destino por ellos.
    expect(tile.props).toMatchObject({ value: 0, detail: "Próximos 30 días", tone: "neutral", href: "/flota?vencimiento=al-dia" })
    expect(stats).toEqual([expect.objectContaining({
      key: "equipos-vencidos", label: "Equipos con documentos vencidos", value: 4, tone: "danger", href: "/flota?vencimiento=vencidos",
    })])
    // A1: sigue habiendo a lo más cuatro tiles (la cifra nueva va en la tira, no en otro tile).
    expect(find(section.kpis, (element) => element.type === KpiCard).length).toBeLessThanOrEqual(4)
  })

  it("sin equipos vencidos no hay cifra de vencidos, y sin flota:view tampoco", async () => {
    getFleetDashboardSnapshot.mockResolvedValue({ activeVehicles: 12, within30: 2, expired: 0 })
    const withoutExpired = domainSectionOf(await FleetSection(props("flota:view"))).props as unknown as { summary: Element }
    expect((withoutExpired.summary.props as { stats: unknown[] }).stats).toEqual([])

    getFleetDashboardSnapshot.mockResolvedValue({ activeVehicles: 12, within30: 2, expired: 4 })
    const withoutFleet = domainSectionOf(await FleetSection(props("combustibles:view"))).props as unknown as { summary: Element }
    expect((withoutFleet.summary.props as { stats: Array<{ key: string }> }).stats.map((stat) => stat.key)).not.toContain("equipos-vencidos")
  })

  it("sin vehículos ni cargas los tiles dicen qué falta; si la fuente falló conservan la cifra", async () => {
    const empty = sectionOf(await FleetSection(props("flota:view", "combustibles:view")))
    const byLabel = (kpis: unknown, label: string) => find(kpis, (element) => element.type === KpiCard && element.props.label === label)[0]!

    expect(byLabel(empty.kpis, "Vehículos activos").props.empty).toMatchObject({ message: "Aún no hay vehículos activos" })
    expect(byLabel(empty.kpis, "Litros (6 meses)").props.empty).toMatchObject({ message: "Sin cargas registradas en 6 meses" })

    // Un cero por falla de la consulta no es "aún no hay": el banner de degradación lo avisa.
    getFleetDashboardSnapshot.mockRejectedValue(new Error("boom"))
    const degraded = sectionOf(await FleetSection(props("flota:view")))
    expect(byLabel(degraded.kpis, "Vehículos activos").props.empty).toBeUndefined()
  })
})
