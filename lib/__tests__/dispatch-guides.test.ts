/**
 * Guías de Despacho Internas (GDI) — integración sobre Postgres (PGlite).
 *
 * Cubre el contrato completo del documento: origen automático, correlativo,
 * concurrencia, integración con Bodega (dos patas por línea), estados,
 * anulación con reversa, alcance por faena y consulta histórica.
 */

import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import path from "node:path"
import { and, eq, inArray } from "drizzle-orm"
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
vi.mock("@/lib/services/notifications", () => ({
  notifyManyUser: vi.fn(async () => {}),
  notifyAfterCommit: vi.fn((callback: () => unknown) => { void callback() }),
}))
vi.mock("@/lib/services/purchasing-module/order-notifications", () => ({
  notifyGuideDispatched: vi.fn(async () => {}),
}))
vi.mock("@/lib/services/mantencion/work-orders/notifications", () => ({
  notifyWorkOrderPartsReceived: vi.fn(async () => {}),
}))

import {
  cancelDispatchGuide,
  confirmDispatchGuideReceipt,
  createDispatchGuide,
  dispatchDispatchGuide,
  getDispatchGuideDetail,
  listDispatchGuides,
  listOmittedGuideLines,
  countDispatchGuides,
  listOfficeStockOptions,
  prepareAdditionalDispatchGuideForOfficeReceipt,
  resolveOfficeWorksite,
  officeWorksiteStatus,
  OfficeWorksiteNotConfiguredError,
  setOfficeWorksite,
  updateDispatchGuide,
  OFFICE_WORKSITE_SETTING_KEY,
} from "@/lib/services/dispatch-guides"
import { dispatchGuideInputSchema } from "@/lib/validation/dispatch-guides"
import { registerReceipt } from "@/lib/services/receiving"
import { applyMovementTx } from "@/lib/services/stock-movement"
import { notifyWorkOrderPartsReceived } from "@/lib/services/mantencion/work-orders/notifications"
import { notifyGuideDispatched } from "@/lib/services/purchasing-module/order-notifications"

const now = new Date().toISOString()
const OFFICE = "ws-oficina"
const FAENA = "ws-faena"
const OTHER_FAENA = "ws-otra"
const ISSUER = { userId: "u-bodega", userEmail: "bodega@chome.cl" }
const FAENA_ACTOR = { userId: "u-faena", userEmail: "faena@chome.cl" }

const migrationsFolder = path.resolve(process.cwd(), "db/migrations")

async function setOfficeStock(productId: string, quantity: number) {
  await setStockAt(OFFICE, productId, quantity)
}

async function setStockAt(worksiteId: string, productId: string, quantity: number) {
  await inMemoryDb
    .insert(schema.worksiteStock)
    .values({ id: `stk-${worksiteId}-${productId}`, worksiteId, productId, quantity, minStock: 0, updatedAt: now })
    .onConflictDoUpdate({
      target: [schema.worksiteStock.worksiteId, schema.worksiteStock.productId],
      set: { quantity },
    })
}

async function stockAt(worksiteId: string, productId: string) {
  const row = await inMemoryDb.query.worksiteStock.findFirst({
    where: and(eq(schema.worksiteStock.worksiteId, worksiteId), eq(schema.worksiteStock.productId, productId)),
  })
  return row?.quantity ?? 0
}

/** Entrada mínima válida: nótese que NO existe campo de origen. */
function guideInput(overrides: Partial<Parameters<typeof createDispatchGuide>[0]> = {}) {
  return {
    destinationWorksiteId: FAENA,
    dispatcherWorkerId: "w-despacha",
    receiverWorkerId: "w-recibe",
    vehicleId: "veh-1",
    driverWorkerId: "w-conductor",
    notes: "Traslado de prueba",
    items: [{ productId: "p-casco", quantity: 10, unitOfMeasure: "unidad", notes: null }],
    ...overrides,
  } as Parameters<typeof createDispatchGuide>[0]
}

let acquisitionCounter = 0
async function makeAcquisitionOrder(quantity: number, productId = "p-gdi") {
  const suffix = ++acquisitionCounter
  const requestId = `req-gdi-${suffix}`
  const requestItemId = `reqi-gdi-${suffix}`
  const orderId = `oc-gdi-${suffix}`
  const orderItemId = `oci-gdi-${suffix}`
  await inMemoryDb.insert(schema.purchaseRequests).values({
    id: requestId, code: `SOL-GDI-${suffix}`, worksiteId: FAENA, requesterId: ISSUER.userId,
    requestType: "epp", urgency: "normal", status: "in_purchasing", createdAt: now, updatedAt: now,
  })
  await inMemoryDb.insert(schema.purchaseRequestItems).values({
    id: requestItemId, requestId, productId, quantity, unitOfMeasure: "unidad", status: "purchased",
    createdAt: now, updatedAt: now,
  })
  await inMemoryDb.insert(schema.purchaseOrders).values({
    id: orderId, code: `OC-GDI-${suffix}`, worksiteId: FAENA, supplierId: "sup-gdi", createdBy: ISSUER.userId,
    status: "sent", deliveryMode: "via_oficina", createdAt: now, updatedAt: now,
  })
  await inMemoryDb.insert(schema.purchaseOrderItems).values({
    id: orderItemId, purchaseOrderId: orderId, requestItemId, productId, quantity, unitOfMeasure: "unidad",
    status: "issued",
  })
  return { requestId, requestItemId, orderId, orderItemId }
}

/**
 * Una OC con varias líneas del MISMO producto: pasa con la reposición de EPP
 * (una línea por trabajador) o con dos líneas iguales de una solicitud. Así
 * llegó OC-2026-0032 a producción (2026-10-01), con EPP-027 y EPP-029 dos veces.
 */
async function makeAcquisitionOrderWithLines(quantities: number[], productId = "p-gdi") {
  const suffix = ++acquisitionCounter
  const requestId = `req-gdi-${suffix}`
  const orderId = `oc-gdi-${suffix}`
  await inMemoryDb.insert(schema.purchaseRequests).values({
    id: requestId, code: `SOL-GDI-${suffix}`, worksiteId: FAENA, requesterId: ISSUER.userId,
    requestType: "epp", urgency: "normal", status: "in_purchasing", createdAt: now, updatedAt: now,
  })
  await inMemoryDb.insert(schema.purchaseOrders).values({
    id: orderId, code: `OC-GDI-${suffix}`, worksiteId: FAENA, supplierId: "sup-gdi", createdBy: ISSUER.userId,
    status: "sent", deliveryMode: "via_oficina", createdAt: now, updatedAt: now,
  })
  const lines = quantities.map((quantity, index) => ({
    requestItemId: `reqi-gdi-${suffix}-${index}`,
    orderItemId: `oci-gdi-${suffix}-${index}`,
    quantity,
  }))
  for (const line of lines) {
    await inMemoryDb.insert(schema.purchaseRequestItems).values({
      id: line.requestItemId, requestId, productId, quantity: line.quantity, unitOfMeasure: "unidad",
      status: "purchased", createdAt: now, updatedAt: now,
    })
    await inMemoryDb.insert(schema.purchaseOrderItems).values({
      id: line.orderItemId, purchaseOrderId: orderId, requestItemId: line.requestItemId, productId,
      quantity: line.quantity, unitOfMeasure: "unidad", status: "issued",
    })
  }
  return { requestId, orderId, lines }
}

describe("Guías de Despacho Internas", () => {
  beforeAll(async () => {
    await migratePGlite(pg, migrationsFolder)

    await inMemoryDb.insert(schema.users).values([
      { id: ISSUER.userId, name: "Bodeguero", email: ISSUER.userEmail, hashedPassword: "x", isActive: true, createdAt: now, updatedAt: now },
      { id: FAENA_ACTOR.userId, name: "Jefe Faena", email: FAENA_ACTOR.userEmail, hashedPassword: "x", isActive: true, createdAt: now, updatedAt: now },
    ])
    await inMemoryDb.insert(schema.worksites).values([
      { id: OFFICE, name: "Administración", code: "FA-001", isActive: true, createdAt: now, updatedAt: now },
      { id: FAENA, name: "Faena Santa Fe", code: "FA-008", address: "Camino Santa Fe s/n", isActive: true, createdAt: now, updatedAt: now },
      { id: OTHER_FAENA, name: "Faena Teno", code: "FA-009", isActive: true, createdAt: now, updatedAt: now },
      { id: "ws-inactiva", name: "Faena Cerrada", code: "FA-010", isActive: false, createdAt: now, updatedAt: now },
    ])
    await inMemoryDb.insert(schema.productCategories).values({ id: "cat-1", name: "General", slug: "general", sortOrder: 1 })
    await inMemoryDb.insert(schema.products).values([
      { id: "p-casco", sku: "EPP-001", name: "Casco de seguridad", categoryId: "cat-1", unitOfMeasure: "unidad", isActive: true, createdAt: now, updatedAt: now },
      { id: "p-guantes", sku: "EPP-002", name: "Guantes de cabritilla", categoryId: "cat-1", unitOfMeasure: "par", isActive: true, createdAt: now, updatedAt: now },
      { id: "p-monogas", sku: "EQ-001", name: "Detector monogás", categoryId: "cat-1", unitOfMeasure: "unidad", isActive: true, createdAt: now, updatedAt: now },
      { id: "p-gdi", sku: "EPP-003", name: "Lentes de seguridad", categoryId: "cat-1", unitOfMeasure: "unidad", isActive: true, createdAt: now, updatedAt: now },
      { id: "p-inactivo", sku: "EPP-999", name: "Producto descontinuado", categoryId: "cat-1", unitOfMeasure: "unidad", isActive: false, createdAt: now, updatedAt: now },
      { id: "p-servicio", sku: "SER-001", name: "Calibración de equipo", categoryId: "cat-1", unitOfMeasure: "servicio", isService: true, isActive: true, createdAt: now, updatedAt: now },
    ])
    await inMemoryDb.insert(schema.suppliers).values({ id: "sup-gdi", name: "Proveedor GDI", isActive: true, createdAt: now, updatedAt: now })
    await inMemoryDb.insert(schema.workers).values([
      { id: "w-despacha", firstName: "Ana", lastName: "Bodega", rut: "11111111-1", worksiteId: OFFICE, isActive: true, createdAt: now },
      { id: "w-recibe", firstName: "Luis", lastName: "Faena", rut: "22222222-2", worksiteId: FAENA, isActive: true, createdAt: now },
      { id: "w-conductor", firstName: "Pedro", lastName: "Conductor", rut: "33333333-3", worksiteId: OFFICE, isActive: true, createdAt: now },
      { id: "w-inactivo", firstName: "Ex", lastName: "Colaborador", rut: "44444444-4", worksiteId: FAENA, isActive: false, createdAt: now },
    ])
    // Las migraciones ya siembran los tipos de equipo del sistema.
    await inMemoryDb.insert(schema.fuelEquipmentTypes).values({
      id: "fet-camioneta", slug: "camioneta", name: "Camioneta", category: "light", createdAt: now, updatedAt: now,
    }).onConflictDoNothing()
    await inMemoryDb.insert(schema.fuelVehicles).values({
      id: "veh-1", plate: "ABCD-12", code: "KA-63", type: "camioneta", equipmentTypeId: "fet-camioneta",
      brand: "Toyota", model: "Hilux", worksiteId: OFFICE, responsibleUserId: ISSUER.userId,
      isActive: true, createdAt: now, updatedAt: now,
    })
  })

  afterAll(async () => { await pg.close() })

  beforeEach(async () => {
    await setOfficeStock("p-casco", 100)
    await setOfficeStock("p-guantes", 50)
    await setOfficeStock("p-monogas", 3)
    await setStockAt(FAENA, "p-gdi", 0)
  })

  /* ── Creación ─────────────────────────────────────────────────────────── */

  it("crea la guía con origen Oficina automático y destino la faena elegida", async () => {
    const { id, code } = await createDispatchGuide(guideInput(), ISSUER)

    const detail = await getDispatchGuideDetail(id)
    expect(detail).not.toBeNull()
    expect(detail!.guide.originWorksiteId).toBe(OFFICE)
    expect(detail!.guide.destinationWorksiteId).toBe(FAENA)
    expect(detail!.guide.status).toBe("draft")
    expect(detail!.guide.issuedBy).toBe(ISSUER.userId)
    expect(detail!.guide.issuedAt).toBeTruthy()
    expect(code).toMatch(/^GDI-\d{6}$/)
    // Un borrador no mueve stock.
    expect(detail!.movements).toHaveLength(0)
    expect(await stockAt(OFFICE, "p-casco")).toBe(100)
  })

  it("registra el historial de estado y la auditoría al crear", async () => {
    const { id, code } = await createDispatchGuide(guideInput(), ISSUER)

    const history = await inMemoryDb.query.statusHistory.findMany({
      where: eq(schema.statusHistory.entityId, id),
    })
    expect(history.map((row) => row.toStatus)).toContain("draft")

    const audit = await inMemoryDb.query.auditLog.findMany({
      where: eq(schema.auditLog.entityId, id),
    })
    expect(audit.some((row) => row.action === "create" && row.entityCode === code)).toBe(true)
  })

  it("acepta múltiples productos en una misma guía", async () => {
    const { id } = await createDispatchGuide(guideInput({
      items: [
        { productId: "p-casco", quantity: 10, unitOfMeasure: "unidad", notes: null },
        { productId: "p-guantes", quantity: 15, unitOfMeasure: "par", notes: "Talla M" },
        { productId: "p-monogas", quantity: 1, unitOfMeasure: "unidad", notes: null },
      ],
    }), ISSUER)

    const detail = await getDispatchGuideDetail(id)
    expect(detail!.guide.items).toHaveLength(3)
    expect(detail!.guide.items.map((item) => item.productId)).toEqual(["p-casco", "p-guantes", "p-monogas"])
  })

  it("emite correlativos únicos y consecutivos", async () => {
    const first = await createDispatchGuide(guideInput(), ISSUER)
    const second = await createDispatchGuide(guideInput(), ISSUER)
    const firstSeq = Number(first.code.slice(4))
    expect(second.code).toBe(`GDI-${String(firstSeq + 1).padStart(6, "0")}`)
  })

  it("no repite el correlativo con creaciones concurrentes", async () => {
    const results = await Promise.all(
      Array.from({ length: 10 }, () => createDispatchGuide(guideInput(), ISSUER)),
    )
    const codes = results.map((result) => result.code)
    expect(new Set(codes).size).toBe(10)
  })

  it("rechaza cantidades no positivas en la validación de entrada", () => {
    for (const quantity of [0, -3]) {
      const parsed = dispatchGuideInputSchema.safeParse({
        destinationWorksiteId: FAENA,
        items: [{ productId: "p-casco", quantity, unitOfMeasure: "unidad" }],
      })
      expect(parsed.success).toBe(false)
    }
  })

  it("rechaza una guía sin elementos y con productos repetidos", () => {
    expect(dispatchGuideInputSchema.safeParse({ destinationWorksiteId: FAENA, items: [] }).success).toBe(false)
    expect(dispatchGuideInputSchema.safeParse({
      destinationWorksiteId: FAENA,
      items: [
        { productId: "p-casco", quantity: 1, unitOfMeasure: "unidad" },
        { productId: "p-casco", quantity: 2, unitOfMeasure: "unidad" },
      ],
    }).success).toBe(false)
  })

  it("rechaza destinos inválidos: inexistente, inactivo, o la propia oficina", async () => {
    await expect(createDispatchGuide(guideInput({ destinationWorksiteId: "ws-fantasma" }), ISSUER))
      .rejects.toThrow(/no existe/i)
    await expect(createDispatchGuide(guideInput({ destinationWorksiteId: "ws-inactiva" }), ISSUER))
      .rejects.toThrow(/no está activa/i)
    // Oficina → Oficina no es un traslado: se rechaza antes de tocar la BD.
    await expect(createDispatchGuide(guideInput({ destinationWorksiteId: OFFICE }), ISSUER))
      .rejects.toThrow(/distinta de la bodega de origen/i)
  })

  it("rechaza productos inexistentes o inactivos y colaboradores inválidos", async () => {
    await expect(createDispatchGuide(guideInput({
      items: [{ productId: "p-fantasma", quantity: 1, unitOfMeasure: "unidad", notes: null }],
    }), ISSUER)).rejects.toThrow(/no existe en el catálogo/i)
    await expect(createDispatchGuide(guideInput({
      items: [{ productId: "p-inactivo", quantity: 1, unitOfMeasure: "unidad", notes: null }],
    }), ISSUER)).rejects.toThrow(/no disponible/i)
    await expect(createDispatchGuide(guideInput({ receiverWorkerId: "w-inactivo" }), ISSUER))
      .rejects.toThrow(/inactivo/i)
    await expect(createDispatchGuide(guideInput({ vehicleId: "veh-fantasma" }), ISSUER))
      .rejects.toThrow(/vehículo indicado no existe/i)
  })

  it("respeta el alcance por faena del actor", async () => {
    await expect(createDispatchGuide(guideInput(), ISSUER, [OTHER_FAENA]))
      .rejects.toThrow(/no tienes acceso/i)
    // Con la faena en el alcance sí puede.
    await expect(createDispatchGuide(guideInput(), ISSUER, [FAENA])).resolves.toBeTruthy()
  })

  /* ── Despacho ─────────────────────────────────────────────────────────── */

  it("al despachar descuenta en la oficina, abona en la faena y sella el documento", async () => {
    const officeBefore = await stockAt(OFFICE, "p-casco")
    const faenaBefore = await stockAt(FAENA, "p-casco")

    const { id, code } = await createDispatchGuide(guideInput(), ISSUER)
    const result = await dispatchDispatchGuide(id, ISSUER)

    expect(result.code).toBe(code)
    expect(result.movements).toBe(2)
    expect(await stockAt(OFFICE, "p-casco")).toBe(officeBefore - 10)
    expect(await stockAt(FAENA, "p-casco")).toBe(faenaBefore + 10)

    const detail = await getDispatchGuideDetail(id)
    expect(detail!.guide.status).toBe("dispatched")
    expect(detail!.guide.dispatchedAt).toBeTruthy()
    expect(detail!.guide.dispatchedBy).toBe(ISSUER.userId)

    // Trazabilidad guía ↔ movimiento en los dos sentidos.
    expect(detail!.movements).toHaveLength(2)
    expect(detail!.movements.map((movement) => movement.type).sort())
      .toEqual(["egreso_traslado", "ingreso_traslado"])
    const linked = await inMemoryDb.query.inventoryMovements.findMany({
      where: eq(schema.inventoryMovements.referenceId, id),
    })
    expect(linked).toHaveLength(2)
    expect(linked.every((movement) => movement.referenceType === "dispatch_guide")).toBe(true)
  })

  it("avisa «va en camino» una sola vez, después de despachar y a nombre de quien despacha (F16)", async () => {
    vi.mocked(notifyGuideDispatched).mockClear()
    const { id } = await createDispatchGuide(guideInput(), ISSUER)
    expect(notifyGuideDispatched).not.toHaveBeenCalled()

    await dispatchDispatchGuide(id, ISSUER)
    expect(notifyGuideDispatched).toHaveBeenCalledTimes(1)
    expect(notifyGuideDispatched).toHaveBeenCalledWith({ guideId: id, actorUserId: ISSUER.userId })

    // El segundo despacho se rechaza y no vuelve a avisar.
    await expect(dispatchDispatchGuide(id, ISSUER)).rejects.toThrow(/ya fue despachada/i)
    expect(notifyGuideDispatched).toHaveBeenCalledTimes(1)
  })

  it("no descuenta dos veces la misma guía", async () => {
    const { id } = await createDispatchGuide(guideInput(), ISSUER)
    await dispatchDispatchGuide(id, ISSUER)
    const officeAfterFirst = await stockAt(OFFICE, "p-casco")

    await expect(dispatchDispatchGuide(id, ISSUER)).rejects.toThrow(/ya fue despachada/i)
    expect(await stockAt(OFFICE, "p-casco")).toBe(officeAfterFirst)
    const movements = await inMemoryDb.query.inventoryMovements.findMany({
      where: eq(schema.inventoryMovements.referenceId, id),
    })
    expect(movements).toHaveLength(2)
  })

  it("con despachos concurrentes de la misma guía solo uno mueve stock", async () => {
    const { id } = await createDispatchGuide(guideInput(), ISSUER)
    const officeBefore = await stockAt(OFFICE, "p-casco")

    const results = await Promise.allSettled([
      dispatchDispatchGuide(id, ISSUER),
      dispatchDispatchGuide(id, ISSUER),
    ])
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1)
    expect(await stockAt(OFFICE, "p-casco")).toBe(officeBefore - 10)
  })

  it("bloquea el despacho sin stock suficiente en la oficina", async () => {
    await setOfficeStock("p-monogas", 1)
    const { id } = await createDispatchGuide(guideInput({
      items: [{ productId: "p-monogas", quantity: 5, unitOfMeasure: "unidad", notes: null }],
    }), ISSUER)

    await expect(dispatchDispatchGuide(id, ISSUER)).rejects.toThrow(/stock insuficiente/i)
    expect(await stockAt(OFFICE, "p-monogas")).toBe(1)
    const detail = await getDispatchGuideDetail(id)
    expect(detail!.guide.status).toBe("draft")
    expect(detail!.movements).toHaveLength(0)
  })

  it("despacha el saldo completo de 3 litros acumulado en 0,1 sin un «stock insuficiente» falso (ADR 0001, NP-2)", async () => {
    // Un producto fraccionario (litro): los de unidad rechazan decimales antes de llegar al stock.
    await inMemoryDb.insert(schema.products).values({
      id: "p-aceite", sku: "EQ-AC", name: "Aceite hidráulico", categoryId: "cat-1", unitOfMeasure: "litro", isActive: true, createdAt: now, updatedAt: now,
    })
    // Treinta ingresos de 0,1 l por el motor real: el saldo exacto es 3,00, pero en float4 queda 2,9999993.
    for (let i = 0; i < 30; i++) {
      await inMemoryDb.transaction((tx) => applyMovementTx(tx, {
        worksiteId: OFFICE, productId: "p-aceite", type: "ingreso_oc", quantity: 0.1, performedBy: ISSUER.userId, referenceType: "test", referenceId: `ing-aceite-${i}`,
      }))
    }
    expect(await stockAt(OFFICE, "p-aceite")).toBe(3)
    const { id } = await createDispatchGuide(guideInput({
      items: [{ productId: "p-aceite", quantity: 3, unitOfMeasure: "litro", notes: null }],
    }), ISSUER)

    await dispatchDispatchGuide(id, ISSUER)

    expect(await stockAt(OFFICE, "p-aceite")).toBe(0)
    expect(await stockAt(FAENA, "p-aceite")).toBe(3)
    const detail = await getDispatchGuideDetail(id)
    expect(detail!.guide.status).toBe("dispatched")
  })

  it("nunca deja stock negativo aunque el saldo baje entre la creación y el despacho", async () => {
    const { id } = await createDispatchGuide(guideInput({
      items: [{ productId: "p-guantes", quantity: 40, unitOfMeasure: "par", notes: null }],
    }), ISSUER)
    await setOfficeStock("p-guantes", 5)

    await expect(dispatchDispatchGuide(id, ISSUER)).rejects.toThrow(/stock insuficiente/i)
    expect(await stockAt(OFFICE, "p-guantes")).toBe(5)
  })

  /* ── Recepción ────────────────────────────────────────────────────────── */

  it("confirma la recepción sin volver a mover stock", async () => {
    const { id } = await createDispatchGuide(guideInput(), ISSUER)
    await dispatchDispatchGuide(id, ISSUER)
    const officeAfterDispatch = await stockAt(OFFICE, "p-casco")
    const faenaAfterDispatch = await stockAt(FAENA, "p-casco")

    await confirmDispatchGuideReceipt(id, { receivedByWorkerId: "w-recibe" }, FAENA_ACTOR)

    const detail = await getDispatchGuideDetail(id)
    expect(detail!.guide.status).toBe("received")
    expect(detail!.guide.receivedBy).toBe(FAENA_ACTOR.userId)
    expect(detail!.guide.receivedByWorkerId).toBe("w-recibe")
    expect(detail!.guide.receivedAt).toBeTruthy()
    expect(detail!.movements).toHaveLength(2)
    expect(await stockAt(OFFICE, "p-casco")).toBe(officeAfterDispatch)
    expect(await stockAt(FAENA, "p-casco")).toBe(faenaAfterDispatch)
  })

  it("no permite confirmar dos veces la recepción", async () => {
    const { id } = await createDispatchGuide(guideInput(), ISSUER)
    await dispatchDispatchGuide(id, ISSUER)
    await confirmDispatchGuideReceipt(id, {}, FAENA_ACTOR)
    await expect(confirmDispatchGuideReceipt(id, {}, FAENA_ACTOR)).rejects.toThrow(/ya fue confirmada/i)
  })

  it("no permite confirmar la recepción de un borrador", async () => {
    const { id } = await createDispatchGuide(guideInput(), ISSUER)
    await expect(confirmDispatchGuideReceipt(id, {}, FAENA_ACTOR)).rejects.toThrow(/todavía no ha sido despachada/i)
  })

  /* ── Anulación ────────────────────────────────────────────────────────── */

  it("anula un borrador sin generar movimientos", async () => {
    const { id } = await createDispatchGuide(guideInput(), ISSUER)
    const result = await cancelDispatchGuide(id, { reason: "Emitida por error" }, ISSUER)

    expect(result.reversedMovements).toBe(0)
    const detail = await getDispatchGuideDetail(id)
    expect(detail!.guide.status).toBe("cancelled")
    expect(detail!.guide.cancellationReason).toBe("Emitida por error")
    expect(detail!.guide.cancelledBy).toBe(ISSUER.userId)
    expect(detail!.movements).toHaveLength(0)
  })

  it("anula una guía despachada revirtiendo el stock con movimientos nuevos", async () => {
    const officeBefore = await stockAt(OFFICE, "p-casco")
    const faenaBefore = await stockAt(FAENA, "p-casco")

    const { id } = await createDispatchGuide(guideInput(), ISSUER)
    await dispatchDispatchGuide(id, ISSUER)
    const result = await cancelDispatchGuide(id, { reason: "La carga no salió de oficina" }, ISSUER)

    expect(result.reversedMovements).toBe(2)
    expect(await stockAt(OFFICE, "p-casco")).toBe(officeBefore)
    expect(await stockAt(FAENA, "p-casco")).toBe(faenaBefore)

    const detail = await getDispatchGuideDetail(id)
    expect(detail!.guide.status).toBe("cancelled")
    // El despacho original se conserva: 2 movimientos + 2 de reversa.
    expect(detail!.movements).toHaveLength(4)
    const history = await inMemoryDb.query.statusHistory.findMany({
      where: eq(schema.statusHistory.entityId, id),
    })
    expect(history.some((row) => row.toStatus === "cancelled" && row.reason === "La carga no salió de oficina")).toBe(true)
  })

  /**
   * GDI-003 (auditoría 2026-09-14), patrón P6: el umbral eran cinco caracteres
   * mientras anular una entrega —el mismo acto sobre otro documento— exigía
   * diez. Ahora hay un solo número declarado en `reason-thresholds.ts`.
   */
  it("exige una explicación real para anular, no cinco letras", async () => {
    const { id } = await createDispatchGuide(guideInput(), ISSUER)

    await expect(cancelDispatchGuide(id, { reason: "no" }, ISSUER)).rejects.toThrow(/al menos 10/i)
    // Cinco caracteres pasaban antes y ya no.
    await expect(cancelDispatchGuide(id, { reason: "error" }, ISSUER)).rejects.toThrow(/al menos 10/i)
    // Nueve tampoco: el límite es exacto, no aproximado.
    await expect(cancelDispatchGuide(id, { reason: "123456789" }, ISSUER)).rejects.toThrow(/al menos 10/i)

    const detail = await getDispatchGuideDetail(id)
    expect(detail!.guide.status).toBe("draft")

    // Y con diez sí anula.
    await cancelDispatchGuide(id, { reason: "1234567890" }, ISSUER)
    expect((await getDispatchGuideDetail(id))!.guide.status).toBe("cancelled")
  })

  it("no anula si la faena ya consumió lo despachado (evita stock negativo)", async () => {
    const { id } = await createDispatchGuide(guideInput({
      items: [{ productId: "p-guantes", quantity: 20, unitOfMeasure: "par", notes: null }],
    }), ISSUER)
    await dispatchDispatchGuide(id, ISSUER)

    // La faena entrega todo lo recibido: ya no hay qué devolver.
    await inMemoryDb
      .update(schema.worksiteStock)
      .set({ quantity: 0 })
      .where(and(
        eq(schema.worksiteStock.worksiteId, FAENA),
        eq(schema.worksiteStock.productId, "p-guantes"),
      ))

    await expect(cancelDispatchGuide(id, { reason: "Anulación tardía" }, ISSUER))
      .rejects.toThrow(/ya consumió/i)
    const detail = await getDispatchGuideDetail(id)
    expect(detail!.guide.status).toBe("dispatched")
  })

  it("no anula dos veces la misma guía", async () => {
    const { id } = await createDispatchGuide(guideInput(), ISSUER)
    await cancelDispatchGuide(id, { reason: "Duplicada por error" }, ISSUER)
    await expect(cancelDispatchGuide(id, { reason: "Otra vez por error" }, ISSUER)).rejects.toThrow(/ya está anulada/i)
  })

  it("no despacha una guía anulada", async () => {
    const { id } = await createDispatchGuide(guideInput(), ISSUER)
    await cancelDispatchGuide(id, { reason: "Se cayó el traslado" }, ISSUER)
    await expect(dispatchDispatchGuide(id, ISSUER)).rejects.toThrow(/anulada/i)
  })

  /* ── Integración con adquisiciones ───────────────────────────────────── */

  it("prepara la GDI con lo realmente recibido, mueve stock una sola vez y coteja en faena", async () => {
    const { orderId, orderItemId, requestItemId } = await makeAcquisitionOrder(10)
    await setOfficeStock("p-gdi", 0)

    const receiptId = await registerReceipt({
      purchaseOrderId: orderId,
      receivedBy: ISSUER.userId,
      stage: "office",
      items: [{ purchaseOrderItemId: orderItemId, quantityReceived: 8 }],
    })
    const [guide] = await inMemoryDb.select().from(schema.dispatchGuides)
      .where(eq(schema.dispatchGuides.receiptId, receiptId))
    expect(guide?.purchaseOrderId).toBe(orderId)
    expect(guide?.status).toBe("draft")
    const [guideItem] = await inMemoryDb.select().from(schema.dispatchGuideItems)
      .where(eq(schema.dispatchGuideItems.guideId, guide!.id))
    expect(guideItem?.purchaseOrderItemId).toBe(orderItemId)
    expect(guideItem?.receiptItemId).toBeTruthy()
    expect(guideItem?.quantity).toBe(8)
    expect(await stockAt(OFFICE, "p-gdi")).toBe(8)
    expect(await stockAt(FAENA, "p-gdi")).toBe(0)

    await dispatchDispatchGuide(guide!.id, ISSUER)
    expect(await stockAt(OFFICE, "p-gdi")).toBe(0)
    expect(await stockAt(FAENA, "p-gdi")).toBe(8)
    const movementsAfterDispatch = await inMemoryDb.query.inventoryMovements.findMany({
      where: eq(schema.inventoryMovements.referenceId, guide!.id),
    })
    expect(movementsAfterDispatch).toHaveLength(2)

    const dispatchedDetail = await getDispatchGuideDetail(guide!.id)
    await confirmDispatchGuideReceipt(guide!.id, {
      receivedByWorkerId: "w-recibe",
      items: [{ guideItemId: dispatchedDetail!.guide.items[0]!.id, quantityReceived: 8 }],
    }, FAENA_ACTOR)

    const [poItem] = await inMemoryDb.select().from(schema.purchaseOrderItems)
      .where(eq(schema.purchaseOrderItems.id, orderItemId))
    const [requestItem] = await inMemoryDb.select().from(schema.purchaseRequestItems)
      .where(eq(schema.purchaseRequestItems.id, requestItemId))
    expect(poItem?.quantityOfficeReceived).toBe(8)
    expect(poItem?.quantityReceived).toBe(8)
    expect(requestItem?.status).toBe("partially_received")
    expect(await inMemoryDb.query.inventoryMovements.findMany({ where: eq(schema.inventoryMovements.referenceId, guide!.id) })).toHaveLength(2)
  })

  it("permite despacho parcial y prepara una segunda GDI con el saldo de la recepción", async () => {
    const { orderId, orderItemId } = await makeAcquisitionOrder(8)
    await setOfficeStock("p-gdi", 0)
    const receiptId = await registerReceipt({
      purchaseOrderId: orderId, receivedBy: ISSUER.userId, stage: "office",
      items: [{ purchaseOrderItemId: orderItemId, quantityReceived: 8 }],
    })
    const [first] = await inMemoryDb.select().from(schema.dispatchGuides)
      .where(eq(schema.dispatchGuides.receiptId, receiptId))
    const firstDetail = await getDispatchGuideDetail(first!.id)
    await updateDispatchGuide(first!.id, {
      destinationWorksiteId: FAENA,
      dispatcherWorkerId: null,
      receiverWorkerId: null,
      vehicleId: null,
      driverWorkerId: null,
      notes: "Despacho sobredimensionado",
      items: [{ productId: "p-gdi", quantity: 9, unitOfMeasure: "unidad", notes: null }],
    }, ISSUER)
    await expect(dispatchDispatchGuide(first!.id, ISSUER))
      .rejects.toThrow(/más de lo recibido en oficina/i)

    await updateDispatchGuide(first!.id, {
      destinationWorksiteId: FAENA,
      dispatcherWorkerId: null,
      receiverWorkerId: null,
      vehicleId: null,
      driverWorkerId: null,
      notes: "Primer despacho parcial",
      items: [{ productId: "p-gdi", quantity: 4, unitOfMeasure: "unidad", notes: null }],
    }, ISSUER)
    await dispatchDispatchGuide(first!.id, ISSUER)

    const second = await prepareAdditionalDispatchGuideForOfficeReceipt(receiptId, ISSUER)
    expect(second.id).not.toBe(first!.id)
    const secondDetail = await getDispatchGuideDetail(second.id)
    expect(secondDetail!.guide.items[0]!.quantity).toBe(4)
    await dispatchDispatchGuide(second.id, ISSUER)

    expect(await stockAt(OFFICE, "p-gdi")).toBe(0)
    expect(await stockAt(FAENA, "p-gdi")).toBe(8)
    expect(firstDetail!.guide.items[0]!.quantity).toBe(8)
  })

  /* ── Líneas que no viajan en la guía (NP-14, F67) ─────────────────────── */

  /** Agrega a la OC una línea pedida en texto libre (sin producto de catálogo), como la «bolsa de basura industrial» de la auditoría. */
  async function addFreeTextLine(orderId: string, requestId: string, quantity: number) {
    const suffix = ++acquisitionCounter
    const requestItemId = `reqi-libre-${suffix}`
    const orderItemId = `oci-libre-${suffix}`
    await inMemoryDb.insert(schema.purchaseRequestItems).values({
      id: requestItemId, requestId, productId: null, productNameFree: "Bolsa de basura industrial", quantity, unitOfMeasure: "unidad",
      status: "purchased", createdAt: now, updatedAt: now,
    })
    await inMemoryDb.insert(schema.purchaseOrderItems).values({
      id: orderItemId, purchaseOrderId: orderId, requestItemId, productId: null, productNameFree: "Bolsa de basura industrial",
      quantity, unitOfMeasure: "unidad", status: "issued",
    })
    return orderItemId
  }

  it("F67: la guía lleva sólo lo del catálogo y la línea en texto libre se dice como fuera de la guía, con su cantidad", async () => {
    const { orderId, orderItemId, requestId } = await makeAcquisitionOrder(4)
    const freeItemId = await addFreeTextLine(orderId, requestId, 10)
    await setOfficeStock("p-gdi", 0)

    const receiptId = await registerReceipt({
      purchaseOrderId: orderId, receivedBy: ISSUER.userId, stage: "office",
      items: [{ purchaseOrderItemId: orderItemId, quantityReceived: 4 }, { purchaseOrderItemId: freeItemId, quantityReceived: 10 }],
    })
    const [guide] = await inMemoryDb.select().from(schema.dispatchGuides).where(eq(schema.dispatchGuides.receiptId, receiptId))
    const guideItems = await inMemoryDb.select().from(schema.dispatchGuideItems).where(eq(schema.dispatchGuideItems.guideId, guide!.id))
    expect(guideItems.map((item) => [item.purchaseOrderItemId, item.quantity])).toEqual([[orderItemId, 4]])

    const omitted = await listOmittedGuideLines(inMemoryDb, receiptId)
    expect(omitted).toEqual([{ receiptItemId: expect.any(String), name: "Bolsa de basura industrial", quantity: 10, unitOfMeasure: "unidad" }])
  })

  it("F67: un servicio en texto libre no es un faltante de la guía: nunca viaja", async () => {
    const { orderId, orderItemId, requestId } = await makeAcquisitionOrder(2)
    const serviceItemId = await addFreeTextLine(orderId, requestId, 1)
    // La solicitud de esa línea es de servicios: «Calibración en terreno» en texto libre no es un bien que se despache.
    await inMemoryDb.update(schema.purchaseRequests).set({ requestType: "servicios" }).where(eq(schema.purchaseRequests.id, requestId))
    await setOfficeStock("p-gdi", 0)
    const receiptId = await registerReceipt({
      purchaseOrderId: orderId, receivedBy: ISSUER.userId, stage: "office",
      items: [{ purchaseOrderItemId: orderItemId, quantityReceived: 2 }, { purchaseOrderItemId: serviceItemId, quantityReceived: 1 }],
    })
    expect(await listOmittedGuideLines(inMemoryDb, receiptId)).toEqual([])
  })

  it("F67: el segundo despacho avisa qué línea sigue fuera de la guía, y sin nada trasladable dice por qué", async () => {
    const { orderId, orderItemId, requestId } = await makeAcquisitionOrder(8)
    const freeItemId = await addFreeTextLine(orderId, requestId, 3)
    await setOfficeStock("p-gdi", 0)
    const receiptId = await registerReceipt({
      purchaseOrderId: orderId, receivedBy: ISSUER.userId, stage: "office",
      items: [{ purchaseOrderItemId: orderItemId, quantityReceived: 8 }, { purchaseOrderItemId: freeItemId, quantityReceived: 3 }],
    })
    const [first] = await inMemoryDb.select().from(schema.dispatchGuides).where(eq(schema.dispatchGuides.receiptId, receiptId))
    await updateDispatchGuide(first!.id, {
      destinationWorksiteId: FAENA, dispatcherWorkerId: null, receiverWorkerId: null, vehicleId: null, driverWorkerId: null,
      notes: "Primer despacho parcial", items: [{ productId: "p-gdi", quantity: 4, unitOfMeasure: "unidad", notes: null }],
    }, ISSUER)
    await dispatchDispatchGuide(first!.id, ISSUER)

    const second = await prepareAdditionalDispatchGuideForOfficeReceipt(receiptId, ISSUER)
    expect(second.itemCount).toBe(1)
    expect(second.omittedLines.map((line) => [line.name, line.quantity])).toEqual([["Bolsa de basura industrial", 3]])
    await dispatchDispatchGuide(second.id, ISSUER)

    // Con todo lo del catálogo ya despachado no queda saldo que trasladar (otro mensaje, el de siempre).
    await expect(prepareAdditionalDispatchGuideForOfficeReceipt(receiptId, ISSUER))
      .rejects.toThrow(/No quedan cantidades recibidas disponibles/)

    // Una recepción sólo con texto libre no genera guía: pedir otro despacho dice por qué no hay nada que trasladar.
    const onlyFree = await makeAcquisitionOrder(1)
    await inMemoryDb.delete(schema.purchaseOrderItems).where(eq(schema.purchaseOrderItems.id, onlyFree.orderItemId))
    const soloLibre = await addFreeTextLine(onlyFree.orderId, onlyFree.requestId, 5)
    const freeReceiptId = await registerReceipt({
      purchaseOrderId: onlyFree.orderId, receivedBy: ISSUER.userId, stage: "office",
      items: [{ purchaseOrderItemId: soloLibre, quantityReceived: 5 }],
    })
    expect(await inMemoryDb.select().from(schema.dispatchGuides).where(eq(schema.dispatchGuides.receiptId, freeReceiptId))).toHaveLength(0)
    await expect(prepareAdditionalDispatchGuideForOfficeReceipt(freeReceiptId, ISSUER))
      .rejects.toThrow(/no tiene bienes trasladables: «Bolsa de basura industrial» \(5 unidades\) no viaja en una guía/)
  })

  it("protege el despacho enlazado frente a dos confirmaciones concurrentes", async () => {
    const { orderId, orderItemId } = await makeAcquisitionOrder(3)
    await setOfficeStock("p-gdi", 0)
    const receiptId = await registerReceipt({
      purchaseOrderId: orderId, receivedBy: ISSUER.userId, stage: "office",
      items: [{ purchaseOrderItemId: orderItemId, quantityReceived: 3 }],
    })
    const [guide] = await inMemoryDb.select().from(schema.dispatchGuides)
      .where(eq(schema.dispatchGuides.receiptId, receiptId))

    const results = await Promise.allSettled([
      dispatchDispatchGuide(guide!.id, ISSUER),
      dispatchDispatchGuide(guide!.id, ISSUER),
    ])
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1)
    expect(await inMemoryDb.query.inventoryMovements.findMany({
      where: eq(schema.inventoryMovements.referenceId, guide!.id),
    })).toHaveLength(2)
  })

  it("registra diferencias de cotejo sin alterar la cantidad originalmente despachada", async () => {
    const { orderId, orderItemId } = await makeAcquisitionOrder(5)
    await setOfficeStock("p-gdi", 0)
    const receiptId = await registerReceipt({
      purchaseOrderId: orderId, receivedBy: ISSUER.userId, stage: "office",
      items: [{ purchaseOrderItemId: orderItemId, quantityReceived: 5 }],
    })
    const [guide] = await inMemoryDb.select().from(schema.dispatchGuides)
      .where(eq(schema.dispatchGuides.receiptId, receiptId))
    await dispatchDispatchGuide(guide!.id, ISSUER)
    const detail = await getDispatchGuideDetail(guide!.id)
    await confirmDispatchGuideReceipt(guide!.id, {
      items: [{ guideItemId: detail!.guide.items[0]!.id, quantityReceived: 3, differenceReason: "Faltaron dos unidades" }],
    }, FAENA_ACTOR)

    const [updatedGuideItem] = await inMemoryDb.select().from(schema.dispatchGuideItems)
      .where(eq(schema.dispatchGuideItems.guideId, guide!.id))
    const [faenaReceipt] = await inMemoryDb.select().from(schema.receipts)
      .where(eq(schema.receipts.dispatchGuideNo, guide!.code))
    const [faenaReceiptItem] = await inMemoryDb.select().from(schema.receiptItems)
      .where(eq(schema.receiptItems.receiptId, faenaReceipt!.id))
    expect(updatedGuideItem?.quantity).toBe(5)
    expect(updatedGuideItem?.quantityReceived).toBe(3)
    expect(updatedGuideItem?.differenceReason).toBe("Faltaron dos unidades")
    expect(faenaReceiptItem?.quantityReceived).toBe(3)
    expect(faenaReceiptItem?.quantityDifference).toBe(2)
    expect((await getDispatchGuideDetail(guide!.id))!.guide.status).toBe("partially_received")

    const partialDetail = await getDispatchGuideDetail(guide!.id)
    await confirmDispatchGuideReceipt(guide!.id, {
      items: [{ guideItemId: partialDetail!.guide.items[0]!.id, quantityReceived: 2 }],
    }, FAENA_ACTOR)
    const completedDetail = await getDispatchGuideDetail(guide!.id)
    expect(completedDetail!.guide.status).toBe("received")
    expect(completedDetail!.guide.items[0]!.quantityReceived).toBe(5)
    await expect(cancelDispatchGuide(guide!.id, { reason: "Corrección tardía" }, FAENA_ACTOR))
      .rejects.toThrow(/no puede anularse después del cotejo/i)
  })

  it("no prepara GDI para servicios no trasladables", async () => {
    const { orderId, orderItemId } = await makeAcquisitionOrder(1, "p-servicio")
    const receiptId = await registerReceipt({
      purchaseOrderId: orderId, receivedBy: ISSUER.userId, stage: "office",
      items: [{ purchaseOrderItemId: orderItemId, quantityReceived: 1 }],
    })
    expect(await inMemoryDb.select().from(schema.dispatchGuides).where(eq(schema.dispatchGuides.receiptId, receiptId))).toHaveLength(0)
  })

  it("conserva recepciones parciales del proveedor y prepara una GDI por recepción", async () => {
    const { orderId, orderItemId } = await makeAcquisitionOrder(10)
    await setOfficeStock("p-gdi", 0)
    const firstReceiptId = await registerReceipt({
      purchaseOrderId: orderId, receivedBy: ISSUER.userId, stage: "office",
      items: [{ purchaseOrderItemId: orderItemId, quantityReceived: 6 }],
    })
    const secondReceiptId = await registerReceipt({
      purchaseOrderId: orderId, receivedBy: ISSUER.userId, stage: "office",
      items: [{ purchaseOrderItemId: orderItemId, quantityReceived: 4 }],
    })

    const guides = await inMemoryDb.select().from(schema.dispatchGuides)
      .where(eq(schema.dispatchGuides.purchaseOrderId, orderId))
    expect(guides).toHaveLength(2)
    expect(new Set(guides.map((guide) => guide.receiptId))).toEqual(new Set([firstReceiptId, secondReceiptId]))
    const guideItems = await inMemoryDb.select().from(schema.dispatchGuideItems)
      .where(inArray(schema.dispatchGuideItems.guideId, guides.map((guide) => guide.id)))
    expect(guideItems.map((item) => item.quantity).sort((a, b) => a - b)).toEqual([4, 6])
    expect(await stockAt(OFFICE, "p-gdi")).toBe(10)
  })

  it("no prepara GDI cuando la OC tiene destino final en Oficina CHOME", async () => {
    const { orderId, orderItemId } = await makeAcquisitionOrder(2)
    await inMemoryDb.update(schema.purchaseOrders)
      .set({ worksiteId: OFFICE })
      .where(eq(schema.purchaseOrders.id, orderId))
    const receiptId = await registerReceipt({
      purchaseOrderId: orderId, receivedBy: ISSUER.userId, stage: "office",
      items: [{ purchaseOrderItemId: orderItemId, quantityReceived: 2 }],
    })
    expect(await inMemoryDb.select().from(schema.dispatchGuides)
      .where(eq(schema.dispatchGuides.receiptId, receiptId))).toHaveLength(0)
  })

  /* ── OC con líneas del mismo producto (OC-2026-0032, 2026-10-01) ─────── */

  function linkedEdit(items: Array<{ sourceGuideItemId?: string | null; quantity: number }>) {
    return {
      destinationWorksiteId: FAENA,
      dispatcherWorkerId: null,
      receiverWorkerId: null,
      vehicleId: null,
      driverWorkerId: null,
      notes: null,
      items: items.map((item) => ({
        productId: "p-gdi", quantity: item.quantity, unitOfMeasure: "unidad", notes: null,
        sourceGuideItemId: item.sourceGuideItemId ?? null,
      })),
    }
  }

  async function receiveAtOffice(orderId: string, lines: Array<{ orderItemId: string; quantity: number }>) {
    const receiptId = await registerReceipt({
      purchaseOrderId: orderId, receivedBy: ISSUER.userId, stage: "office",
      items: lines.map((line) => ({ purchaseOrderItemId: line.orderItemId, quantityReceived: line.quantity })),
    })
    const [guide] = await inMemoryDb.select().from(schema.dispatchGuides)
      .where(eq(schema.dispatchGuides.receiptId, receiptId))
    return { receiptId, guide: guide! }
  }

  it("recibe en oficina una OC con dos líneas del mismo producto: una fila de GDI por línea", async () => {
    const { orderId, lines } = await makeAcquisitionOrderWithLines([5, 3])
    await setOfficeStock("p-gdi", 0)

    const { guide } = await receiveAtOffice(orderId, lines)

    expect(guide.status).toBe("draft")
    const guideItems = await inMemoryDb.select().from(schema.dispatchGuideItems)
      .where(eq(schema.dispatchGuideItems.guideId, guide.id))
    expect(guideItems).toHaveLength(2)
    const byPoItem = new Map(guideItems.map((item) => [item.purchaseOrderItemId, item]))
    expect(byPoItem.get(lines[0]!.orderItemId)?.quantity).toBe(5)
    expect(byPoItem.get(lines[1]!.orderItemId)?.quantity).toBe(3)
    expect(new Set(guideItems.map((item) => item.receiptItemId)).size).toBe(2)
    expect(await stockAt(OFFICE, "p-gdi")).toBe(8)
  })

  it("despacha y coteja esa GDI dejando a cada línea de la OC con lo suyo", async () => {
    const { orderId, lines } = await makeAcquisitionOrderWithLines([5, 3])
    await setOfficeStock("p-gdi", 0)
    const { guide } = await receiveAtOffice(orderId, lines)

    await dispatchDispatchGuide(guide.id, ISSUER)
    expect(await stockAt(OFFICE, "p-gdi")).toBe(0)
    expect(await stockAt(FAENA, "p-gdi")).toBe(8)

    const detail = await getDispatchGuideDetail(guide.id)
    await confirmDispatchGuideReceipt(guide.id, {
      receivedByWorkerId: "w-recibe",
      items: detail!.guide.items.map((item) => ({ guideItemId: item.id, quantityReceived: item.quantity })),
    }, FAENA_ACTOR)

    const poItems = await inMemoryDb.select().from(schema.purchaseOrderItems)
      .where(inArray(schema.purchaseOrderItems.id, lines.map((line) => line.orderItemId)))
    const receivedByLine = new Map(poItems.map((item) => [item.id, item.quantityReceived]))
    expect(receivedByLine.get(lines[0]!.orderItemId)).toBe(5)
    expect(receivedByLine.get(lines[1]!.orderItemId)).toBe(3)
    const [order] = await inMemoryDb.select().from(schema.purchaseOrders)
      .where(eq(schema.purchaseOrders.id, orderId))
    expect(order?.status).toBe("closed")
    expect((await getDispatchGuideDetail(guide.id))!.guide.status).toBe("received")
  })

  it("edita el borrador por línea de origen, no por producto", async () => {
    const { orderId, lines } = await makeAcquisitionOrderWithLines([5, 3])
    await setOfficeStock("p-gdi", 0)
    const { guide } = await receiveAtOffice(orderId, lines)
    const original = await inMemoryDb.select().from(schema.dispatchGuideItems)
      .where(eq(schema.dispatchGuideItems.guideId, guide.id))
    const lineOf = (orderItemId: string) => original.find((item) => item.purchaseOrderItemId === orderItemId)!

    // Baja sólo la segunda línea (3 → 1) y conserva la primera.
    await updateDispatchGuide(guide.id, linkedEdit([
      { sourceGuideItemId: lineOf(lines[0]!.orderItemId).id, quantity: 5 },
      { sourceGuideItemId: lineOf(lines[1]!.orderItemId).id, quantity: 1 },
    ]), ISSUER)

    const edited = await inMemoryDb.select().from(schema.dispatchGuideItems)
      .where(eq(schema.dispatchGuideItems.guideId, guide.id))
    const editedByPoItem = new Map(edited.map((item) => [item.purchaseOrderItemId, item]))
    expect(editedByPoItem.get(lines[0]!.orderItemId)?.quantity).toBe(5)
    expect(editedByPoItem.get(lines[0]!.orderItemId)?.receiptItemId).toBe(lineOf(lines[0]!.orderItemId).receiptItemId)
    expect(editedByPoItem.get(lines[1]!.orderItemId)?.quantity).toBe(1)
    expect(editedByPoItem.get(lines[1]!.orderItemId)?.receiptItemId).toBe(lineOf(lines[1]!.orderItemId).receiptItemId)

    // Sin identificar la línea, con dos del mismo producto, es ambiguo.
    await expect(updateDispatchGuide(guide.id, linkedEdit([{ quantity: 2 }]), ISSUER))
      .rejects.toThrow(/indica la línea de origen/i)
    // Una línea que no es de esta guía, tampoco.
    await expect(updateDispatchGuide(guide.id, linkedEdit([{ sourceGuideItemId: "no-existe", quantity: 2 }]), ISSUER))
      .rejects.toThrow(/recepción de origen/i)
  })

  it("rechaza en el schema la misma línea de origen dos veces, y deja repetir producto si cada fila trae la suya", () => {
    const base = linkedEdit([])
    const twiceSameSource = dispatchGuideInputSchema.safeParse({
      ...base,
      items: [
        { productId: "p-gdi", quantity: 1, sourceGuideItemId: "gi-1" },
        { productId: "p-gdi", quantity: 1, sourceGuideItemId: "gi-1" },
      ],
    })
    expect(twiceSameSource.success).toBe(false)
    const twoSources = dispatchGuideInputSchema.safeParse({
      ...base,
      items: [
        { productId: "p-gdi", quantity: 1, sourceGuideItemId: "gi-1" },
        { productId: "p-gdi", quantity: 1, sourceGuideItemId: "gi-2" },
      ],
    })
    expect(twoSources.success).toBe(true)
  })

  it("una guía manual no acepta líneas de origen (no se salta la regla de producto único)", async () => {
    await setOfficeStock("p-casco", 20)
    const { id } = await createDispatchGuide(guideInput(), ISSUER)
    await expect(updateDispatchGuide(id, guideInput({
      items: [
        { productId: "p-casco", quantity: 1, unitOfMeasure: "unidad", notes: null, sourceGuideItemId: "x-1" },
        { productId: "p-casco", quantity: 1, unitOfMeasure: "unidad", notes: null, sourceGuideItemId: "x-2" },
      ],
    } as never), ISSUER)).rejects.toThrow(/manual/i)
  })

  it("el índice parcial sigue impidiendo el mismo producto dos veces en una guía manual", async () => {
    await setOfficeStock("p-casco", 20)
    const { id } = await createDispatchGuide(guideInput(), ISSUER)
    await expect(inMemoryDb.insert(schema.dispatchGuideItems).values({
      id: `dup-${id}`, guideId: id, productId: "p-casco", quantity: 1, unitOfMeasure: "unidad", sortOrder: 9,
    })).rejects.toThrow()
  })

  it("suma las líneas del mismo producto al validar el stock de despacho", async () => {
    const { orderId, lines } = await makeAcquisitionOrderWithLines([5, 5])
    await setOfficeStock("p-gdi", 0)
    const { guide } = await receiveAtOffice(orderId, lines)
    await setOfficeStock("p-gdi", 8)

    await expect(dispatchDispatchGuide(guide.id, ISSUER))
      .rejects.toThrow(/Lentes de seguridad \(disponible 8, requerido 10\)/)
    expect(await stockAt(OFFICE, "p-gdi")).toBe(8)
  })

  it("prepara la GDI adicional con el saldo de cada línea repetida", async () => {
    const { orderId, lines } = await makeAcquisitionOrderWithLines([4, 6])
    await setOfficeStock("p-gdi", 0)
    const { receiptId, guide } = await receiveAtOffice(orderId, lines)
    const first = await inMemoryDb.select().from(schema.dispatchGuideItems)
      .where(eq(schema.dispatchGuideItems.guideId, guide.id))
    await updateDispatchGuide(guide.id, linkedEdit(first.map((item) => ({
      sourceGuideItemId: item.id, quantity: item.quantity / 2,
    }))), ISSUER)
    await dispatchDispatchGuide(guide.id, ISSUER)

    const second = await prepareAdditionalDispatchGuideForOfficeReceipt(receiptId, ISSUER)
    const secondItems = await inMemoryDb.select().from(schema.dispatchGuideItems)
      .where(eq(schema.dispatchGuideItems.guideId, second.id))
    const byPoItem = new Map(secondItems.map((item) => [item.purchaseOrderItemId, item.quantity]))
    expect(byPoItem.get(lines[0]!.orderItemId)).toBe(2)
    expect(byPoItem.get(lines[1]!.orderItemId)).toBe(3)
  })

  /* ── Consulta histórica ───────────────────────────────────────────────── */

  it("permite consultar el histórico con filtros por estado y faena", async () => {
    const target = await createDispatchGuide(guideInput({ destinationWorksiteId: OTHER_FAENA }), ISSUER)
    await dispatchDispatchGuide(target.id, ISSUER)

    const dispatched = await listDispatchGuides({ status: "dispatched", destinationWorksiteId: OTHER_FAENA, limit: 50 })
    expect(dispatched.some((row) => row.code === target.code)).toBe(true)
    expect(dispatched.every((row) => row.status === "dispatched")).toBe(true)

    const row = dispatched.find((item) => item.code === target.code)!
    expect(row.destinationWorksiteName).toBe("Faena Teno")
    expect(row.dispatcherName).toContain("Ana")
    expect(row.itemCount).toBe(1)
    expect(row.totalQuantity).toBe(10)

    const drafts = await countDispatchGuides({ status: "draft" })
    expect(drafts).toBeGreaterThan(0)
    const otherFaenaOnly = await listDispatchGuides({ destinationWorksiteId: OTHER_FAENA, limit: 50 })
    expect(otherFaenaOnly.every((item) => item.destinationWorksiteId === OTHER_FAENA)).toBe(true)
  })

  it("ofrece como catálogo solo los productos con saldo en la oficina", async () => {
    await setOfficeStock("p-monogas", 0)
    const options = await listOfficeStockOptions(OFFICE)
    expect(options.some((option) => option.productId === "p-casco")).toBe(true)
    expect(options.some((option) => option.productId === "p-monogas")).toBe(false)
    expect(options.some((option) => option.productId === "p-inactivo")).toBe(false)
  })

  /* ── Resolución del origen ────────────────────────────────────────────── */

  it("resuelve la oficina por nombre cuando no hay ajuste configurado", async () => {
    const office = await resolveOfficeWorksite()
    expect(office.id).toBe(OFFICE)
  })

  it("reconoce las variantes de nombre con que se bautiza la oficina", async () => {
    for (const name of ["Oficina Central", "Oficina", "Casa Matriz", "Oficina CHOME"]) {
      await inMemoryDb.update(schema.worksites).set({ name }).where(eq(schema.worksites.id, OFFICE))
      expect((await resolveOfficeWorksite()).id).toBe(OFFICE)
    }
    await inMemoryDb.update(schema.worksites).set({ name: "Administración" }).where(eq(schema.worksites.id, OFFICE))
  })

  it("la pantalla de admin fija y libera la oficina, y rechaza faenas inválidas", async () => {
    const actor = { userId: ISSUER.userId }
    await setOfficeWorksite(OTHER_FAENA, actor)
    expect((await resolveOfficeWorksite()).id).toBe(OTHER_FAENA)

    await expect(setOfficeWorksite("ws-fantasma", actor)).rejects.toThrow(/no existe/i)
    // El rechazo no debe dejar el ajuste a medias.
    expect((await resolveOfficeWorksite()).id).toBe(OTHER_FAENA)

    // Vaciar devuelve el control al calce por nombre.
    await setOfficeWorksite("", actor)
    expect((await resolveOfficeWorksite()).id).toBe(OFFICE)
  })

  it("prefiere el ajuste explícito sobre el nombre y avisa si apunta a una faena inválida", async () => {
    await inMemoryDb.insert(schema.systemSettings).values({
      key: OFFICE_WORKSITE_SETTING_KEY, value: OTHER_FAENA, updatedAt: now,
    })
    expect((await resolveOfficeWorksite()).id).toBe(OTHER_FAENA)

    await inMemoryDb
      .update(schema.systemSettings)
      .set({ value: "ws-fantasma" })
      .where(eq(schema.systemSettings.key, OFFICE_WORKSITE_SETTING_KEY))
    await expect(resolveOfficeWorksite()).rejects.toThrow(/no existe o está inactiva/i)

    // Se limpia para no alterar al resto de la suite.
    await inMemoryDb.delete(schema.systemSettings)
      .where(eq(schema.systemSettings.key, OFFICE_WORKSITE_SETTING_KEY))
    expect((await resolveOfficeWorksite()).id).toBe(OFFICE)
  })
  it("M24: sin bodega de oficina el estado lo dice sin lanzar y el servicio lanza un error en lenguaje de negocio", async () => {
    // El ajuste apunta a una faena que no existe: lo que quedó configurado ya no sirve.
    await inMemoryDb.insert(schema.systemSettings).values({
      key: OFFICE_WORKSITE_SETTING_KEY, value: "ws-fantasma", updatedAt: now,
    })
    try {
      const inactive = await officeWorksiteStatus()
      expect(inactive.ok).toBe(false)
      if (!inactive.ok) {
        expect(inactive.reason).toBe("inactive")
        expect(inactive.message).toMatch(/Administración › Parámetros operativos/)
        expect(inactive.message).not.toContain(OFFICE_WORKSITE_SETTING_KEY)
      }
      const thrown = await resolveOfficeWorksite().catch((e: unknown) => e)
      expect(thrown).toBeInstanceOf(OfficeWorksiteNotConfiguredError)
      expect((thrown as Error).message).not.toContain(OFFICE_WORKSITE_SETTING_KEY)

      // Sin ajuste y sin faena de nombre reconocible: «no configurada».
      await inMemoryDb.delete(schema.systemSettings)
        .where(eq(schema.systemSettings.key, OFFICE_WORKSITE_SETTING_KEY))
      await inMemoryDb.update(schema.worksites).set({ isActive: false }).where(eq(schema.worksites.id, OFFICE))
      const missing = await officeWorksiteStatus()
      expect(missing.ok).toBe(false)
      if (!missing.ok) {
        expect(missing.reason).toBe("missing")
        expect(missing.message).toMatch(/no está configurada/i)
        expect(missing.message).toMatch(/administrador/i)
        expect(missing.message).not.toContain(OFFICE_WORKSITE_SETTING_KEY)
      }
      await expect(resolveOfficeWorksite()).rejects.toBeInstanceOf(OfficeWorksiteNotConfiguredError)
    } finally {
      await inMemoryDb.update(schema.worksites).set({ isActive: true }).where(eq(schema.worksites.id, OFFICE))
      await inMemoryDb.delete(schema.systemSettings)
        .where(eq(schema.systemSettings.key, OFFICE_WORKSITE_SETTING_KEY))
    }
    const ok = await officeWorksiteStatus()
    expect(ok.ok).toBe(true)
    if (ok.ok) expect(ok.worksite.id).toBe(OFFICE)
  })

  /* ── Repuestos de una OT que llegan por guía (2026-11-07) ─────────────── */

  async function partsForWorkOrder(quantity: number) {
    const { seedMantFixtures, IDS } = await import("./mantencion-sync-fixtures")
    const [seeded] = await inMemoryDb.select({ id: schema.worksites.id }).from(schema.worksites).where(eq(schema.worksites.id, IDS.wsBio))
    if (!seeded) await seedMantFixtures(inMemoryDb)
    const { createWorkOrderWithClient } = await import("@/lib/services/mantencion/work-orders/create")
    const ot = await inMemoryDb.transaction((tx) => createWorkOrderWithClient(tx as never, {
      vehicleId: IDS.truckBio, inspectionFindingId: null, repair: true, maintenance: false,
      repairDescription: "Fuga hidráulica", observations: null, requesterName: "Jefatura",
    }, { userId: IDS.jefe, name: "Jefatura" }))
    const order = await makeAcquisitionOrder(quantity)
    await inMemoryDb.update(schema.purchaseRequestItems)
      .set({ vehicleId: IDS.truckBio, workOrderId: ot.id })
      .where(eq(schema.purchaseRequestItems.id, order.requestItemId))
    await setOfficeStock("p-gdi", 0)
    const receiptId = await registerReceipt({
      purchaseOrderId: order.orderId, receivedBy: ISSUER.userId, stage: "office",
      items: [{ purchaseOrderItemId: order.orderItemId, quantityReceived: quantity }],
    })
    const [guide] = await inMemoryDb.select().from(schema.dispatchGuides).where(eq(schema.dispatchGuides.receiptId, receiptId))
    await dispatchDispatchGuide(guide!.id, ISSUER)
    const detail = await getDispatchGuideDetail(guide!.id)
    vi.mocked(notifyWorkOrderPartsReceived).mockClear()
    return { workOrderId: ot.id, guideId: guide!.id, guideItemId: detail!.guide.items[0]!.id }
  }

  it("avisa a mantención cuando el repuesto de una OT llega completo a faena por la guía", async () => {
    const { workOrderId, guideId, guideItemId } = await partsForWorkOrder(4)

    await confirmDispatchGuideReceipt(guideId, {
      receivedByWorkerId: "w-recibe",
      items: [{ guideItemId, quantityReceived: 4 }],
    }, FAENA_ACTOR)

    expect(notifyWorkOrderPartsReceived).toHaveBeenCalledTimes(1)
    expect(notifyWorkOrderPartsReceived).toHaveBeenCalledWith(expect.objectContaining({
      workOrderId, actorUserId: FAENA_ACTOR.userId, itemCount: 1, receiptId: expect.any(String),
    }))
  })

  it("una llegada parcial por guía no avisa a mantención", async () => {
    const { guideId, guideItemId } = await partsForWorkOrder(4)

    await confirmDispatchGuideReceipt(guideId, {
      receivedByWorkerId: "w-recibe",
      items: [{ guideItemId, quantityReceived: 3, differenceReason: "Una unidad llegó dañada en el traslado" }],
    }, FAENA_ACTOR)

    expect(notifyWorkOrderPartsReceived).not.toHaveBeenCalled()
  })

  /* ── Cantidades enteras por unidad ───────────────────────────────────── */

  // El formulario avanzaba de a 0,01 (crear) o sin paso (cotejar), y el
  // servidor aceptaba cualquier `real`: medio casco viajaba en la guía y
  // descontaba stock por fracciones. La lista de `quantityStep` decide.
  describe("cantidades enteras por unidad", () => {
    it("no crea una guía con una fracción de un producto contable", async () => {
      await expect(createDispatchGuide(guideInput({
        items: [{ productId: "p-casco", quantity: 1.5, unitOfMeasure: "unidad", notes: null }],
      }), ISSUER)).rejects.toThrow(/Casco de seguridad se registra en cantidades enteras/)
    })

    it("no deja saltarse la regla declarando una unidad que se mide", async () => {
      await expect(createDispatchGuide(guideInput({
        items: [{ productId: "p-casco", quantity: 1.5, unitOfMeasure: "kg", notes: null }],
      }), ISSUER)).rejects.toThrow(/cantidades enteras \(unidad\)/)
    })

    it("tampoco la acepta al editar el borrador", async () => {
      const { id } = await createDispatchGuide(guideInput(), ISSUER)
      await expect(updateDispatchGuide(id, guideInput({
        items: [{ productId: "p-guantes", quantity: 2.5, unitOfMeasure: "par", notes: null }],
      }), ISSUER)).rejects.toThrow(/cantidades enteras \(par\)/)
      const items = await inMemoryDb.select().from(schema.dispatchGuideItems)
        .where(eq(schema.dispatchGuideItems.guideId, id))
      expect(items.map((item) => [item.productId, item.quantity])).toEqual([["p-casco", 10]])
    })

    // Hoy es el único camino de `GuideForm`: la guía nace de la recepción en
    // oficina y sólo se edita su borrador.
    it("tampoco la acepta al editar el borrador de una guía de adquisiciones", async () => {
      const { orderId, orderItemId } = await makeAcquisitionOrder(6)
      await setOfficeStock("p-gdi", 0)
      const receiptId = await registerReceipt({
        purchaseOrderId: orderId, receivedBy: ISSUER.userId, stage: "office",
        items: [{ purchaseOrderItemId: orderItemId, quantityReceived: 6 }],
      })
      const [guide] = await inMemoryDb.select().from(schema.dispatchGuides)
        .where(eq(schema.dispatchGuides.receiptId, receiptId))
      const detail = await getDispatchGuideDetail(guide!.id)
      await expect(updateDispatchGuide(guide!.id, {
        destinationWorksiteId: FAENA, dispatcherWorkerId: null, receiverWorkerId: null,
        vehicleId: null, driverWorkerId: null, notes: null,
        items: [{ productId: "p-gdi", quantity: 1.5, unitOfMeasure: "unidad", notes: null, sourceGuideItemId: detail!.guide.items[0]!.id }],
      }, ISSUER)).rejects.toThrow(/Lentes de seguridad se registra en cantidades enteras/)
      const [item] = await inMemoryDb.select().from(schema.dispatchGuideItems)
        .where(eq(schema.dispatchGuideItems.guideId, guide!.id))
      expect(item?.quantity).toBe(6)
    })

    it("un producto que se mide sí viaja en fracción", async () => {
      await inMemoryDb.insert(schema.productUnits).values({ id: "u-metro", code: "metro", label: "Metro" }).onConflictDoNothing()
      await inMemoryDb.insert(schema.products).values({
        id: "p-cable", sku: "MAT-001", name: "Cable eléctrico", categoryId: "cat-1",
        unitOfMeasure: "metro", isActive: true, createdAt: now, updatedAt: now,
      }).onConflictDoNothing()
      const { id } = await createDispatchGuide(guideInput({
        items: [{ productId: "p-cable", quantity: 12.5, unitOfMeasure: "metro", notes: null }],
      }), ISSUER)
      const [item] = await inMemoryDb.select().from(schema.dispatchGuideItems)
        .where(eq(schema.dispatchGuideItems.guideId, id))
      expect(item?.quantity).toBe(12.5)
    })

    it("el cotejo en faena exige enteros y deja la guía sin recibir", async () => {
      const { orderId, orderItemId } = await makeAcquisitionOrder(5)
      await setOfficeStock("p-gdi", 0)
      const receiptId = await registerReceipt({
        purchaseOrderId: orderId, receivedBy: ISSUER.userId, stage: "office",
        items: [{ purchaseOrderItemId: orderItemId, quantityReceived: 5 }],
      })
      const [guide] = await inMemoryDb.select().from(schema.dispatchGuides)
        .where(eq(schema.dispatchGuides.receiptId, receiptId))
      await dispatchDispatchGuide(guide!.id, ISSUER)
      const detail = await getDispatchGuideDetail(guide!.id)
      await expect(confirmDispatchGuideReceipt(guide!.id, {
        items: [{ guideItemId: detail!.guide.items[0]!.id, quantityReceived: 4.5, differenceReason: "Faltó media unidad" }],
      }, FAENA_ACTOR)).rejects.toThrow(/Lentes de seguridad se registra en cantidades enteras \(unidad\); indicaste 4,5/)

      expect((await getDispatchGuideDetail(guide!.id))!.guide.status).toBe("dispatched")
      const [poItem] = await inMemoryDb.select().from(schema.purchaseOrderItems)
        .where(eq(schema.purchaseOrderItems.id, orderItemId))
      expect(poItem?.quantityReceived ?? 0).toBe(0)
    })
  })
})
