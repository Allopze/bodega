import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import { eq, sql } from "drizzle-orm"
import path from "node:path"
import { beforeAll, describe, expect, it, vi } from "vitest"
import * as schema from "@/db/schema"
import type { DB } from "@/db"
import { migratePGlite } from "@/lib/testing/pglite-migrate"

/*
 * «Nuevo equipo» sobre un vehículo que ya está en la flota (UI-EQ-1, decisión del usuario 2026-11-29: rechazar, como la
 * importación). Si el código o la patente calzan y tipo, patente, faena, código, modelo o año difieren de lo escrito, el
 * alta se rechaza sin tocar `fuel_vehicles` y sin trasladar. Si todo calza, el equipo entra a Mantención y la identidad de
 * la flota no cambia. La consulta de calce de la pantalla sólo lee y no revela un vehículo fuera de las faenas de quien consulta.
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
// Espía de `recordAudit`: la prueba de la transacción necesita ver con qué cliente escribe la auditoría.
vi.mock("@/lib/audit", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/audit")>()
  return { ...actual, recordAudit: vi.fn(actual.recordAudit) }
})

const { createEquipment, fleetCalceConflicts, lookupFleetCalce, FLEET_CALCE_OUTSIDE } = await import("@/lib/services/mantencion/equipment")
type EquipmentInput = import("@/lib/services/mantencion/equipment").EquipmentInput
type EquipmentActorInput = Parameters<typeof createEquipment>[0]
const { recordAudit } = await import("@/lib/audit")

// Correos fijos y de tipo `string`: la tabla de usuarios los exige no nulos, y el tipo del actor (`MantActor`) los admite nulos.
const JEFE_EMAIL = "jefe@example.test"
const ENCARGADO_EMAIL = "encargado@example.test"
const jefe: EquipmentActorInput = {
  userId: "u-jefe-nuevo", email: JEFE_EMAIL, permissions: ["mant:equipment:manage", "flota:transfer"],
}
// Encargado de Arauco: administra equipos de esa faena y nada más.
const encargado: EquipmentActorInput = {
  userId: "u-encargado-nuevo", email: ENCARGADO_EMAIL, permissions: ["mant:equipment:manage"], scope: ["ws-arauco"],
}
const T_CAMION = "t-camion"
const T_EXCAVADORA = "t-excavadora"
const B_SCANIA = "b-scania"
const ARA = "ws-arauco"
const CHO = "ws-cholguan"
const BIO = "ws-biodiversa"
const TEN = "ws-teno"

/** Un alta que no trae modelo ni año: así calza con una flota que no los tiene. */
function input(overrides: Partial<EquipmentInput> = {}): EquipmentInput {
  return {
    code: "KA-500", plate: "TVWX-12", noPlate: false, equipmentTypeId: T_CAMION, brandId: B_SCANIA, model: "", year: null,
    worksiteId: ARA, newWorksiteName: "", scheduleId: null, initialReading: null, initialReadingDate: null,
    ...overrides,
  }
}

/** Lo que pregunta la consulta de calce: los mismos campos que el formulario manda. */
function calceQuery(overrides: Partial<Parameters<typeof lookupFleetCalce>[1]> = {}): Parameters<typeof lookupFleetCalce>[1] {
  return { code: "", plate: "", noPlate: false, equipmentTypeId: T_CAMION, worksiteId: ARA, model: "", year: null, ...overrides }
}

const TRANSFERS_TOGGLE = "submodule.enabled:flota:/flota/traslados"

/**
 * Todo lo que un alta puede tocar, en orden estable. Dos fotos iguales significan cero diferencias: ni una fila de más,
 * ni un campo que cambió, ni un traslado, ni una línea de auditoría.
 */
async function snapshot(): Promise<string> {
  const [vehicles, profiles, history, transfers, stays, intervals, audit] = await Promise.all([
    testDb.select().from(schema.fuelVehicles),
    testDb.select().from(schema.mantEquipmentProfiles),
    testDb.select().from(schema.mantEquipmentHistory),
    testDb.select().from(schema.fleetTransfers),
    testDb.select().from(schema.fuelVehicleWorksiteIntervals),
    testDb.select().from(schema.fuelVehicleOperationalIntervals),
    testDb.select().from(schema.auditLog),
  ])
  const sorted = (rows: unknown[]) => rows.map((row) => JSON.stringify(row)).sort()
  return JSON.stringify({
    vehicles: sorted(vehicles), profiles: sorted(profiles), history: sorted(history), transfers: sorted(transfers),
    stays: sorted(stays), intervals: sorted(intervals), audit: sorted(audit),
  })
}

const vehicleRow = async (id: string) => (await testDb.select().from(schema.fuelVehicles).where(eq(schema.fuelVehicles.id, id)))[0]
const profileRow = async (id: string) => (await testDb.select().from(schema.mantEquipmentProfiles).where(eq(schema.mantEquipmentProfiles.vehicleId, id)))[0]
const vehiclesWithCode = (code: string) => testDb.select().from(schema.fuelVehicles).where(eq(schema.fuelVehicles.code, code))

beforeAll(async () => {
  await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))
  const now = new Date().toISOString()
  await testDb.insert(schema.users).values([
    { id: jefe.userId, name: "Jefatura Nuevo", email: JEFE_EMAIL, hashedPassword: "hash", isActive: true, createdAt: now, updatedAt: now },
    { id: encargado.userId, name: "Encargado Arauco", email: ENCARGADO_EMAIL, hashedPassword: "hash", isActive: true, createdAt: now, updatedAt: now },
  ])
  // El traslado (que el alta ya no usa) queda encendido: así la consulta de calce ve que «Trasladar equipos» está disponible.
  await testDb.update(schema.systemSettings).set({ value: "true" }).where(eq(schema.systemSettings.key, TRANSFERS_TOGGLE))
  await testDb.insert(schema.worksites).values([
    { id: ARA, name: "Arauco", code: "FN-ARA", isActive: true },
    { id: CHO, name: "Cholguán", code: "FN-CHO", isActive: true },
    { id: BIO, name: "Biodiversa", code: "BIODIVERSA", isActive: true },
    { id: TEN, name: "Teno", code: "FN-TEN", isActive: false },
  ])
  await testDb.insert(schema.fuelEquipmentTypes).values([
    { id: T_CAMION, slug: "test-camion", name: "Camión (prueba)", category: "truck", defaultMeterType: "odometer", defaultPerformanceUnit: "km_per_liter" },
    { id: T_EXCAVADORA, slug: "test-excavadora", name: "Excavadora (prueba)", category: "heavy", defaultMeterType: "hour_meter", defaultPerformanceUnit: "liters_per_hour" },
  ])
  await testDb.insert(schema.mantBrands).values([{ id: B_SCANIA, name: "Scania", nameKey: "scania" }])
  // La flota (sin perfil de Mantención). KA-116 trae marca de texto, modelo y año que el alta no debe tocar.
  // Las patentes son de formato nuevo (consonantes y dos dígitos): la validación del alta las exige.
  await testDb.insert(schema.fuelVehicles).values([
    { id: "veh-ka115", code: "KA-115", plate: "BCDF-12", type: "test-camion", equipmentTypeId: T_CAMION, worksiteId: CHO, isActive: true },
    { id: "veh-ka116", code: "KA-116", plate: "GHJK-34", type: "test-camion", equipmentTypeId: T_CAMION, worksiteId: ARA, isActive: true, brand: "VOLVO", model: "FH 460", year: 2019 },
    { id: "veh-ka130", code: "KA-130", plate: "PRST-30", type: "test-camion", equipmentTypeId: T_CAMION, worksiteId: ARA, isActive: true },
    { id: "veh-ka120", code: "KA-120", plate: "XYZW-20", type: "test-camion", equipmentTypeId: T_CAMION, worksiteId: BIO, isActive: true },
    { id: "veh-ka150", code: "KA-150", plate: "TVWX-15", type: "test-camion", equipmentTypeId: T_CAMION, worksiteId: TEN, isActive: true },
    // Para el bloqueo de la fila de la flota durante el alta (un caso que no comparte estado con el resto).
    { id: "veh-ka140", code: "KA-140", plate: "PRSV-40", type: "test-camion", equipmentTypeId: T_CAMION, worksiteId: ARA, isActive: true },
  ])
})

describe("«Nuevo equipo» con un código de la flota en otra faena", () => {
  it("rechaza el alta: la flota queda igual y no se traslada el vehículo", async () => {
    const before = await snapshot()
    const result = await createEquipment(jefe, input({ code: "KA-115", plate: "BCDF-12", worksiteId: ARA }))
    expect(result).toMatchObject({ ok: false, message: "KA-115 ya está en la flota con otros datos: no se incorporó ni se cambió nada." })
    expect(!result.ok && result.fieldErrors).toEqual({ worksiteId: "La faena de KA-115 es Cholguán. Para cambiar de faena usa «Trasladar equipos»." })
    expect(await snapshot()).toEqual(before)
    expect(await vehicleRow("veh-ka115")).toMatchObject({ worksiteId: CHO })
  })

  it("rechaza una patente que no calza con la de la flota, sin escribir nada", async () => {
    const before = await snapshot()
    const result = await createEquipment(jefe, input({ code: "KA-115", plate: "PRTV-15", worksiteId: CHO }))
    expect(!result.ok && result.fieldErrors).toEqual({ plate: "La patente de KA-115 es BCDF-12 en la flota: no se cambia desde aquí. Corrígela en Vehículos." })
    expect(await snapshot()).toEqual(before)
  })

  it("rechaza un tipo que no calza con el de la flota, sin escribir nada", async () => {
    const before = await snapshot()
    const result = await createEquipment(jefe, input({ code: "KA-115", plate: "BCDF-12", equipmentTypeId: T_EXCAVADORA, worksiteId: CHO }))
    expect(!result.ok && result.fieldErrors).toEqual({ equipmentTypeId: "KA-115 es «Camión (prueba)» en la flota: el tipo no se cambia desde aquí. Cámbialo en Vehículos." })
    expect(await snapshot()).toEqual(before)
  })

  it("un código nuevo con la patente de otro vehículo se rechaza y no cambia el código de ese vehículo", async () => {
    const before = await snapshot()
    const result = await createEquipment(jefe, input({ code: "KA-131", plate: "PRST-30", worksiteId: ARA }))
    expect(!result.ok && result.fieldErrors).toEqual({ code: "La patente PRST-30 es del equipo KA-130 en la flota: usa ese código." })
    expect(await vehiclesWithCode("KA-131")).toHaveLength(0)
    expect(await vehicleRow("veh-ka130")).toMatchObject({ code: "KA-130" })
    expect(await snapshot()).toEqual(before)
  })

  it("un modelo o un año escritos que no calzan con la flota se rechazan, en vez de perderse en silencio", async () => {
    const before = await snapshot()
    const result = await createEquipment(jefe, input({ code: "KA-116", plate: "GHJK-34", model: "R450", year: 2021, worksiteId: ARA }))
    expect(result).toMatchObject({ ok: false, message: "KA-116 ya está en la flota con otros datos: no se incorporó ni se cambió nada." })
    expect(!result.ok && result.fieldErrors).toEqual({
      model: "El modelo de KA-116 en la flota es FH 460: no se cambia desde aquí. Corrígelo en Vehículos.",
      year: "El año de KA-116 en la flota es 2019: no se cambia desde aquí. Corrígelo en Vehículos.",
    })
    expect(await snapshot()).toEqual(before)
  })
})

describe("reglas de calce (función pura)", () => {
  const fleet = {
    code: "KA-116", plate: "GHJK-34", equipmentTypeId: T_CAMION, typeName: "Camión (prueba)", worksiteId: ARA, worksiteName: "Arauco",
    model: "FH 460", year: 2019,
  }
  const typed = { code: "KA-116", plate: "GHJK-34", equipmentTypeId: T_CAMION, worksiteId: ARA, model: "", year: null as number | null }

  it("el modelo se compara sin mayúsculas ni espacios, y uno distinto se rechaza", () => {
    expect(fleetCalceConflicts({ ...typed, model: "fh460", year: 2019 }, fleet)).toEqual({})
    expect(fleetCalceConflicts({ ...typed, model: "FH 470" }, fleet)).toEqual({
      model: "El modelo de KA-116 en la flota es FH 460: no se cambia desde aquí. Corrígelo en Vehículos.",
    })
  })

  it("un campo en blanco no es una diferencia: el alta no escribe lo que no se escribió", () => {
    expect(fleetCalceConflicts(typed, fleet)).toEqual({})
  })
})

describe("«Nuevo equipo» con un vehículo que calza en todo", () => {
  it("lo incorpora a Mantención sin tocar su identidad en la flota, y la auditoría va en la misma transacción", async () => {
    const before = await vehicleRow("veh-ka116")
    const result = await createEquipment(jefe, input({ code: "KA-116", plate: "GHJK-34", brandId: B_SCANIA, model: "FH 460", year: 2019, worksiteId: ARA }))
    expect(result).toMatchObject({ ok: true, data: { vehicleId: "veh-ka116", incorporated: true }, message: "El vehículo ya estaba en la flota: se incorporó a la mantención." })

    // La flota: ni código, ni patente, ni tipo, ni marca de texto, ni modelo, ni año, ni faena, ni `updated_at`.
    expect(await vehicleRow("veh-ka116")).toEqual(before)
    expect(await profileRow("veh-ka116")).toMatchObject({ brandId: B_SCANIA, unit: "km", noPlate: false })
    expect(await testDb.select().from(schema.fleetTransfers)).toHaveLength(0)
    expect(await testDb.select().from(schema.fuelVehicleWorksiteIntervals).where(eq(schema.fuelVehicleWorksiteIntervals.vehicleId, "veh-ka116"))).toHaveLength(1)

    // Historial y auditoría del equipo, y la auditoría escrita con el cliente de la transacción (no con la conexión base).
    const history = await testDb.select().from(schema.mantEquipmentHistory).where(eq(schema.mantEquipmentHistory.vehicleId, "veh-ka116"))
    expect(history).toEqual([expect.objectContaining({ action: "create", summary: expect.stringMatching(/incorporado a la mantención desde la flota/) })])
    // La marca de texto de la flota no entra al historial: la marca del formulario va al perfil y la flota no cambió.
    expect(history[0]?.changes).not.toHaveProperty("Marca")
    expect(history[0]?.summary).not.toMatch(/VOLVO/)
    const audits = (await testDb.select().from(schema.auditLog).where(eq(schema.auditLog.entityType, "mant_equipment")))
      .filter((row) => row.entityId === "veh-ka116")
    expect(audits).toEqual([expect.objectContaining({ action: "create", entityCode: "KA-116" })])
    const auditCalls = vi.mocked(recordAudit).mock.calls.filter(([params]) => params.entityId === "veh-ka116")
    expect(auditCalls).toHaveLength(1)
    expect(auditCalls[0]![1]).not.toBe(testDb)
  })

  it("mientras escribe, el alta bloquea la fila de la flota en modo compartido: un traslado no puede cambiarle la faena a mitad", async () => {
    // Sonda en el primer INSERT del perfil. Un trigger BEFORE corre antes de la comprobación de llave foránea (que también toma
    // un RowShareLock sobre la flota), así que lo que vea es sólo el bloqueo que dejó la lectura de la flota (el FOR SHARE).
    await testDb.execute(sql`create table if not exists lock_probe (n int)`)
    await testDb.execute(sql`create or replace function lock_probe_fn() returns trigger language plpgsql as $$ begin insert into lock_probe (n) select count(*)::int from pg_locks l join pg_class c on c.oid = l.relation where l.pid = pg_backend_pid() and c.relname = 'fuel_vehicles' and l.mode = 'RowShareLock'; return new; end $$`)
    await testDb.execute(sql`create trigger lock_probe_trg before insert on mant_equipment_profiles for each row execute function lock_probe_fn()`)
    try {
      const result = await createEquipment(jefe, input({ code: "KA-140", plate: "PRSV-40", brandId: B_SCANIA, worksiteId: ARA }))
      expect(result).toMatchObject({ ok: true, data: { vehicleId: "veh-ka140", incorporated: true } })
      const probe = await testDb.execute(sql`select n from lock_probe`) as unknown as { rows: Array<{ n: number }> }
      expect(probe.rows).toHaveLength(1)
      expect(probe.rows[0]!.n).toBeGreaterThan(0)
    } finally {
      await testDb.execute(sql`drop trigger if exists lock_probe_trg on mant_equipment_profiles`)
      await testDb.execute(sql`drop function if exists lock_probe_fn()`)
      await testDb.execute(sql`drop table if exists lock_probe`)
    }
  })
})

describe("consulta de calce de «Nuevo equipo»", () => {
  it("un código que calza dice faena, tipo y patente, sin diferencias", async () => {
    const result = await lookupFleetCalce(jefe, calceQuery({ code: "KA-115", plate: "BCDF-12", worksiteId: CHO }))
    expect(result).toEqual({
      kind: "match", canTransfer: true,
      match: {
        vehicleId: "veh-ka115", code: "KA-115", plate: "BCDF-12", noPlate: false, equipmentTypeId: T_CAMION, typeName: "Camión (prueba)",
        worksiteId: CHO, worksiteName: "Cholguán", model: null, year: null, conflicts: [],
      },
    })
  })

  it("con lo escrito distinto de la flota lista cada diferencia y no dice que calza", async () => {
    const result = await lookupFleetCalce(jefe, calceQuery({ code: "KA-115", plate: "PRTV-15", equipmentTypeId: T_EXCAVADORA, worksiteId: ARA }))
    expect(result.kind).toBe("match")
    if (result.kind !== "match") return
    expect(result.match.conflicts).toEqual([
      "La patente de KA-115 es BCDF-12 en la flota: no se cambia desde aquí. Corrígela en Vehículos.",
      "KA-115 es «Camión (prueba)» en la flota: el tipo no se cambia desde aquí. Cámbialo en Vehículos.",
      "La faena de KA-115 es Cholguán. Para cambiar de faena usa «Trasladar equipos».",
    ])
  })

  it("un modelo y un año escritos sobre una flota que no los tiene aparecen como diferencias", async () => {
    // KA-130 aún no está en Mantención (la incorporación es la última prueba): su flota no tiene modelo ni año.
    const result = await lookupFleetCalce(jefe, calceQuery({ code: "KA-130", plate: "PRST-30", model: "R450", year: 2021, worksiteId: ARA }))
    expect(result.kind === "match" && result.match.conflicts).toEqual([
      "La flota no tiene modelo para KA-130: no se completa desde aquí. Complétalo en Vehículos.",
      "La flota no tiene año para KA-130: no se completa desde aquí. Complétalo en Vehículos.",
    ])
  })

  it("un vehículo fuera de las faenas de quien consulta da sólo el mensaje genérico, sin su código, patente, faena ni tipo", async () => {
    const result = await lookupFleetCalce(encargado, calceQuery({ code: "KA-120", plate: "XYZW-20", worksiteId: ARA }))
    expect(result).toEqual({ kind: "outside", message: FLEET_CALCE_OUTSIDE })
    const text = JSON.stringify(result)
    for (const secret of ["KA-120", "XYZW", "Biodiversa", "veh-ka120", "Camión"]) expect(text).not.toContain(secret)
  })

  it("y el alta de ese mismo vehículo sigue rechazada, sin escribir nada", async () => {
    const before = await snapshot()
    const result = await createEquipment(encargado, input({ code: "KA-120", plate: "XYZW-20", worksiteId: ARA }))
    expect(!result.ok && result.fieldErrors.code).toBe("Ese vehículo es de una faena que no administras: no puedes incorporarlo.")
    expect(await snapshot()).toEqual(before)
  })

  it("un vehículo en una faena inactiva no pasa como «calza»: la consulta dice por qué no se puede incorporar", async () => {
    const result = await lookupFleetCalce(jefe, calceQuery({ code: "KA-150", plate: "TVWX-15", worksiteId: TEN }))
    expect(result.kind).toBe("match")
    if (result.kind !== "match") return
    expect(result.match.conflicts).toEqual(["La faena Teno está inactiva: no se puede incorporar el equipo hasta reactivarla."])
  })

  it("un código que no está en la flota no devuelve coincidencia", async () => {
    expect(await lookupFleetCalce(jefe, calceQuery({ code: "KA-999", plate: "ZZZZ-99" }))).toEqual({ kind: "none" })
  })
})

describe("idempotencia: dos corridas iguales dejan cero diferencias", () => {
  it("incorporar dos veces el mismo vehículo: la segunda se rechaza y la base queda igual", async () => {
    // KA-130 no se usó en las pruebas anteriores: la primera corrida es la que incorpora.
    const run = () => createEquipment(jefe, input({ code: "KA-130", plate: "PRST-30", brandId: B_SCANIA, worksiteId: ARA }))
    expect((await run()).ok).toBe(true)
    const afterFirst = await snapshot()
    const second = await run()
    expect(second).toMatchObject({ ok: false, fieldErrors: { code: "Ya existe un equipo con el código KA-130." } })
    expect(await snapshot()).toEqual(afterFirst)
    // Ya incorporado, la consulta de calce no ofrece aviso.
    expect(await lookupFleetCalce(jefe, calceQuery({ code: "KA-130", plate: "PRST-30", worksiteId: ARA }))).toEqual({ kind: "none" })
  })

  it("rechazar dos veces el mismo alta no cambia la flota", async () => {
    const run = () => createEquipment(jefe, input({ code: "KA-115", plate: "BCDF-12", worksiteId: ARA }))
    const before = await snapshot()
    expect((await run()).ok).toBe(false)
    const once = await snapshot()
    expect((await run()).ok).toBe(false)
    expect(await snapshot()).toEqual(once)
    expect(once).toEqual(before)
  })
})
