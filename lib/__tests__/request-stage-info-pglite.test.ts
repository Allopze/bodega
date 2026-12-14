import path from "node:path"
import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import { beforeAll, describe, expect, it, vi } from "vitest"
import * as schema from "@/db/schema"
import type { DB } from "@/db"
import { migratePGlite } from "@/lib/testing/pglite-migrate"
import { IDS, seedControlFixtures } from "@/lib/combustibles/control/queries/test-fixtures"

/**
 * F42: desde cuándo está cada ítem de una solicitud en su estado y cuándo llega
 * lo que está en compra. Se prueba contra Postgres de verdad porque lo que decide
 * el resultado es el SQL (qué OC está viva) y la conversión del instante a día
 * civil de Chile.
 */

const pg = new PGlite()
const testDb = drizzle(pg, { schema }) as unknown as DB
const g = globalThis as typeof globalThis & { __db?: DB }
g.__db = testDb
vi.mock("@/db", () => ({ get db() { return g.__db } }))
vi.mock("server-only", () => ({}))

const { loadItemStageInfo } = await import("@/lib/services/request-stage-info")

const REQ = "rsi-req"

async function addItem(id: string, status: string) {
  await testDb.insert(schema.purchaseRequestItems).values({
    id, requestId: REQ, productNameFree: `Producto ${id}`, quantity: 1, status,
  })
}

async function addHistory(itemId: string, toStatus: string, changedAt: string) {
  await testDb.insert(schema.statusHistory).values({
    id: `${itemId}-${toStatus}-${changedAt}`, entityType: "request_item", entityId: itemId, toStatus, changedAt,
  })
}

async function addOrder(input: { id: string; itemId: string; status?: string; estimatedDelivery: string | null; deletedAt?: string | null; lineStatus?: "issued" | "cancelled" }) {
  await testDb.insert(schema.purchaseOrders).values({
    id: input.id, code: `RSI-${input.id}`, worksiteId: IDS.wsA, supplierId: "rsi-supplier", createdBy: IDS.user,
    status: input.status ?? "sent", estimatedDelivery: input.estimatedDelivery, deletedAt: input.deletedAt ?? null,
  })
  await testDb.insert(schema.purchaseOrderItems).values({
    id: `${input.id}-line`, purchaseOrderId: input.id, requestItemId: input.itemId, productNameFree: "x",
    quantity: 1, status: input.lineStatus ?? "issued",
  })
}

beforeAll(async () => {
  await pg.exec("set time zone 'UTC'")
  await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))
  await seedControlFixtures(testDb)
  await testDb.insert(schema.suppliers).values({ id: "rsi-supplier", name: "Proveedor" })
  await testDb.insert(schema.purchaseRequests).values({
    id: REQ, code: "RSI-SOL-1", worksiteId: IDS.wsA, requesterId: IDS.user, requestType: "repuestos", status: "in_purchasing",
  })

  // En una OC: entró a ese estado de madrugada UTC (23:00 del día 4 en Chile).
  await addItem("it-oc", "in_purchase_order")
  await addHistory("it-oc", "requested", "2026-12-01T12:00:00.000Z")
  await addHistory("it-oc", "approved", "2026-12-02T12:00:00.000Z")
  await addHistory("it-oc", "in_purchase_order", "2026-12-05T02:00:00.000Z")
  await addOrder({ id: "oc-viva-1", itemId: "it-oc", estimatedDelivery: "2026-12-18" })
  await addOrder({ id: "oc-viva-2", itemId: "it-oc", estimatedDelivery: "2026-12-22" })
  // No cuentan: OC anulada, OC eliminada, línea anulada y OC sin fecha.
  await addOrder({ id: "oc-anulada", itemId: "it-oc", status: "cancelled", estimatedDelivery: "2026-12-30" })
  await addOrder({ id: "oc-eliminada", itemId: "it-oc", estimatedDelivery: "2026-12-31", deletedAt: "2026-12-06T12:00:00.000Z" })
  await addOrder({ id: "oc-linea-anulada", itemId: "it-oc", estimatedDelivery: "2027-01-05", lineStatus: "cancelled" })
  await addOrder({ id: "oc-sin-fecha", itemId: "it-oc", estimatedDelivery: null })

  // Aprobado y sin OC: tiene desde cuándo, no tiene llegada.
  await addItem("it-aprobado", "approved")
  await addHistory("it-aprobado", "approved", "2026-12-03T15:00:00.000Z")

  // Pasó dos veces por el mismo estado: vale la más reciente.
  await addItem("it-parcial", "partially_received")
  await addHistory("it-parcial", "partially_received", "2026-12-04T15:00:00.000Z")
  await addHistory("it-parcial", "received", "2026-12-05T15:00:00.000Z")
  await addHistory("it-parcial", "partially_received", "2026-12-08T15:00:00.000Z")

  // Sin historial (anterior al registro) y con historial que no llega al estado actual.
  await addItem("it-sin-historial", "approved")
  await addItem("it-desfasado", "approved")
  await addHistory("it-desfasado", "requested", "2026-12-01T12:00:00.000Z")

  // Una OC de otra solicitud no se mezcla.
  await addItem("it-otro", "approved")
  await addOrder({ id: "oc-otro", itemId: "it-otro", estimatedDelivery: "2026-12-25" })
})

describe("loadItemStageInfo", () => {
  it("devuelve el día de Chile en que entró al estado y la entrega más tardía de las OC vivas", async () => {
    const info = await loadItemStageInfo([{ id: "it-oc", status: "in_purchase_order" }])
    expect(info.get("it-oc")).toEqual({ statusSince: "2026-12-04", estimatedArrival: "2026-12-22" })
  })

  it("un ítem aprobado sin OC tiene fecha de etapa pero no llegada, aunque otra OC tenga fecha", async () => {
    const info = await loadItemStageInfo([
      { id: "it-aprobado", status: "approved" },
      { id: "it-otro", status: "approved" },
    ])
    expect(info.get("it-aprobado")).toEqual({ statusSince: "2026-12-03", estimatedArrival: null })
    // La llegada sólo se consulta para ítems que ya están en compra o en camino.
    expect(info.get("it-otro")?.estimatedArrival).toBeNull()
  })

  it("si volvió a entrar en el mismo estado, cuenta la entrada más reciente", async () => {
    const info = await loadItemStageInfo([{ id: "it-parcial", status: "partially_received" }])
    expect(info.get("it-parcial")?.statusSince).toBe("2026-12-08")
  })

  it("no inventa la fecha sin historial ni con un historial que no llega al estado actual", async () => {
    const info = await loadItemStageInfo([
      { id: "it-sin-historial", status: "approved" },
      { id: "it-desfasado", status: "approved" },
    ])
    expect(info.get("it-sin-historial")).toEqual({ statusSince: null, estimatedArrival: null })
    expect(info.get("it-desfasado")).toEqual({ statusSince: null, estimatedArrival: null })
  })

  it("sin ítems no consulta nada", async () => {
    expect((await loadItemStageInfo([])).size).toBe(0)
  })
})
