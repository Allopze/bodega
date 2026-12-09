/**
 * Contratos de la Tanda 3 (Paso 0) contra la migración 0419 real: «No operar»
 * (`openEquipmentHold` / `releaseEquipmentHold`), la compuerta del plan de
 * izaje y las sustancias por puesto. Fijan lo que usan las líneas 3-A, 3-B,
 * 3-C, 3-E y 3-F.
 */
import path from "node:path"
import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest"
import { migratePGlite } from "@/lib/testing/pglite-migrate"
import * as schema from "@/db/schema"

const pg = new PGlite()
const inMemoryDb = drizzle(pg, { schema })
const testGlobal = globalThis as typeof globalThis & { __db?: typeof inMemoryDb }
// @ts-expect-error PGlite is compatible at runtime
testGlobal.__db = inMemoryDb

vi.mock("@/db", () => ({
  get db() {
    return testGlobal.__db
  },
}))

await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))

const { openEquipmentHold, releaseEquipmentHold, getOpenEquipmentHold, EquipmentHoldError } = await import("@/lib/services/prevention-equipment-holds")
const { getLiftingPlanGaps, assertLiftingPlanReady, liftingUtilizationPct, LiftingPlanIncompleteError } = await import("@/lib/services/prevention-lifting")
const { listSubstancesForPosition } = await import("@/lib/services/prevention-substances")

afterAll(async () => {
  delete testGlobal.__db
  await pg.close()
})

beforeAll(async () => {
  await inMemoryDb.insert(schema.worksites).values({ id: "ws-1", name: "Faena A", code: "FA", isActive: true })
  await inMemoryDb.insert(schema.users).values({ id: "u-prev", name: "Prevencionista", email: "prev@example.test", hashedPassword: "x" })
  await inMemoryDb.insert(schema.fuelEquipmentTypes).values({ id: "fet-test", slug: "grua-test", name: "Grúa prueba" }).onConflictDoNothing()
  await inMemoryDb.insert(schema.fuelVehicles).values({ id: "veh-1", plate: "GRUA11", type: "camion", equipmentTypeId: "fet-test", worksiteId: "ws-1" })
})

describe("openEquipmentHold / releaseEquipmentHold", () => {
  it("abre un solo paro por equipo y lo libera con nota", async () => {
    const first = await openEquipmentHold(inMemoryDb as never, {
      vehicleId: "veh-1", worksiteId: "ws-1", source: "inspection_finding", sourceRef: "find-1",
      reason: "Frenos sin respuesta en el chequeo", heldByUserId: "u-prev",
    })
    expect(first.created).toBe(true)

    const second = await openEquipmentHold(inMemoryDb as never, {
      vehicleId: "veh-1", worksiteId: "ws-1", source: "imminent_risk", sourceRef: "irk-1",
      reason: "Riesgo grave e inminente declarado", heldByUserId: "u-prev",
    })
    expect(second.created).toBe(false)
    expect(second.hold.id).toBe(first.hold.id)

    await expect(releaseEquipmentHold(inMemoryDb as never, { holdId: first.hold.id, releasedByUserId: "u-prev", releaseNote: "ok" }))
      .rejects.toBeInstanceOf(EquipmentHoldError)
    const released = await releaseEquipmentHold(inMemoryDb as never, { holdId: first.hold.id, releasedByUserId: "u-prev", releaseNote: "Frenos reparados por Mantención" })
    expect(released.releasedAt).not.toBeNull()
    expect(await getOpenEquipmentHold("veh-1", inMemoryDb as never)).toBeNull()

    await expect(releaseEquipmentHold(inMemoryDb as never, { holdId: first.hold.id, releasedByUserId: "u-prev", releaseNote: "Segunda liberación" }))
      .rejects.toBeInstanceOf(EquipmentHoldError)
    // Liberado, se puede volver a detener.
    const again = await openEquipmentHold(inMemoryDb as never, {
      vehicleId: "veh-1", worksiteId: "ws-1", source: "manual", sourceRef: null, reason: "Paro manual de prueba", heldByUserId: "u-prev",
    })
    expect(again.created).toBe(true)
  })
})

describe("plan de izaje", () => {
  it("calcula la utilización sobre la capacidad de tabla", () => {
    expect(liftingUtilizationPct({ loadWeightKg: 800, riggingWeightKg: 100, chartCapacityKg: 1200 })).toBe(75)
    expect(liftingUtilizationPct({ loadWeightKg: 800, riggingWeightKg: 0, chartCapacityKg: 0 })).toBeNull()
  })

  it("sin plan no se puede habilitar el permiso", async () => {
    expect(await getLiftingPlanGaps("permit-sin-plan", inMemoryDb as never)).toEqual(["falta el plan de izaje"])
    await expect(assertLiftingPlanReady("permit-sin-plan", inMemoryDb as never)).rejects.toBeInstanceOf(LiftingPlanIncompleteError)
  })
})

describe("listSubstancesForPosition", () => {
  it("devuelve sólo las sustancias vigentes del puesto, por nombre", async () => {
    await inMemoryDb.insert(schema.workerPositions).values([
      { id: "wp-mec", code: "MEC", name: "Mecánico", normalizedKey: "mecanico t3" },
      { id: "wp-cond", code: "COND", name: "Conductor", normalizedKey: "conductor t3" },
    ])
    await inMemoryDb.insert(schema.preventionHazardousSubstances).values([
      { id: "sub-1", name: "Thinner", hazardClasses: ["inflamable"], unNumber: "UN1263", createdByUserId: "u-prev" },
      { id: "sub-2", name: "Bencina blanca", hazardClasses: ["inflamable"], unNumber: "2796", createdByUserId: "u-prev" },
      { id: "sub-3", name: "Desengrasante retirado", status: "retirada", createdByUserId: "u-prev" },
    ])
    await inMemoryDb.insert(schema.preventionSubstancePositions).values([
      { substanceId: "sub-1", workerPositionId: "wp-mec" },
      { substanceId: "sub-2", workerPositionId: "wp-mec" },
      { substanceId: "sub-3", workerPositionId: "wp-mec" },
      { substanceId: "sub-1", workerPositionId: "wp-cond" },
    ])
    const mec = await listSubstancesForPosition("wp-mec", inMemoryDb as never)
    expect(mec.map((substance) => substance.name)).toEqual(["Bencina blanca", "Thinner"])
    expect(await listSubstancesForPosition("wp-sin-nada", inMemoryDb as never)).toEqual([])
  })
})
