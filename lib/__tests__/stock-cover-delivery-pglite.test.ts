/**
 * SRE-2 (D37, F64/M23) — entregar desde bodega cierra la solicitud de EPP u otro.
 *
 * El caso real (auditoría ronda 4): ENT-2026-0003 entregó 2 cascos desde stock y SOL-0001 siguió
 * diciendo «Falta crear la orden de compra»; Secretaría la compró igual. La entrega no sabía de la
 * solicitud (campo «Solicitud —») y la solicitud no sabía de la entrega.
 *
 * Lo que se fija acá, contra la base de verdad (PGlite con todas las migraciones):
 *  - el camino feliz desde cada origen permitido (por aprobar, aprobada, por comprar);
 *  - lo que NO cierra: cobertura parcial o excesiva, otro tipo de solicitud, un ítem que ya está
 *    en una OC, otro trabajador u otra faena. Cada rechazo deja la base intacta;
 *  - la idempotencia: reintentar el MISMO envío no descuenta dos veces ni repite marcas ni avisos
 *    (dos corridas sobre los mismos datos dejan cero diferencias);
 *  - la anulación de esa entrega devuelve la línea al estado en que estaba;
 *  - el detector de integridad no confunde la entrega con un exceso sobre lo recibido, y sigue
 *    marcando el mismo hecho cuando NO lo cubrió el stock.
 *
 * Las notificaciones se insertan de verdad (no se mockea `notifyManyUser`): la deduplicación se
 * apoya en el índice único parcial `notifications_user_dedupe_unique`.
 */

import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import path from "node:path"
import { and, asc, eq } from "drizzle-orm"
import type { PgTable } from "drizzle-orm/pg-core"
import * as schema from "@/db/schema"
import type { DB } from "@/db"
import { migratePGlite } from "@/lib/testing/pglite-migrate"

const pg = new PGlite()
const inMemoryDb = drizzle(pg, { schema }) as unknown as DB
const testGlobal = globalThis as typeof globalThis & { __db?: DB }
testGlobal.__db = inMemoryDb

vi.mock("@/db", () => ({
  get db() { return testGlobal.__db },
}))
vi.mock("@/lib/auth/auth", () => ({ auth: vi.fn() }))

// El correo no es parte del contrato que se prueba acá.
vi.mock("@/lib/email/smtp", () => ({
  sendEmail: vi.fn(async () => {}),
  sendBatchEmails: vi.fn(async () => {}),
  getAppBaseUrl: () => "http://localhost:3000",
}))

/** Quién es dueño de Compras en la faena: lo decide esta prueba, no la base de roles. */
const purchasingHolders = vi.hoisted(() => ({ list: [] as Array<{ userId: string; responsible: boolean; isGlobal: boolean; worksiteIds: string[] }> }))
vi.mock("@/lib/services/mantencion/queue-holders", () => ({
  loadQueueHolders: vi.fn(async (names: string[]) => new Map(names.map((name) => [name, purchasingHolders.list]))),
}))

/** `notifyAfterCommit` difiere al microtask; acá se puede esperar el aviso y el resto del barrel es el real. */
const notifyState = vi.hoisted(() => ({ pending: [] as Promise<unknown>[] }))
vi.mock("@/lib/services/notifications", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/services/notifications")>()
  return {
    ...actual,
    notifyAfterCommit: (thunk: () => unknown) => {
      notifyState.pending.push(Promise.resolve().then(thunk))
    },
  }
})

import { registerWorkerStockDelivery, registerWorkerStockDeliveryOnce } from "@/lib/services/deliveries"
import { voidWorkerStockDelivery } from "@/lib/services/deliveries-void"
import { scanTraceabilityIntegrityAsSystem } from "@/lib/services/traceability-integrity-cases"
import { stockCoverReason } from "@/lib/services/item-state"

const now = new Date().toISOString()
const FAENA = "ws-cover-faena"
const OTHER_FAENA = "ws-cover-otra"
const ACTOR = "u-cover-bodega"
const REQUESTER = "u-cover-solicitante"
const BUYER = "u-cover-compras"
const WORKER = "w-cover-1"
const OTHER_WORKER = "w-cover-2"
const HELMET = "p-cover-casco"
const BOOTS = "p-cover-botas"

let counter = 0

type CoverStatus = "requested" | "approved" | "pending_purchase" | "in_purchase_order" | "received" | "delivered"

/** Una solicitud con un ítem (EPP por defecto) en el estado pedido, lista para entregarle contra. */
async function makeRequest(options: {
  status?: CoverStatus
  quantity?: number
  requestType?: "epp" | "otro" | "repuestos"
  itemWorkerId?: string | null
  worksiteId?: string
  productId?: string
  parentStatus?: string
} = {}) {
  const suffix = ++counter
  const status = options.status ?? "approved"
  const requestId = `req-cover-${suffix}`
  const itemId = `item-cover-${suffix}`
  await inMemoryDb.insert(schema.purchaseRequests).values({
    id: requestId, code: `SOL-COVER-${suffix}`, worksiteId: options.worksiteId ?? FAENA, requesterId: REQUESTER,
    requestType: options.requestType ?? "epp", urgency: "normal",
    status: options.parentStatus ?? (status === "requested" ? "submitted" : "approved"),
    createdAt: now, updatedAt: now,
  })
  await inMemoryDb.insert(schema.purchaseRequestItems).values({
    id: itemId, requestId, productId: options.productId ?? HELMET, quantity: options.quantity ?? 2, unitOfMeasure: "unidad",
    status, workerId: options.itemWorkerId ?? null, createdAt: now, updatedAt: now,
  })
  return { requestId, itemId, code: `SOL-COVER-${suffix}` }
}

async function setStock(productId: string, quantity: number, worksiteId = FAENA) {
  await inMemoryDb.delete(schema.worksiteStock).where(and(
    eq(schema.worksiteStock.worksiteId, worksiteId),
    eq(schema.worksiteStock.productId, productId),
  ))
  await inMemoryDb.insert(schema.worksiteStock).values({
    id: `stock-cover-${++counter}`, worksiteId, productId, quantity, minStock: 0, lastMovementAt: now, updatedAt: now,
  })
}

async function stockOf(productId: string, worksiteId = FAENA) {
  const row = await inMemoryDb.query.worksiteStock.findFirst({
    where: and(eq(schema.worksiteStock.worksiteId, worksiteId), eq(schema.worksiteStock.productId, productId)),
  })
  return row?.quantity ?? 0
}

async function item(itemId: string) {
  return inMemoryDb.query.purchaseRequestItems.findFirst({ where: eq(schema.purchaseRequestItems.id, itemId) })
}

async function requestStatus(requestId: string) {
  return (await inMemoryDb.query.purchaseRequests.findFirst({ where: eq(schema.purchaseRequests.id, requestId) }))?.status
}

async function history(itemId: string) {
  return inMemoryDb.select().from(schema.statusHistory)
    .where(and(eq(schema.statusHistory.entityType, "request_item"), eq(schema.statusHistory.entityId, itemId)))
    .orderBy(asc(schema.statusHistory.changedAt), asc(schema.statusHistory.id))
}

async function drainNotices() {
  await Promise.all(notifyState.pending)
  notifyState.pending.length = 0
}

async function stockCoverNotices(userId: string) {
  await drainNotices()
  return inMemoryDb.query.notifications.findMany({
    where: and(eq(schema.notifications.userId, userId), eq(schema.notifications.type, "request_item_stock_covered")),
  })
}

/** Todo lo que una corrida repetida podría duplicar, en una sola foto comparable. */
async function snapshot() {
  await drainNotices()
  const count = async (table: PgTable) => (await inMemoryDb.select().from(table)).length
  return {
    deliveries: await count(schema.deliveries),
    deliveryItems: await count(schema.deliveryItems),
    movements: await count(schema.inventoryMovements),
    statusHistory: await count(schema.statusHistory),
    audit: await count(schema.auditLog),
    notifications: await count(schema.notifications),
    helmetStock: await stockOf(HELMET),
  }
}

function deliver(itemId: string, quantity: number, extra: Partial<Parameters<typeof registerWorkerStockDelivery>[0]> = {}) {
  return registerWorkerStockDelivery({
    sourceWorksiteId: FAENA,
    workerId: WORKER,
    deliveredBy: ACTOR,
    userEmail: "bodega-cover@chome.cl",
    items: [{ productId: HELMET, quantity, requestItemId: itemId }],
    ...extra,
  })
}

describe("SRE-2 — la entrega desde bodega cierra la solicitud de EPP u otro", () => {
  beforeAll(async () => {
    await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))
    await inMemoryDb.insert(schema.users).values([
      { id: ACTOR, name: "Bodeguero", email: "bodega-cover@chome.cl", hashedPassword: "x", isActive: true, createdAt: now, updatedAt: now },
      { id: REQUESTER, name: "Solicitante", email: "solicitante-cover@chome.cl", hashedPassword: "x", isActive: true, createdAt: now, updatedAt: now },
      { id: BUYER, name: "Compradora", email: "compras-cover@chome.cl", hashedPassword: "x", isActive: true, createdAt: now, updatedAt: now },
    ])
    await inMemoryDb.insert(schema.worksites).values([
      { id: FAENA, name: "Faena cobertura", code: "COV", isActive: true, createdAt: now, updatedAt: now },
      { id: OTHER_FAENA, name: "Faena ajena", code: "COV-2", isActive: true, createdAt: now, updatedAt: now },
    ])
    await inMemoryDb.insert(schema.workers).values([
      { id: WORKER, firstName: "Ana", lastName: "Operadora", worksiteId: FAENA, isActive: true, createdAt: now },
      { id: OTHER_WORKER, firstName: "Luis", lastName: "Chofer", worksiteId: FAENA, isActive: true, createdAt: now },
    ])
    await inMemoryDb.insert(schema.productCategories).values({ id: "cat-cover", name: "Cobertura", slug: "cobertura", sortOrder: 1 })
    await inMemoryDb.insert(schema.products).values([
      { id: HELMET, sku: "COV-001", name: "Casco de seguridad", categoryId: "cat-cover", unitOfMeasure: "unidad", isActive: true, isEpp: true, createdAt: now, updatedAt: now },
      { id: BOOTS, sku: "COV-002", name: "Bota de seguridad", categoryId: "cat-cover", unitOfMeasure: "par", isActive: true, isEpp: true, createdAt: now, updatedAt: now },
    ])
  })

  afterAll(async () => { await pg.close() })

  beforeEach(async () => {
    await drainNotices()
    await inMemoryDb.delete(schema.notifications)
    purchasingHolders.list = [{ userId: BUYER, responsible: true, isGlobal: true, worksiteIds: [] }]
    await setStock(HELMET, 10)
  })

  describe("cierra la línea cuando la entrega la cubre entera", () => {
    it.each(["requested", "approved", "pending_purchase"] as const)("desde %s pasa directo a delivered y cierra la solicitud", async (status) => {
      const request = await makeRequest({ status, quantity: 2 })

      const deliveryId = await deliver(request.itemId, 2)

      expect((await item(request.itemId))?.status).toBe("delivered")
      expect(await requestStatus(request.requestId)).toBe("closed")
      expect(await stockOf(HELMET)).toBe(8)

      // La entrega queda enlazada a la solicitud: el campo «Solicitud —» deja de estar vacío.
      const [line] = await inMemoryDb.select().from(schema.deliveryItems).where(eq(schema.deliveryItems.deliveryId, deliveryId))
      expect(line?.requestItemId).toBe(request.itemId)

      // El historial dice qué lo cerró y desde dónde venía.
      const delivery = await inMemoryDb.query.deliveries.findFirst({ where: eq(schema.deliveries.id, deliveryId) })
      const marker = (await history(request.itemId)).find((row) => row.toStatus === "delivered")
      expect(marker).toMatchObject({ fromStatus: status, changedBy: ACTOR, reason: stockCoverReason(delivery!.code) })
      const audit = await inMemoryDb.select().from(schema.auditLog).where(and(
        eq(schema.auditLog.entityType, "request_item"),
        eq(schema.auditLog.entityId, request.itemId),
      ))
      expect(audit).toHaveLength(1)
      expect(JSON.parse(audit[0]!.newState!)).toMatchObject({ status: "delivered", cobertura: "stock_de_bodega", entrega: delivery!.code })
    })

    it("la otra línea de la misma solicitud sigue su camino: la solicitud no se cierra", async () => {
      const first = await makeRequest({ status: "approved", quantity: 2 })
      await inMemoryDb.insert(schema.purchaseRequestItems).values({
        id: `${first.itemId}-b`, requestId: first.requestId, productId: BOOTS, quantity: 1, unitOfMeasure: "par",
        status: "approved", createdAt: now, updatedAt: now,
      })

      await deliver(first.itemId, 2)

      expect((await item(first.itemId))?.status).toBe("delivered")
      expect((await item(`${first.itemId}-b`))?.status).toBe("approved")
      expect(await requestStatus(first.requestId)).toBe("approved")
    })

    it("cubre un ítem de una solicitud «otro»", async () => {
      const request = await makeRequest({ status: "approved", quantity: 2, requestType: "otro" })
      await deliver(request.itemId, 2)
      expect((await item(request.itemId))?.status).toBe("delivered")
    })

    it("cubre varias solicitudes en una misma entrega, cada una con su marca", async () => {
      const helmets = await makeRequest({ status: "approved", quantity: 2 })
      const boots = await makeRequest({ status: "requested", quantity: 1, productId: BOOTS })
      await setStock(BOOTS, 3)

      const deliveryId = await registerWorkerStockDelivery({
        sourceWorksiteId: FAENA, workerId: WORKER, deliveredBy: ACTOR,
        items: [
          { productId: HELMET, quantity: 2, requestItemId: helmets.itemId },
          { productId: BOOTS, quantity: 1, requestItemId: boots.itemId },
        ],
      })

      const delivery = await inMemoryDb.query.deliveries.findFirst({ where: eq(schema.deliveries.id, deliveryId) })
      for (const target of [helmets, boots]) {
        expect((await item(target.itemId))?.status).toBe("delivered")
        expect(await requestStatus(target.requestId)).toBe("closed")
        expect((await history(target.itemId)).filter((row) => row.reason === stockCoverReason(delivery!.code))).toHaveLength(1)
      }
    })
  })

  describe("no cierra lo que no corresponde, y no deja huellas", () => {
    async function expectUntouched(itemId: string, statusBefore: string, stockBefore = 10) {
      expect((await item(itemId))?.status).toBe(statusBefore)
      expect(await stockOf(HELMET)).toBe(stockBefore)
      expect(await inMemoryDb.select().from(schema.deliveries)).toHaveLength(deliveriesBefore)
      expect(await history(itemId)).toHaveLength(0)
    }
    let deliveriesBefore = 0
    beforeEach(async () => { deliveriesBefore = (await inMemoryDb.select().from(schema.deliveries)).length })

    it("rechaza una cobertura parcial: entregar menos de lo pedido no cierra nada", async () => {
      const request = await makeRequest({ status: "approved", quantity: 2 })
      await expect(deliver(request.itemId, 1)).rejects.toThrow(/exactamente la pedida \(2\)/)
      await expectUntouched(request.itemId, "approved")
    })

    it("rechaza entregar de más: la línea de la solicitud no absorbe lo que no pidió", async () => {
      const request = await makeRequest({ status: "approved", quantity: 2 })
      await expect(deliver(request.itemId, 3)).rejects.toThrow(/exactamente la pedida \(2\)/)
      await expectUntouched(request.itemId, "approved")
    })

    it("rechaza una solicitud que no es de EPP u otro", async () => {
      const request = await makeRequest({ status: "approved", quantity: 2, requestType: "repuestos" })
      await expect(deliver(request.itemId, 2)).rejects.toThrow(/no es una solicitud de EPP u otro/)
      await expectUntouched(request.itemId, "approved")
    })

    it("rechaza una línea que ya está en una orden de compra: la atiende la recepción, no el stock", async () => {
      const request = await makeRequest({ status: "in_purchase_order", quantity: 2 })
      await expect(deliver(request.itemId, 2)).rejects.toThrow(/Solo puedes asociar/)
      await expectUntouched(request.itemId, "in_purchase_order")
    })

    it("rechaza al trabajador equivocado cuando la línea se pidió para otro", async () => {
      const request = await makeRequest({ status: "approved", quantity: 2, itemWorkerId: OTHER_WORKER })
      await expect(deliver(request.itemId, 2)).rejects.toThrow("El producto fue solicitado para otro trabajador")
      await expectUntouched(request.itemId, "approved")
    })

    it("acepta al trabajador nombrado en la línea", async () => {
      const request = await makeRequest({ status: "approved", quantity: 2, itemWorkerId: WORKER })
      await deliver(request.itemId, 2)
      expect((await item(request.itemId))?.status).toBe("delivered")
    })

    it("rechaza una solicitud de otra faena", async () => {
      const request = await makeRequest({ status: "approved", quantity: 2, worksiteId: OTHER_FAENA })
      await expect(deliver(request.itemId, 2)).rejects.toThrow("El ítem no pertenece a la faena del trabajador")
      await expectUntouched(request.itemId, "approved")
    })

    it("rechaza una línea de otro producto", async () => {
      const request = await makeRequest({ status: "approved", quantity: 2, productId: BOOTS })
      await expect(deliver(request.itemId, 2)).rejects.toThrow("El ítem trazable no coincide con el producto")
      await expectUntouched(request.itemId, "approved")
    })

    it("sin stock suficiente la entrega entera se deshace y la línea queda como estaba", async () => {
      await setStock(HELMET, 1)
      const request = await makeRequest({ status: "approved", quantity: 2 })
      await expect(deliver(request.itemId, 2)).rejects.toThrow("Stock insuficiente")
      await expectUntouched(request.itemId, "approved", 1)
    })

    it("una línea ya cubierta no se puede cubrir otra vez: no descuenta stock ni duplica la marca", async () => {
      const request = await makeRequest({ status: "approved", quantity: 2 })
      await deliver(request.itemId, 2)
      const before = await snapshot()

      await expect(deliver(request.itemId, 2)).rejects.toThrow(/Solo puedes asociar/)

      expect(await snapshot()).toEqual(before)
    })
  })

  describe("avisos", () => {
    it("avisa a quien pidió, y a Compras si la línea ya estaba en su lista; no al bodeguero", async () => {
      const request = await makeRequest({ status: "approved", quantity: 2 })
      const deliveryId = await deliver(request.itemId, 2)

      const toRequester = await stockCoverNotices(REQUESTER)
      expect(toRequester).toHaveLength(1)
      expect(toRequester[0]).toMatchObject({
        entityType: "purchase_request", entityId: request.requestId, entityHref: `/solicitudes/${request.requestId}`,
        dedupeKey: `stock-cover:${request.itemId}:${deliveryId}`,
      })
      expect(toRequester[0]!.title).toContain(request.code)
      expect(toRequester[0]!.body).toContain("2 unidades de «Casco de seguridad»")

      const toBuyer = await stockCoverNotices(BUYER)
      expect(toBuyer).toHaveLength(1)
      expect(toBuyer[0]!.dedupeKey).toBe(`stock-cover-compras:${request.itemId}:${deliveryId}`)

      expect(await stockCoverNotices(ACTOR)).toHaveLength(0)
    })

    it("una línea que todavía esperaba aprobación no estaba en la lista de Compras: sólo se avisa a quien pidió", async () => {
      const request = await makeRequest({ status: "requested", quantity: 2 })
      await deliver(request.itemId, 2)

      expect(await stockCoverNotices(REQUESTER)).toHaveLength(1)
      expect(await stockCoverNotices(BUYER)).toHaveLength(0)
    })

    it("si quien pidió es quien entrega, no se avisa a sí mismo", async () => {
      const request = await makeRequest({ status: "approved", quantity: 2 })
      await inMemoryDb.update(schema.purchaseRequests).set({ requesterId: ACTOR }).where(eq(schema.purchaseRequests.id, request.requestId))

      await deliver(request.itemId, 2)

      expect(await stockCoverNotices(ACTOR)).toHaveLength(0)
      expect(await stockCoverNotices(BUYER)).toHaveLength(1)
    })

    it("una entrega que falla no avisa a nadie", async () => {
      const request = await makeRequest({ status: "approved", quantity: 2 })
      await expect(deliver(request.itemId, 1)).rejects.toThrow()
      expect(await stockCoverNotices(REQUESTER)).toHaveLength(0)
      expect(await stockCoverNotices(BUYER)).toHaveLength(0)
    })
  })

  describe("idempotencia: dos corridas sobre los mismos datos dejan cero diferencias", () => {
    it("reintentar el mismo envío no descuenta stock, ni repite marca, auditoría ni avisos", async () => {
      const request = await makeRequest({ status: "approved", quantity: 2 })
      const input = {
        sourceWorksiteId: FAENA, workerId: WORKER, deliveredBy: ACTOR, clientSubmissionId: `submission-cover-${request.itemId}`,
        items: [{ productId: HELMET, quantity: 2, requestItemId: request.itemId }],
      }

      const first = await registerWorkerStockDeliveryOnce(input)
      const afterFirst = await snapshot()
      const second = await registerWorkerStockDeliveryOnce(input)
      const afterSecond = await snapshot()

      expect(first.replayed).toBe(false)
      expect(second).toEqual({ deliveryId: first.deliveryId, replayed: true })
      expect(afterSecond).toEqual(afterFirst)
      expect(afterSecond.helmetStock).toBe(8)
      expect((await history(request.itemId)).filter((row) => row.toStatus === "delivered")).toHaveLength(1)
    })

    it("el mismo flush de avisos corrido dos veces no duplica el aviso (dedupeKey)", async () => {
      const request = await makeRequest({ status: "approved", quantity: 2 })
      await deliver(request.itemId, 2)
      const first = await stockCoverNotices(REQUESTER)

      const { flushStockCoverNotices } = await import("@/lib/services/stock-cover-notify")
      flushStockCoverNotices([{
        requestItemId: request.itemId, requestId: request.requestId, requestCode: request.code, requesterId: REQUESTER,
        worksiteId: FAENA, previousStatus: "approved", deliveryId: first[0]!.dedupeKey!.split(":")[2]!, deliveryCode: "ENT-X",
        actorUserId: ACTOR, productLabel: "Casco de seguridad", quantityLabel: "2 unidades",
      }])

      expect(await stockCoverNotices(REQUESTER)).toHaveLength(1)
      expect(await stockCoverNotices(BUYER)).toHaveLength(1)
    })
  })

  describe("anular la entrega que cubrió la línea", () => {
    it.each(["requested", "approved", "pending_purchase"] as const)("reabre la línea en %s, repone el stock y recalcula la solicitud", async (status) => {
      const request = await makeRequest({ status, quantity: 2 })
      const deliveryId = await deliver(request.itemId, 2)
      expect(await requestStatus(request.requestId)).toBe("closed")

      await voidWorkerStockDelivery({ deliveryId, reason: "Se entregó al trabajador equivocado", voidedBy: ACTOR })

      expect((await item(request.itemId))?.status).toBe(status)
      expect(await requestStatus(request.requestId)).toBe(status === "requested" ? "in_review" : "approved")
      expect(await stockOf(HELMET)).toBe(10)
      const delivery = await inMemoryDb.query.deliveries.findFirst({ where: eq(schema.deliveries.id, deliveryId) })
      const rows = await history(request.itemId)
      expect(rows.map((row) => [row.fromStatus, row.toStatus])).toEqual([[status, "delivered"], ["delivered", status]])
      expect(rows[1]!.reason).toBe(`Anulación de entrega ${delivery!.code}`)
    })

    it("una segunda anulación de la misma entrega se rechaza y no cambia nada", async () => {
      const request = await makeRequest({ status: "approved", quantity: 2 })
      const deliveryId = await deliver(request.itemId, 2)
      await voidWorkerStockDelivery({ deliveryId, reason: "Se entregó al trabajador equivocado", voidedBy: ACTOR })
      const before = await snapshot()

      await expect(voidWorkerStockDelivery({ deliveryId, reason: "Se entregó al trabajador equivocado", voidedBy: ACTOR }))
        .rejects.toThrow("ya fue anulada")

      expect(await snapshot()).toEqual(before)
    })

    it("la línea reabierta se puede cubrir de nuevo, y la anulación anterior no queda como cobertura vigente", async () => {
      const request = await makeRequest({ status: "approved", quantity: 2 })
      const first = await deliver(request.itemId, 2)
      await voidWorkerStockDelivery({ deliveryId: first, reason: "Se entregó al trabajador equivocado", voidedBy: ACTOR })

      const second = await deliver(request.itemId, 2, { workerId: OTHER_WORKER })

      expect((await item(request.itemId))?.status).toBe("delivered")
      expect(await stockOf(HELMET)).toBe(8)
      const secondDelivery = await inMemoryDb.query.deliveries.findFirst({ where: eq(schema.deliveries.id, second) })
      const markers = (await history(request.itemId)).filter((row) => row.reason?.startsWith("Cubierta con stock"))
      expect(markers.map((row) => row.reason)).toEqual([
        expect.stringContaining("ENT-"),
        stockCoverReason(secondDelivery!.code),
      ])

      // Anular la segunda reabre desde su propia marca, no desde la de la primera.
      await voidWorkerStockDelivery({ deliveryId: second, reason: "Otra vez el trabajador equivocado", voidedBy: ACTOR })
      expect((await item(request.itemId))?.status).toBe("approved")
    })

    it("anular una entrega NORMAL (línea recibida) sigue recalculando desde la recepción, sin tocar la marca de cobertura", async () => {
      const suffix = ++counter
      const requestId = `req-normal-${suffix}`
      const itemId = `item-normal-${suffix}`
      await inMemoryDb.insert(schema.suppliers).values({ id: `sup-normal-${suffix}`, name: "Proveedor normal", isActive: true, createdAt: now, updatedAt: now })
      await inMemoryDb.insert(schema.purchaseRequests).values({
        id: requestId, code: `SOL-NORMAL-${suffix}`, worksiteId: FAENA, requesterId: REQUESTER, requestType: "epp",
        urgency: "normal", status: "in_purchasing", createdAt: now, updatedAt: now,
      })
      await inMemoryDb.insert(schema.purchaseRequestItems).values({
        id: itemId, requestId, productId: HELMET, quantity: 4, unitOfMeasure: "unidad", status: "received", createdAt: now, updatedAt: now,
      })
      await inMemoryDb.insert(schema.purchaseOrders).values({
        id: `oc-normal-${suffix}`, code: `OC-NORMAL-${suffix}`, worksiteId: FAENA, supplierId: `sup-normal-${suffix}`, createdBy: ACTOR,
        status: "received", deliveryMode: "directo_faena", createdAt: now, updatedAt: now,
      })
      await inMemoryDb.insert(schema.purchaseOrderItems).values({
        id: `oci-normal-${suffix}`, purchaseOrderId: `oc-normal-${suffix}`, requestItemId: itemId, productId: HELMET,
        quantity: 4, quantityReceived: 4, unitOfMeasure: "unidad", sortOrder: 0,
      })

      const deliveryId = await deliver(itemId, 4)
      expect((await item(itemId))?.status).toBe("delivered")
      await voidWorkerStockDelivery({ deliveryId, reason: "Error de digitación en la entrega", voidedBy: ACTOR })

      expect((await item(itemId))?.status).toBe("received")
      expect((await history(itemId)).filter((row) => row.reason?.startsWith("Cubierta con stock"))).toHaveLength(0)
    })
  })

  describe("integridad de trazabilidad", () => {
    it("la entrega que cubrió la línea no es un exceso sobre lo recibido en faena", async () => {
      const request = await makeRequest({ status: "approved", quantity: 2 })
      await deliver(request.itemId, 2)

      const result = await scanTraceabilityIntegrityAsSystem()

      expect(result.findings.filter((finding) => finding.requestItemId === request.itemId)).toEqual([])
    })

    it("el mismo hecho sin la marca de cobertura (un enlace manual) sigue siendo un exceso: el detector no se relajó", async () => {
      const request = await makeRequest({ status: "delivered", quantity: 2 })
      await inMemoryDb.insert(schema.deliveries).values({
        id: `del-legacy-${request.itemId}`, code: `ENT-LEGACY-${request.itemId}`, deliveredBy: ACTOR, deliveredAt: now,
        destinationType: "worker", sourceWorksiteId: FAENA, worksiteId: FAENA, workerId: WORKER, createdAt: now,
      })
      await inMemoryDb.insert(schema.deliveryItems).values({
        id: `deli-legacy-${request.itemId}`, deliveryId: `del-legacy-${request.itemId}`, requestItemId: request.itemId,
        productId: HELMET, quantity: 2, unitOfMeasure: "unidad",
      })

      const result = await scanTraceabilityIntegrityAsSystem()

      expect(result.findings.filter((finding) => finding.requestItemId === request.itemId))
        .toMatchObject([{ code: "DELIVERY_EXCEEDS_FAENA_RECEIPT", excessQuantity: 2 }])
    })
  })
})
