/**
 * Borrado de solicitudes aprobadas (2026-11-30, caso SOL-0073 en prod: aprobada,
 * con todos sus ítems en una OC que seguía en borrador).
 *
 * Contra PGlite y no con mocks: lo que se prueba son las FK reales
 * (`approval_decisions` y `purchase_order_items` no hacen cascade) y que la OC
 * en borrador se elimine igual que desde Compras.
 */

import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import path from "node:path"
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest"
import { and, eq } from "drizzle-orm"
import { migratePGlite } from "@/lib/testing/pglite-migrate"
import * as schema from "@/db/schema"
import type { DB } from "@/db"

const pg = new PGlite()
const inMemoryDb = drizzle(pg, { schema }) as unknown as DB
const testGlobal = globalThis as typeof globalThis & { __db?: DB }
testGlobal.__db = inMemoryDb

vi.mock("@/db", () => ({
  get db() { return testGlobal.__db },
}))

const { deleteRequest } = await import("@/lib/services/requests-delete")
const { createOrder } = await import("@/lib/services/purchasing")

const now = "2026-11-27T12:00:00.000Z"
const USER = "u-borra"
const APPROVER = "u-aprueba"
const WS = "ws-borra"

async function seedApprovedRequest(id: string, code: string, itemIds: string[], opts: { status?: string } = {}) {
  await inMemoryDb.insert(schema.purchaseRequests).values({
    id, code, worksiteId: WS, requesterId: USER, requestType: "epp", urgency: "normal",
    status: opts.status ?? "approved", submittedAt: now, createdAt: now, updatedAt: now,
  })
  for (const [index, itemId] of itemIds.entries()) {
    await inMemoryDb.insert(schema.purchaseRequestItems).values({
      id: itemId, requestId: id, productId: "prod-borra", quantity: 2, unitOfMeasure: "unidad",
      status: "approved", suggestedSupplierId: "sup-borra", sortOrder: index, createdAt: now, updatedAt: now,
    })
    await inMemoryDb.insert(schema.approvalDecisions).values({
      id: `dec-${itemId}`, requestItemId: itemId, type: "approve", decidedBy: APPROVER,
      decidedAt: now, roleContext: "administrador",
    })
  }
}

function orderLine(requestItemId: string) {
  return { requestItemId, productId: "prod-borra", productNameFree: null, quantity: 2, unitOfMeasure: "unidad", unitPrice: 1000 }
}

async function requestExists(id: string) {
  const row = await inMemoryDb.query.purchaseRequests.findFirst({ where: eq(schema.purchaseRequests.id, id) })
  return Boolean(row)
}

describe("deleteRequest — solicitudes aprobadas", () => {
  beforeAll(async () => {
    await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))
    await inMemoryDb.insert(schema.users).values([
      { id: USER, name: "Solicitante", email: "solicitante@borra.test", hashedPassword: "x", isActive: true, createdAt: now, updatedAt: now },
      { id: APPROVER, name: "Aprobadora", email: "aprobadora@borra.test", hashedPassword: "x", isActive: true, createdAt: now, updatedAt: now },
    ])
    await inMemoryDb.insert(schema.worksites).values({ id: WS, name: "Faena Borra", code: "F-BORRA", isActive: true, createdAt: now, updatedAt: now })
    await inMemoryDb.insert(schema.suppliers).values({ id: "sup-borra", name: "Proveedor Borra", isActive: true, createdAt: now, updatedAt: now })
    await inMemoryDb.insert(schema.productCategories).values({ id: "cat-borra", name: "Cat Borra", slug: "cat-borra", sortOrder: 1 })
    await inMemoryDb.insert(schema.products).values({
      id: "prod-borra", sku: "P-BORRA", name: "Guante Borra", categoryId: "cat-borra",
      unitOfMeasure: "unidad", isActive: true, createdAt: now, updatedAt: now,
    })
  })

  afterAll(async () => { await pg.close() })

  it("aprobada sin OC: se borra con sus decisiones y la auditoría guarda quién aprobó", async () => {
    await seedApprovedRequest("req-a", "SOL-B-0001", ["it-a1", "it-a2"])

    const result = await deleteRequest("req-a", USER, { userEmail: "solicitante@borra.test" })

    expect(result.deletedOrderCodes).toEqual([])
    expect(await requestExists("req-a")).toBe(false)
    const decisions = await inMemoryDb.select().from(schema.approvalDecisions).where(eq(schema.approvalDecisions.decidedBy, APPROVER))
    expect(decisions.map((d) => d.requestItemId)).not.toContain("it-a1")

    const [audit] = await inMemoryDb.select().from(schema.auditLog)
      .where(and(eq(schema.auditLog.entityId, "req-a"), eq(schema.auditLog.action, "delete")))
    const oldState = JSON.parse(audit!.oldState!)
    expect(oldState.status).toBe("approved")
    expect(oldState.items).toHaveLength(2)
    expect(oldState.approvalDecisions).toHaveLength(2)
    expect(oldState.approvalDecisions[0]).toMatchObject({ type: "approve", decidedBy: APPROVER })
  })

  it("en compras con su OC en borrador (SOL-0073): elimina la OC y la solicitud", async () => {
    await seedApprovedRequest("req-b", "SOL-B-0002", ["it-b1", "it-b2"])
    const orderId = await createOrder({
      worksiteId: WS, supplierId: "sup-borra", createdBy: USER,
      items: [orderLine("it-b1"), orderLine("it-b2")],
    })
    const before = await inMemoryDb.query.purchaseRequests.findFirst({ where: eq(schema.purchaseRequests.id, "req-b") })
    expect(before?.status).toBe("in_purchasing")
    const [orderBefore] = await inMemoryDb.select().from(schema.purchaseOrders).where(eq(schema.purchaseOrders.id, orderId))

    const result = await deleteRequest("req-b", USER)

    expect(result.deletedOrderCodes).toEqual([orderBefore!.code])
    expect(await requestExists("req-b")).toBe(false)
    const [order] = await inMemoryDb.select().from(schema.purchaseOrders).where(eq(schema.purchaseOrders.id, orderId))
    expect(order!.deletedAt).not.toBeNull()
    expect(order!.status).toBe("cancelled")
    const lines = await inMemoryDb.select().from(schema.purchaseOrderItems).where(eq(schema.purchaseOrderItems.purchaseOrderId, orderId))
    expect(lines).toHaveLength(2)
    expect(lines.every((line) => line.requestItemId === null && line.status === "cancelled")).toBe(true)
  })

  it("con OC emitida no se borra y no toca nada", async () => {
    await seedApprovedRequest("req-c", "SOL-B-0003", ["it-c1"])
    const orderId = await createOrder({ worksiteId: WS, supplierId: "sup-borra", createdBy: USER, items: [orderLine("it-c1")] })
    await inMemoryDb.update(schema.purchaseOrders).set({ status: "sent" }).where(eq(schema.purchaseOrders.id, orderId))

    await expect(deleteRequest("req-c", USER)).rejects.toThrow(/ya se emitió/)
    expect(await requestExists("req-c")).toBe(true)
    const decisions = await inMemoryDb.select().from(schema.approvalDecisions).where(eq(schema.approvalDecisions.requestItemId, "it-c1"))
    expect(decisions).toHaveLength(1)
  })

  it("con una OC en borrador compartida con otra solicitud no se borra", async () => {
    await seedApprovedRequest("req-d", "SOL-B-0004", ["it-d1"])
    await seedApprovedRequest("req-e", "SOL-B-0005", ["it-e1"])
    const orderId = await createOrder({
      worksiteId: WS, supplierId: "sup-borra", createdBy: USER,
      items: [orderLine("it-d1"), orderLine("it-e1")],
    })

    await expect(deleteRequest("req-d", USER)).rejects.toThrow(/incluye otras compras/)
    expect(await requestExists("req-d")).toBe(true)
    const [order] = await inMemoryDb.select().from(schema.purchaseOrders).where(eq(schema.purchaseOrders.id, orderId))
    expect(order!.deletedAt).toBeNull()
  })

  it("con un ítem ya recibido no se borra", async () => {
    await seedApprovedRequest("req-f", "SOL-B-0006", ["it-f1"])
    await inMemoryDb.update(schema.purchaseRequestItems).set({ status: "received" }).where(eq(schema.purchaseRequestItems.id, "it-f1"))

    await expect(deleteRequest("req-f", USER)).rejects.toThrow(/comprados, recibidos o entregados/)
    expect(await requestExists("req-f")).toBe(true)
  })

  it("una solicitud cerrada sigue sin poder borrarse", async () => {
    await seedApprovedRequest("req-g", "SOL-B-0007", ["it-g1"], { status: "closed" })

    await expect(deleteRequest("req-g", USER)).rejects.toThrow(/estado 'closed'/)
  })
})
