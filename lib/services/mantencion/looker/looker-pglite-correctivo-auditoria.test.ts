/**
 * Correctivo: regresiones de la auditoría UI (UI-PAN-40 y UI-PAN-30) y el equipo trasladado de faena (UI-PAN-30).
 */
import { PGlite } from "@electric-sql/pglite"
import { eq } from "drizzle-orm"
import { drizzle } from "drizzle-orm/pglite"
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest"
import * as schema from "@/db/schema"
import type { DB } from "@/db"
import { migratePGlite } from "@/lib/testing/pglite-migrate"
import { SNAP, U, V, WS, correctiveTab, seedLookerBase } from "@/lib/__tests__/mantencion-looker-fixtures"

const pg = new PGlite()
const testDb = drizzle(pg, { schema }) as unknown as DB
const testGlobal = globalThis as typeof globalThis & { __db?: DB }
testGlobal.__db = testDb

vi.mock("@/db", () => ({
  get db() { return testGlobal.__db },
  get Tx() { return undefined },
}))

const { controlledEquipmentIds } = await import("@/lib/services/mantencion/looker/filters")

beforeAll(async () => {
  await migratePGlite(pg, "db/migrations")
  await seedLookerBase(testDb, new Date().toISOString())
})

describe("Correctivo · regresiones de la auditoría UI (UI-PAN-40, UI-PAN-30)", () => {
  // Fixtures propios de este bloque: se borran al final, así no mueven los conteos de las demás suites del tablero.
  const BAJA = "v-looker-baja"
  const SIN_TIPO = "ot-looker-sin-tipo"
  const BAJA_OT = "ot-looker-baja"
  const OCT_TAB = { desde: "2026-10-01", hasta: "2026-10-31" }

  beforeAll(async () => {
    await testDb.insert(schema.fuelVehicles).values({ id: BAJA, code: "KA-BAJA", plate: "BAJA-01", type: "Camión", equipmentTypeId: "fet-looker", worksiteId: WS, model: "R450", year: 2021, brand: "Scania", isActive: false })
    await testDb.insert(schema.mantEquipmentProfiles).values({ vehicleId: BAJA, brandId: "b-looker" })
  })

  afterAll(async () => {
    await testDb.delete(schema.mantWorkOrders).where(eq(schema.mantWorkOrders.id, SIN_TIPO))
    await testDb.delete(schema.mantWorkOrders).where(eq(schema.mantWorkOrders.id, BAJA_OT))
    await testDb.delete(schema.mantEquipmentProfiles).where(eq(schema.mantEquipmentProfiles.vehicleId, BAJA))
    await testDb.delete(schema.fuelVehicles).where(eq(schema.fuelVehicles.id, BAJA))
  })

  it("una OT sin tipo con reparación y mantención no es correctiva, igual que en «Hoy» (UI-PAN-40)", async () => {
    const before = await correctiveTab(OCT_TAB)
    await testDb.insert(schema.mantWorkOrders).values({
      id: SIN_TIPO, folio: `OT-${SIN_TIPO}`, vehicleId: V.ot, worksiteId: WS, equipmentSnapshot: SNAP("KA-OT", "OT-01"),
      repair: true, maintenance: true, requestDate: "2026-10-18", requestedByUserId: U, requesterName: "Solicitante",
      repairDescription: "Reparación y mantención de prueba", status: "en_ejecucion", assignedToUserId: U, assignedByUserId: U,
      assignedAt: "2026-10-18T12:00:00Z", workshopKind: "interno", workshopEntryAt: "2026-10-21T12:00:00Z",
      estimatedDeliveryDate: "2026-10-30", startedAt: "2026-10-21T12:00:00Z", startedByUserId: U, actionType: null, laborHours: 4,
      workPerformed: "Trabajo sin tipo",
    })
    const after = await correctiveTab(OCT_TAB)
    expect(after.rows.total).toBe(before.rows.total)
    expect(after.rows.rows.map((row) => row.reference)).not.toContain(`OT-${SIN_TIPO}`)
  })

  it("un equipo dado de baja con una OT correctiva no suma al «equipos con correctivo» (UI-PAN-30)", async () => {
    const before = await correctiveTab(OCT_TAB)
    await testDb.insert(schema.mantWorkOrders).values({
      id: BAJA_OT, folio: `OT-${BAJA_OT}`, vehicleId: BAJA, worksiteId: WS, equipmentSnapshot: SNAP("KA-BAJA", "BAJA-01"),
      repair: true, maintenance: false, requestDate: "2026-10-18", requestedByUserId: U, requesterName: "Solicitante",
      repairDescription: "Reparación de equipo dado de baja", status: "en_ejecucion", assignedToUserId: U, assignedByUserId: U,
      assignedAt: "2026-10-18T12:00:00Z", workshopKind: "interno", workshopEntryAt: "2026-10-21T12:00:00Z",
      estimatedDeliveryDate: "2026-10-30", startedAt: "2026-10-21T12:00:00Z", startedByUserId: U, actionType: "correctiva", laborHours: 4,
      workPerformed: "Reparación de equipo dado de baja",
    })
    const after = await correctiveTab(OCT_TAB)
    // La OT sí entra en la unión (los trabajos suben en uno): lo que no puede subir es el número de equipos.
    expect(after.stats.total).toBe(before.stats.total + 1)
    expect(after.stats.equipment).toBe(before.stats.equipment)
  })
})

describe("Correctivo · equipo trasladado: el numerador nunca supera a los controlados (UI-PAN-30)", () => {
  // El equipo trabajó en la faena A y hoy está en la B: con la faena A no es controlado, y su trabajo no debe sumar.
  const WS_MOVED = "ws-looker-traslado"
  const V_MOVED = "v-looker-traslado"
  const OT_MOVED = "ot-looker-traslado"
  const OCT_TAB = { desde: "2026-10-01", hasta: "2026-10-31" }

  beforeAll(async () => {
    const now = new Date().toISOString()
    await testDb.insert(schema.worksites).values({ id: WS_MOVED, name: "Faena Traslado", code: "TRASLADO", isActive: true, createdAt: now, updatedAt: now })
    await testDb.insert(schema.fuelVehicles).values({ id: V_MOVED, code: "KA-MOV", plate: "MOV-01", type: "Camión", equipmentTypeId: "fet-looker", worksiteId: WS_MOVED, model: "R450", year: 2021, brand: "Scania" })
    await testDb.insert(schema.mantEquipmentProfiles).values({ vehicleId: V_MOVED, brandId: "b-looker" })
    await testDb.insert(schema.mantWorkOrders).values({
      id: OT_MOVED, folio: `OT-${OT_MOVED}`, vehicleId: V_MOVED, worksiteId: WS, equipmentSnapshot: SNAP("KA-MOV", "MOV-01"),
      repair: true, maintenance: false, requestDate: "2026-10-18", requestedByUserId: U, requesterName: "Solicitante",
      repairDescription: "Reparación antes del traslado", status: "en_ejecucion", assignedToUserId: U, assignedByUserId: U,
      assignedAt: "2026-10-18T12:00:00Z", workshopKind: "interno", workshopEntryAt: "2026-10-21T12:00:00Z",
      estimatedDeliveryDate: "2026-10-30", startedAt: "2026-10-21T12:00:00Z", startedByUserId: U, actionType: "correctiva", laborHours: 4,
      workPerformed: "Trabajo en la faena anterior",
    })
  })

  afterAll(async () => {
    await testDb.delete(schema.mantWorkOrders).where(eq(schema.mantWorkOrders.id, OT_MOVED))
    await testDb.delete(schema.mantEquipmentProfiles).where(eq(schema.mantEquipmentProfiles.vehicleId, V_MOVED))
    await testDb.delete(schema.fuelVehicles).where(eq(schema.fuelVehicles.id, V_MOVED))
    await testDb.delete(schema.worksites).where(eq(schema.worksites.id, WS_MOVED))
  })

  it("con la faena de su trabajo, el equipo trasladado no es controlado y su trabajo no suma al numerador", async () => {
    const tab = await correctiveTab({ ...OCT_TAB, faena: WS })
    const ids = controlledEquipmentIds(tab.context)
    expect(ids).not.toContain(V_MOVED)
    expect(tab.stats.equipment).toBeLessThanOrEqual(ids.length)
    // Sin el arreglo de UI-PAN-30 el trasladado también sumaría: con la base limpia de esta suite son 3; con el arreglo, 2.
    expect(tab.stats.equipment).toBe(2)
  })

  it("con el equipo elegido, la faena no cuenta: el trasladado es su único controlado y suma su trabajo", async () => {
    const tab = await correctiveTab({ ...OCT_TAB, equipo: V_MOVED })
    expect(controlledEquipmentIds(tab.context)).toEqual([V_MOVED])
    expect(tab.stats.equipment).toBe(1)
  })
})
