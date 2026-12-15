import path from "node:path"
import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import { eq } from "drizzle-orm"
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest"
import { migratePGlite } from "@/lib/testing/pglite-migrate"
import * as schema from "@/db/schema"

/*
 * Avisos de la compra (F16, NP-8, D33): al emitir la OC y al despachar la guía.
 *
 * - `oc_sent` va a quien recibe, nunca a quien emite. Si la OC pasa por la oficina, a la oficina. Si va directo a faena (F93),
 *   a quien espera la compra (quien pidió, el autor de la nota, el mecánico de su OT, con permiso de recibir en esa faena) y al
 *   dueño de recepción de la faena si es uno solo; no a todos los titulares de `receiving:register_faena`, ni a la oficina.
 * - `oc_created` («ya se compró») va a quien pidió y al autor de la nota de pedido que originó la solicitud.
 * - `dispatch_done` («va en camino») va a los mismos y a quienes confirman la llegada en la faena de destino.
 * Contra la migración real: los destinatarios salen de permisos y faenas reales, no de mocks de reparto.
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

afterAll(async () => {
  delete testGlobal.__db
  await pg.close()
})

const OFFICE = "ws-oficina"
const FAENA = "ws-faena"
const OTRA = "ws-otra"
const EMISORA = "u-emisora"
const OFICINISTA = "u-oficinista"
const RECEPTOR = "u-receptor-faena"
const RECEPTOR_2 = "u-receptor-faena-2"
const MECANICO = "u-mecanico-ot"
const RECEPTOR_OTRA = "u-receptor-otra"
const GLOBAL_RECEPTOR = "u-receptor-global"
const GUIA_RECEPTOR = "u-guia-receptor"
const SOLICITANTE = "u-solicitante"
const AUTOR = "u-autor-nota"

const PERM_OFFICE = "perm-register-office"
const PERM_FAENA = "perm-register-faena"
const PERM_GUIDE = "perm-receive-guide"

const now = new Date().toISOString()

beforeEach(async () => {
  notified.length = 0
  for (const table of [
    schema.dispatchGuideItems, schema.dispatchGuides, schema.purchaseOrderItems, schema.purchaseOrders,
    schema.purchaseRequestItems, schema.purchaseRequests, schema.mantPartsNoteItems, schema.mantPartsNotes,
    schema.mantWorkOrders, schema.fuelVehicles, schema.fuelEquipmentTypes, schema.userPermissions, schema.permissions, schema.worksiteUsers, schema.suppliers, schema.products, schema.productCategories,
    schema.users, schema.worksites,
  ]) await inMemoryDb.delete(table)

  await inMemoryDb.insert(schema.worksites).values([
    { id: OFFICE, name: "Oficina Central", code: "OFI", isActive: true },
    { id: FAENA, name: "Faena Norte", code: "FNO", isActive: true },
    { id: OTRA, name: "Faena Sur", code: "FSU", isActive: true },
  ])
  await inMemoryDb.insert(schema.users).values(
    [EMISORA, OFICINISTA, RECEPTOR, RECEPTOR_2, MECANICO, RECEPTOR_OTRA, GLOBAL_RECEPTOR, GUIA_RECEPTOR, SOLICITANTE, AUTOR].map((id) => (
      { id, name: id, email: `${id}@example.test`, hashedPassword: "x" }
    )),
  )
  await inMemoryDb.insert(schema.permissions).values([
    { id: PERM_OFFICE, name: "receiving:register_office", module: "receiving" },
    { id: PERM_FAENA, name: "receiving:register_faena", module: "receiving" },
    { id: PERM_GUIDE, name: "warehouse:receive_guide", module: "warehouse" },
  ])
  await inMemoryDb.insert(schema.worksiteUsers).values([
    { userId: EMISORA, worksiteId: OFFICE }, { userId: OFICINISTA, worksiteId: OFFICE },
    { userId: RECEPTOR, worksiteId: FAENA }, { userId: RECEPTOR_OTRA, worksiteId: OTRA },
    { userId: GUIA_RECEPTOR, worksiteId: FAENA },
  ])
  await inMemoryDb.insert(schema.userPermissions).values([
    { userId: EMISORA, permissionId: PERM_OFFICE }, { userId: EMISORA, permissionId: PERM_FAENA },
    { userId: OFICINISTA, permissionId: PERM_OFFICE },
    { userId: RECEPTOR, permissionId: PERM_FAENA }, { userId: RECEPTOR_OTRA, permissionId: PERM_FAENA },
    { userId: GUIA_RECEPTOR, permissionId: PERM_GUIDE },
  ])
  await inMemoryDb.insert(schema.suppliers).values({ id: "sup-1", name: "Repuestos del Sur", isActive: true, createdAt: now, updatedAt: now })
  await inMemoryDb.insert(schema.productCategories).values({ id: "cat-1", name: "Repuestos", slug: "repuestos" })
  await inMemoryDb.insert(schema.products).values({
    id: "p-filtro", sku: "FIL-1", name: "Filtro de aceite", categoryId: "cat-1", unitOfMeasure: "unidad", isActive: true, createdAt: now, updatedAt: now,
  })
})

/**
 * Una solicitud con una línea comprada en una OC. Con `note`, la línea viene de una nota de pedido cuyo autor es `AUTOR`
 * (la solicitud la creó `SOLICITANTE`, quien aprobó).
 */
async function seedOrder(opts: {
  deliveryMode: "via_oficina" | "directo_faena"
  note?: boolean
  /** La nota pertenece a una OT asignada a `MECANICO`. */
  workOrder?: boolean
  estimatedDelivery?: string | null
  requesterId?: string
}) {
  await inMemoryDb.insert(schema.purchaseRequests).values({
    id: "req-1", code: "SOL-0042", worksiteId: FAENA, requesterId: opts.requesterId ?? SOLICITANTE, requestType: "repuestos",
    urgency: "normal", status: "in_purchasing", deliveryMode: opts.deliveryMode, createdAt: now, updatedAt: now,
  })
  if (opts.workOrder) {
    await inMemoryDb.insert(schema.fuelEquipmentTypes).values({ id: "fet-1", slug: "camion", name: "Camión", category: "truck", defaultMeterType: "odometer" })
    await inMemoryDb.insert(schema.fuelVehicles).values({
      id: "veh-1", code: "KA-135", plate: "RBYD-98", type: "Camión", equipmentTypeId: "fet-1", worksiteId: FAENA, isActive: true,
    })
    await inMemoryDb.insert(schema.mantWorkOrders).values({
      id: "ot-1", folio: "OT-TST-0001", vehicleId: "veh-1", worksiteId: FAENA,
      equipmentSnapshot: { code: "KA-135", plate: "RBYD-98", noPlate: false, type: "Camión", brand: "Scania", model: "R450", year: 2021, worksite: "Faena Norte", unit: "km" },
      repair: true, maintenance: false, requestDate: "2026-12-10", requestedByUserId: AUTOR, requesterName: "Autor de la nota",
      repairDescription: "Falla de frenos en la cabina", status: "asignada",
      assignedToUserId: MECANICO, assignedByUserId: AUTOR, assignedAt: now,
    })
  }
  if (opts.note) {
    await inMemoryDb.insert(schema.mantPartsNotes).values({
      id: "np-1", code: "NP-2026-0007", worksiteId: FAENA, requestedByUserId: AUTOR, destination: "taller", status: "aceptada",
      ...(opts.workOrder ? { workOrderId: "ot-1", vehicleId: "veh-1" } : {}),
    })
    await inMemoryDb.insert(schema.mantPartsNoteItems).values({
      id: "npi-1", noteId: "np-1", description: "Filtro de aceite", quantity: 2, resolution: "en_compra",
      resolvedByUserId: SOLICITANTE, resolvedAt: now,
    })
  }
  await inMemoryDb.insert(schema.purchaseRequestItems).values({
    id: "ri-1", requestId: "req-1", productId: "p-filtro", quantity: 2, unitOfMeasure: "unidad", status: "in_purchase_order",
    partsNoteItemId: opts.note ? "npi-1" : null, createdAt: now, updatedAt: now,
  })
  await inMemoryDb.insert(schema.purchaseOrders).values({
    id: "oc-1", code: "OC-2026-0099", worksiteId: FAENA, supplierId: "sup-1", createdBy: EMISORA, status: "sent",
    deliveryMode: opts.deliveryMode, estimatedDelivery: opts.estimatedDelivery ?? null, createdAt: now, updatedAt: now,
  })
  await inMemoryDb.insert(schema.purchaseOrderItems).values({
    id: "oci-1", purchaseOrderId: "oc-1", requestItemId: "ri-1", productId: "p-filtro", quantity: 2, unitOfMeasure: "unidad",
    unitPrice: 1000, subtotal: 2000, status: "issued",
  })
}

/** Le da permiso de recibir en la faena (o en `worksiteId`) a quien no lo tiene de fábrica en este escenario. */
async function grantReception(userId: string, worksiteId = FAENA) {
  await inMemoryDb.insert(schema.worksiteUsers).values({ userId, worksiteId }).onConflictDoNothing()
  await inMemoryDb.insert(schema.userPermissions).values({ userId, permissionId: PERM_FAENA }).onConflictDoNothing()
}

type Dispatch = Parameters<typeof notifyOrderIssued>[0]["dispatch"]
const NO_EVIDENCE: Dispatch = { hasDispatchEvidence: false, evidence: null, sentTo: null }
const issue = (actor = EMISORA, dispatch: Dispatch = NO_EVIDENCE) => notifyOrderIssued({ orderId: "oc-1", actorUserId: actor, dispatch })
const typed = (type: string) => notified.filter((notice) => notice.input.type === type)
const recipients = (type: string) => typed(type).flatMap((notice) => notice.userIds).sort()

describe("al emitir la OC", () => {
  it("por la oficina: `oc_sent` a quien registra la llegada en oficina, sin quien emite ni los de la faena", async () => {
    await seedOrder({ deliveryMode: "via_oficina" })
    await issue()
    expect(recipients("oc_sent")).toEqual([OFICINISTA])
    const sent = typed("oc_sent")[0]!.input
    expect(sent).toMatchObject({
      title: "OC lista para recepción: OC-2026-0099",
      entityType: "purchase_order", entityId: "oc-1", entityHref: "/recepcion/nueva?oc=oc-1", dedupeKey: "oc-sent:oc-1",
    })
    expect(sent.body).toBe("Faena Norte · 1 ítem emitido sin constancia de envío a Repuestos del Sur.")
  })

  it("el texto del envío dice sólo lo que consta (constancia declarada o contacto sin constancia)", async () => {
    await seedOrder({ deliveryMode: "via_oficina" })
    await issue(EMISORA, { hasDispatchEvidence: true, evidence: "Correo 4821 con acuse", sentTo: "ventas@prov.cl" })
    expect(typed("oc_sent")[0]!.input.body).toContain("constancia de envío declarada: Correo 4821 con acuse")
    notified.length = 0
    await issue(EMISORA, { hasDispatchEvidence: false, evidence: null, sentTo: "ventas@prov.cl" })
    expect(typed("oc_sent")[0]!.input.body).toContain("envío manual sin constancia registrada")
    expect(typed("oc_sent")[0]!.input.body).not.toMatch(/enviados al proveedor/)
  })

  it("directo a faena (D33): sin la oficina, ni otra faena, ni quien emite; el único titular de la faena es su dueño de recepción", async () => {
    await seedOrder({ deliveryMode: "directo_faena" })
    await issue()
    expect(recipients("oc_sent")).toEqual([RECEPTOR])
  })

  it("directo a faena (F93): con varios titulares de recepción en la faena, el aviso no es masivo y llega sólo a quien espera la compra", async () => {
    await seedOrder({ deliveryMode: "directo_faena" })
    await grantReception(RECEPTOR_2)
    // Quien pidió puede recibir en esa faena: es quien espera, y el único que lo recibe.
    await grantReception(SOLICITANTE)
    await issue()
    expect(recipients("oc_sent")).toEqual([SOLICITANTE])
    const sent = typed("oc_sent")[0]!.input
    expect(sent).toMatchObject({ entityHref: "/recepcion/nueva?oc=oc-1", dedupeKey: "oc-sent:oc-1" })
  })

  it("directo a faena (F93): con varios titulares y nadie que espere con permiso, no hay aviso (la fila de «Mis pendientes» queda para todos)", async () => {
    await seedOrder({ deliveryMode: "directo_faena" })
    await grantReception(RECEPTOR_2)
    // SOLICITANTE pidió, pero no puede registrar la recepción: no recibe `oc_sent`, y su «ya se compró» sigue llegando.
    await issue()
    expect(typed("oc_sent")).toHaveLength(0)
    expect(recipients("oc_created")).toEqual([SOLICITANTE])
  })

  it("directo a faena (F93): el autor de la nota y el mecánico de su OT esperan la compra, con permiso de recibir en la faena", async () => {
    await seedOrder({ deliveryMode: "directo_faena", note: true, workOrder: true })
    await grantReception(RECEPTOR_2)
    await grantReception(AUTOR)
    await grantReception(MECANICO)
    await issue()
    expect(recipients("oc_sent")).toEqual([AUTOR, MECANICO])
  })

  it("directo a faena (F93): un mecánico de la OT sin permiso de recibir en la faena no suma al aviso", async () => {
    await seedOrder({ deliveryMode: "directo_faena", note: true, workOrder: true })
    await grantReception(RECEPTOR_2)
    await grantReception(AUTOR)
    // MECANICO no recibe en la faena: su aviso es «ya se compró» (si es autor) o la fila de la app, no éste.
    await issue()
    expect(recipients("oc_sent")).toEqual([AUTOR])
  })

  it("directo a faena (F93): quien espera la compra pero está asignado a otra faena no la recibe, y quien emite tampoco aunque haya pedido", async () => {
    await seedOrder({ deliveryMode: "directo_faena" })
    await grantReception(RECEPTOR_2)
    await grantReception(SOLICITANTE, OTRA)
    await issue()
    expect(typed("oc_sent")).toHaveLength(0)

    await inMemoryDb.update(schema.purchaseRequests).set({ requesterId: EMISORA })
    await grantReception(EMISORA)
    await issue()
    expect(typed("oc_sent")).toHaveLength(0)
  })

  it("directo a faena (F93): el dueño de recepción y quien espera no se duplican", async () => {
    await seedOrder({ deliveryMode: "directo_faena" })
    await grantReception(SOLICITANTE)
    await issue()
    // RECEPTOR (único titular local sin quien emite) y SOLICITANTE: 2 titulares locales, no hay dueño único; sólo el que espera.
    expect(recipients("oc_sent")).toEqual([SOLICITANTE])
    notified.length = 0
    await inMemoryDb.delete(schema.userPermissions).where(eq(schema.userPermissions.userId, RECEPTOR))
    await issue()
    // Ahora el único titular local es quien pidió: es a la vez el dueño y quien espera, y recibe un solo aviso.
    expect(typed("oc_sent")).toHaveLength(1)
    expect(recipients("oc_sent")).toEqual([SOLICITANTE])
  })

  it("directo a faena: si quien emite era el único receptor de la faena, el aviso sube al global en vez de perderse", async () => {
    await seedOrder({ deliveryMode: "directo_faena" })
    await inMemoryDb.delete(schema.userPermissions).where(eq(schema.userPermissions.userId, RECEPTOR))
    await inMemoryDb.insert(schema.worksiteUsers).values({ userId: EMISORA, worksiteId: FAENA })
    await inMemoryDb.insert(schema.roles).values({ id: "rol-global", name: "global-recepcion", label: "Recepción global", isGlobal: true })
    await inMemoryDb.insert(schema.rolePermissions).values({ roleId: "rol-global", permissionId: PERM_FAENA })
    await inMemoryDb.insert(schema.userRoles).values({ userId: GLOBAL_RECEPTOR, roleId: "rol-global" })
    // EMISORA queda como único receptor local de la faena: al excluirla ANTES de elegir nivel, el aviso sube al global.
    await issue()
    expect(recipients("oc_sent")).toEqual([GLOBAL_RECEPTOR])
  })

  it("«ya se compró» a quien pidió, con la llegada estimada, y sin aviso a quien emite aunque haya pedido él", async () => {
    await seedOrder({ deliveryMode: "via_oficina", estimatedDelivery: "2026-12-30" })
    await issue()
    const created = typed("oc_created")
    expect(created).toHaveLength(1)
    expect(created[0]!.userIds).toEqual([SOLICITANTE])
    expect(created[0]!.input).toMatchObject({
      title: "Tu pedido SOL-0042 ya se compró",
      body: "1 ítem de SOL-0042 en OC-2026-0099 (Repuestos del Sur). Llega el 30-12-2026.",
      entityHref: "/solicitudes/req-1",
      dedupeKey: "oc-created:oc-1:solicitud:req-1",
    })

    notified.length = 0
    await inMemoryDb.update(schema.purchaseRequests).set({ requesterId: EMISORA })
    await issue()
    expect(typed("oc_created")).toHaveLength(0)
  })

  it("una línea de nota de pedido avisa además a su autor, con el enlace a la nota; si no hay fecha, no la inventa", async () => {
    await seedOrder({ deliveryMode: "via_oficina", note: true })
    await issue()
    const created = typed("oc_created")
    expect(created.map((notice) => notice.userIds[0]).sort()).toEqual([AUTOR, SOLICITANTE])
    const forAuthor = created.find((notice) => notice.userIds[0] === AUTOR)!.input
    expect(forAuthor).toMatchObject({
      title: "Se compró lo que pediste en NP-2026-0007",
      entityType: "mant_parts_note", entityId: "np-1", entityHref: "/mantencion/notas-pedido/np-1",
      dedupeKey: "oc-created:oc-1:nota:np-1",
    })
    expect(forAuthor.body).not.toMatch(/Llega/)
  })

  it("quien pidió la solicitud y escribió la nota recibe un solo aviso", async () => {
    await seedOrder({ deliveryMode: "via_oficina", note: true, requesterId: AUTOR })
    await issue()
    expect(recipients("oc_created")).toEqual([AUTOR])
  })

  it("una línea cancelada de la OC no cuenta", async () => {
    await seedOrder({ deliveryMode: "via_oficina" })
    await inMemoryDb.update(schema.purchaseOrderItems).set({ status: "cancelled" })
    await issue()
    expect(typed("oc_created")).toHaveLength(0)
  })
})

describe("al despachar la guía", () => {
  async function seedGuide(destination = FAENA) {
    await seedOrder({ deliveryMode: "via_oficina", note: true })
    await inMemoryDb.insert(schema.dispatchGuides).values({
      id: "gdi-1", code: "GDI-000007", status: "dispatched", originWorksiteId: OFFICE, destinationWorksiteId: destination,
      purchaseOrderId: "oc-1", issuedBy: EMISORA, dispatchedAt: now, dispatchedBy: EMISORA,
    })
    await inMemoryDb.insert(schema.dispatchGuideItems).values({
      id: "gdii-1", guideId: "gdi-1", productId: "p-filtro", purchaseOrderItemId: "oci-1", quantity: 2, unitOfMeasure: "unidad",
    })
  }

  it("«va en camino» a quien pidió y al autor de la nota, y «confirma la llegada» a quien recibe la guía en la faena; nunca a quien despacha", async () => {
    await seedGuide()
    await notifyGuideDispatched({ guideId: "gdi-1", actorUserId: EMISORA })
    const done = typed("dispatch_done")
    expect(done.flatMap((notice) => notice.userIds).sort()).toEqual([AUTOR, GUIA_RECEPTOR, SOLICITANTE])
    const forReceiver = done.find((notice) => notice.userIds[0] === GUIA_RECEPTOR)!.input
    expect(forReceiver).toMatchObject({
      title: "Guía GDI-000007 en camino a Faena Norte", entityHref: "/bodega/guias/gdi-1", dedupeKey: "dispatch-done:gdi-1:recibir",
    })
    const forRequester = done.find((notice) => notice.userIds[0] === SOLICITANTE)!.input
    expect(forRequester).toMatchObject({
      title: "Tu pedido SOL-0042 va en camino",
      body: "1 ítem de SOL-0042 salió de la oficina en la guía GDI-000007 hacia Faena Norte.",
      entityHref: "/solicitudes/req-1",
    })
    expect(done.find((notice) => notice.userIds[0] === AUTOR)!.input.title).toBe("Lo que pediste en NP-2026-0007 va en camino")
  })

  it("quien despacha y también pidió no recibe su propio aviso", async () => {
    await seedGuide()
    await notifyGuideDispatched({ guideId: "gdi-1", actorUserId: SOLICITANTE })
    expect(recipients("dispatch_done")).toEqual([AUTOR, GUIA_RECEPTOR])
  })

  it("una guía manual, sin líneas de OC, avisa sólo a quien la recibe", async () => {
    await seedGuide()
    await inMemoryDb.update(schema.dispatchGuideItems).set({ purchaseOrderItemId: null })
    await notifyGuideDispatched({ guideId: "gdi-1", actorUserId: EMISORA })
    expect(recipients("dispatch_done")).toEqual([GUIA_RECEPTOR])
  })
})
