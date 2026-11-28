import { beforeEach, describe, expect, it, vi } from "vitest"
import type { Session } from "next-auth"

const mocks = vi.hoisted(() => ({
  hub: vi.fn(),
  breakdown: vi.fn(),
  fuelPending: vi.fn(),
  sourceHealth: vi.fn(),
  tae: vi.fn(),
  loggerError: vi.fn(),
  can: vi.fn(),
}))

vi.mock("next/navigation", () => ({ redirect: vi.fn() }))
vi.mock("@/lib/auth/can", () => ({
  requireAuth: vi.fn(async () => ({ user: { id: "u1", permissions: [] } }) as unknown as Session),
  can: (...args: unknown[]) => mocks.can(...args),
  canAny: vi.fn(() => true),
  isGlobalRole: vi.fn(() => true),
}))
vi.mock("@/lib/combustibles/inbox/queries", () => ({ getFuelInboxPendingForSession: mocks.fuelPending }))
vi.mock("@/lib/combustibles/tae-copec-reconciliation", () => ({ getTaeCopecReconciliation: mocks.tae }))
vi.mock("@/lib/services/operational-control-sources", () => ({ getOperationalSourceHealth: mocks.sourceHealth }))
vi.mock("@/lib/services/contracts/contract-costs", () => ({
  getContractCostBreakdown: mocks.breakdown,
  contractVehicleIds: () => new Set<string>(),
}))
vi.mock("@/lib/services/operational-control", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/services/operational-control")>()),
  getOperationalControlHub: mocks.hub,
}))
vi.mock("@/lib/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: mocks.loggerError } }))

const { default: Page } = await import("./page")

const hub = {
  period: { from: "2026-08-01", to: "2026-10-31" },
  attention: { stoppedVehicles: null, fleetDocuments: null, workOrders: null },
  degradedSources: [],
  assets: [],
  metrics: { availabilityPercent: null, stateCoveragePercent: null, workshopHours: null, mttrHours: null },
  permissions: {
    canViewFleet: false, canViewInspections: false, canViewCapa: false, canViewFuel: true, canViewCosts: false,
    canViewServiceEquipment: false, canViewWorkOrders: false, canViewPurchaseCosts: false, canViewMaintenance: false,
  },
  gpsCross: {
    totalVehicles: 0, reporting24h: 0, withoutReport24h: 0, byProvider: { onway: 0, wialon: 0, both: 0 }, meterMismatches: 0,
    fuelPerformance: { calculated: 0, insufficient: 0 }, maintenance: { overdue: 0, upcoming: 0, estimated: 0 },
    purchases: { calculated: 0, insufficient: 0 }, prevention: { overdueCapaAssets: 0, overdueCapaTotal: 0, operatingWithOverdueCapa: 0 },
  },
}

beforeEach(() => {
  vi.clearAllMocks()
  mocks.can.mockImplementation((_session: unknown, permission: string) => permission === "combustibles:view" || permission === "combustibles:tae_view")
  mocks.hub.mockResolvedValue(hub)
  mocks.breakdown.mockResolvedValue({ worksites: [], availability: { fuel: false, purchases: false }, contractOptions: [], windows: [] })
  mocks.fuelPending.mockResolvedValue(null)
  mocks.sourceHealth.mockResolvedValue(null)
  mocks.tae.mockResolvedValue({ summary: null })
})

describe("/control-operacional: fuentes que fallan", () => {
  it("PAN-12: deja un log por cada consulta de combustible que se traga", async () => {
    mocks.fuelPending.mockRejectedValue(new Error("inbox caída"))
    mocks.sourceHealth.mockRejectedValue(new Error("fuentes caídas"))
    mocks.tae.mockRejectedValue(new Error("tae caída"))

    await Page({ searchParams: Promise.resolve({}) })

    const messages = mocks.loggerError.mock.calls.map((call) => String(call[0]))
    expect(messages).toHaveLength(3)
    expect(messages.some((message) => message.includes("por revisar"))).toBe(true)
    expect(messages.some((message) => message.includes("fuentes de combustible"))).toBe(true)
    expect(messages.some((message) => message.includes("Copec"))).toBe(true)
  })

  it("PAN-7: un rango de siglos cae al período por defecto en vez de consultar el hub con él", async () => {
    await Page({ searchParams: Promise.resolve({ desde: "0001-01-01", hasta: "9999-12-31" }) })

    const [, period] = mocks.hub.mock.calls[0]!
    expect(period.from > "2000-01-01").toBe(true)
    expect(period.to < "9999-01-01").toBe(true)
  })
})
