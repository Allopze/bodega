/**
 * Precio de un ítem con tallas (2026-12-17, OC-2026-0073): APRO subió el Buzo
 * Tyvek de $3.790 a $4.290 y en la ficha sólo se podía cambiar talla por talla.
 *
 * Editando una talla, el cambio de precio referencial y el del proveedor se
 * aplican a las otras variantes de la familia: el del proveedor, sólo a las que
 * se le compran a él. Si el precio no cambió, las demás tallas no se tocan.
 */
import path from "node:path"
import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import { and, eq, inArray } from "drizzle-orm"
import { beforeAll, describe, expect, it, vi } from "vitest"
import type { Session } from "next-auth"
import * as schema from "@/db/schema"
import { migratePGlite } from "@/lib/testing/pglite-migrate"
import { nanoid } from "@/lib/id"

const pg = new PGlite()
const inMemoryDb = drizzle(pg, { schema })
const testGlobal = globalThis as unknown as { __db?: typeof inMemoryDb }
testGlobal.__db = inMemoryDb

const mockAuthFn = vi.hoisted(() => vi.fn())
vi.mock("@/db", () => ({ get db() { return testGlobal.__db } }))
vi.mock("@/lib/auth/auth", () => ({ auth: mockAuthFn }))
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn() }))
vi.mock("@/lib/services/module-toggles", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/services/module-toggles")>()),
  assertPermissionModuleEnabled: vi.fn(async () => {}),
  assertRouteModuleEnabled: vi.fn(async () => {}),
}))

await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))

const { updateProduct, getProductForEdit } = await import("@/app/(app)/admin/productos/actions")

const userId = nanoid()
const categoryId = nanoid()
const familyId = nanoid()
const APRO = "sup-apro-test"
const TRECK = "sup-treck-test"
const NAME = "Buzo Tyvek 500 Xpert TY198S"

/** Tallas M, L y 3XL a APRO; 2XL a APRO con precio propio; XL a TRECK. */
const tallas = {
  M:     { id: nanoid(), supplier: APRO,  price: 3790 },
  L:     { id: nanoid(), supplier: APRO,  price: 3790 },
  "3XL": { id: nanoid(), supplier: APRO,  price: 3790 },
  "2XL": { id: nanoid(), supplier: APRO,  price: 3990 },
  XL:    { id: nanoid(), supplier: TRECK, price: 4100 },
} as const

function session(): Session {
  return {
    user: {
      id: userId, name: "Admin", email: "admin@chome.cl",
      permissions: ["admin:products"], roles: ["administrador"],
      worksiteIds: [], isGlobal: true, isActive: true,
    },
    expires: new Date(Date.now() + 86_400_000).toISOString(),
  } as unknown as Session
}

/** El formulario tal como lo manda la ficha al editar la talla M. */
async function editM(fields: { referencePrice: string; aproPrice: string; applyReference?: boolean; applySupplier?: boolean }) {
  const product = await getProductForEdit(tallas.M.id)
  if (!product) throw new Error("sin ficha")
  const fd = new FormData()
  fd.set("id", product.id)
  fd.set("name", product.name)
  fd.set("categoryId", product.categoryId)
  fd.set("unitOfMeasure", product.unitOfMeasure)
  fd.set("isEpp", "on")
  fd.set("isActive", "on")
  fd.set("referencePrice", fields.referencePrice)
  fd.set("attributesJson", JSON.stringify(product.attributes))
  fd.set("suppliersJson", JSON.stringify([{ supplierId: APRO, unitPrice: fields.aproPrice, isPreferred: true, notes: "" }]))
  if (fields.applyReference) fd.set("applyReferencePriceToFamily", "on")
  if (fields.applySupplier) fd.set("applySupplierPriceToFamily", "on")
  return updateProduct({ ok: false }, fd)
}

async function supplierPrice(productId: string, supplierId: string) {
  const [row] = await inMemoryDb.select().from(schema.productSuppliers).where(and(
    eq(schema.productSuppliers.productId, productId), eq(schema.productSuppliers.supplierId, supplierId),
  ))
  return row?.unitPrice ?? null
}

async function referencePrice(productId: string) {
  const [row] = await inMemoryDb.select().from(schema.products).where(eq(schema.products.id, productId))
  return row?.referencePrice ?? null
}

beforeAll(async () => {
  mockAuthFn.mockResolvedValue(session())
  await inMemoryDb.insert(schema.users).values({
    id: userId, name: "Admin", email: `admin-${nanoid()}@example.com`, hashedPassword: "x", isActive: true,
  })
  await inMemoryDb.insert(schema.productCategories).values({ id: categoryId, name: "Ropa", slug: `ropa-${nanoid(4).toLowerCase()}`, isEpp: true })
  await inMemoryDb.insert(schema.eppProductFamilies).values({ id: familyId, categoryId, canonicalName: NAME, identityKey: `tyvek-${nanoid()}` })
  await inMemoryDb.insert(schema.suppliers).values([{ id: APRO, name: "APRO" }, { id: TRECK, name: "TRECK" }])
  // Otro producto con el mismo nombre pero sin familia: no es de este grupo.
  await inMemoryDb.insert(schema.products).values({
    id: nanoid(), sku: `EPP-${nanoid(6)}`, name: "Guante Nitrilo", categoryId, unitOfMeasure: "unidad", isEpp: true, referencePrice: 7900,
  })
  for (const [talla, t] of Object.entries(tallas)) {
    await inMemoryDb.insert(schema.products).values({
      id: t.id, sku: `EPP-${talla}-${nanoid(4)}`, name: NAME, categoryId, familyId, unitOfMeasure: "unidad",
      isEpp: true, isActive: true, referencePrice: 4100,
    })
    await inMemoryDb.insert(schema.productAttributes).values({
      id: nanoid(), productId: t.id, name: "Talla", type: "select", options: JSON.stringify([talla]),
    })
    await inMemoryDb.insert(schema.productSuppliers).values({
      id: nanoid(), productId: t.id, supplierId: t.supplier, unitPrice: t.price, isPreferred: true,
    })
  }
})

describe("cambiar el precio de una talla lo aplica a la familia", () => {
  it("la ficha lista las otras tallas con sus proveedores", async () => {
    const product = await getProductForEdit(tallas.M.id)
    const siblings = product?.familyVariants ?? []
    // Por talla, como en el catálogo; no por SKU.
    expect(siblings.map((s) => s.label)).toEqual(["Talla: L", "Talla: XL", "Talla: 2XL", "Talla: 3XL"])
    expect(siblings.find((s) => s.id === tallas.XL.id)?.supplierIds).toEqual([TRECK])
  })

  it("sin marcar la casilla, el cambio queda sólo en la talla editada", async () => {
    const result = await editM({ referencePrice: "4200", aproPrice: "4200" })
    expect(result.ok).toBe(true)
    expect(await supplierPrice(tallas.M.id, APRO)).toBe(4200)
    expect(await supplierPrice(tallas.L.id, APRO)).toBe(3790)
    expect(await referencePrice(tallas.L.id)).toBe(4100)
  })

  it("con la casilla, el precio de APRO llega a todas las tallas que se le compran, y el referencial a todas", async () => {
    const result = await editM({ referencePrice: "4290", aproPrice: "4290", applyReference: true, applySupplier: true })
    expect(result).toMatchObject({ ok: true, message: expect.stringMatching(/también a 4 variantes/) })

    for (const t of [tallas.M, tallas.L, tallas["3XL"], tallas["2XL"]]) {
      expect(await supplierPrice(t.id, APRO)).toBe(4290)
    }
    // La XL se compra a TRECK: no gana APRO ni cambia su precio.
    expect(await supplierPrice(tallas.XL.id, APRO)).toBeNull()
    expect(await supplierPrice(tallas.XL.id, TRECK)).toBe(4100)

    const all = Object.values(tallas).map((t) => t.id)
    const refs = await inMemoryDb.select({ ref: schema.products.referencePrice }).from(schema.products).where(inArray(schema.products.id, all))
    expect(refs.every((r) => r.ref === 4290)).toBe(true)

    // Cada talla deja su fila de historial, con la editada como fuente.
    const history = await inMemoryDb.select().from(schema.productSupplierPriceHistory)
      .where(and(eq(schema.productSupplierPriceHistory.productId, tallas.L.id), eq(schema.productSupplierPriceHistory.newPrice, 4290)))
    expect(history).toHaveLength(1)
    expect(history[0]).toMatchObject({ previousPrice: 3790, source: "product_form", sourceId: tallas.M.id })
  })

  it("si el precio no cambió, la casilla no pisa a las tallas con precio propio", async () => {
    await inMemoryDb.update(schema.productSuppliers).set({ unitPrice: 4500 })
      .where(and(eq(schema.productSuppliers.productId, tallas["2XL"].id), eq(schema.productSuppliers.supplierId, APRO)))
    const result = await editM({ referencePrice: "4290", aproPrice: "4290", applyReference: true, applySupplier: true })
    expect(result.ok).toBe(true)
    expect(result.message).not.toMatch(/también/)
    expect(await supplierPrice(tallas["2XL"].id, APRO)).toBe(4500)
  })
})
