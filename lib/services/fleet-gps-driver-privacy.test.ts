import { beforeEach, describe, expect, it, vi } from "vitest"
import type { Session } from "next-auth"

const state = vi.hoisted(() => ({ rows: [] as Array<Record<string, unknown>> }))

// `loadRawPositions` es una cadena `select().from().innerJoin()...orderBy()` que se espera como promesa.
vi.mock("@/db", () => {
  const chain: Record<string, unknown> = new Proxy(() => undefined, {
    get: (_target, property) => property === "then"
      ? (resolve: (rows: unknown) => unknown) => resolve(state.rows)
      : chain,
    apply: () => chain,
  }) as never
  return { db: chain }
})
vi.mock("@/lib/auth/scope", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/auth/scope")>()),
  worksiteScopeSql: () => undefined,
}))

const { getFleetGpsMonitoring } = await import("./fleet-gps")

const row = {
  id: "pos-1", provider: "onway", externalDeviceId: "dev-1", vehicleId: "v1", plate: "AB1234", code: "KA-1", brand: null, model: null,
  typeName: "Camión", worksiteName: "Faena Norte", latitude: -33.4, longitude: -70.6, speedKph: 0, headingDegrees: 0, ignition: false,
  sourceStatus: null, gpsReportedAt: new Date().toISOString(), metersReportedAt: null, gprsReportedAt: null, gpsStatus: null, gprsStatus: null,
  movementState: null, odometer: null, hourMeter: null, fuelLevel: null, driverMappingId: "mapping-secreto", driverFirstName: "Ana",
  driverLastName: "Pérez", driverWorksiteId: "ws-1", observedAt: new Date().toISOString(),
}

const session = (permissions: string[]) => ({
  user: { id: "u1", isGlobal: true, roles: [], worksiteIds: [], permissions },
  expires: "2099-01-01",
}) as unknown as Session

beforeEach(() => { state.rows = [row] })

describe("getFleetGpsMonitoring: id del conductor (FLO-4)", () => {
  it("sin flota:view_gps_driver ni el nombre ni el id seudónimo llegan al cliente", async () => {
    const { positions } = await getFleetGpsMonitoring(session(["flota:view"]))

    expect(positions).toHaveLength(1)
    expect(positions[0]!.driverName).toBeNull()
    expect(positions[0]).not.toHaveProperty("driverMappingId")
    expect(JSON.stringify(positions)).not.toContain("mapping-secreto")
  })

  it("con flota:view_gps_driver sí ve al conductor", async () => {
    const { positions } = await getFleetGpsMonitoring(session(["flota:view", "flota:view_gps_driver"]))

    expect(positions[0]!.driverName).toBe("Ana Pérez")
  })
})
