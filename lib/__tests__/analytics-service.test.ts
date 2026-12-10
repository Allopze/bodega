import { beforeEach, describe, expect, it, vi } from "vitest"
import type { Session } from "next-auth"

let selectCallCount = 0
const selectResults: Array<{ data: unknown[] }> = []
const selectProjections: unknown[] = []

function createChain(data: unknown[] = []) {
  const chain: Record<string, unknown> = {}
  chain.from = vi.fn(() => chain)
  chain.innerJoin = vi.fn(() => chain)
  chain.leftJoin = vi.fn(() => chain)
  chain.where = vi.fn(() => chain)
  chain.groupBy = vi.fn(() => chain)
  chain.orderBy = vi.fn(() => chain)
  chain.limit = vi.fn(() => chain)
  chain.then = (resolve: (value: unknown[]) => void, reject?: (error: unknown) => void) =>
    Promise.resolve(data).then(resolve, reject)
  return chain
}

vi.mock("@/db", () => ({
  db: {
    select: (projection: unknown) => {
      selectProjections.push(projection)
      const idx = selectCallCount++
      return createChain(selectResults[idx]?.data ?? [])
    },
    selectDistinctOn: (_columns: unknown, projection: unknown) => {
      selectProjections.push(projection)
      const idx = selectCallCount++
      return createChain(selectResults[idx]?.data ?? [])
    },
  },
}))

vi.mock("@/lib/auth/scope", () => ({
  isGlobalRole: vi.fn(),
  visibleWorksiteIds: vi.fn(),
}))

// Los umbrales del tablero viven en `system_settings`; el test mide las
// consultas del tablero, no las tres lecturas del ajuste. Se fijan en los
// defaults para que el conteo de `select` siga siendo el del servicio.
vi.mock("@/lib/settings/analytics", () => ({
  DEFAULT_ANALYTICS_SETTINGS: {
    vehicleMonthlyAnomalyAmount: 5_000_000,
    supplierConcentrationPct: 60,
    eppRecurringDeliveryCount: 3,
  },
  getAnalyticsSettings: vi.fn(async () => ({
    vehicleMonthlyAnomalyAmount: 5_000_000,
    supplierConcentrationPct: 60,
    eppRecurringDeliveryCount: 3,
  })),
}))

import { getAnalyticsDashboard, getPurchasingFinancialSummary, normalizeAnalyticsFilters } from "@/lib/services/analytics"
import { isGlobalRole, visibleWorksiteIds } from "@/lib/auth/scope"
import { buildDataGaps } from "@/lib/services/analytics-module/helpers"

const mockIsGlobalRole = vi.mocked(isGlobalRole)
const mockVisibleWorksiteIds = vi.mocked(visibleWorksiteIds)

function makeSession(overrides?: Partial<Session["user"]>): Session {
  return {
    user: {
      id: "user-1",
      name: "Test User",
      email: "test@example.com",
      permissions: ["analytics:view", "combustibles:view", "combustibles:view_costs"],
      roles: ["administrador"],
      worksiteIds: ["ws-1"],
      ...overrides,
    },
    expires: new Date(Date.now() + 86400000).toISOString(),
  } as Session
}

beforeEach(() => {
  vi.clearAllMocks()
  selectCallCount = 0
  selectResults.length = 0
  selectProjections.length = 0
  mockIsGlobalRole.mockReturnValue(true)
  mockVisibleWorksiteIds.mockReturnValue([])
})

describe("normalizeAnalyticsFilters", () => {
  it("defaults to the last 30 days ending today (30 calendar days, today included)", () => {
    const filters = normalizeAnalyticsFilters({}, new Date("2026-06-26T12:00:00Z"))
    expect(filters).toEqual({
      fromDate: "2026-05-28",
      toDate: "2026-06-26",
    })
  })

  it("measures 'today' as the Chilean civil day, not the server's UTC day", () => {
    // 21:30 del 26 de junio en Chile (UTC-4 en invierno) ya es el 27 en UTC.
    const filters = normalizeAnalyticsFilters({}, new Date("2026-06-27T01:30:00Z"))
    expect(filters).toEqual({
      fromDate: "2026-05-28",
      toDate: "2026-06-26",
    })
  })

  it("only fills the bound that is missing", () => {
    const now = new Date("2026-06-26T12:00:00Z")
    expect(normalizeAnalyticsFilters({ fromDate: "2026-01-01" }, now)).toEqual({ fromDate: "2026-01-01", toDate: "2026-06-26" })
    expect(normalizeAnalyticsFilters({ toDate: "2026-03-31" }, now)).toEqual({ fromDate: "2026-05-28", toDate: "2026-03-31" })
  })

  it("keeps explicit date and entity filters", () => {
    const filters = normalizeAnalyticsFilters({
      fromDate: "2026-01-01",
      toDate: "2026-03-31",
      worksiteId: "ws-1",
      supplierId: "sup-1",
      vehicleId: "veh-1",
      requestType: "epp",
    })
    expect(filters).toEqual({
      fromDate: "2026-01-01",
      toDate: "2026-03-31",
      worksiteId: "ws-1",
      supplierId: "sup-1",
      vehicleId: "veh-1",
      requestType: "epp",
    })
  })
})

describe("buildDataGaps", () => {
  const vehicle = {
    id: "veh-1",
    plate: "AA-BB-11",
    type: "camioneta",
    totalFuelAmount: 100_000,
    totalLiters: 80,
    loadCount: 2,
    lastOdometerReading: 10_000,
    lastHourMeterReading: null,
  }

  it("identifica lecturas de medidor faltantes", () => {
    expect(buildDataGaps([vehicle])).toEqual([])
    expect(buildDataGaps([{ ...vehicle, lastOdometerReading: null }])).toContain("No hay lecturas de kilometraje u horómetro en las cargas de combustible del período.")
  })
})

describe("getAnalyticsDashboard", () => {
  it("does not query fuel cost aggregates for an analytics-only custom role", async () => {
    const data = await getAnalyticsDashboard(makeSession({ permissions: ["analytics:view"] }), {
      fromDate: "2026-06-01",
      toDate: "2026-06-30",
    })

    // 10 consultas del tablero + el conteo de trabajadores con entrega de EPP.
    expect(selectCallCount).toBe(11)
    expect(data.kpis).toMatchObject({ fuelLiters: 0, fuelLoadCount: 0 })
    expect(data.spendByModule.some((row) => row.module === "Combustible")).toBe(false)
    expect(data.vehicleCosts).toEqual([])
  })

  it("combines purchasing and fuel into executive KPIs and cross-module rankings", async () => {
    selectResults.push(
      { data: [{ totalAmount: 1_200_000, orderCount: 4, averageOrderAmount: 300_000 }] },
      { data: [{ totalAmount: 900_000 }] },
      { data: [{ totalAmount: 420_000, loadCount: 7, totalLiters: 350 }] },
      { data: [{ totalAmount: 300_000 }] },
      { data: [{ pendingApprovals: 2 }] },
      { data: [
        { month: "2026-06", module: "Compras", totalAmount: 1_200_000 },
      ] },
      { data: [
        { month: "2026-06", module: "Combustible", totalAmount: 420_000 },
      ] },
      { data: [
        { module: "EPP", totalAmount: 700_000 },
        { module: "Repuestos", totalAmount: 500_000 },
      ] },
      { data: [{ module: "Combustible", totalAmount: 420_000 }] },
      { data: [
        { id: "sup-1", name: "Proveedor A", module: "Compras", totalAmount: 1_200_000, count: 4 },
      ] },
      { data: [
        { id: "fuel-sup-1", name: "Copec", module: "Combustible", totalAmount: 420_000, count: 7 },
      ] },
      { data: [{ id: "ws-1", name: "Faena Norte", module: "Compras", totalAmount: 1_200_000 }] },
      { data: [{ id: "ws-1", name: "Faena Norte", module: "Combustible", totalAmount: 420_000 }] },
      { data: [{ id: "veh-1", plate: "AA-BB-11", type: "camioneta", totalFuelAmount: 420_000, totalLiters: 350, loadCount: 7 }] },
      { data: [
        { productId: "prod-2", productName: "Casco", sku: "EPP-002", totalOut: 18, movementCount: 6 },
      ] },
      { data: [
        { productId: "prod-2", productName: "Casco", workerName: "Ada Lovelace", worksiteName: "Faena Norte", totalQty: 5, deliveryCount: 3 },
      ] },
      { data: [
        { id: "oc-1", code: "OC-001", worksiteName: "Faena Norte", supplierName: "Proveedor A", totalAmount: 1_200_000, issuedAt: "2026-06-01T00:00:00Z" },
      ] },
    )

    const data = await getAnalyticsDashboard(makeSession(), {
      fromDate: "2026-06-01",
      toDate: "2026-06-30",
    })

    expect(data.kpis.totalSpend).toBe(1_620_000)
    expect(data.kpis.previousTotalSpend).toBe(1_200_000)
    expect(data.kpis.spendVariationPct).toBe(35)
    expect(data.kpis.purchaseOrderCount).toBe(4)
    expect(data.spendByModule).toEqual([
      { module: "EPP", totalAmount: 700_000 },
      { module: "Repuestos", totalAmount: 500_000 },
      { module: "Combustible", totalAmount: 420_000 },
    ])
    // C-10: la tendencia siempre son 12 meses que terminan en el mes de `hasta`.
    expect(data.spendByMonth).toHaveLength(12)
    // C-4: sin transacciones ni cobertura del proveedor, un mes no tiene «0 combustible»: es un hueco (null).
    expect(data.spendByMonth[0]).toEqual({ month: "2025-07", purchasingAmount: 0, fuelAmount: null, totalAmount: 0, partial: false })
    expect(data.spendByMonth.at(-1)).toEqual({ month: "2026-06", purchasingAmount: 1_200_000, fuelAmount: 420_000, totalAmount: 1_620_000, partial: false })
    expect(data.kpis.fuelAmount).toBe(420_000)
    expect(data.topSuppliers[0]).toMatchObject({ name: "Proveedor A", totalAmount: 1_200_000 })
    expect(data.topWorksites[0]).toMatchObject({ name: "Faena Norte", totalAmount: 1_620_000 })
    expect(data.vehicleCosts[0]).toMatchObject({ plate: "AA-BB-11", totalFuelAmount: 420_000 })
    expect(data.alerts).toEqual(expect.arrayContaining([
      expect.objectContaining({
        type: "proveedor_concentrado",
        severity: "medium",
        module: "Proveedores",
      }),
    ]))
    // El stock mínimo se retiró: Analítica ya no consulta ni alerta quiebres.
    expect(data.alerts.some((alert) => alert.type === "stock_bajo")).toBe(false)
    expect(data).not.toHaveProperty("stockRisks")
  })

  it("adds fuel costs and meter readings to vehicle analytics", async () => {
    selectResults.push(
      { data: [{ totalAmount: 0, orderCount: 0, averageOrderAmount: 0 }] },
      { data: [{ totalAmount: 0 }] },
      { data: [{ totalAmount: 100_000, loadCount: 2, totalLiters: 80 }] },
      { data: [{ totalAmount: 0 }] },
      { data: [{ pendingApprovals: 0 }] },
      { data: [] },
      { data: [{ month: "2026-06", module: "Combustible", totalAmount: 100_000 }] },
      { data: [] },
      { data: [{ module: "Combustible", totalAmount: 100_000 }] },
      { data: [] },
      { data: [] },
      { data: [] },
      { data: [] },
      { data: [
        {
          id: "veh-1",
          plate: "AA-BB-11",
          type: "camioneta",
          totalFuelAmount: 100_000,
          totalLiters: 80,
          loadCount: 2,
        },
      ] },
      { data: [] },
      { data: [] },
      { data: [] },
      // Trabajadores con entrega de EPP y cobertura del proveedor (C-4); la última lectura de medidor se consulta después del lote.
      { data: [] },
      { data: [] },
      { data: [
        { vehicleId: "veh-1", meterType: "odometer", value: 12_500 },
        { vehicleId: "veh-1", meterType: "hour_meter", value: 440 },
      ] },
    )

    const data = await getAnalyticsDashboard(makeSession(), {
      fromDate: "2026-06-01",
      toDate: "2026-06-30",
      vehicleId: "veh-1",
    })

    expect(data.vehicleCosts[0]).toMatchObject({
      plate: "AA-BB-11",
      totalFuelAmount: 100_000,
      totalLiters: 80,
      loadCount: 2,
      lastOdometerReading: 12_500,
      lastHourMeterReading: 440,
    })
    expect(data.dataGaps.join(" ")).not.toContain("no registran kilometraje")
  })

  it("uses no-rows predicates for scoped users without visible worksites", async () => {
    mockIsGlobalRole.mockReturnValue(false)
    mockVisibleWorksiteIds.mockReturnValue([])

    for (let i = 0; i < 17; i++) selectResults.push({ data: [] })

    const data = await getAnalyticsDashboard(makeSession({ roles: ["solicitante_faena"], worksiteIds: [] }), {
      fromDate: "2026-06-01",
      toDate: "2026-06-30",
    })

    expect(data.kpis.totalSpend).toBe(0)
    expect(data.alerts).toContainEqual(expect.objectContaining({
      type: "sin_datos",
      severity: "low",
    }))
  })
})

describe("getPurchasingFinancialSummary", () => {
  it("consulta sólo los cuatro agregados financieros de compras", async () => {
    selectResults.push(
      { data: [{ totalAmount: 1_200_000, orderCount: 4, averageOrderAmount: 300_000 }] },
      { data: [{ totalAmount: 900_000 }] },
      { data: [{ module: "EPP", totalAmount: 700_000 }] },
      { data: [{ id: "sup-1", name: "Proveedor A", module: "Compras", totalAmount: 1_200_000, count: 4 }] },
    )

    const data = await getPurchasingFinancialSummary(makeSession({ permissions: ["purchasing:view"] }), {
      fromDate: "2026-06-01",
      toDate: "2026-06-30",
    })

    expect(selectCallCount).toBe(4)
    expect(data.kpis).toMatchObject({ totalSpend: 1_200_000, purchaseOrderCount: 4, averageOrderAmount: 300_000 })
    expect(data.spendByModule).toEqual([{ module: "EPP", totalAmount: 700_000 }])
    expect(data.topSuppliers).toEqual([expect.objectContaining({ id: "sup-1", totalAmount: 1_200_000 })])
  })

  it("rechaza antes de consultar sin purchasing:view", async () => {
    await expect(getPurchasingFinancialSummary(makeSession({ permissions: ["analytics:view"] }))).rejects.toThrow("No autorizado")
    expect(selectCallCount).toBe(0)
  })
})
