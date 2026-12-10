/**
 * WS1 · Impuestos (IVA + IEC): vigencias por fecha y sus consumidores.
 *
 * Contra PGlite y no con mocks porque lo que se prueba es justamente el cruce
 * con la base: la tabla `setting_rate_versions` (fundación), la tasa que cada
 * documento usa según su fecha y que la auditoría del alta quede escrita.
 *
 * La línea de tiempo se reescribe en cada test para que las aserciones no
 * dependan de la fecha en que se corre la suite:
 *   IVA              2019-01-01 → 0,10 · 2020-01-01 → 0,19 · 2030-01-01 → 0,30
 *   IEC fijo         2020-01-01 → 104,67 · 2030-01-01 → 200
 *   IEC variable     2020-01-01 → 82,07 · 2030-01-01 → 100
 */

import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import path from "node:path"
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import { eq, inArray } from "drizzle-orm"
import * as schema from "@/db/schema"
import type { DB } from "@/db"
import { migratePGlite } from "@/lib/testing/pglite-migrate"
import { todayInChile } from "@/lib/utils"

const pg = new PGlite()
const testDb = drizzle(pg, { schema }) as unknown as DB
const testGlobal = globalThis as typeof globalThis & { __db?: DB }
testGlobal.__db = testDb

vi.mock("@/db", () => ({
  get db() { return testGlobal.__db },
}))

const { getCurrentTaxContext, getIecAt, getIvaAt, listTaxVersions, saveTaxVersion } =
  await import("@/lib/settings/taxes")
const { calculateFuelAmounts } = await import("@/lib/combustibles/calculations")
const { recordOrderItemCost } = await import("@/lib/services/purchasing-module/purchase-orders-item-cost")
const { createOrder } = await import("@/lib/services/purchasing")

const USER = "u-impuestos"
const WS = "ws-impuestos"
const SUPPLIER = "sup-impuestos"
const PRODUCT = "prod-impuestos"
const SERVICE = "svc-impuestos"
const RATE_KEYS = ["tax.iva", "fuel.iec_fixed", "fuel.iec_variable"] as const

const SEED = [
  { key: "tax.iva", effectiveFrom: "2019-01-01", value: "0.1000", note: "Línea de tiempo de la suite" },
  { key: "tax.iva", effectiveFrom: "2020-01-01", value: "0.1900", note: "Tasa base" },
  { key: "tax.iva", effectiveFrom: "2030-01-01", value: "0.3000", note: "Vigencia futura" },
  { key: "fuel.iec_fixed", effectiveFrom: "2020-01-01", value: "104.6700", note: "Tasa base" },
  { key: "fuel.iec_fixed", effectiveFrom: "2030-01-01", value: "200.0000", note: "Vigencia futura" },
  { key: "fuel.iec_variable", effectiveFrom: "2020-01-01", value: "82.0700", note: "Tasa base" },
  { key: "fuel.iec_variable", effectiveFrom: "2030-01-01", value: "100.0000", note: "Vigencia futura" },
]

beforeAll(async () => {
  await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))
  const now = new Date().toISOString()
  await testDb.insert(schema.users).values({
    id: USER, name: "Impuestos Tester", email: "impuestos@chome.cl",
    hashedPassword: "x", isActive: true, createdAt: now, updatedAt: now,
  })
  await testDb.insert(schema.worksites).values({
    id: WS, name: "Faena Impuestos", code: "F-IMP", isActive: true, createdAt: now, updatedAt: now,
  })
  await testDb.insert(schema.suppliers).values({
    id: SUPPLIER, name: "Proveedor Impuestos", isActive: true, createdAt: now, updatedAt: now,
  })
  await testDb.insert(schema.productCategories).values({ id: "cat-imp", name: "Cat Imp", slug: "cat-imp", sortOrder: 1 })
  await testDb.insert(schema.products).values([
    {
      id: PRODUCT, sku: "P-IMP", name: "Insumo Impuestos", categoryId: "cat-imp",
      unitOfMeasure: "unidad", isActive: true, createdAt: now, updatedAt: now,
    },
    {
      id: SERVICE, sku: "S-IMP", name: "Servicio Impuestos", categoryId: "cat-imp",
      unitOfMeasure: "servicio", isService: true, isActive: true, createdAt: now, updatedAt: now,
    },
  ])
})

afterAll(async () => { await pg.close() })

beforeEach(async () => {
  await testDb.delete(schema.settingRateVersions).where(inArray(schema.settingRateVersions.key, [...RATE_KEYS]))
  await testDb.insert(schema.settingRateVersions).values(SEED)
})
afterEach(() => {
  vi.unstubAllEnvs()
})

/* ── Vigencias por fecha ─────────────────────────────────────────────────── */

describe("vigencias por fecha de documento", () => {
  it("el IVA es el del día del documento, no el de hoy", async () => {
    await expect(getIvaAt("2019-06-01")).resolves.toBe(0.1)
    await expect(getIvaAt("2020-01-01")).resolves.toBe(0.19)
    await expect(getIvaAt("2029-12-31")).resolves.toBe(0.19)
    await expect(getIvaAt("2030-01-01")).resolves.toBe(0.3)
  })

  it("antes de la primera vigencia devuelve el fallback del entorno, no extrapola", async () => {
    // `TAX_RATE` es el fallback documentado de `lib/settings/taxes.ts`; con un
    // valor propio se distingue de cualquier fila de la tabla.
    vi.stubEnv("TAX_RATE", "0.25")
    await expect(getIvaAt("2018-12-31")).resolves.toBe(0.25)
    // Y desde el primer día de la primera vigencia manda la tabla.
    await expect(getIvaAt("2019-01-01")).resolves.toBe(0.1)
  })

  it("el IEC fijo y el variable se resuelven juntos y por fecha", async () => {
    const hoy = await getIecAt("2026-06-01")
    expect(hoy.fixed).toBe(104.67)
    expect(hoy.variable).toBe(82.07)
    expect(hoy.total).toBeCloseTo(186.74, 2)

    const futuro = await getIecAt("2031-03-01")
    expect(futuro.fixed).toBe(200)
    expect(futuro.variable).toBe(100)
    expect(futuro.total).toBe(300)
  })

  it("getCurrentTaxContext entrega lo vigente hoy, la próxima vigencia y el historial", async () => {
    const context = await getCurrentTaxContext()

    expect(context.iva.value).toBe(0.19)
    expect(context.iva.effectiveFrom).toBe("2020-01-01")
    expect(context.iva.upcoming?.effectiveFrom).toBe("2030-01-01")
    expect(context.iva.upcoming?.value).toBe(0.3)
    // Historial completo, de la más nueva a la más antigua: el punto de la
    // pantalla es entender con qué tasa se liquidó un documento viejo.
    expect(context.iva.versions.map((row) => row.effectiveFrom)).toEqual(["2030-01-01", "2020-01-01", "2019-01-01"])
    expect(context.iecTotal).toBeCloseTo(186.74, 2)
  })

  it("listTaxVersions acepta el nombre corto y la clave real", async () => {
    const porNombre = await listTaxVersions("iva")
    const porClave = await listTaxVersions("tax.iva")
    expect(porNombre.map((row) => row.effectiveFrom)).toEqual(porClave.map((row) => row.effectiveFrom))
    await expect(listTaxVersions("fuel.iec_fixed")).resolves.toHaveLength(2)
  })
})

/* ── Alta de vigencia ────────────────────────────────────────────────────── */

describe("alta de una vigencia", () => {
  it("guarda la vigencia futura y deja la fila de auditoría", async () => {
    const created = await saveTaxVersion(
      { kind: "iva", effectiveFrom: "2031-01-01", value: 0.21, note: "Ley 21.713" },
      { userId: USER, userEmail: "impuestos@chome.cl" },
    )
    expect(created).toMatchObject({ key: "tax.iva", effectiveFrom: "2031-01-01", value: 0.21, note: "Ley 21.713" })
    await expect(getIvaAt("2031-06-01")).resolves.toBe(0.21)

    const audits = await testDb
      .select()
      .from(schema.auditLog)
      .where(eq(schema.auditLog.entityId, "tax.iva@2031-01-01"))
    expect(audits).toHaveLength(1)
    expect(audits[0]!.entityType).toBe("setting_rate_version")
    expect(JSON.parse(audits[0]!.newState!)).toMatchObject({
      key: "tax.iva",
      effectiveFrom: "2031-01-01",
      value: 0.21,
      note: "Ley 21.713",
    })
  })

  it("rechaza una vigencia pasada y un IVA fuera de rango", async () => {
    await expect(
      saveTaxVersion({ kind: "iva", effectiveFrom: "2024-01-01", value: 0.21 }, { userId: USER }),
    ).rejects.toThrow("No se puede agregar una vigencia pasada")

    await expect(
      saveTaxVersion({ kind: "iva", effectiveFrom: "2031-01-01", value: 1.2 }, { userId: USER }),
    ).rejects.toThrow("factor entre 0 y 1")
  })
})

/* ── Orden de compra ─────────────────────────────────────────────────────── */

async function seedRequest(id: string, code: string, items: { id: string; productId: string }[]) {
  const now = new Date().toISOString()
  await testDb.insert(schema.purchaseRequests).values({
    id, code, worksiteId: WS, requesterId: USER, requestType: "epp", urgency: "normal",
    status: "approved", submittedAt: now, createdAt: now, updatedAt: now,
  })
  for (const [index, item] of items.entries()) {
    await testDb.insert(schema.purchaseRequestItems).values({
      id: item.id, requestId: id, productId: item.productId, quantity: 2, unitOfMeasure: "unidad",
      status: "approved", suggestedSupplierId: SUPPLIER, sortOrder: index, createdAt: now, updatedAt: now,
    })
    await testDb.insert(schema.approvalDecisions).values({
      id: `dec-${item.id}`, requestItemId: item.id, type: "approve", decidedBy: USER,
      decidedAt: now, roleContext: "administrador",
    })
  }
}

function orderLine(requestItemId: string, productId: string, unitPrice: number | null) {
  return { requestItemId, productId, productNameFree: null, quantity: 2, unitOfMeasure: "unidad", unitPrice }
}

describe("orden de compra: tasa de la fecha del documento", () => {
  it("una OC nueva usa la tasa vigente hoy", async () => {
    await seedRequest("req-nueva", "SOL-IMP-0001", [{ id: "it-nueva", productId: PRODUCT }])
    const orderId = await createOrder({
      worksiteId: WS, supplierId: SUPPLIER, createdBy: USER,
      items: [orderLine("it-nueva", PRODUCT, 1000)],
    })

    const [order] = await testDb.select().from(schema.purchaseOrders).where(eq(schema.purchaseOrders.id, orderId))
    expect(order!.netAmount).toBe(2000)
    // 19 % de 2.000
    expect(order!.taxAmount).toBe(380)
    expect(order!.totalAmount).toBe(2380)
  })

  it("una OC histórica conserva la tasa de su fecha aunque hoy rija otra", async () => {
    await seedRequest("req-hist", "SOL-IMP-0002", [
      { id: "it-hist", productId: PRODUCT },
      { id: "it-hist-svc", productId: SERVICE },
    ])
    const orderId = await createOrder({
      worksiteId: WS, supplierId: SUPPLIER, createdBy: USER,
      items: [orderLine("it-hist", PRODUCT, 1000), orderLine("it-hist-svc", SERVICE, null)],
    })

    // La OC se emitió en 2021: su fecha de documento manda sobre la de hoy.
    await testDb
      .update(schema.purchaseOrders)
      .set({ createdAt: "2021-06-01T12:00:00.000Z" })
      .where(eq(schema.purchaseOrders.id, orderId))
    // Y hoy rige una tasa nueva (30 %) que no puede tocar ese documento.
    const today = todayInChile()
    await saveTaxVersion({ kind: "iva", effectiveFrom: today, value: 0.3, note: "Alza de prueba" }, { userId: USER })
    await expect(getIvaAt(today)).resolves.toBe(0.3)

    const lines = await testDb
      .select()
      .from(schema.purchaseOrderItems)
      .where(eq(schema.purchaseOrderItems.purchaseOrderId, orderId))
    const serviceItem = lines.find((line) => line.unitPrice === null)
    expect(serviceItem).toBeDefined()

    // Registrar el costo real recalcula los totales: debe usar el IVA de 2021.
    await recordOrderItemCost({
      purchaseOrderItemId: serviceItem!.id,
      unitPrice: 5000,
      userId: USER,
      userEmail: "impuestos@chome.cl",
    })

    const [after] = await testDb.select().from(schema.purchaseOrders).where(eq(schema.purchaseOrders.id, orderId))
    expect(after!.netAmount).toBe(12_000)
    expect(after!.taxAmount).toBe(2280) // 19 % de 12.000, no el 30 % de hoy
    expect(after!.totalAmount).toBe(14_280)
  })
})

/* ── Carga de combustible con fecha pasada ───────────────────────────────── */

describe("carga de combustible con fecha pasada", () => {
  it("usa el IEC y el IVA vigentes en su loadDate, no los de hoy", async () => {
    const loadDate = "2031-03-01"
    const [iec, ivaRate] = await Promise.all([getIecAt(loadDate), getIvaAt(loadDate)])

    const calc = calculateFuelAmounts({
      liters: 10,
      baseAmount: 10_000,
      iecFixedRate: iec.fixed,
      iecVariableRate: iec.variable,
      ivaRate,
    })

    // 200 + 100 por litro × 10 L; IVA 30 % de 10.000.
    expect(calc.iecFixed).toBe(2000)
    expect(calc.iecVariable).toBe(1000)
    expect(calc.ivaAmount).toBe(3000)
    expect(calc.totalAmount).toBe(16_000)
  })

  it("una carga de hoy sigue usando las tasas base", async () => {
    const today = todayInChile()
    const [iec, ivaRate] = await Promise.all([getIecAt(today), getIvaAt(today)])
    expect(iec.fixed).toBe(104.67)
    expect(iec.variable).toBe(82.07)
    expect(iec.total).toBeCloseTo(186.74, 2)
    expect(ivaRate).toBe(0.19)

    const calc = calculateFuelAmounts({
      liters: 100,
      baseAmount: 100_000,
      iecFixedRate: iec.fixed,
      iecVariableRate: iec.variable,
      ivaRate,
    })
    expect(calc.iecTotal).toBe(18_674)
    expect(calc.ivaAmount).toBe(19_000)
    expect(calc.totalAmount).toBe(137_674)
  })
})
