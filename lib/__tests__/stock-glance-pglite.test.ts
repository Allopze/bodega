/**
 * SRE-4 / SRE-10 (M23, D40) — el stock a la vista, sólo la cantidad agregada.
 *
 * La lectura la usan el solicitante (al elegir el producto), el aprobador y Compras (antes de
 * comprar). Lo que se fija acá: devuelve únicamente lo pedido, no cuenta lo que no tiene sentido
 * contar (servicios, repuestos reservados para una OT), y el formulario sólo la ofrece a quien puede
 * crear solicitudes y sólo de las faenas a las que tiene acceso.
 */

import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import path from "node:path"
import type { Session } from "next-auth"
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
const mockAuth = vi.hoisted(() => vi.fn())
vi.mock("@/lib/auth/auth", () => ({ auth: mockAuth }))
vi.mock("@/lib/services/module-toggles", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/services/module-toggles")>()),
  assertPermissionModuleEnabled: vi.fn(async () => {}),
  assertRouteModuleEnabled: vi.fn(async () => {}),
}))

import { readStockGlance, stockGlanceKey } from "@/lib/services/stock-glance"
import { getStockGlanceAction } from "@/app/(app)/solicitudes/actions-module/stock-glance"

const now = "2026-12-14T12:00:00.000Z"
const W1 = "ws-glance-1"
const W2 = "ws-glance-2"

function session(overrides: Partial<Session["user"]> = {}): Session {
  return {
    expires: "2099-01-01",
    user: {
      id: "u-glance", email: "glance@test.cl", name: "Solicitante", roles: ["solicitante_faena"],
      permissions: ["requests:create"], worksiteIds: [W1], primaryWorksiteId: W1, avatarColor: "#000", isActive: true,
      ...overrides,
    },
  }
}

describe("stock a la vista", () => {
  beforeAll(async () => {
    await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))
    await inMemoryDb.insert(schema.users).values({ id: "u-glance", name: "Solicitante", email: "glance@test.cl", hashedPassword: "x", isActive: true, createdAt: now, updatedAt: now })
    await inMemoryDb.insert(schema.worksites).values([
      { id: W1, name: "Faena Norte", code: "GL1", isActive: true, createdAt: now, updatedAt: now },
      { id: W2, name: "Faena Sur", code: "GL2", isActive: true, createdAt: now, updatedAt: now },
    ])
    await inMemoryDb.insert(schema.productCategories).values({ id: "cat-glance", name: "Glance", slug: "glance", sortOrder: 1 })
    const base = { categoryId: "cat-glance", unitOfMeasure: "unidad", isActive: true, createdAt: now, updatedAt: now }
    await inMemoryDb.insert(schema.products).values([
      { id: "p-casco", sku: "G-1", name: "Casco", isEpp: true, ...base },
      { id: "p-guante", sku: "G-2", name: "Guante", isEpp: true, ...base },
      { id: "p-lente", sku: "G-3", name: "Lente", isEpp: true, ...base },
      { id: "p-servicio", sku: "G-4", name: "Calibración", isService: true, ...base },
      { id: "p-repuesto", sku: "G-5", name: "Filtro", isSparePart: true, ...base },
    ])
    const stock = (id: string, worksiteId: string, productId: string, quantity: number) =>
      ({ id, worksiteId, productId, quantity, minStock: 0, updatedAt: now })
    await inMemoryDb.insert(schema.worksiteStock).values([
      stock("s1", W1, "p-casco", 10),
      stock("s2", W2, "p-casco", 3),
      stock("s3", W1, "p-guante", 0),
      stock("s4", W2, "p-guante", 4),
      stock("s5", W1, "p-repuesto", 7),
      stock("s6", W1, "p-servicio", 2),
    ])
  })

  afterAll(async () => { await pg.close() })
  beforeEach(() => { mockAuth.mockReset() })

  describe("readStockGlance", () => {
    it("devuelve la cantidad de cada par pedido, y 0 donde no hay fila", async () => {
      const glance = await readStockGlance(inMemoryDb, [
        { worksiteId: W1, productId: "p-casco" },
        { worksiteId: W2, productId: "p-casco" },
        { worksiteId: W1, productId: "p-lente" },
      ])

      expect(glance.get(stockGlanceKey(W1, "p-casco"))).toBe(10)
      expect(glance.get(stockGlanceKey(W2, "p-casco"))).toBe(3)
      expect(glance.get(stockGlanceKey(W1, "p-lente"))).toBe(0)
    })

    it("sólo trae los pares pedidos: pedir (W1, casco) y (W2, guante) no filtra (W1, guante) ni (W2, casco)", async () => {
      const glance = await readStockGlance(inMemoryDb, [
        { worksiteId: W1, productId: "p-casco" },
        { worksiteId: W2, productId: "p-guante" },
      ])

      expect([...glance.keys()].sort()).toEqual([stockGlanceKey(W1, "p-casco"), stockGlanceKey(W2, "p-guante")].sort())
      expect(glance.get(stockGlanceKey(W2, "p-guante"))).toBe(4)
    })

    it("un servicio y un repuesto de catálogo no cuentan: el servicio no tiene existencias y el repuesto está reservado para su OT", async () => {
      const glance = await readStockGlance(inMemoryDb, [
        { worksiteId: W1, productId: "p-servicio" },
        { worksiteId: W1, productId: "p-repuesto" },
      ])

      expect(glance.get(stockGlanceKey(W1, "p-servicio"))).toBe(0)
      expect(glance.get(stockGlanceKey(W1, "p-repuesto"))).toBe(0)
    })

    it("sin pares no consulta nada, y un par repetido se cuenta una vez", async () => {
      expect((await readStockGlance(inMemoryDb, [])).size).toBe(0)
      const glance = await readStockGlance(inMemoryDb, [
        { worksiteId: W1, productId: "p-casco" },
        { worksiteId: W1, productId: "p-casco" },
        { worksiteId: "", productId: "p-casco" },
      ])
      expect(glance.size).toBe(1)
    })

    it("también lee dentro de una transacción ajena", async () => {
      const glance = await inMemoryDb.transaction((tx) => readStockGlance(tx, [{ worksiteId: W1, productId: "p-casco" }]))
      expect(glance.get(stockGlanceKey(W1, "p-casco"))).toBe(10)
    })
  })

  describe("getStockGlanceAction", () => {
    it("le dice a quien puede crear solicitudes cuánto hay en la bodega de su faena, sólo de lo que tiene algo", async () => {
      mockAuth.mockResolvedValue(session())

      const result = await getStockGlanceAction({ worksiteId: W1, productIds: ["p-casco", "p-guante", "p-lente", "p-repuesto"] })

      // Guante en 0, lente sin fila y repuesto no cuentan: sin entrada, no hay nada que mostrar.
      expect(result).toEqual({ ok: true, worksiteName: "Faena Norte", byProduct: { "p-casco": 10 } })
    })

    it("sin sesión, o sin permiso de crear solicitudes, no devuelve nada", async () => {
      mockAuth.mockResolvedValueOnce(null)
      expect((await getStockGlanceAction({ worksiteId: W1, productIds: ["p-casco"] })).ok).toBe(false)

      mockAuth.mockResolvedValue(session({ permissions: ["deliveries:view"] }))
      expect(await getStockGlanceAction({ worksiteId: W1, productIds: ["p-casco"] })).toEqual({ ok: false, worksiteName: "", byProduct: {} })
    })

    it("no abre la bodega de una faena a la que la persona no tiene acceso", async () => {
      mockAuth.mockResolvedValue(session({ worksiteIds: [W1] }))
      expect(await getStockGlanceAction({ worksiteId: W2, productIds: ["p-casco"] })).toEqual({ ok: false, worksiteName: "", byProduct: {} })
    })

    it("una faena inexistente o una entrada vacía no devuelven nada", async () => {
      mockAuth.mockResolvedValue(session({ worksiteIds: ["ws-fantasma"] }))
      expect((await getStockGlanceAction({ worksiteId: "ws-fantasma", productIds: ["p-casco"] })).ok).toBe(false)
      expect((await getStockGlanceAction({ worksiteId: W1, productIds: [] })).ok).toBe(false)
      expect((await getStockGlanceAction({ worksiteId: "", productIds: ["p-casco"] })).ok).toBe(false)
      expect((await getStockGlanceAction({ productIds: ["p-casco"] })).ok).toBe(false)
    })

    it("no exige `warehouse:view_stock`: es la cantidad agregada, no la ubicación ni el kárdex (D40)", async () => {
      mockAuth.mockResolvedValue(session({ permissions: ["requests:create"] }))
      expect((await getStockGlanceAction({ worksiteId: W1, productIds: ["p-casco"] })).ok).toBe(true)
    })
  })
})
