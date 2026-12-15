/**
 * M23 — «Pedir entrega a bodega» desde Aprobaciones y Compras. El aprobador y quien compra ven que la bodega de la faena ya tiene lo
 * que se pide pero no tenían cómo pedir que lo entreguen: la acción reutiliza el aviso de SRE-4 (regla `deliveries_create`). Ejerce la
 * acción real contra la migración real: quién puede pedirlo, a quién llega, qué se le dice a quien lo pide y que no ensucia el
 * historial cuando no había nada que entregar.
 */
import path from "node:path"
import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import { and, eq } from "drizzle-orm"
import type { Session } from "next-auth"
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import { migratePGlite } from "@/lib/testing/pglite-migrate"
import * as schema from "@/db/schema"

const pg = new PGlite()
const inMemoryDb = drizzle(pg, { schema })
const testGlobal = globalThis as typeof globalThis & { __db?: typeof inMemoryDb }
// @ts-expect-error PGlite compatibility
testGlobal.__db = inMemoryDb

vi.mock("@/db", () => ({ get db() { return testGlobal.__db } }))
const current = vi.hoisted(() => ({ session: null as unknown }))
vi.mock("@/lib/auth/can", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/auth/can")>()),
  requireAuth: vi.fn(async () => current.session),
}))
vi.mock("@/lib/auth/auth", () => ({ auth: vi.fn() }))
vi.mock("@/lib/email/smtp", () => ({
  sendEmail: vi.fn(async () => {}),
  sendBatchEmails: vi.fn(async () => {}),
  getAppBaseUrl: () => "http://localhost:3000",
}))
vi.mock("@/lib/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }))
/** Quiénes tienen `deliveries:create` y dónde: lo decide cada caso. */
const holders = vi.hoisted(() => ({ list: [] as Array<{ userId: string; responsible: boolean; isGlobal: boolean; worksiteIds: string[] }> }))
vi.mock("@/lib/services/mantencion/queue-holders", () => ({
  loadQueueHolders: vi.fn(async (names: string[]) => new Map(names.map((name) => [name, holders.list]))),
}))

const { askWarehouseDeliveryAction } = await import("@/app/(app)/solicitudes/actions-module/ask-warehouse-delivery")

const now = "2026-12-14T12:00:00.000Z"
const FAENA = "ws-ask-act"
const OTRA = "ws-ask-act-otra"
const APROBADOR = "u-act-aprobador"
const COMPRADORA = "u-act-compradora"
const KEEPER = "u-act-bodeguero"
const REQUESTER = "u-act-solicitante"

let counter = 0
async function makeRequest(options: { stock: number; quantity: number; worksiteId?: string } = { stock: 10, quantity: 2 }) {
  const n = ++counter
  const worksiteId = options.worksiteId ?? FAENA
  const productId = `p-act-${n}`
  await inMemoryDb.insert(schema.products).values({ id: productId, sku: `ACT-${n}`, name: `Casco ${n}`, categoryId: "cat-act", unitOfMeasure: "unidad", isActive: true, isEpp: true, createdAt: now, updatedAt: now })
  await inMemoryDb.insert(schema.worksiteStock).values({ id: `stock-act-${n}`, worksiteId, productId, quantity: options.stock, minStock: 0, updatedAt: now })
  await inMemoryDb.insert(schema.purchaseRequests).values({ id: `req-act-${n}`, code: `SOL-ACT-${n}`, worksiteId, requesterId: REQUESTER, requestType: "epp", urgency: "normal", status: "submitted", createdAt: now, updatedAt: now })
  await inMemoryDb.insert(schema.purchaseRequestItems).values({ id: `item-act-${n}`, requestId: `req-act-${n}`, productId, quantity: options.quantity, unitOfMeasure: "unidad", status: "requested", createdAt: now, updatedAt: now })
  return { requestId: `req-act-${n}`, code: `SOL-ACT-${n}` }
}

function loginAs(id: string, permissions: string[], options: { isGlobal?: boolean; worksiteIds?: string[] } = {}) {
  current.session = {
    expires: "2099-01-01",
    user: { id, email: `${id}@example.test`, name: id, roles: [], permissions, isGlobal: options.isGlobal ?? false, worksiteIds: options.worksiteIds ?? [FAENA], isActive: true },
  } as unknown as Session
}

const notices = (userId: string) => inMemoryDb.query.notifications.findMany({
  where: and(eq(schema.notifications.userId, userId), eq(schema.notifications.type, "request_stock_delivery_asked")),
})
const askedAudit = (requestId: string) => inMemoryDb.select().from(schema.auditLog).where(and(
  eq(schema.auditLog.entityType, "purchase_request"), eq(schema.auditLog.entityId, requestId),
))

describe("askWarehouseDeliveryAction", () => {
  beforeAll(async () => {
    await pg.exec("set time zone 'UTC'")
    await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))
    await inMemoryDb.insert(schema.users).values([APROBADOR, COMPRADORA, KEEPER, REQUESTER].map((id) => ({
      id, name: id, email: `${id}@chome.cl`, hashedPassword: "x", isActive: true, createdAt: now, updatedAt: now,
    })))
    await inMemoryDb.insert(schema.worksites).values([
      { id: FAENA, name: "Faena pedidos", code: "ACT", isActive: true, createdAt: now, updatedAt: now },
      { id: OTRA, name: "Otra faena", code: "ACT2", isActive: true, createdAt: now, updatedAt: now },
    ])
    await inMemoryDb.insert(schema.productCategories).values({ id: "cat-act", name: "Pedidos", slug: "pedidos-act", sortOrder: 1 })
  })
  afterAll(async () => { await pg.close() })
  beforeEach(async () => {
    await inMemoryDb.delete(schema.notifications)
    holders.list = [{ userId: KEEPER, responsible: true, isGlobal: false, worksiteIds: [FAENA] }]
  })

  it("quien aprueba la pide: se avisa a quien entrega en la faena y se le dice a cuántos", async () => {
    const request = await makeRequest()
    loginAs(APROBADOR, ["approvals:approve"])

    const result = await askWarehouseDeliveryAction({ requestId: request.requestId })

    expect(result).toEqual({ ok: true, message: `Se avisó a quien entrega en la bodega: entregará lo que ya hay para ${request.code}.` })
    const [notice] = await notices(KEEPER)
    expect(notice).toMatchObject({ entityId: request.requestId, type: "request_stock_delivery_asked" })
    expect(notice!.body).toContain(`${APROBADOR} pide que entreguen lo que ya hay en la bodega`)
  })

  it("quien compra (purchasing:create_order) también la pide", async () => {
    const request = await makeRequest()
    loginAs(COMPRADORA, ["purchasing:create_order"])

    expect((await askWarehouseDeliveryAction({ requestId: request.requestId })).ok).toBe(true)
    expect(await notices(KEEPER)).toHaveLength(1)
  })

  it("sin permiso de aprobar ni de comprar no la pide, aunque pueda crear solicitudes", async () => {
    const request = await makeRequest()
    loginAs(REQUESTER, ["requests:create"])

    const result = await askWarehouseDeliveryAction({ requestId: request.requestId })

    expect(result).toEqual({ ok: false, message: "Sin permisos para pedir la entrega a bodega" })
    expect(await notices(KEEPER)).toHaveLength(0)
    expect(await askedAudit(request.requestId)).toHaveLength(0)
  })

  it("una solicitud de una faena sin acceso se rechaza: el id llega del cliente", async () => {
    const request = await makeRequest({ stock: 10, quantity: 2, worksiteId: OTRA })
    loginAs(APROBADOR, ["approvals:approve"], { worksiteIds: [FAENA] })

    const result = await askWarehouseDeliveryAction({ requestId: request.requestId })

    expect(result).toEqual({ ok: false, message: "No tienes acceso a la faena de esta solicitud" })
    expect(await askedAudit(request.requestId)).toHaveLength(0)
  })

  it("si el stock no cubre entera ninguna línea, lo dice y no deja un pedido en el historial", async () => {
    const request = await makeRequest({ stock: 1, quantity: 2 })
    loginAs(APROBADOR, ["approvals:approve"])

    const result = await askWarehouseDeliveryAction({ requestId: request.requestId })

    expect(result.ok).toBe(false)
    expect(result.message).toMatch(/ya no tiene lo suficiente para entregar completa ninguna línea/)
    expect(result.message).toMatch(/seguir con la compra/)
    expect(await askedAudit(request.requestId)).toHaveLength(0)
    expect(await notices(KEEPER)).toHaveLength(0)
  })

  it("sin nadie más que entregue en la faena lo dice con honestidad: avisar por fuera, la compra no se detiene", async () => {
    holders.list = []
    const request = await makeRequest()
    loginAs(APROBADOR, ["approvals:approve"])

    const result = await askWarehouseDeliveryAction({ requestId: request.requestId })

    expect(result.ok).toBe(false)
    expect(result.message).toMatch(/No hay a quién avisar/)
    expect(result.message).toMatch(/la compra no se detiene/)
  })

  it("pedirla dos veces no avisa dos veces", async () => {
    const request = await makeRequest()
    loginAs(APROBADOR, ["approvals:approve"])

    expect((await askWarehouseDeliveryAction({ requestId: request.requestId })).ok).toBe(true)
    const second = await askWarehouseDeliveryAction({ requestId: request.requestId })

    expect(second).toEqual({ ok: true, message: `Ya se pidió la entrega a bodega para ${request.code}.` })
    expect(await notices(KEEPER)).toHaveLength(1)
  })

  it("una solicitud que no existe se dice sin lanzar", async () => {
    loginAs(APROBADOR, ["approvals:approve"])
    expect(await askWarehouseDeliveryAction({ requestId: "req-no-existe" })).toEqual({ ok: false, message: "Solicitud no encontrada" })
  })
})
