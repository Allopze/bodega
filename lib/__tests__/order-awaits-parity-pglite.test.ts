/**
 * F41: la cola de Mis pendientes, la insignia «Recepción» del menú y los botones «Registrar recepción» cuentan la misma
 * OC. Los tres salen de `orderAwaits*` (`lib/work-queue-labels.ts` en TypeScript, `lib/services/order-awaits.ts` en SQL);
 * esta prueba fija que el SQL y el TypeScript no se separen, y que la cola y la insignia coincidan para toda
 * combinación de estado y vía. PGlite propio: otros fixtures afirman totales globales de la cola.
 */
import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import { migratePGlite } from "@/lib/testing/pglite-migrate"
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest"
import path from "node:path"
import { count } from "drizzle-orm"
import type { Session } from "next-auth"
import * as schema from "@/db/schema"
import type { DB } from "@/db"

const pg = new PGlite()
const inMemoryDb = drizzle(pg, { schema }) as unknown as DB
const testGlobal = globalThis as typeof globalThis & { __db?: DB }
testGlobal.__db = inMemoryDb
vi.mock("@/db", () => ({ get db() { return testGlobal.__db } }))

import { getOperationalWorkQueue } from "@/lib/services/operational-work-queue"
import { orderAwaitsReceptionForSql, orderAwaitsReceptionSql, receptionGrantsOf, type ReceptionGrants } from "@/lib/services/order-awaits"
import { orderAwaitsFaenaReceipt, orderAwaitsOfficeArrival, orderAwaitsReception } from "@/lib/work-queue-labels"

const now = "2026-12-14T12:00:00.000Z"
const ws = "ws-awaits"
const wsOrigin = "ws-awaits-origin"
const userId = "u-awaits"
const STATUSES = ["draft", "sent", "partially_office_received", "office_received", "partially_received", "received", "closed", "cancelled"] as const
const MODES = ["via_oficina", "directo_faena"] as const
const idOf = (status: string, mode: string) => `oc-${mode}-${status}`
// Vía oficina ya en la oficina, con la guía de despacho viva: se resuelve en la guía, no en el formulario genérico.
const OC_GUIDE_DRAFT = "oc-guia-borrador"
const OC_GUIDE_DISPATCHED = "oc-guia-despachada"

const session = (permissions: string[]) => ({
  expires: "2099-01-01T00:00:00.000Z",
  user: { id: userId, name: "Test", email: "awaits@chome.cl", roles: [], permissions, worksiteIds: [ws], primaryWorksiteId: ws, avatarColor: null, isActive: true },
}) as Session

const ALL_RECEPTION = ["receiving:register_office", "receiving:register_faena", "warehouse:receive_guide", "warehouse:dispatch_guide"]

async function queueOrders(permissions: string[]) {
  const queue = await getOperationalWorkQueue(session(permissions), { module: "recepciones", limit: 200 })
  return [...new Set(queue.items.filter((item) => item.sourceType === "purchase_order").map((item) => item.sourceId))].sort()
}

describe("OC por recibir: cola, insignia y botones cuentan lo mismo (F41)", () => {
  beforeAll(async () => {
    await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))
    await pg.exec("set time zone 'UTC'")
    await inMemoryDb.insert(schema.worksites).values([
      { id: ws, name: "Faena", code: "AWT", isActive: true, createdAt: now, updatedAt: now },
      { id: wsOrigin, name: "Oficina", code: "AWO", isActive: true, createdAt: now, updatedAt: now },
    ])
    await inMemoryDb.insert(schema.users).values({ id: userId, name: "Test", email: "awaits@chome.cl", hashedPassword: "h", isActive: true, createdAt: now, updatedAt: now })
    await inMemoryDb.insert(schema.suppliers).values({ id: "sup-awaits", name: "Proveedor" })
    let n = 0
    for (const mode of MODES) {
      for (const status of STATUSES) {
        n += 1
        await inMemoryDb.insert(schema.purchaseOrders).values({
          id: idOf(status, mode), code: `OC-2026-8${String(n).padStart(3, "0")}`, worksiteId: ws, supplierId: "sup-awaits",
          createdBy: userId, status, deliveryMode: mode, createdAt: now, updatedAt: now,
        })
      }
    }
    for (const [ocId, guideStatus, code] of [[OC_GUIDE_DRAFT, "draft", "OC-2026-8901"], [OC_GUIDE_DISPATCHED, "dispatched", "OC-2026-8902"]] as const) {
      await inMemoryDb.insert(schema.purchaseOrders).values({
        id: ocId, code, worksiteId: ws, supplierId: "sup-awaits", createdBy: userId, status: "office_received", deliveryMode: "via_oficina", createdAt: now, updatedAt: now,
      })
      await inMemoryDb.insert(schema.dispatchGuides).values({
        id: `gdi-${ocId}`, code: `GDI-${ocId}`, status: guideStatus, originWorksiteId: wsOrigin, destinationWorksiteId: ws, purchaseOrderId: ocId,
        issuedBy: userId, createdAt: now, updatedAt: now,
        ...(guideStatus === "dispatched" ? { dispatchedAt: now, dispatchedBy: userId } : {}),
      })
    }
  })
  afterAll(async () => { await pg.close() })

  it("la insignia («orderAwaitsReceptionSql») y la función de TypeScript eligen las mismas OC", async () => {
    const rows = await inMemoryDb.select({ id: schema.purchaseOrders.id, status: schema.purchaseOrders.status, mode: schema.purchaseOrders.deliveryMode })
      .from(schema.purchaseOrders).where(orderAwaitsReceptionSql)
    const expected = [
      ...MODES.flatMap((mode) => STATUSES.filter((status) => orderAwaitsReception({ status, deliveryMode: mode })).map((status) => idOf(status, mode))),
      OC_GUIDE_DRAFT, OC_GUIDE_DISPATCHED,
    ]
    expect(rows.map((row) => row.id).sort()).toEqual(expected.sort())
    const [counted] = await inMemoryDb.select({ n: count() }).from(schema.purchaseOrders).where(orderAwaitsReceptionSql)
    expect(counted?.n).toBe(expected.length)
  })

  it("la tabla de verdad: la OC enviada a oficina no espera recepción en faena, y el directo nunca pasa por oficina", () => {
    expect(orderAwaitsOfficeArrival({ status: "sent", deliveryMode: "via_oficina" })).toBe(true)
    expect(orderAwaitsFaenaReceipt({ status: "sent", deliveryMode: "via_oficina" })).toBe(false)
    expect(orderAwaitsOfficeArrival({ status: "sent", deliveryMode: "directo_faena" })).toBe(false)
    expect(orderAwaitsFaenaReceipt({ status: "sent", deliveryMode: "directo_faena" })).toBe(true)
    expect(orderAwaitsFaenaReceipt({ status: "office_received", deliveryMode: "via_oficina" })).toBe(true)
    // Estados que ninguna etapa espera.
    for (const mode of MODES) {
      for (const status of ["draft", "received", "closed", "cancelled"]) {
        expect(orderAwaitsReception({ status, deliveryMode: mode })).toBe(false)
      }
    }
  })

  it("quien puede registrar todas las etapas ve en la cola exactamente las OC que cuenta la insignia", async () => {
    const [counted] = await inMemoryDb.select({ n: count() }).from(schema.purchaseOrders).where(orderAwaitsReceptionSql)
    const fromQueue = await queueOrders(ALL_RECEPTION)
    expect(fromQueue).toHaveLength(counted?.n ?? -1)
    const ids = await inMemoryDb.select({ id: schema.purchaseOrders.id }).from(schema.purchaseOrders).where(orderAwaitsReceptionSql)
    expect(fromQueue).toEqual(ids.map((row) => row.id).sort())
  })

  it("quien sólo recibe en faena no ve la OC que aún debe llegar a la oficina", async () => {
    const fromQueue = await queueOrders(["receiving:register_faena"])
    expect(fromQueue).not.toContain(idOf("sent", "via_oficina"))
    expect(fromQueue).toContain(idOf("sent", "directo_faena"))
    expect(fromQueue).toContain(idOf("office_received", "via_oficina"))
  })

  it("quien sólo registra la llegada a oficina no ve la recepción en faena", async () => {
    const fromQueue = await queueOrders(["receiving:register_office"])
    expect(fromQueue).toEqual([idOf("partially_office_received", "via_oficina"), idOf("sent", "via_oficina")].sort())
  })

  it("quien sólo recibe en faena: la insignia no cuenta la OC vía oficina que aún no llega a la oficina (F41)", async () => {
    const grants = receptionGrantsOf(["receiving:register_faena"])
    const rows = await inMemoryDb.select({ id: schema.purchaseOrders.id }).from(schema.purchaseOrders).where(orderAwaitsReceptionForSql(grants))
    const ids = rows.map((row) => row.id)
    expect(ids).not.toContain(idOf("sent", "via_oficina"))
    expect(ids).toContain(idOf("sent", "directo_faena"))
    // Con guía viva la faena se resuelve en la guía, no en el formulario: tampoco cuenta para quien sólo tiene el formulario.
    expect(ids).not.toContain(OC_GUIDE_DRAFT)
    expect(ids).not.toContain(OC_GUIDE_DISPATCHED)
  })

  it("sin ningún permiso de etapa la insignia no cuenta nada", async () => {
    const [counted] = await inMemoryDb.select({ n: count() }).from(schema.purchaseOrders).where(orderAwaitsReceptionForSql(receptionGrantsOf([])))
    expect(counted?.n).toBe(0)
  })

  it("para cada combinación de permisos de etapa la insignia cuenta exactamente las OC de la cola", async () => {
    const flags = ["office", "faena", "receiveGuide", "dispatchGuide"] as const
    const permissionOf: Record<(typeof flags)[number], string> = {
      office: "receiving:register_office", faena: "receiving:register_faena",
      receiveGuide: "warehouse:receive_guide", dispatchGuide: "warehouse:dispatch_guide",
    }
    for (let mask = 0; mask < 1 << flags.length; mask++) {
      const permissions = flags.filter((_, bit) => mask & (1 << bit)).map((flag) => permissionOf[flag])
      const grants: ReceptionGrants = receptionGrantsOf(permissions)
      const rows = await inMemoryDb.select({ id: schema.purchaseOrders.id }).from(schema.purchaseOrders).where(orderAwaitsReceptionForSql(grants))
      const badgeIds = rows.map((row) => row.id).sort()
      const queueIds = permissions.length === 0 ? [] : await queueOrders(permissions)
      expect(badgeIds, permissions.join(" + ") || "sin permisos").toEqual(queueIds)
    }
  })
})
