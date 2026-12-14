import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import { eq } from "drizzle-orm"
import type { Session } from "next-auth"
import * as schema from "@/db/schema"
import {
  IDS,
  APROBADOR_ID,
  contextOf,
  manualNote,
  resetState,
  setupDatabase,
  testDb,
} from "./np-transiciones-fixtures"

vi.mock("@/db", () => ({
  get db() { return (globalThis as { __db?: unknown }).__db },
  get Tx() { return undefined },
}))
vi.mock("server-only", () => ({}))
vi.mock("@/lib/email/smtp", () => ({
  sendEmail: vi.fn(async () => undefined),
  sendBatchEmails: vi.fn(async () => undefined),
  getAppBaseUrl: () => "http://localhost",
}))

const { sendPartsNoteLinesToPurchase } = await import("@/lib/services/mantencion/parts-notes/send-to-purchase")
const { acceptPartsNote } = await import("@/lib/services/mantencion/parts-notes/transitions")
const { checkNoteDraftOrders, createNoteDraftOrder, NoteDraftOrderRefusal } = await import("@/lib/services/purchasing-module/note-draft-order")

/**
 * NP-7 (F17, D32): de la solicitud que nace de una nota de pedido aprobada a la OC EN BORRADOR, sin el formulario. Contra Postgres:
 * el proveedor sugerido de la línea viaja a la solicitud, el atajo sólo procede si cada línea trae catálogo, proveedor y precio, y
 * lo que crea es la OC de siempre (borrador, ítems en «En OC»), nunca una emitida.
 */

const jefe = async (): Promise<Session> => {
  const context = await contextOf(APROBADOR_ID, (current) => [...current, "mant:np:manage"])
  return {
    user: {
      id: context.viewer.userId, email: context.viewer.email, name: context.userName, roles: [],
      permissions: [...context.viewer.permissions, "repuestos:create"],
      worksiteIds: [...context.viewer.worksiteIds], isGlobal: context.viewer.isGlobal,
    },
  } as unknown as Session
}

const ACTOR = { userId: IDS.jefe, email: "jefe@chome.test" }

async function pricedProduct(name: string, price: number | null): Promise<string> {
  const { makeProduct } = await import("./np-transiciones-fixtures")
  const id = await makeProduct(name)
  if (price !== null) await testDb.update(schema.products).set({ referencePrice: price }).where(eq(schema.products.id, id))
  return id
}

/** Una nota con OT creada en la web (con proveedor sugerido por línea), aceptada y enviada a compra: devuelve su solicitud. */
async function sentRequest(lines: Array<{ description: string; quantity?: number; productId?: string | null; suggestedSupplierId?: string }>): Promise<string> {
  const note = await manualNote(lines)
  expect((await acceptPartsNote((await contextOf(APROBADOR_ID)).viewer, { noteId: note.noteId })).ok).toBe(true)
  const result = await sendPartsNoteLinesToPurchase(await jefe(), { noteId: note.noteId, origin: "aceptar" })
  expect(result.approved).toBe(true)
  return result.requestId
}

const checkOf = async (requestId: string) => (await checkNoteDraftOrders([requestId], undefined)).get(requestId)!
const blockedReason = async (requestId: string) => {
  const check = await checkOf(requestId)
  if (check.kind !== "blocked") throw new Error(`se esperaba un bloqueo y fue ${check.kind}`)
  return check.reason
}

beforeAll(async () => {
  await setupDatabase()
  await testDb.insert(schema.suppliers).values({
    id: "sup-tr-2", name: "Otro Proveedor Tr", rut: "76.000.555-5", isActive: true, createdAt: "2026-11-27T10:00:00.000Z", updatedAt: "2026-11-27T10:00:00.000Z",
  })
})

beforeEach(async () => {
  await testDb.delete(schema.approvalDecisions)
  await testDb.delete(schema.productSuppliers)
  await testDb.update(schema.suppliers).set({ isActive: true })
  await resetState()
})

describe("borrador de OC desde una nota aprobada, sin el formulario (NP-7)", () => {
  it("el proveedor de la línea viaja a la solicitud; con catálogo, proveedor y precio el atajo está listo", async () => {
    const filter = await pricedProduct("Filtro de aceite", 10_000)
    const oil = await pricedProduct("Aceite hidráulico", 25_000)
    const requestId = await sentRequest([
      { description: "Filtro de aceite", productId: filter, suggestedSupplierId: "sup-tr" },
      { description: "Aceite hidráulico", productId: oil, suggestedSupplierId: "sup-tr", quantity: 3 },
    ])

    const items = await testDb.select().from(schema.purchaseRequestItems).where(eq(schema.purchaseRequestItems.requestId, requestId))
    expect(items.map((item) => item.suggestedSupplierId)).toEqual(["sup-tr", "sup-tr"])

    const check = await checkOf(requestId)
    expect(check.kind).toBe("ready")
    if (check.kind !== "ready") return
    expect(check.plan).toMatchObject({ requestId, supplierId: "sup-tr", worksiteId: IDS.wsBio })
    expect(check.plan.items.map((item) => [item.productId, item.quantity, item.unitPrice])).toEqual([[filter, 2, 10_000], [oil, 3, 25_000]])
  })

  it("crea la OC en BORRADOR con el proveedor y los precios de la nota; los ítems pasan a «En OC» y no se emite nada", async () => {
    const filter = await pricedProduct("Filtro de aceite", 10_000)
    const requestId = await sentRequest([{ description: "Filtro de aceite", productId: filter, suggestedSupplierId: "sup-tr" }])

    const result = await createNoteDraftOrder({ requestId, actor: ACTOR, scope: "all" })
    expect(result).toMatchObject({ lineCount: 1, supplierName: "Repuestos Tr" })

    const [order] = await testDb.select().from(schema.purchaseOrders)
    expect(order).toMatchObject({ id: result.orderId, status: "draft", supplierId: "sup-tr", worksiteId: IDS.wsBio, createdBy: IDS.jefe })
    expect(order!.issuedAt).toBeNull()
    expect(order!.sentAt).toBeNull()
    const lines = await testDb.select().from(schema.purchaseOrderItems).where(eq(schema.purchaseOrderItems.purchaseOrderId, order!.id))
    expect(lines.map((line) => [line.productId, line.quantity, line.unitPrice, line.status])).toEqual([[filter, 2, 10_000, "issued"]])
    const [item] = await testDb.select().from(schema.purchaseRequestItems).where(eq(schema.purchaseRequestItems.requestId, requestId))
    expect(item!.status).toBe("in_purchase_order")

    // Ya no queda nada por comprar: otro clic (u otro comprador) no crea una segunda OC.
    await expect(createNoteDraftOrder({ requestId, actor: ACTOR, scope: "all" })).rejects.toThrow(NoteDraftOrderRefusal)
    expect(await testDb.select().from(schema.purchaseOrders)).toHaveLength(1)
  })

  it("sin precio estimado en la línea, el precio sale del catálogo de ese proveedor", async () => {
    const bare = await pricedProduct("Correa", null)
    await testDb.insert(schema.productSuppliers).values({ id: "ps-np7", productId: bare, supplierId: "sup-tr", unitPrice: 7_000 })
    const requestId = await sentRequest([{ description: "Correa", productId: bare, suggestedSupplierId: "sup-tr" }])
    const check = await checkOf(requestId)
    expect(check.kind).toBe("ready")
    if (check.kind === "ready") expect(check.plan.items[0]!.unitPrice).toBe(7_000)
  })

  it("el alcance de faena lo pone el servidor: quien no ve la faena de la solicitud no puede crear el borrador", async () => {
    const filter = await pricedProduct("Filtro de aceite", 10_000)
    const requestId = await sentRequest([{ description: "Filtro de aceite", productId: filter, suggestedSupplierId: "sup-tr" }])
    await expect(createNoteDraftOrder({ requestId, actor: ACTOR, scope: [IDS.wsCho] })).rejects.toThrow(/ya no tiene ítems por comprar/)
    expect(await testDb.select().from(schema.purchaseOrders)).toHaveLength(0)
  })

  describe("si algo obliga al formulario, el atajo dice qué y no crea nada", () => {
    it("un repuesto en texto libre: se cataloga antes (la misma guarda de NP-6)", async () => {
      const requestId = await sentRequest([{ description: "Abrazadera de 2 pulgadas", suggestedSupplierId: "sup-tr" }])
      expect(await blockedReason(requestId)).toBe("Cataloga el repuesto antes de emitir la OC: Abrazadera de 2 pulgadas.")
      await expect(createNoteDraftOrder({ requestId, actor: ACTOR, scope: "all" })).rejects.toThrow("Cataloga el repuesto antes de emitir la OC")
      expect(await testDb.select().from(schema.purchaseOrders)).toHaveLength(0)
    })

    it("falta el proveedor sugerido", async () => {
      const filter = await pricedProduct("Filtro de aceite", 10_000)
      const requestId = await sentRequest([{ description: "Filtro de aceite", productId: filter }])
      expect(await blockedReason(requestId)).toBe("Falta el proveedor sugerido en 1 línea: elígelo en el formulario.")
    })

    it("el proveedor sugerido está desactivado", async () => {
      const filter = await pricedProduct("Filtro de aceite", 10_000)
      const requestId = await sentRequest([{ description: "Filtro de aceite", productId: filter, suggestedSupplierId: "sup-tr" }])
      await testDb.update(schema.suppliers).set({ isActive: false }).where(eq(schema.suppliers.id, "sup-tr"))
      expect(await blockedReason(requestId)).toContain("Repuestos Tr está desactivado como proveedor")
    })

    it("las líneas tienen proveedores distintos", async () => {
      const filter = await pricedProduct("Filtro de aceite", 10_000)
      const oil = await pricedProduct("Aceite hidráulico", 25_000)
      const requestId = await sentRequest([
        { description: "Filtro de aceite", productId: filter, suggestedSupplierId: "sup-tr" },
        { description: "Aceite hidráulico", productId: oil, suggestedSupplierId: "sup-tr-2" },
      ])
      expect(await blockedReason(requestId)).toBe("Las líneas tienen proveedores distintos: arma las órdenes en el formulario.")
    })

    it("falta el precio de una línea: la nota nace sin precio y el borrador no se inventa un $0", async () => {
      const filter = await pricedProduct("Filtro de aceite", 10_000)
      const bare = await pricedProduct("Correa", null)
      const requestId = await sentRequest([
        { description: "Filtro de aceite", productId: filter, suggestedSupplierId: "sup-tr" },
        { description: "Correa", productId: bare, suggestedSupplierId: "sup-tr" },
      ])
      expect(await blockedReason(requestId)).toBe("Falta el precio de 1 línea: complétalo en el formulario.")
      await expect(createNoteDraftOrder({ requestId, actor: ACTOR, scope: "all" })).rejects.toThrow("Falta el precio de 1 línea")
    })
  })

  it("una solicitud que no viene de una nota de pedido no tiene atajo", async () => {
    const now = "2026-11-27T10:00:00.000Z"
    await testDb.insert(schema.purchaseRequests).values({
      id: "req-np7-manual", code: "REP-NP7-1", worksiteId: IDS.wsBio, requesterId: IDS.jefe, requestType: "repuestos", urgency: "normal",
      status: "approved", createdAt: now, updatedAt: now,
    })
    await testDb.insert(schema.purchaseRequestItems).values({
      id: "req-np7-manual-1", requestId: "req-np7-manual", productNameFree: "Sello", quantity: 1, unitOfMeasure: "unidad", status: "approved",
      sortOrder: 0, createdAt: now, updatedAt: now,
    })
    expect((await checkOf("req-np7-manual")).kind).toBe("not_applicable")
  })
})
