/**
 * SRE-3 (F64/M23) — qué solicitudes ofrece Entregas para cerrar con el stock de la bodega.
 *
 * La lista sólo OFRECE (el servidor revalida al registrar la entrega), pero ofrecer de más manda al
 * bodeguero a un rechazo al final del formulario y ofrecer de menos deja a Compras comprando lo
 * que ya hay. Cada caso fija una frontera de la regla de D37: estados de origen, tipo de solicitud,
 * producto físico y cobertura TOTAL.
 */

import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest"
import path from "node:path"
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

import { listStockCoverableRequestItems } from "@/lib/services/stock-cover-candidates"

const now = "2026-12-14T12:00:00.000Z"
const FAENA = "ws-cand-faena"
const OTRA = "ws-cand-otra"
const REQUESTER = "u-cand-solicitante"
const WORKER = "w-cand-1"

let counter = 0

async function addProduct(id: string, flags: Partial<typeof schema.products.$inferInsert> = {}) {
  await inMemoryDb.insert(schema.products).values({
    id, sku: `SKU-${id}`, name: `Producto ${id}`, categoryId: "cat-cand", unitOfMeasure: "unidad",
    isActive: true, isEpp: true, createdAt: now, updatedAt: now, ...flags,
  })
}

async function addStock(productId: string, quantity: number, worksiteId = FAENA) {
  await inMemoryDb.insert(schema.worksiteStock).values({
    id: `stock-cand-${++counter}`, worksiteId, productId, quantity, minStock: 0, updatedAt: now,
  })
}

async function addItem(options: {
  productId: string | null
  quantity?: number
  status?: string
  requestType?: string
  requestStatus?: string
  worksiteId?: string
  urgency?: string
  workerId?: string
  createdAt?: string
}) {
  const n = ++counter
  await inMemoryDb.insert(schema.purchaseRequests).values({
    id: `req-cand-${n}`, code: `SOL-CAND-${n}`, worksiteId: options.worksiteId ?? FAENA, requesterId: REQUESTER,
    requestType: options.requestType ?? "epp", urgency: options.urgency ?? "normal", status: options.requestStatus ?? "approved",
    createdAt: options.createdAt ?? now, updatedAt: now,
  })
  await inMemoryDb.insert(schema.purchaseRequestItems).values({
    id: `item-cand-${n}`, requestId: `req-cand-${n}`, productId: options.productId, productNameFree: options.productId ? null : "Ítem libre",
    quantity: options.quantity ?? 2, unitOfMeasure: "unidad", status: options.status ?? "approved", workerId: options.workerId ?? null,
    createdAt: now, updatedAt: now,
  })
  return `item-cand-${n}`
}

async function offered(scope: Parameters<typeof listStockCoverableRequestItems>[0] = { worksiteIds: "all" }) {
  return (await listStockCoverableRequestItems(scope)).map((row) => row.requestItemId)
}

describe("listStockCoverableRequestItems", () => {
  beforeAll(async () => {
    await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))
    await inMemoryDb.insert(schema.users).values({ id: REQUESTER, name: "Marta Pérez", email: "marta-cand@chome.cl", hashedPassword: "x", isActive: true, createdAt: now, updatedAt: now })
    await inMemoryDb.insert(schema.worksites).values([
      { id: FAENA, name: "Faena candidatos", code: "CAND", isActive: true, createdAt: now, updatedAt: now },
      { id: OTRA, name: "Faena ajena", code: "CAND-2", isActive: true, createdAt: now, updatedAt: now },
    ])
    await inMemoryDb.insert(schema.workers).values({ id: WORKER, firstName: "Andrea", lastName: "Rojas", worksiteId: FAENA, isActive: true, createdAt: now })
    await inMemoryDb.insert(schema.productCategories).values({ id: "cat-cand", name: "Candidatos", slug: "candidatos", sortOrder: 1 })
  })

  afterAll(async () => { await pg.close() })

  it.each(["requested", "approved", "pending_purchase"])("ofrece una línea %s cuando el stock cubre lo pedido", async (status) => {
    await addProduct(`p-ok-${status}`)
    await addStock(`p-ok-${status}`, 5)
    const id = await addItem({ productId: `p-ok-${status}`, quantity: 5, status, requestStatus: status === "requested" ? "submitted" : "approved" })

    const rows = await listStockCoverableRequestItems({ worksiteIds: "all" })

    const row = rows.find((candidate) => candidate.requestItemId === id)
    expect(row).toMatchObject({
      status, quantity: 5, stockQuantity: 5, worksiteId: FAENA, requesterName: "Marta Pérez", workerId: null, workerName: null,
      productName: `Producto p-ok-${status}`, productSku: `SKU-p-ok-${status}`,
    })
  })

  it("cobertura total: con menos stock que lo pedido no se ofrece, con justo lo pedido sí", async () => {
    await addProduct("p-parcial")
    await addStock("p-parcial", 3)
    const partial = await addItem({ productId: "p-parcial", quantity: 4 })
    const exact = await addItem({ productId: "p-parcial", quantity: 3 })

    const ids = await offered()

    expect(ids).not.toContain(partial)
    expect(ids).toContain(exact)
  })

  it("compara en centésimas: 0,7 pedido (real) contra 0,70 de stock (numeric) es cobertura total", async () => {
    await addProduct("p-fraccion", { isEpp: false, unitOfMeasure: "kg" })
    await addStock("p-fraccion", 0.7)
    const id = await addItem({ productId: "p-fraccion", quantity: 0.7, requestType: "otro" })

    expect(await offered()).toContain(id)
  })

  it("no ofrece lo que el stock no respalda: sin fila de stock o con stock en cero", async () => {
    await addProduct("p-sin-stock")
    await addProduct("p-cero")
    await addStock("p-cero", 0)
    const noRow = await addItem({ productId: "p-sin-stock", quantity: 1 })
    const zero = await addItem({ productId: "p-cero", quantity: 1 })

    const ids = await offered()

    expect(ids).not.toContain(noRow)
    expect(ids).not.toContain(zero)
  })

  it("el stock de otra faena no cubre la solicitud de ésta", async () => {
    await addProduct("p-otra-faena")
    await addStock("p-otra-faena", 10, OTRA)
    const id = await addItem({ productId: "p-otra-faena", quantity: 1 })

    expect(await offered()).not.toContain(id)
  })

  it("una línea que ya está en una OC (o más adelante) la atiende la recepción, no el stock", async () => {
    await addProduct("p-en-oc")
    await addStock("p-en-oc", 10)
    const ids = await Promise.all(["in_purchase_order", "purchased", "received", "delivered", "rejected"]
      .map((status) => addItem({ productId: "p-en-oc", status })))

    const offeredIds = await offered()

    for (const id of ids) expect(offeredIds).not.toContain(id)
  })

  it("sólo solicitudes de EPP u otro: repuestos y servicios tienen su propio flujo", async () => {
    await addProduct("p-tipo")
    await addStock("p-tipo", 10)
    const repuestos = await addItem({ productId: "p-tipo", requestType: "repuestos" })
    const servicios = await addItem({ productId: "p-tipo", requestType: "servicios" })
    const otro = await addItem({ productId: "p-tipo", requestType: "otro" })

    const ids = await offered()

    expect(ids).not.toContain(repuestos)
    expect(ids).not.toContain(servicios)
    expect(ids).toContain(otro)
  })

  it("no ofrece solicitudes cerradas, canceladas ni en borrador", async () => {
    await addProduct("p-estado-padre")
    await addStock("p-estado-padre", 10)
    const ids = await Promise.all(["draft", "closed", "cancelled", "rejected"]
      .map((requestStatus) => addItem({ productId: "p-estado-padre", requestStatus })))

    const offeredIds = await offered()

    for (const id of ids) expect(offeredIds).not.toContain(id)
  })

  it("no ofrece servicios, repuestos de catálogo, productos dados de baja ni ítems de texto libre", async () => {
    await addProduct("p-servicio", { isService: true, isEpp: false })
    await addProduct("p-repuesto", { isSparePart: true, isEpp: false })
    await addProduct("p-baja", { isActive: false })
    for (const id of ["p-servicio", "p-repuesto", "p-baja"]) await addStock(id, 10)
    const ids = await Promise.all([
      addItem({ productId: "p-servicio" }), addItem({ productId: "p-repuesto" }), addItem({ productId: "p-baja" }), addItem({ productId: null }),
    ])

    const offeredIds = await offered()

    for (const id of ids) expect(offeredIds).not.toContain(id)
  })

  it("nombra al trabajador cuando la línea se pidió para uno", async () => {
    await addProduct("p-trabajador")
    await addStock("p-trabajador", 4)
    const id = await addItem({ productId: "p-trabajador", quantity: 1, workerId: WORKER })

    const row = (await listStockCoverableRequestItems({ worksiteIds: "all" })).find((candidate) => candidate.requestItemId === id)

    expect(row).toMatchObject({ workerId: WORKER, workerName: "Andrea Rojas" })
  })

  it("respeta el alcance de faenas: una lista vacía no ofrece nada y una lista acota", async () => {
    await addProduct("p-alcance")
    await addStock("p-alcance", 10)
    await addStock("p-alcance", 10, OTRA)
    const here = await addItem({ productId: "p-alcance", quantity: 1 })
    const there = await addItem({ productId: "p-alcance", quantity: 1, worksiteId: OTRA })

    expect(await offered({ worksiteIds: [] })).toEqual([])
    const scoped = await offered({ worksiteIds: [OTRA] })
    expect(scoped).toContain(there)
    expect(scoped).not.toContain(here)
  })

  it("`requestId` acota a una solicitud (el enlace del aviso «piden una entrega desde bodega»)", async () => {
    await addProduct("p-solicitud")
    await addStock("p-solicitud", 10)
    const target = await addItem({ productId: "p-solicitud", quantity: 1 })
    await addItem({ productId: "p-solicitud", quantity: 1 })
    const requestId = (await listStockCoverableRequestItems({ worksiteIds: "all" })).find((row) => row.requestItemId === target)!.requestId

    const rows = await listStockCoverableRequestItems({ worksiteIds: "all" }, { requestId })

    expect(rows.map((row) => row.requestItemId)).toEqual([target])
  })

  it("lo más urgente primero y, a igual urgencia, lo que lleva más tiempo esperando", async () => {
    await addProduct("p-orden")
    await addStock("p-orden", 100)
    const normalOld = await addItem({ productId: "p-orden", quantity: 1, urgency: "normal", createdAt: "2026-12-01T00:00:00.000Z" })
    const critical = await addItem({ productId: "p-orden", quantity: 1, urgency: "critical", createdAt: "2026-12-10T00:00:00.000Z" })
    const normalNew = await addItem({ productId: "p-orden", quantity: 1, urgency: "normal", createdAt: "2026-12-12T00:00:00.000Z" })

    const ids = (await offered()).filter((id) => [normalOld, critical, normalNew].includes(id))

    expect(ids).toEqual([critical, normalOld, normalNew])
  })
})
