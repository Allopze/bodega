import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import { eq } from "drizzle-orm"
import type { Session } from "next-auth"
import path from "node:path"
import { beforeAll, describe, expect, it, vi } from "vitest"
import * as schema from "@/db/schema"
import type { DB } from "@/db"
import { migratePGlite } from "@/lib/testing/pglite-migrate"
import { daysAgo, IDS, seedMantFixtures } from "./mantencion-sync-fixtures"

/**
 * Cargadores del Resumen de la ficha con el camión (2026-12-31) contra Postgres de verdad: el avance hacia la próxima preventiva, la última
 * posición con el alcance de Monitoreo GPS y lo que recibe «Nueva orden» según quién mira.
 */

const pg = new PGlite()
const testDb = drizzle(pg, { schema }) as unknown as DB
const testGlobal = globalThis as typeof globalThis & { __db?: DB }
testGlobal.__db = testDb

vi.mock("@/db", () => ({
  get db() { return testGlobal.__db },
  get Tx() { return undefined },
}))

const { getUserRbacById } = await import("@/lib/auth/rbac")
const { loadFichaMaintenance, loadFichaPosition } = await import("@/lib/services/vehicle-ficha-summary")
const { loadNewOrderProps } = await import("@/app/(app)/flota/[id]/_ficha/new-order")

async function sessionOf(userId: string): Promise<Session> {
  const rbac = await getUserRbacById(userId, true)
  if (!rbac) throw new Error(`Sin RBAC para ${userId}`)
  return {
    expires: new Date(Date.now() + 3_600_000).toISOString(),
    user: { id: rbac.id, name: rbac.name, email: rbac.email, permissions: rbac.permissions, worksiteIds: rbac.worksiteIds, isGlobal: rbac.isGlobal, roles: rbac.roles },
  } as unknown as Session
}

beforeAll(async () => {
  await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))
  await seedMantFixtures(testDb)
})

const OPERATIVE = { operationalStatus: "operativo", isActive: true }

describe("avance hacia la próxima preventiva", () => {
  const profile = (values: Record<string, unknown>) => testDb.update(schema.mantEquipmentProfiles).set(values as never).where(eq(schema.mantEquipmentProfiles.vehicleId, IDS.truckBio))
  const load = async (userId: string = IDS.jefe, hasProfile = true) => loadFichaMaintenance(await sessionOf(userId), IDS.truckBio, hasProfile)
  const reading = { initialReading: 12_300, initialReadingDate: daysAgo(5) }
  const covered = {
    priorPreventiveDate: daysAgo(40), priorPreventiveReading: 10_050, priorPreventiveInterval: 10_000, priorPreventiveMilestone: 10_000,
    priorPreventiveEvidence: "Factura 1", priorPreventiveDeclaredBy: IDS.jefe, priorPreventiveDeclaredAt: new Date().toISOString(),
  }

  it("va de la última cubierta a la que toca, con la lectura y su fecha", async () => {
    await profile({ ...reading, ...covered })
    expect(await load()).toMatchObject({
      inPlan: true, unit: "km", status: { state: "al_dia", remaining: 7_700 },
      progress: { from: 10_000, current: 12_300, currentDate: daysAgo(5), next: 20_000 },
    })
  })

  it("una lectura menor que la última cubierta (dato heredado) no deja la barra en negativo", async () => {
    await profile({ ...covered, initialReading: 9_400, initialReadingDate: daysAgo(5) })
    const { progress } = await load()
    expect(progress!.from).toBeLessThanOrEqual(progress!.current)
    expect(progress!.from).toBeLessThan(progress!.next)
  })

  it("sin lectura no hay avance que dibujar; fuera del plan o de su faena, tampoco plan", async () => {
    await profile({ initialReading: null, initialReadingDate: null, ...Object.fromEntries(Object.keys(covered).map((key) => [key, null])) })
    expect(await load()).toMatchObject({ inPlan: true, progress: null })
    expect(await load(IDS.jefe, false)).toMatchObject({ inPlan: false, status: null, progress: null })
    expect(await load(IDS.adminCho)).toMatchObject({ inPlan: false, status: null, progress: null })
  })
})

describe("última posición", () => {
  const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString()
  const position = (id: string, provider: string, minutes: number, extra: Record<string, unknown> = {}) => ({
    id, provider, externalDeviceId: id, externalGroupId: "g", vehicleId: IDS.truckBio, worksiteId: IDS.wsBio, sourcePlate: "RBYD-98", normalizedPlate: "RBYD98",
    // Lota, Región del Biobío.
    latitude: -37.0899, longitude: -73.1577, speedKph: 42.4, headingDegrees: 90, ignition: true, sourceStatus: "GPS",
    gpsReportedAt: minutesAgo(minutes), observedAt: minutesAgo(minutes), syncRunId: "run-1", ...extra,
  })

  beforeAll(async () => {
    await testDb.insert(schema.fleetGpsSyncRuns).values({ id: "run-1", status: "success" } as never)
  })

  it("sin GPS vinculado no hay tarjeta", async () => {
    expect(await loadFichaPosition(await sessionOf(IDS.jefe), IDS.truckBio)).toBeNull()
  })

  it("es la más reciente de las fuentes, con el lugar en palabras; quien no alcanza la faena no la recibe", async () => {
    await testDb.insert(schema.fleetGpsLatestPositions).values([position("p-1", "onway", 3), position("p-2", "wialon", 90, { speedKph: 0, latitude: -33.45, longitude: -70.66 })] as never)
    const seen = await loadFichaPosition(await sessionOf(IDS.jefe), IDS.truckBio)
    expect(seen).toMatchObject({ stale: false, ignition: true, speedKph: 42.4, latitude: -37.0899, longitude: -73.1577 })
    expect(seen!.place).toContain("Lota")
    expect(await loadFichaPosition(await sessionOf(IDS.adminCho), IDS.truckBio)).toBeNull()
  })

  it("sin reportes hace más de 15 minutos se marca atrasada, y un encendido que la fuente no informa no se inventa", async () => {
    await testDb.delete(schema.fleetGpsLatestPositions)
    await testDb.insert(schema.fleetGpsLatestPositions).values(position("p-3", "wialon", 45, { sourceStatus: "ignition_unknown" }) as never)
    expect(await loadFichaPosition(await sessionOf(IDS.jefe), IDS.truckBio)).toMatchObject({ stale: true, ignition: null })
  })
})

describe("lo que recibe «Nueva orden»", () => {
  it("quien gestiona sus faenas: este equipo, todos los mecánicos y los de su faena", async () => {
    const props = await loadNewOrderProps(await sessionOf(IDS.adminBio), IDS.truckBio, OPERATIVE)
    expect(props).toMatchObject({ defaultVehicleId: IDS.truckBio, equipment: [{ id: IDS.truckBio, tracked: false }] })
    expect(props!.mechanics!.map((mechanic) => mechanic.id)).toContain(IDS.mecCho)
    expect(props!.worksiteMechanics!.map((mechanic) => mechanic.id).sort()).toEqual([IDS.mecBio, IDS.mecBio2].sort())
  })

  it("no la recibe quien no puede pedirla, quien es de otra faena ni nadie si el equipo está de baja", async () => {
    expect(await loadNewOrderProps(await sessionOf(IDS.plain), IDS.truckBio, OPERATIVE)).toBeNull()
    expect(await loadNewOrderProps(await sessionOf(IDS.adminCho), IDS.truckBio, OPERATIVE)).toBeNull()
    expect(await loadNewOrderProps(await sessionOf(IDS.adminBio), IDS.truckBio, { operationalStatus: "baja", isActive: false })).toBeNull()
  })
})
