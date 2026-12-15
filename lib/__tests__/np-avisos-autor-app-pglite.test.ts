import path from "node:path"
import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import { eq } from "drizzle-orm"
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest"
import { migratePGlite } from "@/lib/testing/pglite-migrate"
import * as schema from "@/db/schema"

/*
 * F3: los avisos de la compra al AUTOR de una nota de pedido abren en la app del mecánico si la tiene conectada, y en la página de PC
 * si no. Son tres, hermanos de los avisos de estado de la nota: llegada a faena de una nota con OT (`mant_ot_parts_received`), «se
 * compró lo que pediste» / «va en camino» (`oc_created`, `dispatch_done`) y «se canceló la compra» (`mant_np_request_cancelled`).
 * En la app: la OT si es suya (`?ot=`), y si no «Mis notas» (`?notas=1`). La clave de deduplicación no cambia.
 */

const pg = new PGlite()
const inMemoryDb = drizzle(pg, { schema })
const testGlobal = globalThis as typeof globalThis & { __db?: typeof inMemoryDb }
// @ts-expect-error PGlite compatibility
testGlobal.__db = inMemoryDb

vi.mock("@/db", () => ({
  get db() {
    return testGlobal.__db
  },
}))

interface Notice { userIds: string[]; input: Record<string, unknown> }
const notified = vi.hoisted(() => [] as Notice[])
vi.mock("@/lib/services/notification-create", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/services/notification-create")>()),
  notifyManyUser: vi.fn(async (userIds: string[], input: Record<string, unknown>) => { notified.push({ userIds, input }) }),
}))
vi.mock("@/lib/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }))

await pg.exec("set time zone 'UTC'")
await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))

const { notifyOrderIssued, notifyGuideDispatched } = await import("@/lib/services/purchasing-module/order-notifications")
const { notifyWorkOrderPartsReceived } = await import("@/lib/services/mantencion/work-orders/notifications")
const { notifyPartsNoteRequestCancelled } = await import("@/lib/services/mantencion/parts-notes/notifications")

afterAll(async () => {
  delete testGlobal.__db
  await pg.close()
})

const WS = "ws-1"
const OFFICE = "ws-oficina"
const AUTOR = "u-autor"
const OTRO_MEC = "u-otro-mecanico"
const SOLICITANTE = "u-solicitante"
const BODEGA = "u-bodega"
const now = new Date().toISOString()

/** Tres notas del mismo autor: con una OT que él ejecuta, con una OT de otro mecánico y sin OT. */
const NOTES = [
  { key: "propia", noteId: "np-propia", code: "NP-2026-0001", workOrderId: "ot-propia", requestItemId: "ri-propia", pcHref: "/mantencion/notas-pedido/np-propia", appHref: "/m/mantencion?ot=ot-propia" },
  { key: "ajena", noteId: "np-ajena", code: "NP-2026-0002", workOrderId: "ot-ajena", requestItemId: "ri-ajena", pcHref: "/mantencion/notas-pedido/np-ajena", appHref: "/m/mantencion?notas=1" },
  { key: "sin OT", noteId: "np-sin", code: "NP-2026-0003", workOrderId: null, requestItemId: "ri-sin", pcHref: "/mantencion/notas-pedido/np-sin", appHref: "/m/mantencion?notas=1" },
] as const

beforeEach(async () => {
  notified.length = 0
  await pg.exec("truncate table users, worksites, permissions, products, product_categories, suppliers, fuel_equipment_types cascade")
  await inMemoryDb.insert(schema.worksites).values([
    { id: WS, name: "Faena Norte", code: "FNO", isActive: true },
    { id: OFFICE, name: "Oficina Central", code: "OFI", isActive: true },
  ])
  await inMemoryDb.insert(schema.users).values(
    [AUTOR, OTRO_MEC, SOLICITANTE, BODEGA].map((id) => ({ id, name: id, email: `${id}@example.test`, hashedPassword: "x" })),
  )
  await inMemoryDb.insert(schema.suppliers).values({ id: "sup-1", name: "Repuestos del Sur", isActive: true, createdAt: now, updatedAt: now })
  await inMemoryDb.insert(schema.productCategories).values({ id: "cat-1", name: "Repuestos", slug: "repuestos" })
  await inMemoryDb.insert(schema.products).values({
    id: "p-filtro", sku: "FIL-1", name: "Filtro de aceite", categoryId: "cat-1", unitOfMeasure: "unidad", isActive: true, createdAt: now, updatedAt: now,
  })
  await inMemoryDb.insert(schema.fuelEquipmentTypes).values({ id: "fet-1", slug: "camion", name: "Camión", category: "truck", defaultMeterType: "odometer" })
  await inMemoryDb.insert(schema.fuelVehicles).values({
    id: "veh-1", code: "KA-135", plate: "RBYD-98", type: "Camión", equipmentTypeId: "fet-1", worksiteId: WS, isActive: true,
  })
  const workOrder = (id: string, folio: string, assignedToUserId: string) => ({
    id, folio, vehicleId: "veh-1", worksiteId: WS,
    equipmentSnapshot: { code: "KA-135", plate: "RBYD-98", noPlate: false, type: "Camión", brand: "Scania", model: "R450", year: 2021, worksite: "Faena Norte", unit: "km" as const },
    repair: true, maintenance: false, requestDate: "2026-12-10", requestedByUserId: SOLICITANTE, requesterName: "Solicitante",
    repairDescription: "Falla de frenos en la cabina", status: "asignada" as const,
    assignedToUserId, assignedByUserId: SOLICITANTE, assignedAt: now,
  })
  await inMemoryDb.insert(schema.mantWorkOrders).values([
    workOrder("ot-propia", "OT-TST-0001", AUTOR),
    workOrder("ot-ajena", "OT-TST-0002", OTRO_MEC),
  ])
  await inMemoryDb.insert(schema.mantPartsNotes).values(NOTES.map((n) => ({
    id: n.noteId, code: n.code, worksiteId: WS, requestedByUserId: AUTOR, destination: "taller" as const, status: "en_compra" as const,
    ...(n.workOrderId ? { workOrderId: n.workOrderId, vehicleId: "veh-1" } : {}),
  })))
  await inMemoryDb.insert(schema.mantPartsNoteItems).values(NOTES.map((n) => ({
    id: `npi-${n.key}`, noteId: n.noteId, description: "Filtro de aceite", quantity: 1, resolution: "en_compra" as const,
    resolvedByUserId: SOLICITANTE, resolvedAt: now,
  })))
  await inMemoryDb.insert(schema.purchaseRequests).values({
    id: "req-1", code: "REP-2026-0001", worksiteId: WS, requesterId: SOLICITANTE, requestType: "repuestos", urgency: "normal",
    status: "in_purchasing", deliveryMode: "via_oficina", createdAt: now, updatedAt: now,
  })
  await inMemoryDb.insert(schema.purchaseRequestItems).values(NOTES.map((n, index) => ({
    id: n.requestItemId, requestId: "req-1", productId: "p-filtro", quantity: 1, unitOfMeasure: "unidad", status: "in_purchase_order" as const,
    partsNoteItemId: `npi-${n.key}`, sortOrder: index, createdAt: now, updatedAt: now,
  })))
  await inMemoryDb.insert(schema.purchaseOrders).values({
    id: "oc-1", code: "OC-2026-0099", worksiteId: WS, supplierId: "sup-1", createdBy: BODEGA, status: "sent",
    deliveryMode: "via_oficina", createdAt: now, updatedAt: now,
  })
  await inMemoryDb.insert(schema.purchaseOrderItems).values(NOTES.map((n, index) => ({
    id: `oci-${n.key}`, purchaseOrderId: "oc-1", requestItemId: n.requestItemId, productId: "p-filtro", quantity: 1, unitOfMeasure: "unidad",
    unitPrice: 1000, subtotal: 1000, status: "issued" as const, sortOrder: index,
  })))
  await inMemoryDb.insert(schema.dispatchGuides).values({
    id: "gdi-1", code: "GDI-000007", status: "dispatched", originWorksiteId: OFFICE, destinationWorksiteId: WS,
    purchaseOrderId: "oc-1", issuedBy: BODEGA, dispatchedAt: now, dispatchedBy: BODEGA,
  })
  await inMemoryDb.insert(schema.dispatchGuideItems).values(NOTES.map((n) => ({
    id: `gdii-${n.key}`, guideId: "gdi-1", productId: "p-filtro", purchaseOrderItemId: `oci-${n.key}`, quantity: 1, unitOfMeasure: "unidad",
  })))
})

/** Deja al autor con la app conectada (una credencial de dispositivo vigente), como en `np-no-se-consigue-pglite`. */
async function connectApp(userId: string) {
  await inMemoryDb.insert(schema.mantDeviceCredentials).values({
    id: `cred-${userId}`, userId, deviceId: `dev-${userId}`, tokenHash: `hash-${userId}`, expiresAt: new Date(Date.now() + 10 * 86_400_000).toISOString(),
  })
}
async function disconnectApp(userId: string) {
  await inMemoryDb.delete(schema.mantDeviceCredentials).where(eq(schema.mantDeviceCredentials.userId, userId))
}

const forNote = (type: string, noteId: string) =>
  notified.filter((notice) => notice.input.type === type && notice.input.entityId === noteId && notice.userIds.includes(AUTOR))

describe("«Se compró lo que pediste» (oc_created) al autor de la nota", () => {
  const issue = () => notifyOrderIssued({ orderId: "oc-1", actorUserId: BODEGA, dispatch: { hasDispatchEvidence: false, evidence: null, sentTo: null } })

  it.each(NOTES)("nota $key: enlace de PC sin la app, y el de la app con ella; misma clave", async (n) => {
    await issue()
    expect(forNote("oc_created", n.noteId)).toHaveLength(1)
    expect(forNote("oc_created", n.noteId)[0]!.input).toMatchObject({ entityHref: n.pcHref, dedupeKey: `oc-created:oc-1:nota:${n.noteId}` })

    notified.length = 0
    await connectApp(AUTOR)
    try {
      await issue()
      expect(forNote("oc_created", n.noteId)).toHaveLength(1)
      expect(forNote("oc_created", n.noteId)[0]!.input).toMatchObject({ entityHref: n.appHref, dedupeKey: `oc-created:oc-1:nota:${n.noteId}` })
      // Quien pidió la solicitud no es el autor: su aviso sigue con el enlace de siempre.
      const forRequester = notified.find((notice) => notice.userIds.includes(SOLICITANTE))!
      expect(forRequester.input.entityHref).toBe("/solicitudes/req-1")
    } finally {
      await disconnectApp(AUTOR)
    }
  })
})

describe("«Va en camino» (dispatch_done) al autor de la nota", () => {
  it.each(NOTES)("nota $key: enlace de PC sin la app, y el de la app con ella; misma clave", async (n) => {
    await notifyGuideDispatched({ guideId: "gdi-1", actorUserId: BODEGA })
    expect(forNote("dispatch_done", n.noteId)).toHaveLength(1)
    expect(forNote("dispatch_done", n.noteId)[0]!.input).toMatchObject({ entityHref: n.pcHref, dedupeKey: `dispatch-done:gdi-1:nota:${n.noteId}` })

    notified.length = 0
    await connectApp(AUTOR)
    try {
      await notifyGuideDispatched({ guideId: "gdi-1", actorUserId: BODEGA })
      expect(forNote("dispatch_done", n.noteId)).toHaveLength(1)
      expect(forNote("dispatch_done", n.noteId)[0]!.input).toMatchObject({ entityHref: n.appHref, dedupeKey: `dispatch-done:gdi-1:nota:${n.noteId}` })
    } finally {
      await disconnectApp(AUTOR)
    }
  })
})

describe("«Se canceló la compra» (mant_np_request_cancelled) al autor de la nota", () => {
  const cancelled = () => notifyPartsNoteRequestCancelled({ requestId: "req-1", actorUserId: BODEGA, reason: "El proveedor no tiene stock", notifyManagers: false })

  it.each(NOTES)("nota $key: enlace de PC sin la app, y el de la app con ella; misma clave", async (n) => {
    await cancelled()
    expect(forNote("mant_np_request_cancelled", n.noteId)).toHaveLength(1)
    expect(forNote("mant_np_request_cancelled", n.noteId)[0]!.input).toMatchObject({
      entityHref: n.pcHref, dedupeKey: `mant-np-request-cancelled:req-1:${n.noteId}:autor`,
    })

    notified.length = 0
    await connectApp(AUTOR)
    try {
      await cancelled()
      expect(forNote("mant_np_request_cancelled", n.noteId)).toHaveLength(1)
      expect(forNote("mant_np_request_cancelled", n.noteId)[0]!.input).toMatchObject({
        entityHref: n.appHref, dedupeKey: `mant-np-request-cancelled:req-1:${n.noteId}:autor`,
      })
    } finally {
      await disconnectApp(AUTOR)
    }
  })

  it("quien pidió la solicitud (no es el autor) sigue con el enlace de su solicitud aunque tenga la app", async () => {
    await connectApp(SOLICITANTE)
    try {
      await cancelled()
      const forRequester = notified.filter((notice) => notice.userIds.includes(SOLICITANTE))
      expect(forRequester).toHaveLength(1)
      expect(forRequester[0]!.input).toMatchObject({ title: "Se canceló tu solicitud REP-2026-0001", entityHref: "/solicitudes/req-1" })
    } finally {
      await disconnectApp(SOLICITANTE)
    }
  })
})

describe("Llegada a faena de una nota con OT (mant_ot_parts_received) al autor", () => {
  const OTS = [
    { ot: "ot-propia", noteId: "np-propia", requestItemId: "ri-propia", pcHref: "/mantencion/ot/ot-propia", appHref: "/m/mantencion?ot=ot-propia" },
    { ot: "ot-ajena", noteId: "np-ajena", requestItemId: "ri-ajena", pcHref: "/mantencion/ot/ot-ajena", appHref: "/m/mantencion?notas=1" },
  ] as const
  const arrive = (ot: string, requestItemId: string) =>
    notifyWorkOrderPartsReceived({ workOrderId: ot, receiptId: "rcp-1", actorUserId: BODEGA, itemCount: 1, requestItemIds: [requestItemId] })
  const forAuthor = () => notified.filter((notice) => notice.input.type === "mant_ot_parts_received" && notice.userIds.includes(AUTOR))

  it.each(OTS)("OT $ot: enlace de PC sin la app, y el de la app con ella (su OT si es suya, «Mis notas» si no); misma clave y push", async (o) => {
    await arrive(o.ot, o.requestItemId)
    expect(forAuthor()).toHaveLength(1)
    expect(forAuthor()[0]!.input).toMatchObject({
      entityHref: o.pcHref, entityId: o.ot, dedupeKey: `mant-ot-parts-np:${o.ot}:rcp-1`, push: "ot_parts_received",
    })

    notified.length = 0
    await connectApp(AUTOR)
    try {
      await arrive(o.ot, o.requestItemId)
      expect(forAuthor()).toHaveLength(1)
      expect(forAuthor()[0]!.input).toMatchObject({
        entityHref: o.appHref, entityId: o.ot, dedupeKey: `mant-ot-parts-np:${o.ot}:rcp-1`, push: "ot_parts_received",
      })
    } finally {
      await disconnectApp(AUTOR)
    }
  })

  it("el aviso general al mecánico de la OT sigue como antes (la app si la tiene, sin cambios)", async () => {
    await connectApp(OTRO_MEC)
    try {
      await arrive("ot-ajena", "ri-ajena")
      const general = notified.find((notice) => notice.userIds.includes(OTRO_MEC))!
      expect(general.input).toMatchObject({ title: "Repuestos recibidos para OT OT-TST-0002", entityHref: "/m/mantencion?ot=ot-ajena" })
    } finally {
      await disconnectApp(OTRO_MEC)
    }
  })
})
