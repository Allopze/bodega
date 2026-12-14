/**
 * «No se consigue» contra carreras (A7, NP-10, D35) sobre Postgres real.
 *
 * `markItemUnavailable` bloquea en el mismo orden que `cancelRequest` y `rejectItem`: el ítem primero, la solicitud (padre) después y
 * recién entonces las líneas de la nota de pedido. Lo que se custodia:
 *  1. dos «No se consigue» sobre el MISMO ítem: uno gana y el otro se rechaza limpio (una sola decisión, un solo rechazo);
 *  2. dos sobre ítems DISTINTOS de la misma solicitud: ambos pasan y el padre no queda con un estado derivado obsoleto (DAT-1);
 *  3. uno contra la cancelación de la solicitud: ambos terminan (sin deadlock) y la línea de la nota nunca queda «en compra» sin comprador.
 *
 * Requires a real PostgreSQL database.
 * Gate: UNAVAILABLE_ITEMS_CONCURRENCY_ALLOW_DESTRUCTIVE_RESET=true
 */
import path from "node:path"
import postgres from "postgres"
import { drizzle } from "drizzle-orm/postgres-js"
import { migrate } from "drizzle-orm/postgres-js/migrator"
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import { eq, sql } from "drizzle-orm"
import * as schema from "@/db/schema"
import {
  assertSafeDestructiveDatabase,
  getDatabaseNameFromUrl,
  getMaintenanceDatabaseUrl,
  quotePostgresIdentifier,
} from "@/lib/testing/destructive-database-guard"

// Los avisos no son lo que se prueba aquí: no escriben ni mandan correos.
vi.mock("@/lib/services/notification-create", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/services/notification-create")>()),
  notifyManyUser: vi.fn(async () => {}),
  notifyAfterCommit: vi.fn(() => {}),
}))

const databaseUrl = process.env.UNAVAILABLE_ITEMS_CONCURRENCY_DATABASE_URL ?? process.env.DATABASE_URL
const canResetDatabase = process.env.UNAVAILABLE_ITEMS_CONCURRENCY_ALLOW_DESTRUCTIVE_RESET === "true"
const describeIf = databaseUrl && canResetDatabase ? describe : describe.skip

let client: postgres.Sql | undefined
let testDb: ReturnType<typeof drizzle<typeof schema>> | undefined

const REASON = "No existe en el mercado y el proveedor lo descontinuó"
const actor = { userId: "u-un-comprador", email: "comprador@test.local" }

describeIf("«No se consigue» concurrency on real Postgres", () => {
  beforeAll(async () => {
    assertSafeDestructiveDatabase({
      databaseUrl: databaseUrl!,
      allowDestructiveReset: canResetDatabase,
      context: "UNAVAILABLE_ITEMS_CONCURRENCY",
    })
    await ensureDatabaseExists(databaseUrl!)
    await resetPublicSchema(databaseUrl!)

    const migrationClient = postgres(databaseUrl!, { max: 1 })
    await migrate(drizzle(migrationClient), { migrationsFolder: path.resolve(process.cwd(), "db/migrations") })
    await migrationClient.end()

    client = postgres(databaseUrl!, { max: 10 })
    testDb = drizzle(client, { schema })

    const globalWithDb = globalThis as typeof globalThis & { __db?: unknown }
    globalWithDb.__db = undefined
    process.env.DATABASE_URL = databaseUrl
    vi.resetModules()
  })

  afterAll(async () => {
    const globalWithDb = globalThis as typeof globalThis & { __db?: unknown }
    globalWithDb.__db = undefined
    await client?.end()
  })

  beforeEach(async () => {
    await getTestDb().execute(sql`truncate table users, worksites cascade`)
  })

  it("two concurrent «No se consigue» on the same item: one wins, the other is refused cleanly", async () => {
    const db = getTestDb()
    await seed(db, 2)
    const { markItemUnavailable } = await import("@/lib/services/purchasing-module/unavailable-items")

    const results = await Promise.allSettled([
      markItemUnavailable({ itemId: "ri-1", reason: REASON, actor, scope: "all" }),
      markItemUnavailable({ itemId: "ri-1", reason: REASON, actor, scope: "all" }),
    ])

    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1)
    const refused = results.find((result): result is PromiseRejectedResult => result.status === "rejected")!
    expect(String(refused.reason)).not.toMatch(/deadlock/i)
    expect(String(refused.reason)).toMatch(/ya está rechazado/)

    const decisions = await db.select().from(schema.approvalDecisions).where(eq(schema.approvalDecisions.requestItemId, "ri-1"))
    expect(decisions).toHaveLength(1)
    expect((await lineResolution(db, "npi-1"))).toBe("rechazada")
  })

  it("two concurrent «No se consigue» on different items of one request leave the parent consistent (DAT-1)", async () => {
    const db = getTestDb()
    await seed(db, 2)
    const { markItemUnavailable } = await import("@/lib/services/purchasing-module/unavailable-items")

    const results = await Promise.allSettled([
      markItemUnavailable({ itemId: "ri-1", reason: REASON, actor, scope: "all" }),
      markItemUnavailable({ itemId: "ri-2", reason: REASON, actor, scope: "all" }),
    ])

    for (const result of results) {
      if (result.status === "rejected") throw result.reason
    }
    const [parent] = await db.select().from(schema.purchaseRequests).where(eq(schema.purchaseRequests.id, "req-1"))
    // Con los dos ítems rechazados el padre es «rechazada»: una lectura de hermanos obsoleta lo dejaría «approved».
    expect(parent!.status).toBe("rejected")
    const [note] = await db.select().from(schema.mantPartsNotes).where(eq(schema.mantPartsNotes.id, "np-1"))
    expect(note!.status).toBe("rechazada")
  })

  it("a «No se consigue» racing the cancellation of the request never deadlocks and never strands the note line", async () => {
    const db = getTestDb()
    await seed(db, 2)
    const { markItemUnavailable } = await import("@/lib/services/purchasing-module/unavailable-items")
    const { cancelRequest } = await import("@/lib/requests/request-service-module/cancel-request")

    const results = await Promise.allSettled([
      markItemUnavailable({ itemId: "ri-1", reason: REASON, actor, scope: "all" }),
      cancelRequest("req-1", actor.userId, "Carrera de prueba"),
    ])

    // Los dos terminan (ninguno cuelga) y ninguno aborta por deadlock: perder la carrera es un rechazo de negocio.
    expect(results).toHaveLength(2)
    for (const result of results) {
      if (result.status === "rejected") expect(String(result.reason)).not.toMatch(/deadlock/i)
    }
    // Pase lo que pase, la línea no queda «en compra» sin un comprador vivo: o se rechazó (No se consigue) o volvió a pendiente (cancelación).
    expect(["rechazada", "pendiente"]).toContain(await lineResolution(db, "npi-1"))
    expect(["rechazada", "pendiente"]).toContain(await lineResolution(db, "npi-2"))
    const [parent] = await db.select().from(schema.purchaseRequests).where(eq(schema.purchaseRequests.id, "req-1"))
    expect(["cancelled", "approved", "rejected"]).toContain(parent!.status)
  })
})

function getTestDb() {
  if (!testDb) throw new Error("Postgres test DB was not initialized")
  return testDb
}

async function lineResolution(db: ReturnType<typeof drizzle<typeof schema>>, id: string) {
  const [row] = await db.select({ resolution: schema.mantPartsNoteItems.resolution }).from(schema.mantPartsNoteItems).where(eq(schema.mantPartsNoteItems.id, id))
  return row!.resolution
}

/** Una nota con `count` líneas «en compra» y la solicitud aprobada que las compra, un ítem por línea. */
async function seed(db: ReturnType<typeof drizzle<typeof schema>>, count: number) {
  const now = new Date().toISOString()
  await db.insert(schema.users).values([
    { id: actor.userId, name: "Comprador", email: actor.email, hashedPassword: "x", isActive: true, createdAt: now, updatedAt: now },
    { id: "u-autor", name: "Mecánico", email: "autor@test.local", hashedPassword: "x", isActive: true, createdAt: now, updatedAt: now },
  ])
  await db.insert(schema.worksites).values({ id: "ws-un", name: "Faena no se consigue", code: "UN-TEST", isActive: true, createdAt: now, updatedAt: now })
  await db.insert(schema.mantPartsNotes).values({
    id: "np-1", code: "NP-2026-9001", worksiteId: "ws-un", requestedByUserId: "u-autor", destination: "taller", status: "en_compra",
  })
  await db.insert(schema.purchaseRequests).values({
    id: "req-1", code: "REP-2026-9001", worksiteId: "ws-un", requesterId: "u-autor", requestType: "repuestos", urgency: "normal",
    status: "approved", createdAt: now, updatedAt: now,
  })
  for (let index = 1; index <= count; index += 1) {
    await db.insert(schema.mantPartsNoteItems).values({
      id: `npi-${index}`, noteId: "np-1", description: `Repuesto ${index}`, quantity: 1, resolution: "en_compra",
      resolvedByUserId: "u-autor", resolvedAt: now, sortOrder: index - 1,
    })
    await db.insert(schema.purchaseRequestItems).values({
      id: `ri-${index}`, requestId: "req-1", productNameFree: `Repuesto ${index}`, quantity: 1, unitOfMeasure: "unidad",
      status: "approved", partsNoteItemId: `npi-${index}`, sortOrder: index - 1, createdAt: now, updatedAt: now,
    })
  }
}

async function resetPublicSchema(url: string) {
  const setupClient = postgres(url, { max: 1 })
  const setupDb = drizzle(setupClient)
  try {
    await setupDb.execute(sql`DROP SCHEMA IF EXISTS drizzle CASCADE`)
    await setupDb.execute(sql`DROP SCHEMA IF EXISTS public CASCADE`)
    await setupDb.execute(sql`CREATE SCHEMA public`)
    await setupDb.execute(sql`CREATE SCHEMA drizzle`)
    await setupDb.execute(sql`GRANT ALL ON SCHEMA public TO PUBLIC`)
  } finally {
    await setupClient.end()
  }
}

async function ensureDatabaseExists(url: string) {
  const databaseName = getDatabaseNameFromUrl(url)
  const maintenanceClient = postgres(getMaintenanceDatabaseUrl(url), { max: 1 })
  try {
    const rows = await maintenanceClient<{ exists: number }[]>`
      SELECT 1 AS exists FROM pg_database WHERE datname = ${databaseName} LIMIT 1
    `
    if (rows.length === 0) {
      await maintenanceClient.unsafe(`CREATE DATABASE ${quotePostgresIdentifier(databaseName)}`)
    }
  } finally {
    await maintenanceClient.end()
  }
}
