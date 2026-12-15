/**
 * SRE-10 (M23, D40) — Compras ve cuánto hay en bodega antes de armar la OC.
 *
 * El selector de «Nueva OC» lista lo aprobado sin comprar; lo que no decía es que la bodega de esa
 * faena ya tenía el producto (F64: Secretaría compraba el casco que Bodega ya había entregado).
 * Se prueba la página contra la base de verdad: qué cifra le llega a cada línea, de qué faena, y
 * que sólo sea la cantidad.
 */

import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest"
import path from "node:path"
import type { ReactElement, ReactNode } from "react"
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
vi.mock("next/navigation", () => ({ redirect: vi.fn((to: string) => { throw new Error(`NEXT_REDIRECT ${to}`) }) }))
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn() }))

import NuevaOcPage from "./page"
import type { PendingItemOption } from "../oc-form"

const now = new Date().toISOString()
const WS = "ws-oc-stock"
const OTRA = "ws-oc-otra"

/** Recorre el árbol que devuelve la página (sin renderizar) buscando el elemento que lleva `pendingItems`. */
function findPendingItems(node: ReactNode): PendingItemOption[] | null {
  if (!node || typeof node !== "object") return null
  if (Array.isArray(node)) {
    for (const child of node) { const found = findPendingItems(child); if (found) return found }
    return null
  }
  const element = node as ReactElement<{ pendingItems?: PendingItemOption[]; children?: ReactNode }>
  if (Array.isArray(element.props?.pendingItems)) return element.props.pendingItems
  return findPendingItems(element.props?.children)
}

async function pickerItems(): Promise<Map<string, PendingItemOption>> {
  const tree = await NuevaOcPage({ searchParams: Promise.resolve({}) })
  return new Map((findPendingItems(tree as ReactNode) ?? []).map((item) => [item.id, item]))
}

describe("Nueva OC — stock a la vista antes de comprar (SRE-10)", () => {
  beforeAll(async () => {
    await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))
    await inMemoryDb.insert(schema.users).values({ id: "u-oc", name: "Compradora", email: "oc-stock@test.cl", hashedPassword: "x", isActive: true, createdAt: now, updatedAt: now })
    await inMemoryDb.insert(schema.worksites).values([
      { id: WS, name: "Faena Compras", code: "OCS", isActive: true, createdAt: now, updatedAt: now },
      { id: OTRA, name: "Faena Otra", code: "OCS-2", isActive: true, createdAt: now, updatedAt: now },
    ])
    await inMemoryDb.insert(schema.suppliers).values([
      { id: "sup-oc", name: "Proveedor", isActive: true, createdAt: now, updatedAt: now },
      { id: "sup-oc-cerrado", name: "Proveedor cerrado", isActive: false, createdAt: now, updatedAt: now },
    ])
    await inMemoryDb.insert(schema.productCategories).values({ id: "cat-oc", name: "Oc", slug: "oc", sortOrder: 1 })
    const base = { categoryId: "cat-oc", unitOfMeasure: "unidad", isActive: true, createdAt: now, updatedAt: now }
    await inMemoryDb.insert(schema.products).values([
      { id: "p-oc-casco", sku: "O-1", name: "Casco", isEpp: true, ...base },
      { id: "p-oc-guante", sku: "O-2", name: "Guante", isEpp: true, ...base },
    ])
    // F17: el proveedor habitual del catálogo; el del guante está inactivo y no se ofrece.
    await inMemoryDb.insert(schema.productSuppliers).values([
      { id: "ps-oc-1", productId: "p-oc-casco", supplierId: "sup-oc", unitPrice: 5000, isPreferred: true },
      { id: "ps-oc-2", productId: "p-oc-guante", supplierId: "sup-oc-cerrado", unitPrice: 900, isPreferred: true },
    ])
    await inMemoryDb.insert(schema.worksiteStock).values([
      { id: "s-oc-1", worksiteId: WS, productId: "p-oc-casco", quantity: 10, minStock: 0, updatedAt: now },
      // Stock de OTRA faena: no es el de esta solicitud.
      { id: "s-oc-2", worksiteId: OTRA, productId: "p-oc-guante", quantity: 40, minStock: 0, updatedAt: now },
    ])
    const request = (id: string, code: string, requestType: string, worksiteId = WS) => ({
      id, code, worksiteId, requesterId: "u-oc", requestType, urgency: "normal", status: "approved", submittedAt: now, createdAt: now, updatedAt: now,
    })
    await inMemoryDb.insert(schema.purchaseRequests).values([
      request("req-oc-epp", "SOL-OC-1", "epp"),
      request("req-oc-rep", "SOL-OC-2", "repuestos"),
    ])
    const item = (id: string, requestId: string, productId: string | null, extra: Record<string, unknown> = {}) => ({
      id, requestId, productId, productNameFree: productId ? null : "Ítem libre", quantity: 2, unitOfMeasure: "unidad",
      status: "approved", sortOrder: 0, createdAt: now, updatedAt: now, ...extra,
    })
    await inMemoryDb.insert(schema.purchaseRequestItems).values([
      item("i-oc-casco", "req-oc-epp", "p-oc-casco"),
      item("i-oc-guante", "req-oc-epp", "p-oc-guante", { sortOrder: 1 }),
      item("i-oc-libre", "req-oc-epp", null, { sortOrder: 2 }),
      // Una solicitud de repuestos no se cierra entregando desde bodega: no lleva la cifra.
      item("i-oc-rep", "req-oc-rep", "p-oc-casco"),
    ])
  })

  afterAll(async () => { await pg.close() })

  it("cada línea de EPP u otro trae lo que hay de su producto en la bodega de su faena, y nada de otra faena", async () => {
    // Quien compra no tiene `warehouse:view_stock` (D40): la cifra no depende de ese permiso.
    mockAuth.mockResolvedValue({
      expires: "2099-01-01",
      user: {
        id: "u-oc", email: "oc-stock@test.cl", name: "Compradora", roles: ["secretaria"], permissions: ["purchasing:create_order"],
        worksiteIds: [WS], primaryWorksiteId: WS, avatarColor: "#000", isActive: true, isGlobal: true,
      },
    })

    const items = await pickerItems()

    expect(items.get("i-oc-casco")?.stockAvailable).toBe(10)
    // El guante sólo tiene stock en OTRA faena.
    expect(items.get("i-oc-guante")?.stockAvailable).toBeNull()
    // Texto libre: no hay producto de catálogo del cual leer stock.
    expect(items.get("i-oc-libre")?.stockAvailable).toBeNull()
    expect(items.get("i-oc-rep")?.stockAvailable).toBeNull()
  })

  it("la línea trae la cantidad, no el kárdex: no se filtra nada más del almacén", async () => {
    const keys = Object.keys((await pickerItems()).get("i-oc-casco")!)
    expect(keys).toContain("stockAvailable")
    expect(keys.filter((key) => /kardex|movement|location|ubicaci/i.test(key))).toEqual([])
  })

  it("F17: la línea trae el proveedor habitual del catálogo de su producto, sólo si está activo", async () => {
    const items = await pickerItems()

    expect(items.get("i-oc-casco")?.preferredSupplierId).toBe("sup-oc")
    // Su proveedor habitual está inactivo: no se ofrece (el servidor rechazaría la orden).
    expect(items.get("i-oc-guante")?.preferredSupplierId).toBeNull()
    // Texto libre: no hay producto de catálogo.
    expect(items.get("i-oc-libre")?.preferredSupplierId).toBeNull()
  })
})
