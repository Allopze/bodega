import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import { eq, sql } from "drizzle-orm"
import { beforeAll, describe, expect, it, vi } from "vitest"
import * as schema from "@/db/schema"
import type { DB } from "@/db"
import { migratePGlite } from "@/lib/testing/pglite-migrate"
import { IDS, seedMantFixtures } from "./mantencion-sync-fixtures"

/**
 * «Solicitudes de compra» de una OT contra Postgres de verdad (plan «Repuestos
 * vinculados al equipo y a la OT», tareas 10 a 13): las solicitudes de compra
 * cuyos ítems apuntan a la OT, su OC activa y lo recibido en faena; el predicado
 * «esperando repuesto» que comparten la lista, el panel y el tile; y lo que los
 * registros enlazados declararon usar.
 *
 * La OT NO lleva repuestos en su documento: aquí sólo se lee lo que otras
 * piezas (solicitudes, compras, registros del mecánico) ya guardaron.
 */

const pg = new PGlite()
const testDb = drizzle(pg, { schema }) as unknown as DB
const testGlobal = globalThis as typeof globalThis & { __db?: DB }
testGlobal.__db = testDb

vi.mock("@/db", () => ({
  get db() { return testGlobal.__db },
  get Tx() { return undefined },
}))
vi.mock("server-only", () => ({}))

const { loadWorkOrderDetail, listWorkOrders } = await import("@/lib/services/mantencion/work-orders/query")
const { loadWorkOrderLinkedWork, summarizeLinkedWork } = await import("@/lib/services/mantencion/work-orders/linked-work")
const { getWorkOrderGlobalMetrics } = await import("@/lib/services/mantencion/work-orders/metrics")
const {
  PARTS_PENDING_ITEM_STATUSES, isWaitingParts, loadWorkOrderPartsRequests, partsPendingExistsSql, partsPendingRankSql, partsPendingSinceSql, partsWaitFromSql, partsWaitOf,
} = await import("@/lib/services/mantencion/work-orders/parts-requests")

const VIEWER = { userId: IDS.jefe, email: null, permissions: ["mant:ot:view_all"], worksiteIds: [], isGlobal: true }
const SNAPSHOT = { code: "KA-135", plate: "RBYD-98", noPlate: false, type: "Camión", brand: "Scania", model: "R450", year: 2021, worksite: "Biodiversa", unit: "km" as const }

const OT = {
  taller: "ot-parts-taller", cerrada: "ot-parts-cerrada", cancelada: "ot-parts-cancelada", sinPedidos: "ot-parts-sin",
  recibida: "ot-parts-recibida", anulada: "ot-parts-anulada", oc: "ot-parts-oc", borrador: "ot-parts-borrador", nota: "ot-parts-nota",
} as const

type OtStatus = "solicitada" | "en_ejecucion" | "cerrada" | "anulada"

/** Una OT que cumple los `check` por estado (se inserta directo: lo que se prueba es la lectura). */
async function insertOt(id: string, status: OtStatus, vehicleId: string = IDS.truckBio, createdAt = "2026-11-01T10:00:00Z") {
  const started = status === "en_ejecucion" || status === "cerrada"
  await testDb.insert(schema.mantWorkOrders).values({
    id, folio: `OT-TST-${id}`, vehicleId, worksiteId: IDS.wsBio, equipmentSnapshot: SNAPSHOT,
    repair: true, maintenance: false, requestDate: "2026-11-01", requestedByUserId: IDS.jefe, requesterName: "Alexis Morales",
    repairDescription: "Fuga hidráulica en la pluma", status, createdAt,
    ...(status !== "solicitada" && status !== "anulada" ? { assignedToUserId: IDS.mecBio, assignedByUserId: IDS.jefe, assignedAt: "2026-11-01T12:00:00Z" } : {}),
    ...(started ? { workshopKind: "interno", workshopEntryAt: "2026-11-02T08:00:00Z", estimatedDeliveryDate: "2026-12-31", startedAt: "2026-11-02T08:00:00Z", startedByUserId: IDS.mecBio } : {}),
    ...(status === "cerrada" ? {
      workshopExitAt: "2026-11-04T08:00:00Z", finishedAt: "2026-11-04T08:00:00Z", finishedByUserId: IDS.mecBio,
      receivedAt: "2026-11-04T09:00:00Z", receiverName: "Pedro Soto", receivedByUserId: IDS.jefe, receivedRecordedAt: "2026-11-04T09:00:00Z",
      faenaReceivedAt: "2026-11-05T09:00:00Z", faenaReceiverName: "Admin Contrato", faenaReceivedByUserId: IDS.jefe, closedAt: "2026-11-05T09:00:00Z",
    } : {}),
    ...(status === "anulada" ? { voidedAt: "2026-11-02T12:00:00Z", voidedByUserId: IDS.jefe, voidReason: "Pedida por error" } : {}),
  })
}

interface LineSeed {
  request: string
  requestStatus?: string
  requestedAt?: string
  item: string
  itemStatus: string
  workOrderId: string | null
  name: string | null
  /** Producto de catálogo del ítem de solicitud; sin él, es texto libre. */
  productId?: string
  quantity?: number
  sortOrder?: number
}

async function insertLine(seed: LineSeed) {
  const stamp = seed.requestedAt ?? "2026-11-03T10:00:00Z"
  const [existing] = await testDb.select({ id: schema.purchaseRequests.id }).from(schema.purchaseRequests).where(eq(schema.purchaseRequests.id, seed.request))
  if (!existing) {
    await testDb.insert(schema.purchaseRequests).values({
      id: seed.request, code: `REP-${seed.request.toUpperCase()}`, worksiteId: IDS.wsBio, requesterId: IDS.jefe, requestType: "repuestos",
      status: seed.requestStatus ?? "approved", urgency: "high", deliveryMode: "directo_faena", createdAt: stamp, updatedAt: stamp,
    })
  }
  await testDb.insert(schema.purchaseRequestItems).values({
    id: seed.item, requestId: seed.request, productNameFree: seed.name, productId: seed.productId ?? null, quantity: seed.quantity ?? 1, status: seed.itemStatus,
    sortOrder: seed.sortOrder ?? 0, vehicleId: seed.workOrderId ? IDS.truckBio : null, workOrderId: seed.workOrderId, createdAt: stamp, updatedAt: stamp,
  })
}

async function insertOrder(input: {
  id: string; code: string; status?: string; deletedAt?: string; estimatedDelivery?: string | null
  lines: Array<{ id: string; requestItemId: string; quantity: number; received?: number; status?: string; productId?: string }>
}) {
  await testDb.insert(schema.purchaseOrders).values({
    id: input.id, code: input.code, worksiteId: IDS.wsBio, supplierId: "sup-parts", createdBy: IDS.jefe, status: input.status ?? "sent",
    deliveryMode: "directo_faena", estimatedDelivery: input.estimatedDelivery === undefined ? "2026-11-20" : input.estimatedDelivery,
    ...(input.deletedAt ? { deletedAt: input.deletedAt } : {}),
  })
  await testDb.insert(schema.purchaseOrderItems).values(input.lines.map((line) => ({
    id: line.id, purchaseOrderId: input.id, requestItemId: line.requestItemId, productNameFree: "línea", productId: line.productId ?? null, quantity: line.quantity,
    unitPrice: 1000, subtotal: 1000 * line.quantity, quantityReceived: line.received ?? 0, status: line.status ?? "issued",
  })))
}

async function insertRecord(input: { id: string; folio: string; workOrderId: string; status?: "vigente" | "anulado"; parts: Array<[number, string]> }) {
  await testDb.insert(schema.mantRecords).values({
    id: input.id, folio: input.folio, kind: "C", vehicleId: IDS.truckBio, equipmentSnapshot: SNAPSHOT, worksiteId: IDS.wsBio,
    reading: 120_000, unit: "km", workDate: "2026-11-03", registeredBy: IDS.mecBio, executorKind: "yo", executorUserId: IDS.mecBio,
    executorName: "Javier Roa", signedAt: "2026-11-03T16:00:00Z", receivedAt: "2026-11-03T16:00:00Z", workOrderId: input.workOrderId,
    status: input.status ?? "vigente",
  })
  await testDb.insert(schema.mantRecordCorrectives).values({
    recordId: input.id, workTypes: ["Mecánico"], oils: [], description: "Cambio de manguera", noParts: false, hours: 3, inWorkshop: false,
  })
  if (input.parts.length) {
    await testDb.insert(schema.mantRecordParts).values(input.parts.map(([quantity, description], index) => ({
      id: `${input.id}-p${index}`, recordId: input.id, quantity, description, sortOrder: index,
    })))
  }
}

const exists = async (workOrderId: string) => {
  const [row] = await testDb
    .select({ waiting: sql<boolean>`${partsPendingExistsSql(schema.mantWorkOrders.id)}` })
    .from(schema.mantWorkOrders)
    .where(eq(schema.mantWorkOrders.id, workOrderId))
  return row?.waiting === true
}

beforeAll(async () => {
  await migratePGlite(pg, "db/migrations")
  await seedMantFixtures(testDb)
  const now = new Date().toISOString()
  await testDb.insert(schema.suppliers).values({ id: "sup-parts", name: "Repuestos del Sur", rut: "76.000.111-1", isActive: true, createdAt: now, updatedAt: now })

  await insertOt(OT.taller, "en_ejecucion")
  await insertOt(OT.cerrada, "cerrada")
  await insertOt(OT.cancelada, "en_ejecucion", IDS.machineBio)
  await insertOt(OT.sinPedidos, "en_ejecucion", IDS.machineBio)
  await insertOt(OT.recibida, "en_ejecucion", IDS.machineBio)
  await insertOt(OT.anulada, "anulada")
  await insertOt(OT.oc, "en_ejecucion", IDS.machineBio)
  await insertOt(OT.borrador, "en_ejecucion", IDS.machineBio)
  await insertOt(OT.nota, "cerrada", IDS.machineBio)

  // OT en taller: una línea ya en una OC enviada (1 de 3 recibida en faena) y otra recién aprobada. La
  // solicitud de la segunda es más nueva: sale primero.
  await insertLine({ request: "req-a", item: "it-a1", itemStatus: "partially_received", workOrderId: OT.taller, name: "Filtro hidráulico", quantity: 3, requestedAt: "2026-11-03T10:00:00Z" })
  await insertOrder({ id: "po-a", code: "OC-2026-0100", estimatedDelivery: "2026-11-20", lines: [{ id: "poi-a1", requestItemId: "it-a1", quantity: 3, received: 1 }] })
  await insertLine({ request: "req-b", item: "it-b1", itemStatus: "approved", workOrderId: OT.taller, name: "Sello de pistón", quantity: 2, requestedAt: "2026-11-05T10:00:00Z" })
  // Otra OT, para comprobar que no se mezclan.
  await insertLine({ request: "req-x", item: "it-x1", itemStatus: "approved", workOrderId: OT.cerrada, name: "Bomba de agua" })

  // OT cerrada con líneas sin recibir: la sección las lista, pero el equipo ya salió.
  await insertLine({ request: "req-c", item: "it-c1", itemStatus: "in_purchase_order", workOrderId: OT.cerrada, name: "Correa" })

  // Solicitud cancelada después de vincularse: la anulación deja los ítems `rejected`.
  await insertLine({ request: "req-cancel", requestStatus: "cancelled", item: "it-cancel1", itemStatus: "rejected", workOrderId: OT.cancelada, name: "Termostato" })

  // Todo llegó a faena: ni siquiera una solicitud `closed` con ítems entregados cuenta.
  await insertLine({ request: "req-rec", requestStatus: "closed", item: "it-rec1", itemStatus: "received", workOrderId: OT.recibida, name: "Empaquetadura" })
  await insertLine({ request: "req-rec", item: "it-rec2", itemStatus: "delivered", workOrderId: OT.recibida, name: "Perno" })
  await insertLine({ request: "req-rec", item: "it-rec3", itemStatus: "rejected", workOrderId: OT.recibida, name: "Tuerca" })

  // OC anulada, OC eliminada y línea de OC anulada: la línea de la solicitud sigue ahí, sin OC.
  await insertLine({ request: "req-oc", item: "it-oc1", itemStatus: "pending_purchase", workOrderId: OT.oc, name: "Retén", sortOrder: 0 })
  await insertLine({ request: "req-oc", item: "it-oc2", itemStatus: "pending_purchase", workOrderId: OT.oc, name: "Junta", sortOrder: 1 })
  await insertLine({ request: "req-oc", item: "it-oc3", itemStatus: "pending_purchase", workOrderId: OT.oc, name: "Rodamiento", sortOrder: 2 })
  await insertOrder({ id: "po-cancelled", code: "OC-2026-0101", status: "cancelled", lines: [{ id: "poi-oc1", requestItemId: "it-oc1", quantity: 1, received: 1 }] })
  await insertOrder({ id: "po-deleted", code: "OC-2026-0102", status: "sent", deletedAt: "2026-11-06T10:00:00Z", lines: [{ id: "poi-oc2", requestItemId: "it-oc2", quantity: 1, received: 1 }] })
  await insertOrder({ id: "po-line", code: "OC-2026-0103", status: "sent", estimatedDelivery: null, lines: [{ id: "poi-oc3", requestItemId: "it-oc3", quantity: 1, received: 1, status: "cancelled" }] })

  // Sólo un borrador vinculado: todavía no es un pedido (decisión 2026-11-07).
  await insertLine({ request: "req-draft", requestStatus: "draft", item: "it-draft1", itemStatus: "draft", workOrderId: OT.borrador, name: "Filtro de aire" })

  // SIM-OT-6: una compra que nació de una línea de nota de pedido dice de cuál; la otra, pedida directo, no.
  await testDb.insert(schema.mantPartsNotes).values({
    id: "np-ot-nota", code: "NP-2026-9001", workOrderId: OT.nota, vehicleId: IDS.machineBio, worksiteId: IDS.wsBio, requestedByUserId: IDS.jefe, status: "en_gestion",
  })
  await testDb.insert(schema.mantPartsNoteItems).values({ id: "npi-ot-nota", noteId: "np-ot-nota", description: "Correa del ventilador", quantity: 1, sortOrder: 0, resolution: "en_compra", resolvedByUserId: IDS.jefe, resolvedAt: "2026-11-03T10:00:00Z" })
  await insertLine({ request: "req-nota", item: "it-nota1", itemStatus: "approved", workOrderId: OT.nota, name: "Correa del ventilador", sortOrder: 0 })
  await testDb.update(schema.purchaseRequestItems).set({ partsNoteItemId: "npi-ot-nota" }).where(eq(schema.purchaseRequestItems.id, "it-nota1"))
  await insertLine({ request: "req-directa", item: "it-directa1", itemStatus: "approved", workOrderId: OT.nota, name: "Grasa", sortOrder: 0, requestedAt: "2026-11-02T10:00:00Z" })

  // Lo que el mecánico declaró usar en los registros enlazados a la OT en taller.
  await insertRecord({ id: "rec-1", folio: "MC-BIO-0100", workOrderId: OT.taller, parts: [[2, "Manguera hidráulica 1/2"], [1, "Abrazadera"]] })
  await insertRecord({ id: "rec-2", folio: "MC-BIO-0101", workOrderId: OT.taller, parts: [[4, "Perno M12"]] })
  await insertRecord({ id: "rec-void", folio: "MC-BIO-0102", workOrderId: OT.taller, status: "anulado", parts: [[9, "Repuesto de un registro anulado"]] })
})

describe("loadWorkOrderPartsRequests", () => {
  it("lista las líneas pedidas para la OT con su OC activa, entrega estimada y cantidad recibida en faena", async () => {
    const rows = await loadWorkOrderPartsRequests(OT.taller)
    // Más reciente primero; la de otra OT no se cuela.
    expect(rows.map((row) => row.itemId)).toEqual(["it-b1", "it-a1"])
    expect(rows[0]).toMatchObject({
      requestId: "req-b", requestCode: "REP-REQ-B", requestStatus: "approved", description: "Sello de pistón", quantity: 2, unitOfMeasure: "unidad",
      itemStatus: "approved", itemStatusLabel: "Aprobado", orderId: null, orderCode: null, orderStatus: null, estimatedDelivery: null, quantityReceived: 0,
    })
    expect(rows[1]).toMatchObject({
      requestId: "req-a", requestCode: "REP-REQ-A", description: "Filtro hidráulico", quantity: 3, itemStatus: "partially_received",
      orderId: "po-a", orderCode: "OC-2026-0100", orderStatus: "sent", estimatedDelivery: "2026-11-20", quantityReceived: 1,
    })
    expect(rows[1]?.itemStatusLabel).not.toBe("partially_received")
    expect(new Date(rows[0]!.requestedAt).toISOString()).toBe("2026-11-05T10:00:00.000Z")
  })

  it("SIM-OT-6: expone de qué línea y nota de pedido nació cada compra; una compra directa no trae vínculo", async () => {
    const rows = await loadWorkOrderPartsRequests(OT.nota)
    expect(rows.find((row) => row.itemId === "it-nota1")).toMatchObject({ partsNoteItemId: "npi-ot-nota", partsNoteCode: "NP-2026-9001" })
    expect(rows.find((row) => row.itemId === "it-directa1")).toMatchObject({ partsNoteItemId: null, partsNoteCode: null })
    // El vínculo no duplica filas.
    expect(rows).toHaveLength(2)
  })

  it("una OT sin pedidos devuelve una lista vacía", async () => {
    expect(await loadWorkOrderPartsRequests(OT.sinPedidos)).toEqual([])
  })

  it("ignora las líneas de OC anuladas y las OC eliminadas (deleted_at)", async () => {
    const rows = await loadWorkOrderPartsRequests(OT.oc)
    expect(rows.map((row) => row.itemId)).toEqual(["it-oc1", "it-oc2", "it-oc3"])
    for (const row of rows) {
      expect(row).toMatchObject({ orderId: null, orderCode: null, orderStatus: null, estimatedDelivery: null, quantityReceived: 0 })
    }
  })
})

describe("isWaitingParts", () => {
  const row = (itemStatus: string, requestStatus = "approved") => ({ itemStatus, requestStatus })

  it("recibido/entregado/rechazado no cuentan; in_purchase_order sí", () => {
    for (const status of ["received", "partially_delivered", "delivered", "rejected"]) {
      expect(isWaitingParts("en_ejecucion", [row(status)]), status).toBe(false)
    }
    for (const status of PARTS_PENDING_ITEM_STATUSES) {
      expect(isWaitingParts("en_ejecucion", [row(status)]), status).toBe(true)
    }
    expect(isWaitingParts("en_ejecucion", [row("in_purchase_order")])).toBe(true)
    // Una sola línea pendiente basta, aunque las demás ya hayan llegado.
    expect(isWaitingParts("en_ejecucion", [row("received"), row("purchased")])).toBe(true)
    expect(isWaitingParts("en_ejecucion", [])).toBe(false)
  })

  it("un borrador todavía no es un pedido: no deja la OT esperando repuesto", () => {
    expect(isWaitingParts("en_ejecucion", [row("draft", "draft")])).toBe(false)
    expect(PARTS_PENDING_ITEM_STATUSES).not.toContain("draft")
  })

  it("una solicitud cancelada o rechazada no cuenta aunque su ítem no esté rechazado", () => {
    expect(isWaitingParts("en_ejecucion", [row("approved", "cancelled")])).toBe(false)
    expect(isWaitingParts("en_ejecucion", [row("requested", "rejected")])).toBe(false)
  })

  it("una OT cerrada no se marca esperando repuesto aunque tenga líneas sin recibir", async () => {
    expect(isWaitingParts("cerrada", [row("in_purchase_order")])).toBe(false)
    expect(isWaitingParts("anulada", [row("in_purchase_order")])).toBe(false)
    for (const status of ["solicitada", "asignada", "en_ejecucion", "trabajo_terminado", "recepcionada"] as const) {
      expect(isWaitingParts(status, [row("in_purchase_order")]), status).toBe(true)
    }
    // La sección de la OT sí las lista: ver lo pedido no depende de que siga abierta.
    const detail = await loadWorkOrderDetail(VIEWER, OT.cerrada)
    expect(detail?.partsRequests.map((line) => line.itemId).sort()).toEqual(["it-c1", "it-x1"])
    expect(detail?.waitingParts).toBe(false)
  })

  it("una OT con sólo un borrador lo lista, pero no espera repuesto", async () => {
    const rows = await loadWorkOrderPartsRequests(OT.borrador)
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ itemStatus: "draft", description: "Filtro de aire" })
    expect(await exists(OT.borrador)).toBe(false)
    expect((await loadWorkOrderDetail(VIEWER, OT.borrador))?.waitingParts).toBe(false)
  })

  it("una solicitud cancelada no deja a la OT esperando repuesto", async () => {
    const rows = await loadWorkOrderPartsRequests(OT.cancelada)
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ itemStatus: "rejected", requestStatus: "cancelled" })
    expect(isWaitingParts("en_ejecucion", rows)).toBe(false)
    expect(await exists(OT.cancelada)).toBe(false)
    expect((await loadWorkOrderDetail(VIEWER, OT.cancelada))?.waitingParts).toBe(false)
  })
})

describe("partsPendingExistsSql", () => {
  it("coincide con isWaitingParts sobre las mismas filas", async () => {
    for (const id of Object.values(OT)) {
      const rows = await loadWorkOrderPartsRequests(id)
      expect(await exists(id), id).toBe(isWaitingParts("en_ejecucion", rows))
    }
    expect(await exists(OT.taller)).toBe(true)
    expect(await exists(OT.recibida)).toBe(false)
    expect(await exists(OT.sinPedidos)).toBe(false)
  })

  it("una línea cuya OC se anuló o se eliminó sigue pendiente: lo que cuenta es el estado del ítem", async () => {
    expect(await exists(OT.oc)).toBe(true)
  })
})

describe("loadWorkOrderDetail", () => {
  it("trae partsRequests y waitingParts de una OT abierta con líneas sin recibir", async () => {
    const detail = await loadWorkOrderDetail(VIEWER, OT.taller)
    expect(detail?.partsRequests.map((line) => line.requestCode)).toEqual(["REP-REQ-B", "REP-REQ-A"])
    expect(detail?.waitingParts).toBe(true)
  })

  it("una OT sin pedidos no espera nada y devuelve listas vacías", async () => {
    const detail = await loadWorkOrderDetail(VIEWER, OT.sinPedidos)
    expect(detail).toMatchObject({ partsRequests: [], partsUsed: [], waitingParts: false })
  })

  it("una OT con todo recibido o rechazado no espera repuesto", async () => {
    expect((await loadWorkOrderDetail(VIEWER, OT.recibida))?.waitingParts).toBe(false)
  })

  it("partsUsed aplana los repuestos de los registros enlazados y deja fuera los anulados", async () => {
    const detail = await loadWorkOrderDetail(VIEWER, OT.taller)
    expect(detail?.partsUsed).toEqual([
      { recordId: "rec-1", recordFolio: "MC-BIO-0100", quantity: 2, description: "Manguera hidráulica 1/2" },
      { recordId: "rec-1", recordFolio: "MC-BIO-0100", quantity: 1, description: "Abrazadera" },
      { recordId: "rec-2", recordFolio: "MC-BIO-0101", quantity: 4, description: "Perno M12" },
    ])
  })
})

describe("la lista y la cifra global usan el mismo predicado", () => {
  it("listWorkOrders marca waitingParts y ?repuestos=pendientes deja sólo esas", async () => {
    const base = { tab: "abiertas" as const, page: 1, pageSize: 50 }
    const all = await listWorkOrders(VIEWER, base)
    const waiting = new Map(all.rows.map((row) => [row.id, row.waitingParts]))
    // Abiertas con alguna línea pendiente: la de taller y la de OC anuladas. La cerrada no está en «abiertas».
    expect(waiting.get(OT.taller)).toBe(true)
    expect(waiting.get(OT.oc)).toBe(true)
    expect(waiting.get(OT.cancelada)).toBe(false)
    expect(waiting.get(OT.recibida)).toBe(false)
    expect(waiting.get(OT.sinPedidos)).toBe(false)
    expect(waiting.has(OT.cerrada)).toBe(false)

    const filtered = await listWorkOrders(VIEWER, { ...base, partsPending: true })
    expect(filtered.rows.map((row) => row.id).sort()).toEqual([OT.oc, OT.taller])
    expect(filtered.rows.every((row) => row.waitingParts)).toBe(true)
    expect(filtered.total).toBe(2)
    expect(filtered.counts.abiertas).toBe(2)

    // La OT cerrada tiene una línea pendiente, pero cerrada no espera repuesto: el filtro no la trae en ninguna pestaña.
    const closed = await listWorkOrders(VIEWER, { ...base, tab: "cerrada", partsPending: true })
    expect(closed.rows).toEqual([])
    const closedUnfiltered = await listWorkOrders(VIEWER, { ...base, tab: "cerrada" })
    expect(closedUnfiltered.rows.find((row) => row.id === OT.cerrada)?.waitingParts).toBe(false)
  })

  it("el Excel comparte el filtro: workOrdersWhere con partsPending trae las mismas OT que la lista", async () => {
    const { workOrdersWhere } = await import("@/lib/services/mantencion/work-orders/query")
    const ids = async (partsPending?: boolean) => (await testDb.select({ id: schema.mantWorkOrders.id }).from(schema.mantWorkOrders)
      .where(workOrdersWhere(VIEWER, { tab: "abiertas", partsPending }))).map((row) => row.id).sort()
    expect(await ids(true)).toEqual([OT.oc, OT.taller])
    expect((await ids(false)).length).toBeGreaterThan(2)
  })

  it("waitingParts cuenta sólo OT abiertas con alguna línea de repuesto sin recibir", async () => {
    const metrics = await getWorkOrderGlobalMetrics("all")
    expect(metrics.waitingParts).toBe(2)
    expect(await getWorkOrderGlobalMetrics([IDS.wsCho])).toMatchObject({ openCount: 0, waitingParts: 0 })
  })
})

/**
 * Identidad del repuesto (catálogo de repuestos, 2026-11-09). Va al final y con su
 * propia OT: las pruebas de arriba cuentan las OT que esperan repuesto.
 */
describe("loadWorkOrderPartsRequests: identidad del producto", () => {
  const OT_CATALOGO = "ot-parts-catalogo"

  beforeAll(async () => {
    await insertOt(OT_CATALOGO, "en_ejecucion")
    await testDb.insert(schema.productCategories).values({ id: "cat-parts-id", name: "Repuestos (OT)", slug: "repuestos-ot", isEpp: false, requiresPrevencion: false, sortOrder: 1 })
    await testDb.insert(schema.products).values([
      { id: "prod-parts-rpt", sku: "RPT-901", name: "Filtro hidráulico", categoryId: "cat-parts-id", unitOfMeasure: "unidad", isSparePart: true, partNumber: "HF-35", partBrand: "Donaldson" },
      { id: "prod-parts-srv", sku: "SRV-901", name: "Alineación", categoryId: "cat-parts-id", unitOfMeasure: "unidad", isService: true },
    ])
    // Catalogado desde la solicitud.
    await insertLine({ request: "req-id-a", item: "it-id-a", itemStatus: "approved", workOrderId: OT_CATALOGO, name: null, productId: "prod-parts-rpt", sortOrder: 0 })
    // Texto libre.
    await insertLine({ request: "req-id-a", item: "it-id-b", itemStatus: "approved", workOrderId: OT_CATALOGO, name: "Sello de pistón", sortOrder: 1 })
    // Texto libre que Compras catalogó al armar la OC: el producto está sólo en la línea de OC.
    await insertLine({ request: "req-id-a", item: "it-id-c", itemStatus: "purchased", workOrderId: OT_CATALOGO, name: "filtro hidráulico", sortOrder: 2 })
    await insertOrder({ id: "po-id-c", code: "OC-2026-0900", lines: [{ id: "poi-id-c", requestItemId: "it-id-c", quantity: 1, productId: "prod-parts-rpt" }] })
    // El mismo caso pero con la OC anulada: ese catálogo ya no cuenta.
    await insertLine({ request: "req-id-a", item: "it-id-d", itemStatus: "pending_purchase", workOrderId: OT_CATALOGO, name: "filtro hidráulico", sortOrder: 3 })
    await insertOrder({ id: "po-id-d", code: "OC-2026-0901", status: "cancelled", lines: [{ id: "poi-id-d", requestItemId: "it-id-d", quantity: 1, productId: "prod-parts-rpt" }] })
    // Un servicio de catálogo: tiene SKU pero no ficha de repuesto.
    await insertLine({ request: "req-id-a", item: "it-id-e", itemStatus: "approved", workOrderId: OT_CATALOGO, name: null, productId: "prod-parts-srv", sortOrder: 4 })
  })

  it("trae producto, SKU, N° de parte y si es repuesto de catálogo; el texto libre no trae nada de eso", async () => {
    const byItem = new Map((await loadWorkOrderPartsRequests(OT_CATALOGO)).map((row) => [row.itemId, row]))

    expect(byItem.get("it-id-a")).toMatchObject({ description: "Filtro hidráulico", productId: "prod-parts-rpt", sku: "RPT-901", partNumber: "HF-35", isSparePart: true })
    expect(byItem.get("it-id-b")).toMatchObject({ description: "Sello de pistón", productId: null, sku: null, partNumber: null, isSparePart: false })
    expect(byItem.get("it-id-e")).toMatchObject({ description: "Alineación", productId: "prod-parts-srv", sku: "SRV-901", partNumber: null, isSparePart: false })
  })

  it("un texto libre catalogado en la OC toma el repuesto de la línea de OC, siempre que esa OC cuente", async () => {
    const byItem = new Map((await loadWorkOrderPartsRequests(OT_CATALOGO)).map((row) => [row.itemId, row]))

    expect(byItem.get("it-id-c")).toMatchObject({ orderCode: "OC-2026-0900", productId: "prod-parts-rpt", sku: "RPT-901", isSparePart: true })
    expect(byItem.get("it-id-d")).toMatchObject({ orderCode: null, productId: null, sku: null, isSparePart: false })
  })
})

/**
 * Qué espera la OT (M4, MEC-VOC-1): la etapa de la línea menos avanzada y desde cuándo se pidió. Sale de las MISMAS líneas
 * pendientes que `partsPendingExistsSql` (una sola definición de «pendiente») y la regla sobre las filas ya leídas
 * (`partsWaitOf`) tiene que decir lo mismo. Va al final y con sus propias OT: las pruebas de arriba cuentan las OT que esperan.
 */
describe("qué espera la OT: etapa y desde cuándo (M4)", () => {
  const OT_COMPRA = "ot-parts-compra"
  const OT_PARTE = "ot-parts-parte"

  beforeAll(async () => {
    await pg.exec("set time zone 'UTC'")
    await insertOt(OT_COMPRA, "en_ejecucion", IDS.machineBio)
    await insertOt(OT_PARTE, "en_ejecucion", IDS.machineBio)
    // La orden de compra ya salió para una línea y a la otra le llegó una parte: lo menos avanzado es «en compra», y la solicitud
    // más antigua es la del 10.
    await insertLine({ request: "req-w-a", requestedAt: "2026-11-10T10:00:00Z", item: "it-w-a1", itemStatus: "in_purchase_order", workOrderId: OT_COMPRA, name: "Manguera" })
    await insertLine({ request: "req-w-b", requestedAt: "2026-11-12T10:00:00Z", item: "it-w-b1", itemStatus: "partially_received", workOrderId: OT_COMPRA, name: "Abrazadera" })
    // Sólo llegó una parte. La solicitud se hizo a las 22:30 del 20 en Chile (01:30 UTC del 21): el día civil es el 20.
    await insertLine({ request: "req-w-c", requestedAt: "2026-11-21T01:30:00Z", item: "it-w-c1", itemStatus: "partially_received", workOrderId: OT_PARTE, name: "Filtro" })
  })

  const waitSql = async (workOrderId: string) => {
    const [row] = await testDb
      .select({ rank: partsPendingRankSql(schema.mantWorkOrders.id), since: partsPendingSinceSql(schema.mantWorkOrders.id) })
      .from(schema.mantWorkOrders)
      .where(eq(schema.mantWorkOrders.id, workOrderId))
    return partsWaitFromSql(row?.rank, row?.since)
  }

  it("la etapa es la de la línea menos avanzada y la fecha, la de la solicitud más antigua que sigue pendiente (día civil de Chile)", async () => {
    expect(await waitSql(OT.taller)).toEqual({ stage: "pedido", since: "2026-11-03" })
    expect(await waitSql(OT.oc)).toEqual({ stage: "pedido", since: "2026-11-03" })
    expect(await waitSql(OT_COMPRA)).toEqual({ stage: "en_compra", since: "2026-11-10" })
    expect(await waitSql(OT_PARTE)).toEqual({ stage: "llego_parte", since: "2026-11-20" })
  })

  it("sin líneas pendientes no espera nada: borrador, cancelada, todo recibido y sin pedidos", async () => {
    for (const id of [OT.borrador, OT.cancelada, OT.recibida, OT.sinPedidos]) expect(await waitSql(id), id).toBeNull()
  })

  it("las tres cifras salen de las mismas líneas: hay etapa si y sólo si «existe una línea pendiente», y la regla sobre las filas ya leídas dice lo mismo", async () => {
    for (const id of [...Object.values(OT), OT_COMPRA, OT_PARTE]) {
      const rows = await loadWorkOrderPartsRequests(id)
      // La consulta no mira el estado de la OT (quien la usa lo combina con «abierta»): la regla sobre las filas, mirada como abierta, dice lo mismo.
      expect(await waitSql(id), id).toEqual(partsWaitOf("en_ejecucion", rows))
      expect((await waitSql(id)) !== null, id).toBe(await exists(id))
    }
  })

  it("una OT cerrada no espera aunque la consulta vea líneas sin recibir: la regla sobre las filas la deja en nulo", async () => {
    const rows = await loadWorkOrderPartsRequests(OT.cerrada)
    expect(partsWaitOf("cerrada", rows)).toBeNull()
    expect(partsWaitOf("anulada", rows)).toBeNull()
  })

  it("la lista y la ficha dicen qué espera cada OT; las que no esperan, nada", async () => {
    const list = await listWorkOrders(VIEWER, { tab: "abiertas", page: 1, pageSize: 50 })
    const wait = new Map(list.rows.map((row) => [row.id, row.partsWait]))
    expect(wait.get(OT.taller)).toEqual({ stage: "pedido", since: "2026-11-03" })
    expect(wait.get(OT_COMPRA)).toEqual({ stage: "en_compra", since: "2026-11-10" })
    expect(wait.get(OT_PARTE)).toEqual({ stage: "llego_parte", since: "2026-11-20" })
    for (const id of [OT.cancelada, OT.recibida, OT.sinPedidos, OT.borrador]) expect(wait.get(id), id).toBeNull()
    // Lo que dice la etapa y lo que dice `waitingParts` no se contradicen.
    for (const row of list.rows) expect(row.partsWait !== null, row.id).toBe(row.waitingParts)

    const detail = await loadWorkOrderDetail(VIEWER, OT_COMPRA)
    expect(detail).toMatchObject({ waitingParts: true, partsWait: { stage: "en_compra", since: "2026-11-10" } })
    expect((await loadWorkOrderDetail(VIEWER, OT.recibida))?.partsWait).toBeNull()
    // Una OT cerrada con líneas sin recibir no espera.
    expect((await loadWorkOrderDetail(VIEWER, OT.cerrada))?.partsWait).toBeNull()
  })
})

describe("loadWorkOrderLinkedWork: lo que propone la salida (SIM-OT-5)", () => {
  it("trae la descripción de cada correctiva y resume sólo los registros vigentes", async () => {
    const linked = await loadWorkOrderLinkedWork(OT.taller)
    expect(linked.find((record) => record.id === "rec-1")).toMatchObject({ description: "Cambio de manguera", hours: 3, voided: false })
    // rec-void (anulado) y las dos vigentes comparten texto: la propuesta no lo repite ni suma las horas del anulado.
    expect(summarizeLinkedWork(linked)).toEqual({ workPerformed: "Cambio de manguera", laborHours: 6 })
  })
})
