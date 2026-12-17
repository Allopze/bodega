/**
 * Talleres propios (2026-12-17, migración 0432): el catálogo `mant_workshops` guarda talleres propios (`kind = 'interno'`,
 * con faena o sueltos) y externos. Las validaciones de la acción le hablan a la persona; estas son las que impiden que un
 * importador, un script o una app vieja guarde un taller del tipo equivocado:
 *
 * - un taller externo nunca lleva faena;
 * - una OT propia sólo apunta a un taller propio, y una externa a uno externo (FK compuesta `(workshop_id, workshop_kind)`);
 * - una correctiva «hecha por un externo» sólo apunta a un taller externo (FK compuesta `(executor_workshop_id, executor_kind)`);
 * - el tipo de un taller ya usado no cambia (las FK no tienen `ON UPDATE CASCADE`).
 */
import path from "node:path"
import { PGlite } from "@electric-sql/pglite"
import { eq } from "drizzle-orm"
import { drizzle } from "drizzle-orm/pglite"
import { beforeAll, describe, expect, it } from "vitest"
import * as schema from "@/db/schema"
import { migratePGlite } from "@/lib/testing/pglite-migrate"

const pg = new PGlite()
const testDb = drizzle(pg, { schema })

const USER = "u-mwk-mech"
const WORKSITE = "ws-mwk-a"
const VEHICLE = "v-mwk-1"
const EXTERNAL = "mwk-externo"
const OWN = "mwk-propio"
const LOOSE = "mwk-propio-suelto"
const SNAPSHOT = { code: "KA-MWK", plate: "MWKK-01", noPlate: false, type: "Camión", brand: "Scania", model: "R450", year: 2021, worksite: "Faena A", unit: "km" as const }

/** El nombre de la restricción viaja en la causa que levanta Postgres; sin mirarla, cualquier fallo haría pasar la prueba. */
async function violation(promise: Promise<unknown>): Promise<string> {
  try {
    await promise
  } catch (error) {
    const cause = (error as { cause?: unknown }).cause ?? error
    return `${(cause as { constraint?: string }).constraint ?? ""} ${(cause as Error).message ?? ""}`
  }
  throw new Error("La escritura no fue rechazada")
}

function workOrder(id: string, extra: Partial<typeof schema.mantWorkOrders.$inferInsert>): typeof schema.mantWorkOrders.$inferInsert {
  return {
    id, folio: `OT-${id}`, vehicleId: VEHICLE, worksiteId: WORKSITE, equipmentSnapshot: SNAPSHOT,
    repair: true, maintenance: false, requestDate: "2026-12-17", requestedByUserId: USER, requesterName: "Solicitante de Prueba",
    repairDescription: "Reparación de prueba",
    ...extra,
  }
}

function correctiveRecord(id: string, workshopId: string): typeof schema.mantRecords.$inferInsert {
  return {
    id, folio: `MR-${id}`, kind: "C", vehicleId: VEHICLE, equipmentSnapshot: SNAPSHOT, worksiteId: WORKSITE,
    reading: 10_000, unit: "km", workDate: "2026-12-17", registeredBy: USER,
    executorKind: "externo", executorWorkshopId: workshopId, executorName: "Taller de prueba",
    signedAt: "2026-12-17T15:00:00Z", receivedAt: "2026-12-17T15:00:00Z",
  }
}

beforeAll(async () => {
  await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))
  const now = new Date().toISOString()
  await testDb.insert(schema.users).values({ id: USER, name: "Mecánico", email: "mecanico-mwk@chome.test", hashedPassword: "hash", isActive: true, createdAt: now, updatedAt: now })
  await testDb.insert(schema.worksites).values({ id: WORKSITE, name: "Faena A", code: "MWK-A", isActive: true, createdAt: now, updatedAt: now })
  await testDb.insert(schema.fuelEquipmentTypes).values({ id: "fet-mwk", slug: "mwk-km", name: "Camión", category: "truck", defaultMeterType: "odometer", defaultPerformanceUnit: "km_per_liter" })
  await testDb.insert(schema.fuelVehicles).values({ id: VEHICLE, code: "KA-MWK", plate: "MWKK-01", type: "Camión", equipmentTypeId: "fet-mwk", worksiteId: WORKSITE })
  // Como los talleres que ya existen en producción: sin tipo, quedan externos.
  await testDb.insert(schema.mantWorkshops).values({ id: EXTERNAL, name: "Maestranza de Prueba", nameKey: "maestranza de prueba" })
  await testDb.insert(schema.mantWorkshops).values([
    { id: OWN, name: "Taller Faena A", nameKey: "taller faena a", kind: "interno", worksiteId: WORKSITE },
    { id: LOOSE, name: "Taller Suelto", nameKey: "taller suelto", kind: "interno" },
  ])
})

describe("mant_workshops · tipo y faena", () => {
  it("un taller dado de alta sin tipo queda externo y sin faena", async () => {
    const [row] = await testDb.select().from(schema.mantWorkshops).where(eq(schema.mantWorkshops.id, EXTERNAL))
    expect(row).toMatchObject({ kind: "externo", worksiteId: null })
  })

  it("un taller propio puede tener faena o ser suelto", async () => {
    const rows = await testDb.select({ id: schema.mantWorkshops.id, worksiteId: schema.mantWorkshops.worksiteId }).from(schema.mantWorkshops).where(eq(schema.mantWorkshops.kind, "interno"))
    expect(rows).toEqual(expect.arrayContaining([{ id: OWN, worksiteId: WORKSITE }, { id: LOOSE, worksiteId: null }]))
  })

  it("rechaza un taller externo con faena", async () => {
    const message = await violation(testDb.insert(schema.mantWorkshops).values({ id: "mwk-ext-faena", name: "Externo con faena", nameKey: "externo con faena", kind: "externo", worksiteId: WORKSITE }))
    expect(message).toContain("mant_workshops_worksite_only_own")
  })

  it("rechaza un tipo desconocido", async () => {
    const message = await violation(testDb.insert(schema.mantWorkshops).values({ id: "mwk-otro", name: "Otro tipo", nameKey: "otro tipo", kind: "propio" }))
    expect(message).toContain("mant_workshops_kind_valid")
  })
})

describe("mant_work_orders · el taller es del tipo de la OT", () => {
  it("acepta una OT propia con su taller propio, una propia sin taller y una externa con su taller externo", async () => {
    await testDb.insert(schema.mantWorkOrders).values([
      workOrder("mwk-ot-propio", { workshopKind: "interno", workshopId: OWN, workshopName: "Taller Faena A" }),
      workOrder("mwk-ot-suelto", { workshopKind: "interno", workshopId: LOOSE, workshopName: "Taller Suelto" }),
      workOrder("mwk-ot-sin-taller", { workshopKind: "interno", workshopId: null, workshopName: "Taller interno" }),
      workOrder("mwk-ot-externo", { workshopKind: "externo", workshopId: EXTERNAL, workshopName: "Maestranza de Prueba" }),
    ])
    const rows = await testDb.select({ id: schema.mantWorkOrders.id }).from(schema.mantWorkOrders)
    expect(rows.map((row) => row.id).sort()).toEqual(["mwk-ot-externo", "mwk-ot-propio", "mwk-ot-sin-taller", "mwk-ot-suelto"])
  })

  it("rechaza una OT propia que apunta a un taller externo", async () => {
    const message = await violation(testDb.insert(schema.mantWorkOrders).values(workOrder("mwk-ot-cruce-1", { workshopKind: "interno", workshopId: EXTERNAL })))
    expect(message).toContain("mant_work_orders_workshop_kind_fk")
  })

  it("rechaza una OT externa que apunta a un taller propio", async () => {
    const message = await violation(testDb.insert(schema.mantWorkOrders).values(workOrder("mwk-ot-cruce-2", { workshopKind: "externo", workshopId: OWN })))
    expect(message).toContain("mant_work_orders_workshop_kind_fk")
  })

  it("rechaza una OT externa sin taller", async () => {
    const message = await violation(testDb.insert(schema.mantWorkOrders).values(workOrder("mwk-ot-ext-sin", { workshopKind: "externo", workshopId: null })))
    expect(message).toContain("mant_work_orders_workshop_valid")
  })
})

describe("mant_records · el ejecutor externo es un taller externo", () => {
  it("acepta una correctiva hecha por un taller externo", async () => {
    await testDb.insert(schema.mantRecords).values(correctiveRecord("mwk-rec-ok", EXTERNAL))
    const [row] = await testDb.select({ id: schema.mantRecords.id }).from(schema.mantRecords).where(eq(schema.mantRecords.id, "mwk-rec-ok"))
    expect(row?.id).toBe("mwk-rec-ok")
  })

  it("rechaza una correctiva «hecha por un externo» que apunta a un taller propio", async () => {
    const message = await violation(testDb.insert(schema.mantRecords).values(correctiveRecord("mwk-rec-propio", OWN)))
    expect(message).toContain("mant_records_executor_workshop_kind_fk")
  })
})

describe("el tipo de un taller ya usado no cambia", () => {
  it("rechaza pasar a externo un taller propio que una OT usa", async () => {
    const message = await violation(testDb.update(schema.mantWorkshops).set({ kind: "externo", worksiteId: null }).where(eq(schema.mantWorkshops.id, OWN)))
    expect(message).toContain("mant_work_orders_workshop_kind_fk")
  })

  it("rechaza pasar a propio un taller externo que una correctiva usa", async () => {
    const message = await violation(testDb.update(schema.mantWorkshops).set({ kind: "interno" }).where(eq(schema.mantWorkshops.id, EXTERNAL)))
    expect(message).toMatch(/mant_records_executor_workshop_kind_fk|mant_work_orders_workshop_kind_fk/)
  })
})
