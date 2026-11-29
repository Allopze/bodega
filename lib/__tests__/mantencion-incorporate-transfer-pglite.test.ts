import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import { eq } from "drizzle-orm"
import path from "node:path"
import { beforeAll, describe, expect, it, vi } from "vitest"
import * as schema from "@/db/schema"
import type { DB } from "@/db"
import { setVehicleWorksiteForTest } from "@/lib/testing/fleet-stays"
import { migratePGlite } from "@/lib/testing/pglite-migrate"
import { todayInChile } from "@/lib/utils"

/*
 * «Nuevo equipo» sobre un vehículo que ya está en la flota (UI-EQ-1). El alta NO cambia la faena de un vehículo de la
 * flota: con otra faena se RECHAZA, sin traslado, sin estadía y sin escribir nada, tenga o no `flota:transfer` y esté o no
 * encendido el interruptor de «Traslados». La faena sólo cambia por «Trasladar equipos» (`transferVehiclesTx`), que aquí se
 * prueba como la puerta sancionada. Con la misma faena y todo calzando, el equipo entra a Mantención y la fila del vehículo
 * queda como estaba. Modelo y año distintos de la flota también se rechazan: no se pierden datos en silencio. Un UPDATE
 * directo de la faena lo frena la base con FLEET_STAY_INVARIANT, y eso se conserva.
 */

const pg = new PGlite()
const testDb = drizzle(pg, { schema }) as unknown as DB
const testGlobal = globalThis as typeof globalThis & { __db?: DB }
testGlobal.__db = testDb

vi.mock("@/db", () => ({
  get db() { return testGlobal.__db },
  get Tx() { return undefined },
}))
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }))

const { createEquipment } = await import("@/lib/services/mantencion/equipment")
type EquipmentInput = import("@/lib/services/mantencion/equipment").EquipmentInput
const { isFleetStayInvariantError, transferVehiclesTx } = await import("@/lib/services/fleet-transfers")

// Quien alta el equipo. Tener «flota:transfer» no cambia el resultado del alta (casos 4 y 5).
const actor = { userId: "u-incorpora", email: "incorpora@example.test", permissions: ["flota:transfer"] }
const T = "t-camion"
const B = "b-scania"
const WS = { arauco: "ws-arauco", cholguan: "ws-cholguan" } as const

/** Un alta sin modelo ni año: así calza con una flota que no los tiene. */
function input(overrides: Partial<EquipmentInput> = {}): EquipmentInput {
  return {
    code: "KA-300", plate: "GHJK-34", noPlate: false, equipmentTypeId: T, brandId: B, model: "", year: null,
    worksiteId: WS.arauco, newWorksiteName: "", scheduleId: null, initialReading: null, initialReadingDate: null,
    ...overrides,
  }
}

const TRANSFERS_TOGGLE = "submodule.enabled:flota:/flota/traslados"
const setTransfersEnabled = (enabled: boolean) =>
  testDb.update(schema.systemSettings).set({ value: String(enabled) }).where(eq(schema.systemSettings.key, TRANSFERS_TOGGLE))

const transfers = () => testDb.select().from(schema.fleetTransfers)
const stays = (vehicleId: string) => testDb.select().from(schema.fuelVehicleWorksiteIntervals).where(eq(schema.fuelVehicleWorksiteIntervals.vehicleId, vehicleId))
const vehicle = async (id: string) => (await testDb.select().from(schema.fuelVehicles).where(eq(schema.fuelVehicles.id, id)))[0]
const profile = async (id: string) => (await testDb.select().from(schema.mantEquipmentProfiles).where(eq(schema.mantEquipmentProfiles.vehicleId, id)))[0]
const mappingsOf = (externalKey: string) => testDb.select().from(schema.fuelProviderMappings).where(eq(schema.fuelProviderMappings.externalKey, externalKey))

/**
 * Todo lo que un alta podría tocar, en orden estable. Dos fotos iguales significan que no se escribió nada: ni fila, ni
 * traslado, ni estadía, ni asignación de proveedor, ni historial, ni auditoría.
 */
async function snapshot(): Promise<string> {
  const [vehicles, profiles, history, transferRows, stayRows, mappings, audit] = await Promise.all([
    testDb.select().from(schema.fuelVehicles),
    testDb.select().from(schema.mantEquipmentProfiles),
    testDb.select().from(schema.mantEquipmentHistory),
    testDb.select().from(schema.fleetTransfers),
    testDb.select().from(schema.fuelVehicleWorksiteIntervals),
    testDb.select().from(schema.fuelProviderMappings),
    testDb.select().from(schema.auditLog),
  ])
  const sorted = (rows: unknown[]) => rows.map((row) => JSON.stringify(row)).sort()
  return JSON.stringify({
    vehicles: sorted(vehicles), profiles: sorted(profiles), history: sorted(history), transfers: sorted(transferRows),
    stays: sorted(stayRows), mappings: sorted(mappings), audit: sorted(audit),
  })
}

beforeAll(async () => {
  await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))
  const now = new Date().toISOString()
  await testDb.insert(schema.users).values({ id: actor.userId, name: "Quien incorpora", email: actor.email, hashedPassword: "hash", isActive: true, createdAt: now, updatedAt: now })
  await testDb.insert(schema.worksites).values([
    { id: WS.arauco, name: "Arauco", code: "FN-ARA", isActive: true },
    { id: WS.cholguan, name: "Cholguán", code: "FN-CHO", isActive: true },
  ])
  await testDb.insert(schema.fuelEquipmentTypes).values({ id: T, slug: "test-camion", name: "Camión (prueba)", category: "truck", defaultMeterType: "odometer", defaultPerformanceUnit: "km_per_liter" })
  await testDb.insert(schema.mantBrands).values({ id: B, name: "Scania", nameKey: "scania" })
  await testDb.insert(schema.fuelVehicles).values([
    { id: "veh-otra-faena", plate: "GHJK34", code: "KA-300", type: "test-camion", equipmentTypeId: T, worksiteId: WS.cholguan, isActive: true },
    { id: "veh-misma-faena", plate: "BCDF12", code: "KA-301", type: "test-camion", equipmentTypeId: T, worksiteId: WS.arauco, isActive: true },
    { id: "veh-recien", plate: "DFGH56", code: "KA-302", type: "test-camion", equipmentTypeId: T, worksiteId: WS.cholguan, isActive: true },
    { id: "veh-apagado", plate: "HJKL78", code: "KA-303", type: "test-camion", equipmentTypeId: T, worksiteId: WS.cholguan, isActive: true },
    // Con modelo y año en la flota: un alta con otros datos se rechaza y no se pierden en silencio.
    { id: "veh-con-modelo", plate: "LKJH21", code: "KA-310", type: "test-camion", equipmentTypeId: T, worksiteId: WS.arauco, isActive: true, model: "FH 460", year: 2019 },
  ])
  // Las pruebas encienden «Traslados» (la migración lo deja apagado); el alta ya no lo consulta para decidir.
  await setTransfersEnabled(true)
  await testDb.insert(schema.fuelProviderMappings).values({
    id: "map-GHJK34", provider: "copec", sourceAccount: "tct:diesel", externalKey: "GHJK34", normalizedValue: "GHJK34",
    worksiteId: WS.cholguan, vehicleId: "veh-otra-faena", decidedBy: actor.userId, reason: "prueba", effectiveFrom: "2026-01-01",
  })
})

describe("«Nuevo equipo» sobre un vehículo de la flota en otra faena: se rechaza sin traslado ni escritura", () => {
  // Antes: «crea el traslado TR-0001 con su motivo, abre la segunda estadía y mueve la asignación de proveedor».
  // Ahora el alta rechaza: no hay traslado, ni estadía, ni cambio de faena, ni asignación movida. El lado positivo del
  // traslado (TR-0001, la segunda estadía y la asignación movida) se prueba más abajo, por «Trasladar equipos».
  it("caso 1: el alta a otra faena no crea traslado ni estadía, no cambia la faena y no mueve la asignación de proveedor", async () => {
    const before = await snapshot()
    const result = await createEquipment(actor, input())
    expect(result).toMatchObject({ ok: false, message: "KA-300 ya está en la flota con otros datos: no se incorporó ni se cambió nada." })
    expect(!result.ok && result.fieldErrors).toEqual({ worksiteId: "La faena de KA-300 es Cholguán. Para cambiar de faena usa «Trasladar equipos»." })
    expect(await snapshot()).toEqual(before)
    expect(await transfers()).toHaveLength(0)
    expect(await stays("veh-otra-faena")).toHaveLength(1)
    expect(await vehicle("veh-otra-faena")).toMatchObject({ worksiteId: WS.cholguan })
    expect(await profile("veh-otra-faena")).toBeUndefined()
    // La asignación de proveedor sigue en la faena de siempre, sin versión nueva.
    expect(await mappingsOf("GHJK34")).toEqual([expect.objectContaining({ worksiteId: WS.cholguan, version: 1, isActive: true })])
  })

  // Antes: el mismo caso sin modelo ni año, que el alta ignoraba. Ahora modelo y año escritos que la flota no tiene se
  // rechazan con su motivo, para que no se pierdan en silencio.
  it("caso 1 con modelo y año escritos: se rechaza con los tres motivos y no escribe nada", async () => {
    const before = await snapshot()
    const result = await createEquipment(actor, input({ model: "R450", year: 2021 }))
    expect(!result.ok && result.fieldErrors).toEqual({
      worksiteId: "La faena de KA-300 es Cholguán. Para cambiar de faena usa «Trasladar equipos».",
      model: "La flota no tiene modelo para KA-300: no se completa desde aquí. Complétalo en Vehículos.",
      year: "La flota no tiene año para KA-300: no se completa desde aquí. Complétalo en Vehículos.",
    })
    expect(await snapshot()).toEqual(before)
  })

  // Antes: «si llegó hoy a su faena, lo dice en la faena y no deja ficha, traslado ni cambio de faena». Ahora el alta no
  // traslada nunca, así que la fecha de llegada ya no cambia el motivo: es el de faena, y la base queda igual.
  it("caso 3: un equipo que llegó hoy a su faena también se rechaza, sin ficha, traslado ni cambio de faena", async () => {
    await setVehicleWorksiteForTest(testDb, "veh-recien", WS.cholguan, todayInChile())
    const before = await snapshot()
    const result = await createEquipment(actor, input({ code: "KA-302", plate: "DFGH-56", worksiteId: WS.arauco }))
    expect(!result.ok && result.fieldErrors).toEqual({ worksiteId: "La faena de KA-302 es Cholguán. Para cambiar de faena usa «Trasladar equipos»." })
    expect(await snapshot()).toEqual(before)
    expect(await vehicle("veh-recien")).toMatchObject({ worksiteId: WS.cholguan })
    expect(await profile("veh-recien")).toBeUndefined()
  })

  // Antes: «sin «flota:transfer» no cambia la faena… rechaza… y sí incorpora en su faena (FLO-1)». Ahora el permiso no
  // decide nada en el alta: con o sin él se rechaza igual. FLO-1 sigue aplicando a la puerta del traslado.
  it("caso 4: con o sin «flota:transfer», el alta a otra faena se rechaza igual; en su propia faena incorpora", async () => {
    await testDb.insert(schema.fuelVehicles).values({
      id: "veh-sin-permiso", plate: "BDFG91", code: "KA-304", type: "test-camion", equipmentTypeId: T, worksiteId: WS.cholguan, isActive: true,
    })
    const before = await snapshot()
    const sinPermiso = { userId: actor.userId, email: actor.email, permissions: ["mant:equipment:manage"] }
    const motivo = { worksiteId: "La faena de KA-304 es Cholguán. Para cambiar de faena usa «Trasladar equipos»." }
    const conPermiso = await createEquipment(actor, input({ code: "KA-304", plate: "BDFG-91", worksiteId: WS.arauco }))
    const sinPermisoResult = await createEquipment(sinPermiso, input({ code: "KA-304", plate: "BDFG-91", worksiteId: WS.arauco }))
    expect(!conPermiso.ok && conPermiso.fieldErrors).toEqual(motivo)
    expect(!sinPermisoResult.ok && sinPermisoResult.fieldErrors).toEqual(motivo)
    expect(await snapshot()).toEqual(before)
    expect(await vehicle("veh-sin-permiso")).toMatchObject({ worksiteId: WS.cholguan })

    // Sin el permiso sigue pudiendo incorporar el equipo en la faena que ya tiene: no es un traslado.
    const sameWorksite = await createEquipment(sinPermiso, input({ code: "KA-304", plate: "BDFG-91", worksiteId: WS.cholguan }))
    expect(sameWorksite).toMatchObject({ ok: true, data: { vehicleId: "veh-sin-permiso", incorporated: true } })
    expect(await transfers()).toHaveLength(0)
    expect(await stays("veh-sin-permiso")).toHaveLength(1)
  })

  // Antes: «con «Traslados» apagado no incorpora a otra faena, pero sí en la suya». Ahora el interruptor no decide nada en
  // el alta: apagado o encendido, el resultado es el mismo.
  it("caso 5: con «Traslados» apagado o encendido el alta a otra faena se rechaza igual; en su propia faena incorpora", async () => {
    const motivo = { worksiteId: "La faena de KA-303 es Cholguán. Para cambiar de faena usa «Trasladar equipos»." }
    const before = await snapshot()
    try {
      for (const enabled of [true, false]) {
        await setTransfersEnabled(enabled)
        const result = await createEquipment(actor, input({ code: "KA-303", plate: "HJKL-78", worksiteId: WS.arauco }))
        expect(!result.ok && result.fieldErrors).toEqual(motivo)
      }
      expect(await snapshot()).toEqual(before)
      expect(await vehicle("veh-apagado")).toMatchObject({ worksiteId: WS.cholguan })
      // Con el interruptor apagado, en su propia faena sigue incorporando.
      const sameWorksite = await createEquipment(actor, input({ code: "KA-303", plate: "HJKL-78", worksiteId: WS.cholguan }))
      expect(sameWorksite).toMatchObject({ ok: true, data: { vehicleId: "veh-apagado", incorporated: true } })
    } finally {
      await setTransfersEnabled(true)
    }
  })
})

describe("la misma faena con todo calzando incorpora sin tocar la flota", () => {
  // Antes: «en la misma faena no hay traslado: sólo se crea la ficha». Ahora la fila del vehículo tiene que quedar igual.
  it("caso 2: en la misma faena incorpora la ficha sin traslado, sin estadía nueva y sin cambiar la fila del vehículo", async () => {
    const fleetBefore = await vehicle("veh-misma-faena")
    const transfersBefore = (await transfers()).length
    const result = await createEquipment(actor, input({ code: "KA-301", plate: "BCDF-12", worksiteId: WS.arauco }))
    expect(result).toMatchObject({ ok: true, data: { vehicleId: "veh-misma-faena", incorporated: true } })
    expect(await transfers()).toHaveLength(transfersBefore)
    expect(await stays("veh-misma-faena")).toHaveLength(1)
    expect(await vehicle("veh-misma-faena")).toEqual(fleetBefore)
    expect(await profile("veh-misma-faena")).toMatchObject({ brandId: B })
  })

  it("caso 2 con modelo y año: lo que no calza con la flota se rechaza y no se pierde; lo que calza incorpora sin tocar la fila", async () => {
    const fleetBefore = await vehicle("veh-con-modelo")
    const before = await snapshot()
    const rejected = await createEquipment(actor, input({ code: "KA-310", plate: "LKJH-21", worksiteId: WS.arauco, model: "R450", year: 2021 }))
    expect(!rejected.ok && rejected.fieldErrors).toEqual({
      model: "El modelo de KA-310 en la flota es FH 460: no se cambia desde aquí. Corrígelo en Vehículos.",
      year: "El año de KA-310 en la flota es 2019: no se cambia desde aquí. Corrígelo en Vehículos.",
    })
    expect(await snapshot()).toEqual(before)
    expect(await profile("veh-con-modelo")).toBeUndefined()
    // Lo que calza (la misma marca escrita sin espacio) incorpora, y la fila de la flota sigue igual.
    const same = await createEquipment(actor, input({ code: "KA-310", plate: "LKJH-21", worksiteId: WS.arauco, model: "fh460", year: 2019 }))
    expect(same).toMatchObject({ ok: true, data: { vehicleId: "veh-con-modelo", incorporated: true } })
    expect(await vehicle("veh-con-modelo")).toEqual(fleetBefore)
  })
})

describe("la puerta sancionada sigue viva: «Trasladar equipos» (transferVehiclesTx)", () => {
  // Lado positivo del caso 1 antes del cambio: el traslado crea TR-0001, abre la segunda estadía y mueve la asignación.
  // Ahora esa operación sólo ocurre por esta puerta, con su motivo y su autorizado. Va después de los casos de rechazo
  // porque cambia la faena de `veh-otra-faena`.
  it("caso 1, lado positivo: el traslado crea TR-0001, abre la segunda estadía y mueve la asignación de proveedor", async () => {
    const outcome = await testDb.transaction((tx) => transferVehiclesTx(tx, { userId: actor.userId, email: actor.email, scope: "all" }, {
      toWorksiteId: WS.arauco,
      effectiveDate: todayInChile(),
      reason: "Traslado de prueba por la puerta sancionada",
      authorizedBy: "Jefatura de prueba",
      vehicleIds: ["veh-otra-faena"],
    }, todayInChile()))
    expect(outcome.ok).toBe(true)

    expect(await transfers()).toEqual([expect.objectContaining({
      folio: "TR-0001", toWorksiteId: WS.arauco, effectiveDate: todayInChile(),
      reason: "Traslado de prueba por la puerta sancionada", authorizedBy: "Jefatura de prueba", createdBy: actor.userId,
    })])
    const recorrido = await stays("veh-otra-faena")
    expect(recorrido).toHaveLength(2)
    expect(recorrido.find((stay) => stay.endedOn === null)).toMatchObject({ worksiteId: WS.arauco, source: "traslado", startedOn: todayInChile() })
    expect(await vehicle("veh-otra-faena")).toMatchObject({ worksiteId: WS.arauco })

    const active = (await mappingsOf("GHJK34")).filter((row) => row.isActive)
    expect(active).toEqual([expect.objectContaining({ worksiteId: WS.arauco, effectiveFrom: todayInChile() })])
  })
})

describe("un UPDATE directo de la faena", () => {
  it("lo frena la base con FLEET_STAY_INVARIANT, que las acciones traducen a la regla de negocio", async () => {
    const error = await testDb.update(schema.fuelVehicles).set({ worksiteId: WS.cholguan })
      .where(eq(schema.fuelVehicles.id, "veh-misma-faena")).then(() => null, (e: unknown) => e)
    expect(error).not.toBeNull()
    expect(isFleetStayInvariantError(error)).toBe(true)
    expect(await vehicle("veh-misma-faena")).toMatchObject({ worksiteId: WS.arauco })
  })
})

describe("«Incorporar desde la flota»: una marca nueva se crea sólo si la fila pasa (UI-EQ-10)", () => {
  it("una fila que falla después de resolver la marca nueva no la deja en el catálogo; la fila buena sí la crea y el equipo nace con ella", async () => {
    const { incorporateFleetVehicles } = await import("@/lib/services/mantencion/fleet-incorporation")
    await testDb.insert(schema.fuelVehicles).values({ id: "veh-marca-nueva", plate: "HJKP90", code: "KA-330", type: "test-camion", equipmentTypeId: T, worksiteId: WS.arauco, isActive: true })
    const actorScope = { userId: actor.userId, email: actor.email, scope: "all" as const }
    const row = (unit: string) => ({ vehicleId: "veh-marca-nueva", brandId: "", newBrandName: "Marca Nueva Incorporada", scheduleId: null, initialReading: null, initialReadingDate: null, unit })
    const brandRows = () => testDb.select().from(schema.mantBrands).where(eq(schema.mantBrands.name, "Marca Nueva Incorporada"))

    // Una unidad que no existe hace fallar la fila después de haber resuelto la marca nueva: no se escribe nada.
    const failed = await incorporateFleetVehicles(actorScope, [row("zz")])
    expect(failed.incorporated).toBe(0)
    expect(failed.rows[0]?.ok).toBe(false)
    expect(await brandRows()).toHaveLength(0)
    expect(await profile("veh-marca-nueva")).toBeUndefined()
    // Y tampoco queda rastro de una marca que no se creó.
    expect(await testDb.select().from(schema.auditLog).where(eq(schema.auditLog.entityCode, "Marca Nueva Incorporada"))).toHaveLength(0)

    // La misma fila con una unidad válida sí la incorpora: la marca se crea y el equipo nace con su id.
    const done = await incorporateFleetVehicles(actorScope, [row("km")])
    expect(done.rows[0]?.messages).toEqual([])
    expect(done.incorporated).toBe(1)
    const [brand] = await brandRows()
    expect(brand).toBeDefined()
    expect((await profile("veh-marca-nueva"))?.brandId).toBe(brand!.id)
    // La creación de la marca queda en la bitácora, con quien la hizo y el id real (UI-EQ-10 + revisión).
    const audit = await testDb.select().from(schema.auditLog).where(eq(schema.auditLog.entityCode, "Marca Nueva Incorporada"))
    expect(audit).toHaveLength(1)
    expect(audit[0]).toMatchObject({ action: "create", entityType: "mant_brand", entityId: brand!.id, userId: actor.userId })
  })
})

