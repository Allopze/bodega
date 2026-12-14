/**
 * SRE-10 (M23, D40) — el aprobador ve cuánto hay en bodega antes de aprobar la compra.
 *
 * Aprobaciones ya muestra el producto, la cantidad y quién pide; lo que faltaba era lo que la
 * bodega de esa faena ya tiene: el aviso sólo aparecía al enviar la solicitud, al solicitante, y el
 * aprobador (que no tiene `warehouse:view_stock`) aprobaba una compra de lo que ya había. Se prueba
 * la página contra la base de verdad: qué cifra le llega a cada ítem, y que sea sólo la cantidad.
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
vi.mock("next/navigation", () => ({ redirect: vi.fn(() => { throw new Error("NEXT_REDIRECT") }) }))
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn() }))

import AprobacionesPage from "./page"
import type { ApprovalItem, ApprovalRequest } from "./types"

const now = new Date().toISOString()
const WS = "ws-apr-stock"
const OTRA = "ws-apr-otra"

/** Recorre el árbol que devuelve la página (sin renderizar) buscando el elemento que lleva `requests`. */
function findRequests(node: ReactNode): ApprovalRequest[] | null {
  if (!node || typeof node !== "object") return null
  if (Array.isArray(node)) {
    for (const child of node) { const found = findRequests(child); if (found) return found }
    return null
  }
  const element = node as ReactElement<{ requests?: ApprovalRequest[]; children?: ReactNode }>
  if (Array.isArray(element.props?.requests)) return element.props.requests
  return findRequests(element.props?.children)
}

async function approvalItems(): Promise<Map<string, ApprovalItem>> {
  const tree = await AprobacionesPage({ searchParams: Promise.resolve({}) })
  const requests = findRequests(tree as ReactNode) ?? []
  return new Map(requests.flatMap((request) => request.pendingItems.map((item) => [item.id, item] as const)))
}

describe("Aprobaciones — stock a la vista (SRE-10)", () => {
  beforeAll(async () => {
    await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))
    await inMemoryDb.insert(schema.users).values({ id: "u-apr", name: "Aprobadora", email: "apr-stock@test.cl", hashedPassword: "x", isActive: true, createdAt: now, updatedAt: now })
    await inMemoryDb.insert(schema.worksites).values([
      { id: WS, name: "Faena Aprobar", code: "APR", isActive: true, createdAt: now, updatedAt: now },
      { id: OTRA, name: "Faena Otra", code: "APR-2", isActive: true, createdAt: now, updatedAt: now },
    ])
    await inMemoryDb.insert(schema.productCategories).values({ id: "cat-apr", name: "Apr", slug: "apr", sortOrder: 1 })
    const base = { categoryId: "cat-apr", unitOfMeasure: "unidad", isActive: true, createdAt: now, updatedAt: now }
    await inMemoryDb.insert(schema.products).values([
      { id: "p-apr-casco", sku: "A-1", name: "Casco", isEpp: true, ...base },
      { id: "p-apr-guante", sku: "A-2", name: "Guante", isEpp: true, ...base },
      { id: "p-apr-lente", sku: "A-3", name: "Lente", isEpp: true, ...base },
    ])
    await inMemoryDb.insert(schema.worksiteStock).values([
      { id: "s-apr-1", worksiteId: WS, productId: "p-apr-casco", quantity: 10, minStock: 0, updatedAt: now },
      { id: "s-apr-2", worksiteId: WS, productId: "p-apr-guante", quantity: 1, minStock: 0, updatedAt: now },
      // El stock de otra faena no es el de esta solicitud.
      { id: "s-apr-3", worksiteId: OTRA, productId: "p-apr-lente", quantity: 50, minStock: 0, updatedAt: now },
    ])
    await inMemoryDb.insert(schema.purchaseRequests).values({
      id: "req-apr", code: "SOL-APR-1", worksiteId: WS, requesterId: "u-apr", requestType: "epp", urgency: "normal",
      status: "submitted", submittedAt: now, createdAt: now, updatedAt: now,
    })
    await inMemoryDb.insert(schema.purchaseRequestItems).values([
      { id: "i-apr-casco", requestId: "req-apr", productId: "p-apr-casco", quantity: 2, unitOfMeasure: "unidad", status: "requested", sortOrder: 0, createdAt: now, updatedAt: now },
      { id: "i-apr-guante", requestId: "req-apr", productId: "p-apr-guante", quantity: 4, unitOfMeasure: "unidad", status: "requested", sortOrder: 1, createdAt: now, updatedAt: now },
      { id: "i-apr-lente", requestId: "req-apr", productId: "p-apr-lente", quantity: 1, unitOfMeasure: "unidad", status: "requested", sortOrder: 2, createdAt: now, updatedAt: now },
      { id: "i-apr-libre", requestId: "req-apr", productId: null, productNameFree: "Ítem libre", quantity: 1, unitOfMeasure: "unidad", status: "requested", sortOrder: 3, createdAt: now, updatedAt: now },
    ])
  })

  afterAll(async () => { await pg.close() })

  it("cada ítem trae lo que hay de su producto en la bodega de la faena de la solicitud, y nada de otra faena", async () => {
    // El aprobador no tiene `warehouse:view_stock` (D40): la cifra no depende de ese permiso.
    mockAuth.mockResolvedValue({
      expires: "2099-01-01",
      user: {
        id: "u-apr", email: "apr-stock@test.cl", name: "Aprobadora", roles: ["jefa_chome"], permissions: ["approvals:approve"],
        worksiteIds: [WS], primaryWorksiteId: WS, avatarColor: "#000", isActive: true, isGlobal: true,
      },
    })

    const items = await approvalItems()

    expect(items.get("i-apr-casco")?.stockAvailable).toBe(10)
    // Cubre una parte (hay 1 de 4): la cifra sale igual, el texto de la fila dice que es parcial.
    expect(items.get("i-apr-guante")?.stockAvailable).toBe(1)
    // El lente sólo tiene stock en OTRA faena.
    expect(items.get("i-apr-lente")?.stockAvailable).toBeNull()
    // Texto libre: no hay producto de catálogo del cual leer stock.
    expect(items.get("i-apr-libre")?.stockAvailable).toBeNull()
  })

  it("sólo viaja la cantidad: la fila no trae ubicación, kárdex ni valor", async () => {
    const items = await approvalItems()
    const keys = Object.keys(items.get("i-apr-casco")!)

    expect(keys).toContain("stockAvailable")
    expect(keys.filter((key) => /kardex|movement|location|ubicaci|price|valor|cost/i.test(key))).toEqual([])
  })
})
