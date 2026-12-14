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

const databaseUrl = process.env.STOCK_CONCURRENCY_DATABASE_URL ?? process.env.DATABASE_URL
const canResetDatabase = process.env.STOCK_CONCURRENCY_ALLOW_DESTRUCTIVE_RESET === "true"
const describeIf = databaseUrl && canResetDatabase ? describe : describe.skip

let client: postgres.Sql | undefined
let testDb: ReturnType<typeof drizzle<typeof schema>> | undefined

describeIf("stock movement concurrency on real Postgres", () => {
  beforeAll(async () => {
    assertSafeDestructiveDatabase({
      databaseUrl: databaseUrl!,
      allowDestructiveReset: canResetDatabase,
      context: "STOCK_CONCURRENCY",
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

  it("allows only one concurrent outbound movement when combined quantity exceeds available stock", async () => {
    const db = getTestDb()
    await seedStockFixture(db)

    const { applyMovement } = await import("@/lib/services/stock")
    const movement = {
      worksiteId: "ws-stock-concurrency",
      productId: "prod-stock-concurrency",
      type: "egreso_entrega" as const,
      quantity: -4,
      performedBy: "user-stock-concurrency",
      userEmail: "stock-concurrency@test.local",
      reason: "Prueba de carrera de stock",
    }

    const results = await Promise.allSettled([
      applyMovement(movement),
      applyMovement(movement),
    ])

    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1)
    expect(results.filter((result) => result.status === "rejected")).toHaveLength(1)

    const stock = await db.query.worksiteStock.findFirst({
      where: eq(schema.worksiteStock.id, "stock-concurrency-row"),
    })
    expect(stock?.quantity).toBe(1)

    const movementRows = await db
      .select()
      .from(schema.inventoryMovements)
      .where(eq(schema.inventoryMovements.worksiteId, "ws-stock-concurrency"))
    expect(movementRows).toHaveLength(1)
    expect(movementRows[0]!.stockBefore).toBe(5)
    expect(movementRows[0]!.stockAfter).toBe(1)
  })

  it("serializes concurrent waste movements through the same stock row", async () => {
    const db = getTestDb()
    await db.delete(schema.inventoryMovements).where(eq(schema.inventoryMovements.worksiteId, "ws-stock-concurrency"))
    await db
      .update(schema.worksiteStock)
      .set({ quantity: 5, updatedAt: new Date().toISOString() })
      .where(eq(schema.worksiteStock.id, "stock-concurrency-row"))

    const { applyMovement } = await import("@/lib/services/stock")
    const movement = {
      worksiteId: "ws-stock-concurrency",
      productId: "prod-stock-concurrency",
      type: "egreso_desecho" as const,
      quantity: 4,
      performedBy: "user-stock-concurrency",
      userEmail: "stock-concurrency@test.local",
      reason: "Prueba de carrera de desecho",
    }

    const results = await Promise.allSettled([
      applyMovement(movement),
      applyMovement(movement),
    ])

    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(2)
    expect(results.filter((result) => result.status === "rejected")).toHaveLength(0)

    const stock = await db.query.worksiteStock.findFirst({
      where: eq(schema.worksiteStock.id, "stock-concurrency-row"),
    })
    expect(stock?.quantity).toBe(0)

    const movementRows = await db
      .select()
      .from(schema.inventoryMovements)
      .where(eq(schema.inventoryMovements.worksiteId, "ws-stock-concurrency"))
    expect(movementRows).toHaveLength(2)
    expect(movementRows.every((row) => row.type === "egreso_desecho")).toBe(true)
    expect(movementRows.map((row) => row.quantity).sort((a, b) => a - b)).toEqual([-4, -1])
  })

  /*
   * SRE-4 (M23): el stock a la vista es una lectura SIN bloqueo. Mientras otra transacción tiene la
   * fila de stock y la faena bloqueadas para escribir (lo que hace un movimiento de bodega en curso),
   * leer la cantidad no espera: devuelve lo último confirmado. Si alguna vez toma un lock, esto cuelga.
   */
  it("el stock a la vista se lee sin esperar los bloqueos de un movimiento en curso (SRE-4)", async () => {
    const db = getTestDb()
    await db.delete(schema.inventoryMovements).where(eq(schema.inventoryMovements.worksiteId, "ws-stock-concurrency"))
    await db
      .update(schema.worksiteStock)
      .set({ quantity: 5, updatedAt: new Date().toISOString() })
      .where(eq(schema.worksiteStock.id, "stock-concurrency-row"))
    const { readStockGlance, stockGlanceKey } = await import("@/lib/services/stock-glance")

    let releaseWriter!: () => void
    const writerMayFinish = new Promise<void>((resolve) => { releaseWriter = resolve })
    let writerHoldsLocks!: () => void
    const locksHeld = new Promise<void>((resolve) => { writerHoldsLocks = resolve })

    const writer = db.transaction(async (tx) => {
      await tx.select().from(schema.worksites).where(eq(schema.worksites.id, "ws-stock-concurrency")).for("update")
      await tx.select().from(schema.worksiteStock).where(eq(schema.worksiteStock.id, "stock-concurrency-row")).for("update")
      await tx.update(schema.worksiteStock).set({ quantity: 1 }).where(eq(schema.worksiteStock.id, "stock-concurrency-row"))
      writerHoldsLocks()
      await writerMayFinish
    })

    await locksHeld
    const read = readStockGlance(db, [{ worksiteId: "ws-stock-concurrency", productId: "prod-stock-concurrency" }])
    const outcome = await Promise.race([
      read.then(() => "leyó"),
      new Promise<string>((resolve) => setTimeout(() => resolve("quedó esperando un bloqueo"), 4000)),
    ])
    releaseWriter()
    await writer
    expect(outcome).toBe("leyó")
    // Lo que ve es lo último CONFIRMADO (5), no el 1 que la otra transacción aún no confirma.
    expect((await read).get(stockGlanceKey("ws-stock-concurrency", "prod-stock-concurrency"))).toBe(5)
  })

  /*
   * SRE-2 (D37): la entrega desde bodega que cubre una solicitud de EPP u otro cambia tres cosas a
   * la vez —el stock, la línea de la solicitud y la solicitud padre—, y dos personas pueden
   * hacerlo a la vez sobre la misma línea (o una entrega y una aprobación). Acá se prueba con
   * conexiones reales que el último en llegar espera, ve el estado nuevo y se rechaza, y que el
   * stock sale una sola vez.
   */
  describe("cobertura de solicitudes con stock (SRE-2)", () => {
    let tag = 0

    async function seedCoverScenario(db: ReturnType<typeof drizzle<typeof schema>>, items: Array<{
      id: string; productId: string; status: "requested" | "approved"; quantity: number
    }>) {
      const now = new Date().toISOString()
      const n = ++tag
      const requestId = `req-cover-conc-${n}`
      await db.insert(schema.users).values([
        { id: `u-cover-bodega-${n}`, name: "Bodeguero", email: `bodega-${n}@test.local`, hashedPassword: "x", isActive: true, createdAt: now, updatedAt: now },
        { id: `u-cover-solicitante-${n}`, name: "Solicitante", email: `solicitante-${n}@test.local`, hashedPassword: "x", isActive: true, createdAt: now, updatedAt: now },
      ])
      await db.insert(schema.worksites).values({ id: `ws-cover-conc-${n}`, name: `Faena cobertura ${n}`, code: `COVC-${n}`, isActive: true, createdAt: now, updatedAt: now })
      await db.insert(schema.workers).values([
        { id: `w-cover-a-${n}`, firstName: "Ana", lastName: "Uno", worksiteId: `ws-cover-conc-${n}`, isActive: true, createdAt: now },
        { id: `w-cover-b-${n}`, firstName: "Luis", lastName: "Dos", worksiteId: `ws-cover-conc-${n}`, isActive: true, createdAt: now },
      ])
      await db.insert(schema.productCategories).values({ id: `cat-cover-conc-${n}`, name: `Cobertura ${n}`, slug: `cobertura-conc-${n}` })
      await db.insert(schema.products).values(items.map((item) => ({
        id: item.productId, sku: `SKU-${item.productId}`, name: `Casco ${item.productId}`, categoryId: `cat-cover-conc-${n}`,
        unitOfMeasure: "unidad", isActive: true, isEpp: true, createdAt: now, updatedAt: now,
      })))
      await db.insert(schema.worksiteStock).values(items.map((item) => ({
        id: `stock-${item.productId}`, worksiteId: `ws-cover-conc-${n}`, productId: item.productId, quantity: 10, minStock: 0, updatedAt: now,
      })))
      await db.insert(schema.purchaseRequests).values({
        id: requestId, code: `SOL-COVC-${n}`, worksiteId: `ws-cover-conc-${n}`, requesterId: `u-cover-solicitante-${n}`,
        requestType: "epp", urgency: "normal", status: items.some((item) => item.status === "requested") ? "submitted" : "approved",
        createdAt: now, updatedAt: now,
      })
      await db.insert(schema.purchaseRequestItems).values(items.map((item, index) => ({
        id: item.id, requestId, productId: item.productId, quantity: item.quantity, unitOfMeasure: "unidad",
        status: item.status, sortOrder: index, createdAt: now, updatedAt: now,
      })))
      return {
        worksiteId: `ws-cover-conc-${n}`, requestId, actorId: `u-cover-bodega-${n}`, workerA: `w-cover-a-${n}`, workerB: `w-cover-b-${n}`,
      }
    }

    it("dos entregas que cubren la misma solicitud a la vez: una cierra la línea, la otra se rechaza y el stock sale una sola vez", async () => {
      const db = getTestDb()
      const scenario = await seedCoverScenario(db, [{ id: "item-cover-race", productId: "p-cover-race", status: "approved", quantity: 2 }])
      const { registerWorkerStockDelivery } = await import("@/lib/services/deliveries")
      const deliver = (workerId: string) => registerWorkerStockDelivery({
        sourceWorksiteId: scenario.worksiteId, workerId, deliveredBy: scenario.actorId,
        items: [{ productId: "p-cover-race", quantity: 2, requestItemId: "item-cover-race" }],
      })

      const results = await Promise.allSettled([deliver(scenario.workerA), deliver(scenario.workerB)])

      expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1)
      const rejected = results.filter((result): result is PromiseRejectedResult => result.status === "rejected")
      expect(rejected).toHaveLength(1)
      expect(String(rejected[0]!.reason)).toMatch(/Solo puedes asociar|ya no se puede cubrir/)

      const stock = await db.query.worksiteStock.findFirst({ where: eq(schema.worksiteStock.id, "stock-p-cover-race") })
      expect(stock?.quantity).toBe(8)
      const item = await db.query.purchaseRequestItems.findFirst({ where: eq(schema.purchaseRequestItems.id, "item-cover-race") })
      expect(item?.status).toBe("delivered")
      const markers = (await db.select().from(schema.statusHistory).where(eq(schema.statusHistory.entityId, "item-cover-race")))
        .filter((row) => row.toStatus === "delivered")
      expect(markers).toHaveLength(1)
      const movements = await db.select().from(schema.inventoryMovements).where(eq(schema.inventoryMovements.productId, "p-cover-race"))
      expect(movements.filter((movement) => movement.type === "egreso_entrega")).toHaveLength(1)
    })

    it("una aprobación y una entrega con cobertura sobre la misma línea por aprobar no se pisan: termina entregada, con un solo descuento", async () => {
      const db = getTestDb()
      const scenario = await seedCoverScenario(db, [{ id: "item-cover-approve", productId: "p-cover-approve", status: "requested", quantity: 2 }])
      const { registerWorkerStockDelivery } = await import("@/lib/services/deliveries")
      const { approveItem } = await import("@/lib/services/item-state")

      const [delivery, approval] = await Promise.allSettled([
        registerWorkerStockDelivery({
          sourceWorksiteId: scenario.worksiteId, workerId: scenario.workerA, deliveredBy: scenario.actorId,
          items: [{ productId: "p-cover-approve", quantity: 2, requestItemId: "item-cover-approve" }],
        }),
        approveItem("item-cover-approve", scenario.actorId),
      ])

      // La entrega gana siempre (cubre desde `requested` o `approved`); la aprobación o llegó antes o ya no puede.
      expect(delivery.status).toBe("fulfilled")
      if (approval.status === "rejected") expect(String(approval.reason)).toContain("Cannot approve item in state 'delivered'")
      const item = await db.query.purchaseRequestItems.findFirst({ where: eq(schema.purchaseRequestItems.id, "item-cover-approve") })
      expect(item?.status).toBe("delivered")
      const stock = await db.query.worksiteStock.findFirst({ where: eq(schema.worksiteStock.id, "stock-p-cover-approve") })
      expect(stock?.quantity).toBe(8)
      // Sin ordenar por hora: `changed_at` es la del inicio de cada transacción, y la que espera el
      // bloqueo puede haber empezado antes de la que lo ganó.
      const transitions = (await db.select().from(schema.statusHistory).where(eq(schema.statusHistory.entityId, "item-cover-approve")))
        .map((row) => `${row.fromStatus}>${row.toStatus}`)
        .sort()
      expect(transitions).toEqual(approval.status === "fulfilled" ? ["approved>delivered", "requested>approved"] : ["requested>delivered"])
    })

    it("entregas que cubren dos solicitudes junto a una aprobación masiva de las mismas dos no se traban (orden de bloqueo común)", async () => {
      const db = getTestDb()
      const { registerWorkerStockDelivery } = await import("@/lib/services/deliveries")
      const { bulkApproveItems } = await import("@/lib/services/item-state")
      const outcomes: string[] = []

      // Las líneas de una entrega se ordenan por producto y la aprobación masiva bloquea por id de ítem:
      // acá los dos órdenes son opuestos a propósito (producto «a» ↔ ítem «z», producto «z» ↔ ítem «a»).
      for (let round = 0; round < 8; round++) {
        const scenario = await seedCoverScenario(db, [
          { id: `item-z-${round}`, productId: `p-a-${round}`, status: "requested", quantity: 1 },
          { id: `item-a-${round}`, productId: `p-z-${round}`, status: "requested", quantity: 1 },
        ])
        const results = await Promise.allSettled([
          registerWorkerStockDelivery({
            sourceWorksiteId: scenario.worksiteId, workerId: scenario.workerA, deliveredBy: scenario.actorId,
            items: [
              { productId: `p-a-${round}`, quantity: 1, requestItemId: `item-z-${round}` },
              { productId: `p-z-${round}`, quantity: 1, requestItemId: `item-a-${round}` },
            ],
          }),
          bulkApproveItems([`item-a-${round}`, `item-z-${round}`], scenario.actorId),
        ])
        outcomes.push(...results.flatMap((result) => (result.status === "rejected" ? [String(result.reason)] : [])))

        // Sea cual sea el orden de llegada, las dos líneas terminan entregadas y el stock salió una vez por línea.
        const itemRows = await db.select().from(schema.purchaseRequestItems).where(eq(schema.purchaseRequestItems.requestId, scenario.requestId))
        expect(itemRows.map((row) => row.status)).toEqual(["delivered", "delivered"])
      }

      // Una aprobación que llega tarde se rechaza con el estado, nunca por un deadlock de Postgres.
      expect(outcomes.filter((reason) => /deadlock|40P01/i.test(reason))).toEqual([])
    })
  })
})

function getTestDb() {
  if (!testDb) throw new Error("Postgres test DB was not initialized")
  return testDb
}

async function seedStockFixture(db: ReturnType<typeof drizzle<typeof schema>>) {
  const now = new Date().toISOString()

  await db.insert(schema.users).values({
    id: "user-stock-concurrency",
    name: "Stock Concurrency",
    email: "stock-concurrency@test.local",
    hashedPassword: "hash",
    isActive: true,
    createdAt: now,
    updatedAt: now,
  })
  await db.insert(schema.worksites).values({
    id: "ws-stock-concurrency",
    name: "Faena concurrencia stock",
    code: "STOCK-CONCURRENCY",
    isActive: true,
    createdAt: now,
    updatedAt: now,
  })
  await db.insert(schema.productCategories).values({
    id: "cat-stock-concurrency",
    name: "Categoría concurrencia",
    slug: "cat-stock-concurrency",
  })
  await db.insert(schema.products).values({
    id: "prod-stock-concurrency",
    sku: "STOCK-CONCURRENCY",
    name: "Producto concurrencia",
    categoryId: "cat-stock-concurrency",
    unitOfMeasure: "unidad",
    isActive: true,
    createdAt: now,
    updatedAt: now,
  })
  await db.insert(schema.worksiteStock).values({
    id: "stock-concurrency-row",
    worksiteId: "ws-stock-concurrency",
    productId: "prod-stock-concurrency",
    quantity: 5,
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
