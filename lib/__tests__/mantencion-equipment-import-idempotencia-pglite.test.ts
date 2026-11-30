import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import { eq } from "drizzle-orm"
import ExcelJS from "exceljs"
import path from "node:path"
import { beforeAll, describe, expect, it, vi } from "vitest"
import * as schema from "@/db/schema"
import type { DB } from "@/db"
import { migratePGlite } from "@/lib/testing/pglite-migrate"

/*
 * Idempotencia de la importación de equipos de Mantención: confirmar dos veces la misma planilla deja la
 * base exactamente igual y la segunda vez no escribe auditoría ni historial. Cubre el alta de equipos nuevos
 * y la actualización de uno ya existente (la corrida que repite el cambio no cambia nada).
 */

// Cada SQL que ejecuta la importación, en orden: la prueba del candado mira en qué posición cae.
const queries: string[] = []
const pg = new PGlite()
const testDb = drizzle(pg, { schema, logger: { logQuery: (query: string) => { queries.push(query) } } }) as unknown as DB
const testGlobal = globalThis as typeof globalThis & { __db?: DB }
testGlobal.__db = testDb

vi.mock("@/db", () => ({
  get db() { return testGlobal.__db },
  get Tx() { return undefined },
}))
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }))

const { commitEquipmentImport } = await import("@/lib/services/mantencion/equipment-import")
const { applyUpdate } = await import("@/lib/services/mantencion/equipment")
const { loadEquipmentCatalogs, loadEquipmentCurrent, resolveEquipment } = await import("@/lib/services/mantencion/equipment-resolve")

const actor = { userId: "u-jefe-idem", email: "jefe-idem@example.test" }
const TYPE = "t-camion-idem"
const BRAND = "b-scania-idem"
const WORKSITE = "ws-arauco-idem"

const HEADERS = ["Código", "Patente", "Tipo de equipo", "Marca", "Modelo", "Año", "Faena", "Pauta", "Lectura inicial", "Fecha de la lectura"]

async function workbookBuffer(rows: Array<Array<string | number | null>>): Promise<ArrayBuffer> {
  const workbook = new ExcelJS.Workbook()
  const sheet = workbook.addWorksheet("Equipos")
  sheet.addRow(HEADERS)
  for (const row of rows) sheet.addRow(row)
  const buffer = Buffer.from(await workbook.xlsx.writeBuffer())
  return buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength) as ArrayBuffer
}

const NEW_ROWS: Array<Array<string | number | null>> = [
  ["IM-1", "BCDG-12", "Camión (idem)", "Scania", "P360", 2020, "Arauco", null, 40312, "01-10-2026"],
  ["IM-2", "BCDH-34", "Camión (idem)", "Scania", null, null, "Arauco", null, null, null],
]

/** Foto de lo que escribe la importación: si dos corridas dejan la misma foto, no hubo diferencias. */
async function snapshot(): Promise<string> {
  const vehicles = await testDb.select().from(schema.fuelVehicles)
  const profiles = await testDb.select().from(schema.mantEquipmentProfiles)
  const history = await testDb.select().from(schema.mantEquipmentHistory)
  const audit = await testDb.select().from(schema.auditLog)
  const sorted = <T>(rows: T[], key: (row: T) => string) => [...rows].sort((a, b) => key(a).localeCompare(key(b)))
  return JSON.stringify({
    vehicles: sorted(vehicles, (row) => row.id),
    profiles: sorted(profiles, (row) => row.vehicleId),
    history: sorted(history, (row) => row.id),
    audit: sorted(audit, (row) => row.id),
  })
}

beforeAll(async () => {
  await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))
  const now = new Date().toISOString()
  await testDb.insert(schema.users).values({ id: actor.userId, name: "Jefatura Idempotencia", email: actor.email, hashedPassword: "hash", isActive: true, createdAt: now, updatedAt: now })
  await testDb.insert(schema.worksites).values({ id: WORKSITE, name: "Arauco", code: "FN-ARA-IDEM", isActive: true })
  await testDb.insert(schema.fuelEquipmentTypes).values({
    id: TYPE, slug: "test-camion-idem", name: "Camión (idem)", category: "truck", defaultMeterType: "odometer", defaultPerformanceUnit: "km_per_liter",
  })
  await testDb.insert(schema.mantBrands).values({ id: BRAND, name: "Scania", nameKey: "scania" })
})

describe("importación de equipos: dos corridas iguales dejan cero diferencias", () => {
  it("confirmar dos veces la misma planilla de equipos nuevos: la segunda no escribe nada", async () => {
    const buffer = await workbookBuffer(NEW_ROWS)
    const first = await commitEquipmentImport(actor, buffer, "idem.xlsx")
    expect(first).toMatchObject({ ok: true, data: { created: 2, errors: 0 } })
    const afterFirst = await snapshot()
    // La foto no puede estar vacía: si no hubiera nada que comparar, la igualdad de abajo no probaría nada.
    expect(JSON.parse(afterFirst)).toMatchObject({ vehicles: expect.any(Array), profiles: expect.any(Array), audit: expect.any(Array) })
    expect(JSON.parse(afterFirst).vehicles).toHaveLength(2)
    expect(JSON.parse(afterFirst).profiles).toHaveLength(2)

    const second = await commitEquipmentImport(actor, buffer, "idem.xlsx")
    expect(second).toMatchObject({ ok: true, data: { created: 0, incorporated: 0, updated: 0, unchanged: 2, errors: 0 } })
    expect(await snapshot()).toBe(afterFirst)
  })

  it("una planilla que cambia el modelo de un equipo existente converge: repetirla no cambia nada", async () => {
    const update = await workbookBuffer([["IM-1", null, null, null, "P361", null, null, null, null, null]])
    const first = await commitEquipmentImport(actor, update, "idem-2.xlsx")
    expect(first).toMatchObject({ ok: true, data: { updated: 1, errors: 0 } })
    const afterFirst = await snapshot()

    const second = await commitEquipmentImport(actor, update, "idem-2.xlsx")
    expect(second).toMatchObject({ ok: true, data: { updated: 0, unchanged: 1, errors: 0 } })
    expect(await snapshot()).toBe(afterFirst)
  })

  it("confirmar toma el candado de la importación antes de leer o escribir nada", async () => {
    queries.length = 0
    const sinCambios = await workbookBuffer([["IM-1", null, null, null, null, null, null, null, null, null]])
    expect(await commitEquipmentImport(actor, sinCambios, "candado.xlsx")).toMatchObject({ ok: true, data: { unchanged: 1, errors: 0 } })
    // El candado con la clave propia de la importación de equipos es el primer SQL de la confirmación.
    expect(queries.findIndex((query) => query.includes("pg_advisory_xact_lock(hashtext('mant-equipment-import'))"))).toBe(0)
  })

  it("una planilla con modelo y año vacíos no borra los que el equipo ya tiene", async () => {
    // IM-1 quedó con el modelo P361 y el año 2020 en las pruebas anteriores: una celda vacía no es una orden de borrar.
    const antes = await snapshot()
    const vacia = await workbookBuffer([["IM-1", null, null, null, null, null, null, null, null, null]])
    expect(await commitEquipmentImport(actor, vacia, "vacia.xlsx")).toMatchObject({ ok: true, data: { updated: 0, unchanged: 1, errors: 0 } })
    expect(await datosDe("IM-1")).toMatchObject({ model: "P361", year: 2020 })
    // Y no queda rastro: ni historial ni auditoría.
    expect(await snapshot()).toBe(antes)
  })

  it("una planilla con modelo y año nuevos sí los cambia; el historial sólo registra esos dos campos y repetirla no escribe nada", async () => {
    const historialAntes = (await testDb.select().from(schema.mantEquipmentHistory)).map((row) => row.id)
    const nuevo = await workbookBuffer([["IM-1", null, null, null, "P362", 2021, null, null, null, null]])
    expect(await commitEquipmentImport(actor, nuevo, "nuevo.xlsx")).toMatchObject({ ok: true, data: { updated: 1, errors: 0 } })
    expect(await datosDe("IM-1")).toMatchObject({ model: "P362", year: 2021 })
    const nuevas = (await testDb.select().from(schema.mantEquipmentHistory)).filter((row) => !historialAntes.includes(row.id))
    expect(nuevas).toHaveLength(1)
    expect(Object.keys(nuevas[0]!.changes).sort()).toEqual(["Año", "Modelo"])

    const despues = await snapshot()
    expect(await commitEquipmentImport(actor, nuevo, "nuevo.xlsx")).toMatchObject({ ok: true, data: { updated: 0, unchanged: 1, errors: 0 } })
    expect(await snapshot()).toBe(despues)
  })

  it("applyUpdate no borra el modelo ni el año si lo resuelto llega vacío, y no escribe historial ni auditoría", async () => {
    // La planilla hoy conserva ambos antes de llegar aquí (inputFromRow); la función no debe depender de eso.
    const [vehiculo] = await testDb.select({ id: schema.fuelVehicles.id }).from(schema.fuelVehicles).where(eq(schema.fuelVehicles.code, "IM-1"))
    const antes = await snapshot()
    const escribio = await testDb.transaction(async (tx) => {
      const current = await loadEquipmentCurrent(tx, vehiculo!.id)
      const catalogs = await loadEquipmentCatalogs(tx)
      const resuelto = await resolveEquipment(tx, {
        code: current!.fields.code, plate: current!.fields.plate, noPlate: current!.fields.noPlate,
        equipmentTypeId: current!.equipmentTypeId, brandId: current!.brandId, model: "", year: null,
        worksiteId: current!.worksiteId, newWorksiteName: "", scheduleId: current!.scheduleId,
        initialReading: current!.fields.initialReading, initialReadingDate: current!.fields.initialReadingDate,
      }, { current: current!, catalogs, keepWorksiteId: current!.worksiteId, ignoreLockedInitialReading: true })
      if (!resuelto.ok) throw new Error(`Resolución de prueba fallida: ${JSON.stringify(resuelto.fieldErrors)}`)
      return applyUpdate(tx, actor, current!, resuelto.value, "import")
    })
    expect(escribio).toBe(false)
    expect(await datosDe("IM-1")).toMatchObject({ model: "P362", year: 2021 })
    expect(await snapshot()).toBe(antes)
  })
})

async function datosDe(code: string) {
  const [row] = await testDb.select({ model: schema.fuelVehicles.model, year: schema.fuelVehicles.year })
    .from(schema.fuelVehicles).where(eq(schema.fuelVehicles.code, code))
  return row
}
