/**
 * SRE-4 (M23) — «Pedir entrega a bodega»: el aviso a quienes entregan en la faena.
 *
 * El aviso nace de la solicitud ya creada. Se fija a quién llega (la regla `deliveries_create`, sin
 * el actor), con qué enlace, qué pasa si el stock ya no alcanza, y que repetir la llamada no duplica
 * ni el aviso ni el registro en el historial: dos corridas sobre los mismos datos, cero diferencias.
 */

import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import path from "node:path"
import { and, eq } from "drizzle-orm"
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
vi.mock("@/lib/email/smtp", () => ({
  sendEmail: vi.fn(async () => {}),
  sendBatchEmails: vi.fn(async () => {}),
  getAppBaseUrl: () => "http://localhost:3000",
}))

/** Un caso puede hacer que el aviso lance (`createNotifications` lanza ante un error de base); el resto usa el real. */
const noticeFailure = vi.hoisted(() => ({ fail: false }))
vi.mock("@/lib/services/notifications", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/services/notifications")>()
  return {
    ...actual,
    createNotifications: vi.fn(async (...args: Parameters<typeof actual.createNotifications>) => {
      if (noticeFailure.fail) throw new Error("falló el aviso")
      return actual.createNotifications(...args)
    }),
  }
})

/** Quiénes tienen `deliveries:create` y dónde: lo decide cada caso. */
const holders = vi.hoisted(() => ({ list: [] as Array<{ userId: string; responsible: boolean; isGlobal: boolean; worksiteIds: string[] }> }))
vi.mock("@/lib/services/mantencion/queue-holders", () => ({
  loadQueueHolders: vi.fn(async (names: string[]) => new Map(names.map((name) => [name, holders.list]))),
}))

import { getWarehouseDeliveryAsk, notifyWarehouseDeliveryRequest } from "@/lib/services/stock-delivery-request-notify"

const now = "2026-12-14T12:00:00.000Z"
const FAENA = "ws-ask-faena"
const REQUESTER = "u-ask-solicitante"
const KEEPER = "u-ask-bodeguero"
const OTHER_KEEPER = "u-ask-bodeguero-2"

let counter = 0

async function makeRequest(options: { stock: number; quantity: number; itemStatus?: string } = { stock: 10, quantity: 2 }) {
  const n = ++counter
  const productId = `p-ask-${n}`
  await inMemoryDb.insert(schema.products).values({
    id: productId, sku: `ASK-${n}`, name: `Casco ${n}`, categoryId: "cat-ask", unitOfMeasure: "unidad", isActive: true, isEpp: true, createdAt: now, updatedAt: now,
  })
  await inMemoryDb.insert(schema.worksiteStock).values({ id: `stock-ask-${n}`, worksiteId: FAENA, productId, quantity: options.stock, minStock: 0, updatedAt: now })
  await inMemoryDb.insert(schema.purchaseRequests).values({
    id: `req-ask-${n}`, code: `SOL-ASK-${n}`, worksiteId: FAENA, requesterId: REQUESTER, requestType: "epp", urgency: "normal", status: "submitted", createdAt: now, updatedAt: now,
  })
  await inMemoryDb.insert(schema.purchaseRequestItems).values({
    id: `item-ask-${n}`, requestId: `req-ask-${n}`, productId, quantity: options.quantity, unitOfMeasure: "unidad",
    status: options.itemStatus ?? "requested", createdAt: now, updatedAt: now,
  })
  return { requestId: `req-ask-${n}`, code: `SOL-ASK-${n}`, itemId: `item-ask-${n}` }
}

const ask = (request: { requestId: string; code: string }, actorUserId = REQUESTER) => notifyWarehouseDeliveryRequest({
  requestId: request.requestId, requestCode: request.code, worksiteId: FAENA, actorUserId, actorName: "Marta Pérez",
})

const notices = (userId: string) => inMemoryDb.query.notifications.findMany({
  where: and(eq(schema.notifications.userId, userId), eq(schema.notifications.type, "request_stock_delivery_asked")),
})

const askedAudit = (requestId: string) => inMemoryDb.select().from(schema.auditLog).where(and(
  eq(schema.auditLog.entityType, "purchase_request"), eq(schema.auditLog.entityId, requestId),
))

describe("notifyWarehouseDeliveryRequest", () => {
  beforeAll(async () => {
    await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))
    await inMemoryDb.insert(schema.users).values([
      { id: REQUESTER, name: "Marta Pérez", email: "marta-ask@chome.cl", hashedPassword: "x", isActive: true, createdAt: now, updatedAt: now },
      { id: KEEPER, name: "Bodeguero Uno", email: "bodega1-ask@chome.cl", hashedPassword: "x", isActive: true, createdAt: now, updatedAt: now },
      { id: OTHER_KEEPER, name: "Bodeguero Dos", email: "bodega2-ask@chome.cl", hashedPassword: "x", isActive: true, createdAt: now, updatedAt: now },
    ])
    await inMemoryDb.insert(schema.worksites).values({ id: FAENA, name: "Faena pedidos", code: "ASK", isActive: true, createdAt: now, updatedAt: now })
    await inMemoryDb.insert(schema.productCategories).values({ id: "cat-ask", name: "Pedidos", slug: "pedidos", sortOrder: 1 })
  })

  afterAll(async () => { await pg.close() })

  beforeEach(async () => {
    noticeFailure.fail = false
    await inMemoryDb.delete(schema.notifications)
    holders.list = [{ userId: KEEPER, responsible: true, isGlobal: false, worksiteIds: [FAENA] }]
  })

  it("avisa a quienes entregan en la faena, con el enlace a Entregas ya apuntando a la solicitud", async () => {
    const request = await makeRequest({ stock: 10, quantity: 2 })

    // M23: quien lo pidió a mano (aprobador, Compras) recibe a cuántas personas se avisó.
    expect(await ask(request)).toEqual({ kind: "notified", recipients: 1 })

    const [notice] = await notices(KEEPER)
    expect(notice).toMatchObject({
      entityType: "purchase_request", entityId: request.requestId, dedupeKey: `stock-delivery-asked:${request.requestId}`,
    })
    expect(notice!.title).toBe(`${request.code}: piden una entrega desde bodega`)
    expect(notice!.body).toContain("Marta Pérez pide que entreguen lo que ya hay en la bodega: 2 unidades de «Casco")
    const href = new URL(notice!.entityHref!, "http://localhost")
    expect(href.pathname).toBe("/entregas")
    expect(Object.fromEntries(href.searchParams)).toEqual({ faena: FAENA, solicitud: request.requestId, nueva: "1" })
  })

  it("deja el pedido en el historial de la solicitud, con las líneas que el stock cubre y a cuántos avisó", async () => {
    const request = await makeRequest({ stock: 10, quantity: 2 })

    await ask(request)

    const [entry] = await askedAudit(request.requestId)
    expect(entry).toMatchObject({ userId: REQUESTER, action: "update", entityCode: request.code, worksiteId: FAENA, reason: "Pidió entrega desde bodega" })
    expect(JSON.parse(entry!.newState!)).toMatchObject({
      entregaPedidaABodega: true, avisados: 1, lineasQueElStockCubre: [{ requestItemId: request.itemId, quantity: 2 }],
    })
  })

  it("no le avisa a quien pidió, aunque también sea de bodega", async () => {
    const request = await makeRequest()
    holders.list = [
      { userId: REQUESTER, responsible: true, isGlobal: false, worksiteIds: [FAENA] },
      { userId: KEEPER, responsible: true, isGlobal: false, worksiteIds: [FAENA] },
    ]

    await ask(request)

    expect(await notices(REQUESTER)).toHaveLength(0)
    expect(await notices(KEEPER)).toHaveLength(1)
  })

  it("avisa primero a quienes tienen la faena y sólo si no hay, sube a los globales", async () => {
    holders.list = [
      { userId: KEEPER, responsible: true, isGlobal: false, worksiteIds: [FAENA] },
      { userId: OTHER_KEEPER, responsible: true, isGlobal: true, worksiteIds: [] },
    ]
    const withLocal = await makeRequest()
    await ask(withLocal)
    expect(await notices(KEEPER)).toHaveLength(1)
    expect(await notices(OTHER_KEEPER)).toHaveLength(0)

    await inMemoryDb.delete(schema.notifications)
    holders.list = [{ userId: OTHER_KEEPER, responsible: true, isGlobal: true, worksiteIds: [] }]
    const withoutLocal = await makeRequest()
    await ask(withoutLocal)
    expect(await notices(OTHER_KEEPER)).toHaveLength(1)
  })

  it("si el stock ya no cubre entera ninguna línea, no hay nada que pedir: no avisa y lo deja dicho en el historial", async () => {
    const request = await makeRequest({ stock: 1, quantity: 2 })

    expect(await ask(request)).toEqual({ kind: "nothing_to_deliver" })

    expect(await notices(KEEPER)).toHaveLength(0)
    const [entry] = await askedAudit(request.requestId)
    expect(entry!.reason).toBe("Pidió entrega desde bodega, pero el stock ya no cubre ninguna línea completa")
    expect(JSON.parse(entry!.newState!)).toMatchObject({ lineasQueElStockCubre: [], avisados: 0 })
  })

  it("sin nadie que reciba el aviso, el pedido igual queda registrado", async () => {
    holders.list = []
    const request = await makeRequest()

    expect(await ask(request)).toEqual({ kind: "no_recipients" })

    expect(await notices(KEEPER)).toHaveLength(0)
    expect(JSON.parse((await askedAudit(request.requestId))[0]!.newState!)).toMatchObject({ avisados: 0 })
  })

  it("si la primera vez nadie podía recibir el aviso, pedirlo de nuevo sí avisa: no responde «ya se pidió»", async () => {
    holders.list = []
    const request = await makeRequest()
    expect(await ask(request)).toEqual({ kind: "no_recipients" })
    expect((await askedAudit(request.requestId))[0]!.reason).toBe("Pidió entrega desde bodega, pero nadie de la faena puede recibir el aviso")

    holders.list = [{ userId: KEEPER, responsible: true, isGlobal: false, worksiteIds: [FAENA] }]
    expect(await ask(request)).toEqual({ kind: "notified", recipients: 1 })
    expect(await notices(KEEPER)).toHaveLength(1)
  })

  // F110 (revisión): el registro dice lo que pasó. Con el aviso fallando no cuenta como pedido ni bloquea el reintento.
  it("si el aviso lanza, el historial no dice «pidió entrega»: lo deja como aviso fallido y el reintento sí avisa", async () => {
    const request = await makeRequest()
    noticeFailure.fail = true

    expect(await ask(request)).toEqual({ kind: "failed" })

    expect(await notices(KEEPER)).toHaveLength(0)
    const [entry] = await askedAudit(request.requestId)
    expect(entry!.reason).toBe("Pidió entrega desde bodega, pero el aviso a bodega falló")
    expect(entry!.reason).not.toBe("Pidió entrega desde bodega")
    expect(JSON.parse(entry!.newState!)).toMatchObject({ avisados: 0 })
    // El seguimiento lo dice igual que el toast: no se pudo avisar.
    expect((await getWarehouseDeliveryAsk(request.requestId))?.status).toBe("notice_failed")

    // Reintento con el aviso funcionando: no contesta «ya se pidió»; avisa y deja el pedido en firme.
    noticeFailure.fail = false
    expect(await ask(request)).toEqual({ kind: "notified", recipients: 1 })
    expect(await notices(KEEPER)).toHaveLength(1)
    expect((await getWarehouseDeliveryAsk(request.requestId))?.status).toBe("notified")
    // Y desde ahí la idempotencia del caso exitoso se mantiene.
    expect(await ask(request)).toEqual({ kind: "already_asked" })
    expect(await notices(KEEPER)).toHaveLength(1)
  })

  it("un pedido que sí avisó se registra después del aviso, con la razón exacta", async () => {
    const request = await makeRequest()
    await ask(request)
    const [entry] = await askedAudit(request.requestId)
    expect(entry!.reason).toBe("Pidió entrega desde bodega")
    expect(await notices(KEEPER)).toHaveLength(1)
  })

  it("una línea ya aprobada y aún por comprar también se ofrece a bodega", async () => {
    const request = await makeRequest({ stock: 10, quantity: 2, itemStatus: "pending_purchase" })
    await ask(request)
    expect(await notices(KEEPER)).toHaveLength(1)
  })

  it("idempotencia: dos corridas con los mismos datos dejan cero diferencias", async () => {
    const request = await makeRequest()

    await ask(request)
    const after = { notices: await notices(KEEPER), audit: await askedAudit(request.requestId) }
    expect(await ask(request)).toEqual({ kind: "already_asked" })

    expect(await notices(KEEPER)).toEqual(after.notices)
    expect(await askedAudit(request.requestId)).toEqual(after.audit)
  })

  it("un fallo al leer no tumba nada: la solicitud ya está creada", async () => {
    // Sin la solicitud en la base no hay líneas, pero la llamada no lanza.
    await expect(notifyWarehouseDeliveryRequest({
      requestId: "req-inexistente", requestCode: "SOL-X", worksiteId: FAENA, actorUserId: REQUESTER, actorName: "Marta",
    })).resolves.toEqual({ kind: "nothing_to_deliver" })
  })

  // F110: el seguimiento de la solicitud lee el pedido de la auditoría que escribe el aviso.
  describe("getWarehouseDeliveryAsk — lo que dice el seguimiento de la solicitud", () => {
    it("sin pedido no hay línea", async () => {
      const request = await makeRequest()
      expect(await getWarehouseDeliveryAsk(request.requestId)).toBeNull()
    })

    it("un pedido que avisó a bodega: quién lo pidió y cuándo", async () => {
      const request = await makeRequest()
      await ask(request)

      const asked = await getWarehouseDeliveryAsk(request.requestId)
      expect(asked).toMatchObject({ status: "notified", byName: "Marta Pérez" })
      expect(Number.isNaN(new Date(asked!.at).getTime())).toBe(false)
    })

    it("distingue el pedido que no llegó a nadie por falta de stock o de receptores", async () => {
      const noStock = await makeRequest({ stock: 1, quantity: 2 })
      await ask(noStock)
      expect((await getWarehouseDeliveryAsk(noStock.requestId))?.status).toBe("no_stock")

      holders.list = []
      const noReceivers = await makeRequest()
      await ask(noReceivers)
      expect((await getWarehouseDeliveryAsk(noReceivers.requestId))?.status).toBe("no_recipients")
    })

    it("si el primer pedido no llegó a nadie y el segundo sí, el seguimiento muestra el último", async () => {
      holders.list = []
      const request = await makeRequest()
      await ask(request)
      expect((await getWarehouseDeliveryAsk(request.requestId))?.status).toBe("no_recipients")

      holders.list = [{ userId: KEEPER, responsible: true, isGlobal: false, worksiteIds: [FAENA] }]
      await ask(request)
      expect((await getWarehouseDeliveryAsk(request.requestId))?.status).toBe("notified")
    })

    it("otros movimientos de la solicitud en el historial no cuentan como pedido", async () => {
      const request = await makeRequest()
      await inMemoryDb.insert(schema.auditLog).values({
        id: "audit-otro-ask", userId: REQUESTER, action: "update", entityType: "purchase_request", entityId: request.requestId,
        reason: "Cambió la fecha requerida", createdAt: now,
      })
      expect(await getWarehouseDeliveryAsk(request.requestId)).toBeNull()
    })
  })
})
