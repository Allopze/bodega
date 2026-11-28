/**
 * CMB-1 y CMB-3 contra un PostgreSQL real (no PGlite: PGlite serializa las
 * transacciones en una sola conexión y no puede ejercitar un candado).
 *
 * Técnica determinista, sin carreras a ciegas: una transacción aparte toma el
 * mismo `pg_advisory_xact_lock` que debe tomar el código, se lanza la acción y
 * se comprueba que ESPERA; mientras tanto la transacción retenida escribe lo
 * que una acción simultánea habría escrito, y al soltar el candado la acción
 * tiene que ver ese dato (duplicado detectado, retroceso detectado). Sin el
 * candado, la acción termina de inmediato leyendo «nada» y el test falla.
 *
 * Requiere una base desechable. Gate: CO_L6_ALLOW_DESTRUCTIVE_RESET=true y
 * CO_L6_DATABASE_URL (nombre con _test/_e2e/_tmp), p. ej.
 *   CO_L6_DATABASE_URL=postgres://postgres:postgres@127.0.0.1:55432/bodega_test_co_l6
 */
import path from "node:path"
import postgres from "postgres"
import { drizzle } from "drizzle-orm/postgres-js"
import { migrate } from "drizzle-orm/postgres-js/migrator"
import { eq } from "drizzle-orm"
import { NextRequest } from "next/server"
import type { Session } from "next-auth"
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import * as schema from "@/db/schema"
import {
  assertSafeDestructiveDatabase,
  getDatabaseNameFromUrl,
  getMaintenanceDatabaseUrl,
  quotePostgresIdentifier,
} from "@/lib/testing/destructive-database-guard"

vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn() }))
// `redirect` lanza una excepción de control de flujo: en el test basta con registrarla.
vi.mock("next/navigation", () => ({ redirect: vi.fn() }))
const mockAuth = vi.hoisted(() => vi.fn())
vi.mock("@/lib/auth/auth", () => ({ auth: mockAuth }))

const databaseUrl = process.env.CO_L6_DATABASE_URL ?? process.env.DATABASE_URL
const canResetDatabase = process.env.CO_L6_ALLOW_DESTRUCTIVE_RESET === "true"
const describeIf = databaseUrl && canResetDatabase ? describe : describe.skip

let client: postgres.Sql | undefined
let testDb: ReturnType<typeof drizzle<typeof schema>> | undefined
const getTestDb = () => {
  if (!testDb) throw new Error("Postgres test DB was not initialized")
  return testDb
}

function session(): Session {
  return {
    user: {
      id: "u-1", name: "Admin", email: "admin@example.com", roles: ["admin"],
      permissions: ["combustibles:view", "combustibles:view_costs", "combustibles:import", "combustibles:create"],
      worksiteIds: [], primaryWorksiteId: null, avatarColor: null, isActive: true, isGlobal: true,
    },
    expires: "2099-01-01T00:00:00.000Z",
  } as Session
}

/** Mantiene una transacción abierta con candados hasta `release()`, y devuelve cuando ya los tomó. */
async function holdLock(lockKeys: string[]) {
  let release!: () => void
  const released = new Promise<void>((resolve) => { release = resolve })
  let onLocked!: () => void
  const locked = new Promise<void>((resolve) => { onLocked = resolve })
  let work: (tx: postgres.TransactionSql) => Promise<void> = async () => {}
  const done = client!.begin(async (tx) => {
    for (const key of lockKeys) await tx`select pg_advisory_xact_lock(hashtext(${key}))`
    onLocked()
    await released
    await work(tx)
  })
  await locked
  return { release: (fn?: (tx: postgres.TransactionSql) => Promise<void>) => { if (fn) work = fn; release(); return done } }
}

/** ¿La promesa sigue pendiente tras `ms`? */
async function stillPending(promise: Promise<unknown>, ms = 400) {
  const marker = Symbol("pending")
  return (await Promise.race([promise.then(() => "done", () => "done"), new Promise((r) => setTimeout(() => r(marker), ms))])) === marker
}

describeIf("combustibles — candados de importación y de la serie del medidor (real Postgres)", () => {
  beforeAll(async () => {
    assertSafeDestructiveDatabase({ databaseUrl: databaseUrl!, allowDestructiveReset: canResetDatabase, context: "CO_L6" })
    await recreateDatabase(databaseUrl!)
    const migrationClient = postgres(databaseUrl!, { max: 1 })
    await migrate(drizzle(migrationClient), { migrationsFolder: path.resolve(process.cwd(), "db/migrations") })
    await migrationClient.end()
    client = postgres(databaseUrl!, { max: 10 })
    testDb = drizzle(client, { schema })
    ;(globalThis as typeof globalThis & { __db?: unknown }).__db = undefined
    process.env.DATABASE_URL = databaseUrl
  })

  afterAll(async () => {
    ;(globalThis as typeof globalThis & { __db?: unknown }).__db = undefined
    await client?.end()
  })

  beforeEach(async () => {
    vi.clearAllMocks()
    mockAuth.mockResolvedValue(session())
    const db = getTestDb()
    await db.delete(schema.fuelLoads)
    await db.delete(schema.fuelVehicles)
    await db.delete(schema.fuelSuppliers)
    await db.delete(schema.fuelEquipmentTypes)
    await db.delete(schema.auditLog)
    await db.delete(schema.users)
    await db.delete(schema.worksites)
    await db.insert(schema.worksites).values({ id: "ws-a", name: "Faena A", code: "FN-A" })
    await db.insert(schema.users).values({ id: "u-1", name: "Admin", email: "admin@example.com", hashedPassword: "x" })
    await db.insert(schema.fuelSuppliers).values({ id: "sup-1", name: "COPEC", isActive: true })
    await db.insert(schema.fuelEquipmentTypes).values({ id: "fet-1", slug: "camion", name: "Camión" })
    await db.insert(schema.fuelVehicles).values({
      id: "veh-1", plate: "AAAA11", type: "camion", equipmentTypeId: "fet-1", worksiteId: "ws-a", isActive: true,
      meterType: "odometer", performanceUnit: "km_per_liter",
    })
  })

  async function loadRoutes() {
    vi.resetModules()
    return {
      importRoute: await import("@/app/api/combustibles/import/route"),
      loads: await import("@/app/(app)/combustibles/actions-module/loads"),
    }
  }

  it("CMB-1: una importación espera al candado del proveedor y mes, y al soltarlo detecta el duplicado", async () => {
    const { importRoute } = await loadRoutes()
    const parsedLoad = {
      rowIndex: 2, loadDate: "2026-01-15", month: "2026-01", serviceType: "TCT", vehicle: "AAAA11", supplier: "COPEC", worksite: "FAENA A",
      product: "PETROLEO DIESEL", receiptNumber: "F-1", liters: 100, iecFixed: 0, iecVariable: 0, baseAmount: 1000, iecTotal: 0, ivaAmount: 190, totalAmount: 1190,
    }
    const request = () => new NextRequest("http://localhost/api/combustibles/import", {
      method: "POST", body: JSON.stringify({ loads: [parsedLoad], faenaMapping: {} }), headers: { "content-type": "application/json" },
    })

    const held = await holdLock(["fuel_import:COPEC:2026-01"])
    const pending = importRoute.POST(request())
    expect(await stillPending(pending)).toBe(true)

    // Lo que habría escrito el envío simultáneo que ganó la carrera.
    await held.release(async (tx) => {
      await tx`insert into fuel_loads (id, load_date, month, service_type, vehicle_id, fuel_supplier_id, worksite_id, product, product_id, receipt_number, liters, base_amount, iva_amount, total_amount, status, created_by)
        values ('load-primero', '2026-01-15', '2026-01', 'TCT', 'veh-1', 'sup-1', 'ws-a', 'PETROLEO DIESEL', 'fuel-diesel', 'F-1', 100, 1000, 190, 1190, 'registered', 'u-1')`
    })
    const res = await pending
    const json = await res.json()

    expect(json.imported).toBe(0)
    expect(json.errors[0]).toMatchObject({ field: "FACTURA" })
    const rows = await getTestDb().select().from(schema.fuelLoads)
    expect(rows).toHaveLength(1)
  })

  it("CMB-1: dos envíos simultáneos del mismo archivo insertan una sola carga y dejan una sola auditoría", async () => {
    const { importRoute } = await loadRoutes()
    const parsedLoad = {
      rowIndex: 2, loadDate: "2026-01-15", month: "2026-01", serviceType: "TCT", vehicle: "AAAA11", supplier: "COPEC", worksite: "FAENA A",
      product: "PETROLEO DIESEL", receiptNumber: "F-2", liters: 100, iecFixed: 0, iecVariable: 0, baseAmount: 1000, iecTotal: 0, ivaAmount: 190, totalAmount: 1190,
    }
    const request = () => new NextRequest("http://localhost/api/combustibles/import", {
      method: "POST", body: JSON.stringify({ loads: [parsedLoad], faenaMapping: {} }), headers: { "content-type": "application/json" },
    })
    const responses = await Promise.all([importRoute.POST(request()), importRoute.POST(request())])
    const bodies = await Promise.all(responses.map((r) => r.json()))
    expect(bodies.map((b) => b.imported).sort()).toEqual([0, 1])
    expect(await getTestDb().select().from(schema.fuelLoads)).toHaveLength(1)
    const audits = await getTestDb().select().from(schema.auditLog).where(eq(schema.auditLog.entityType, "fuel_load_import"))
    expect(audits).toHaveLength(1)
  })

  it("CMB-3: el alta de una carga espera al candado de la serie del equipo y al soltarlo ve la lectura que entró primero", async () => {
    const { loads } = await loadRoutes()
    const form = new FormData()
    for (const [k, v] of Object.entries({
      loadDate: "2026-01-15", serviceType: "TCT", vehicleId: "veh-1", fuelSupplierId: "sup-1", worksiteId: "ws-a", product: "PETROLEO DIESEL",
      liters: "100", baseAmount: "1000", iecFixed: "0", iecVariable: "0", iecTotal: "0", ivaAmount: "190", totalAmount: "1190", odometerReading: "900",
    })) form.set(k, v)

    const held = await holdLock(["fuel_tae_vehicle:veh-1"])
    const pending = loads.createFuelLoadAction({ ok: false, message: "" }, form)
    expect(await stillPending(pending)).toBe(true)

    // La alta simultánea que ganó la carrera: lectura 1000 el mismo día.
    await held.release(async (tx) => {
      await tx`insert into fuel_loads (id, load_date, month, service_type, vehicle_id, fuel_supplier_id, worksite_id, product, product_id, liters, base_amount, iva_amount, total_amount, odometer_reading, status, created_by)
        values ('load-primera', '2026-01-15', '2026-01', 'TCT', 'veh-1', 'sup-1', 'ws-a', 'PETROLEO DIESEL', 'fuel-diesel', 100, 1000, 190, 1190, 1000, 'registered', 'u-1')`
    })
    const result = await pending

    expect(result).toMatchObject({ ok: false, message: "Revisa la lectura del medidor" })
    expect(result.fieldErrors?.odometerReading?.[0]).toMatch(/menor que la última registrada/)
    expect(await getTestDb().select().from(schema.fuelLoads)).toHaveLength(1)
  })
})

/**
 * Base nueva en cada corrida. `DROP SCHEMA public CASCADE` sobre un esquema ya
 * migrado agota `max_locks_per_transaction` (cientos de tablas), así que se
 * recrea la base entera; el guard de arriba ya exigió un nombre desechable.
 */
async function recreateDatabase(url: string) {
  const databaseName = getDatabaseNameFromUrl(url)
  const maintenanceClient = postgres(getMaintenanceDatabaseUrl(url), { max: 1 })
  try {
    await maintenanceClient.unsafe(`DROP DATABASE IF EXISTS ${quotePostgresIdentifier(databaseName)} WITH (FORCE)`)
    await maintenanceClient.unsafe(`CREATE DATABASE ${quotePostgresIdentifier(databaseName)}`)
  } finally {
    await maintenanceClient.end()
  }
}
