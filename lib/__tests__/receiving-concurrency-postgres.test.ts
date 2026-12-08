/**
 * Concurrency test for receiving service.
 *
 * Validates that two concurrent registerReceipt calls against the same
 * purchase order item are serialized by SELECT ... FOR UPDATE, so only
 * one succeeds when the combined quantity exceeds the pending amount.
 *
 * Requires a real PostgreSQL database (same pattern as stock-concurrency-postgres.test.ts).
 * Gate: RECEIVING_CONCURRENCY_ALLOW_DESTRUCTIVE_RESET=true
 */
import path from "node:path"
import postgres from "postgres"
import { drizzle } from "drizzle-orm/postgres-js"
import { migrate } from "drizzle-orm/postgres-js/migrator"
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest"
import { eq, sql } from "drizzle-orm"
import * as schema from "@/db/schema"
import {
  assertSafeDestructiveDatabase,
  getDatabaseNameFromUrl,
  getMaintenanceDatabaseUrl,
  quotePostgresIdentifier,
} from "@/lib/testing/destructive-database-guard"

const databaseUrl = process.env.RECEIVING_CONCURRENCY_DATABASE_URL ?? process.env.DATABASE_URL
const canResetDatabase = process.env.RECEIVING_CONCURRENCY_ALLOW_DESTRUCTIVE_RESET === "true"
const describeIf = databaseUrl && canResetDatabase ? describe : describe.skip

let client: postgres.Sql | undefined
let testDb: ReturnType<typeof drizzle<typeof schema>> | undefined

describeIf("receiving concurrency on real Postgres", () => {
  beforeAll(async () => {
    assertSafeDestructiveDatabase({
      databaseUrl: databaseUrl!,
      allowDestructiveReset: canResetDatabase,
      context: "RECEIVING_CONCURRENCY",
    })
    await ensureDatabaseExists(databaseUrl!)
    await resetPublicSchema(databaseUrl!)

    const migrationClient = postgres(databaseUrl!, { max: 1 })
    await migrate(drizzle(migrationClient), {
      migrationsFolder: path.resolve(process.cwd(), "db/migrations"),
    })
    await migrationClient.end()

    client = postgres(databaseUrl!, { max: 10 })
    testDb = drizzle(client, { schema })

    const globalWithDb = globalThis as typeof globalThis & {
      __db?: ReturnType<typeof drizzle<typeof schema>>
    }
    globalWithDb.__db = undefined
    process.env.DATABASE_URL = databaseUrl
    vi.resetModules()
  })

  afterAll(async () => {
    const globalWithDb = globalThis as typeof globalThis & { __db?: unknown }
    globalWithDb.__db = undefined
    await client?.end()
  })

  it("allows only one concurrent receipt when combined quantity exceeds pending", async () => {
    const db = getTestDb()
    await seedReceivingFixture(db)

    const { registerReceipt } = await import("@/lib/services/receiving")

    const receiptInput = {
      purchaseOrderId: "po-rc-test",
      receivedBy: "user-rc-test",
      userEmail: "receiving-concurrency@test.local",
      stage: "office" as const,
      worksiteId: "ws-rc-test",
      items: [
        {
          purchaseOrderItemId: "poi-rc-test",
          quantityReceived: 8,
        },
      ],
    }

    const results = await Promise.allSettled([
      registerReceipt({ ...receiptInput }),
      registerReceipt({ ...receiptInput }),
    ])

    const fulfilled = results.filter((r) => r.status === "fulfilled")
    const rejected = results.filter((r) => r.status === "rejected")
    // El perdedor debe caer por el saldo que leyó tras el candado, no por
    // otra validación: si no, la prueba pasaría sin medir la serialización.
    expect((rejected[0] as PromiseRejectedResult | undefined)?.reason).toMatchObject({
      message: expect.stringMatching(/exceeds pending quantity/),
    })

    expect(fulfilled).toHaveLength(1)
    expect(rejected).toHaveLength(1)

    // The item should have exactly 8 received (not 16)
    const [poi] = await db
      .select({
        quantityOfficeReceived: schema.purchaseOrderItems.quantityOfficeReceived,
      })
      .from(schema.purchaseOrderItems)
      .where(eq(schema.purchaseOrderItems.id, "poi-rc-test"))

    expect(poi!.quantityOfficeReceived).toBe(8)

    // Only 1 receipt should exist
    const receiptRows = await db
      .select()
      .from(schema.receipts)
      .where(eq(schema.receipts.purchaseOrderId, "po-rc-test"))
    expect(receiptRows).toHaveLength(1)
  })

  it("serializes receipt and cancellation on the purchase order lock", async () => {
    const db = getTestDb()
    await seedReceivingCancellationFixture(db)
    const [{ registerReceipt }, { cancelOrder }] = await Promise.all([
      import("@/lib/services/receiving"),
      import("@/lib/services/purchasing-module/purchase-orders-status"),
    ])

    const receiptInput = {
      purchaseOrderId: "po-rc-cancel-race",
      receivedBy: "user-rc-test",
      userEmail: "receiving-concurrency@test.local",
      stage: "office" as const,
      worksiteId: "ws-rc-test",
      items: [{ purchaseOrderItemId: "poi-rc-cancel-race", quantityReceived: 8 }],
    }

    const results = await Promise.allSettled([
      registerReceipt(receiptInput),
      cancelOrder("po-rc-cancel-race", "user-rc-test", "Carrera de cancelación"),
    ])

    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1)
    expect(results.filter((result) => result.status === "rejected")).toHaveLength(1)

    const order = await db.query.purchaseOrders.findFirst({
      where: eq(schema.purchaseOrders.id, "po-rc-cancel-race"),
    })
    const [item] = await db
      .select({ quantityOfficeReceived: schema.purchaseOrderItems.quantityOfficeReceived })
      .from(schema.purchaseOrderItems)
      .where(eq(schema.purchaseOrderItems.id, "poi-rc-cancel-race"))
    const receipts = await db
      .select()
      .from(schema.receipts)
      .where(eq(schema.receipts.purchaseOrderId, "po-rc-cancel-race"))

    expect(order?.status === "cancelled" || item?.quantityOfficeReceived === 8).toBe(true)
    if (order?.status === "cancelled") {
      expect(item?.quantityOfficeReceived).toBe(0)
      expect(receipts).toHaveLength(0)
    } else {
      expect(item?.quantityOfficeReceived).toBe(8)
      expect(receipts).toHaveLength(1)
    }
  })

  // Idempotencia de los formularios (2026-12-08): la señal se cae, la persona
  // vuelve a apretar y los dos envíos llegan juntos con el mismo id. Tiene que
  // quedar UNA recepción y UNA entrega, y los dos llamados devuelven la misma.
  it("dos envíos simultáneos de la misma recepción registran una sola y devuelven la misma", async () => {
    const db = getTestDb()
    await seedSubmissionFixture(db)
    const { registerReceiptOnce } = await import("@/lib/services/receiving")

    const receiptInput = {
      purchaseOrderId: "po-rc-submission",
      receivedBy: "user-rc-test",
      userEmail: "receiving-concurrency@test.local",
      stage: "office" as const,
      worksiteId: "ws-rc-test",
      items: [{ purchaseOrderItemId: "poi-rc-submission", quantityReceived: 4 }],
      clientSubmissionId: "envio-recepcion-simultaneo-0001",
    }

    const results = await Promise.all([
      registerReceiptOnce({ ...receiptInput }),
      registerReceiptOnce({ ...receiptInput }),
    ])

    expect(results[0]!.receiptId).toBe(results[1]!.receiptId)
    expect(results.filter((result) => result.replayed)).toHaveLength(1)
    const [item] = await db
      .select({ quantityOfficeReceived: schema.purchaseOrderItems.quantityOfficeReceived })
      .from(schema.purchaseOrderItems)
      .where(eq(schema.purchaseOrderItems.id, "poi-rc-submission"))
    expect(item?.quantityOfficeReceived).toBe(4)
    const receipts = await db.select().from(schema.receipts)
      .where(eq(schema.receipts.purchaseOrderId, "po-rc-submission"))
    expect(receipts).toHaveLength(1)
  })

  it("dos envíos simultáneos de la misma entrega descuentan el stock una sola vez", async () => {
    const db = getTestDb()
    const { registerWorkerStockDeliveryOnce } = await import("@/lib/services/deliveries")

    const deliveryInput = {
      sourceWorksiteId: "ws-rc-test",
      workerId: "worker-rc-submission",
      deliveredBy: "user-rc-test",
      userEmail: "receiving-concurrency@test.local",
      items: [{ productId: "prod-rc-submission", quantity: 3 }],
      clientSubmissionId: "envio-entrega-simultaneo-00001",
    }

    const results = await Promise.all([
      registerWorkerStockDeliveryOnce({ ...deliveryInput }),
      registerWorkerStockDeliveryOnce({ ...deliveryInput }),
    ])

    expect(results[0]!.deliveryId).toBe(results[1]!.deliveryId)
    expect(results.filter((result) => result.replayed)).toHaveLength(1)
    const [stock] = await db
      .select({ quantity: schema.worksiteStock.quantity })
      .from(schema.worksiteStock)
      .where(eq(schema.worksiteStock.id, "stock-rc-submission"))
    expect(stock?.quantity).toBe(7)
    const deliveries = await db.select().from(schema.deliveries)
      .where(eq(schema.deliveries.workerId, "worker-rc-submission"))
    expect(deliveries).toHaveLength(1)
  })
})

function getTestDb() {
  if (!testDb) throw new Error("Postgres test DB was not initialized")
  return testDb
}

async function seedReceivingFixture(db: ReturnType<typeof drizzle<typeof schema>>) {
  const now = new Date().toISOString()

  await db.insert(schema.users).values({
    id: "user-rc-test",
    name: "Receiving Concurrency",
    email: "receiving-concurrency@test.local",
    hashedPassword: "hash",
    isActive: true,
    createdAt: now,
    updatedAt: now,
  })
  await db.insert(schema.worksites).values({
    id: "ws-rc-test",
    name: "Faena concurrencia recepción",
    code: "RC-TEST",
    isActive: true,
    createdAt: now,
    updatedAt: now,
  })
  // La llegada a oficina ingresa el stock en la bodega-oficina: sin ella,
  // `resolveOfficeWorksite` rechaza las dos recepciones antes del candado y la
  // prueba no mide la serialización (y la carrera con la cancelación pasaba
  // sola, porque la recepción nunca podía ganar).
  await db.insert(schema.worksites).values({
    id: "ws-rc-office",
    name: "Oficina concurrencia recepción",
    code: "RC-OFFICE",
    isActive: true,
    createdAt: now,
    updatedAt: now,
  })
  await db.insert(schema.systemSettings).values({
    key: "warehouse.office_worksite_id",
    value: "ws-rc-office",
    updatedAt: now,
  })
  await db.insert(schema.suppliers).values({
    id: "sup-rc-test",
    name: "Proveedor concurrencia recepción",
  })
  await db.insert(schema.productCategories).values({
    id: "cat-rc-test",
    name: "Categoría concurrencia recepción",
    slug: "cat-rc-test",
  })
  await db.insert(schema.products).values({
    id: "prod-rc-test",
    sku: "RC-TEST",
    name: "Producto concurrencia recepción",
    categoryId: "cat-rc-test",
    unitOfMeasure: "unidad",
    isActive: true,
    createdAt: now,
    updatedAt: now,
  })
  await db.insert(schema.purchaseRequests).values({
    id: "pr-rc-test",
    code: "SOL-RC-TEST",
    worksiteId: "ws-rc-test",
    requesterId: "user-rc-test",
    status: "approved",
    createdAt: now,
    updatedAt: now,
  })
  await db.insert(schema.purchaseRequestItems).values({
    id: "pri-rc-test",
    requestId: "pr-rc-test",
    productId: "prod-rc-test",
    quantity: 10,
    // Una OC `sent` ya movió sus ítems a `purchased` (sendOrder); la llegada a
    // oficina sólo se acepta desde ahí.
    status: "purchased",
    unitOfMeasure: "unidad",
  })
  await db.insert(schema.purchaseOrders).values({
    id: "po-rc-test",
    code: "OC-RC-TEST",
    worksiteId: "ws-rc-test",
    supplierId: "sup-rc-test",
    createdBy: "user-rc-test",
    status: "sent",
    sentAt: now,
    createdAt: now,
    updatedAt: now,
  })
  await db.insert(schema.purchaseOrderItems).values({
    id: "poi-rc-test",
    purchaseOrderId: "po-rc-test",
    requestItemId: "pri-rc-test",
    productId: "prod-rc-test",
    quantity: 10,
    quantityOfficeReceived: 0,
    quantityReceived: 0,
    status: "issued",
    unitOfMeasure: "unidad",
  })
}

async function seedReceivingCancellationFixture(db: ReturnType<typeof drizzle<typeof schema>>) {
  const now = new Date().toISOString()
  await db.insert(schema.purchaseRequests).values({
    id: "pr-rc-cancel-race",
    code: "SOL-RC-CANCEL-RACE",
    worksiteId: "ws-rc-test",
    requesterId: "user-rc-test",
    status: "approved",
    createdAt: now,
    updatedAt: now,
  })
  await db.insert(schema.purchaseRequestItems).values({
    id: "pri-rc-cancel-race",
    requestId: "pr-rc-cancel-race",
    productId: "prod-rc-test",
    quantity: 10,
    // Una OC `sent` ya movió sus ítems a `purchased` (sendOrder); la llegada a
    // oficina sólo se acepta desde ahí.
    status: "purchased",
    unitOfMeasure: "unidad",
  })
  await db.insert(schema.purchaseOrders).values({
    id: "po-rc-cancel-race",
    code: "OC-RC-CANCEL-RACE",
    worksiteId: "ws-rc-test",
    supplierId: "sup-rc-test",
    createdBy: "user-rc-test",
    status: "sent",
    sentAt: now,
    createdAt: now,
    updatedAt: now,
  })
  await db.insert(schema.purchaseOrderItems).values({
    id: "poi-rc-cancel-race",
    purchaseOrderId: "po-rc-cancel-race",
    requestItemId: "pri-rc-cancel-race",
    productId: "prod-rc-test",
    quantity: 10,
    quantityOfficeReceived: 0,
    quantityReceived: 0,
    status: "issued",
    unitOfMeasure: "unidad",
  })
}

/** Depende de `seedReceivingFixture` (usuario, faena, oficina, proveedor y categoría). */
async function seedSubmissionFixture(db: ReturnType<typeof drizzle<typeof schema>>) {
  const now = new Date().toISOString()
  await db.insert(schema.purchaseRequests).values({
    id: "pr-rc-submission",
    code: "SOL-RC-SUBMISSION",
    worksiteId: "ws-rc-test",
    requesterId: "user-rc-test",
    status: "approved",
    createdAt: now,
    updatedAt: now,
  })
  await db.insert(schema.purchaseRequestItems).values({
    id: "pri-rc-submission",
    requestId: "pr-rc-submission",
    productId: "prod-rc-test",
    quantity: 10,
    status: "purchased",
    unitOfMeasure: "unidad",
  })
  await db.insert(schema.purchaseOrders).values({
    id: "po-rc-submission",
    code: "OC-RC-SUBMISSION",
    worksiteId: "ws-rc-test",
    supplierId: "sup-rc-test",
    createdBy: "user-rc-test",
    status: "sent",
    sentAt: now,
    createdAt: now,
    updatedAt: now,
  })
  await db.insert(schema.purchaseOrderItems).values({
    id: "poi-rc-submission",
    purchaseOrderId: "po-rc-submission",
    requestItemId: "pri-rc-submission",
    productId: "prod-rc-test",
    quantity: 10,
    quantityOfficeReceived: 0,
    quantityReceived: 0,
    status: "issued",
    unitOfMeasure: "unidad",
  })
  // La entrega: un trabajador de la faena y un producto con stock propio (no el de la OC, para no mezclar saldos).
  await db.insert(schema.workers).values({
    id: "worker-rc-submission",
    firstName: "Trabajador",
    lastName: "Concurrencia",
    worksiteId: "ws-rc-test",
    isActive: true,
    createdAt: now,
  })
  await db.insert(schema.products).values({
    id: "prod-rc-submission",
    sku: "RC-SUBMISSION",
    name: "Producto entrega concurrencia",
    categoryId: "cat-rc-test",
    unitOfMeasure: "unidad",
    isActive: true,
    createdAt: now,
    updatedAt: now,
  })
  await db.insert(schema.worksiteStock).values({
    id: "stock-rc-submission",
    worksiteId: "ws-rc-test",
    productId: "prod-rc-submission",
    quantity: 10,
    minStock: 0,
    updatedAt: now,
  })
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
