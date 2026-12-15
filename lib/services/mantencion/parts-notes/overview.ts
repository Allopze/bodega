import { and, asc, desc, eq, gte, inArray, isNull, ne, notInArray, or, sql } from "drizzle-orm"
import { db } from "@/db"
import {
  fuelVehicles, mantPartsNoteEvents, mantPartsNoteItems, mantPartsNotes, mantRecordParts, mantRecords, mantWorkOrders, purchaseOrders, worksites,
} from "@/db/schema"
import { PARTS_NOTE_CLOSED_STATUSES, type CatalogPartsAvailable, type CatalogPartsNote, type PartsNoteStatus } from "@/lib/mantencion/contracts"
import type { MantViewer } from "../access"
import { listAvailableForWorkOrders } from "../parts/reads"
import type { RecordPartSource, RecordPartStockStatus, WorkOrderPartsOverview } from "../parts/types"
import { canSeeWorkOrder, workOrderVisibility } from "../work-orders/access"
import { isImportedClosedNote, loadLineStates, type NoteLineState } from "./lines"

/**
 * Notas de pedido (NP) y repuestos de una o varias OT, en la forma que comparten la
 * sección «Repuestos» de la OT (web) y el catálogo del teléfono. Pocas consultas para
 * TODAS las OT que se piden (nunca una por OT ni por línea).
 */

const iso = (value: string) => new Date(value).toISOString()

/** Lo que hace falta de una NP para armar su entrada del catálogo: sus líneas se leen aparte, todas juntas. */
interface NoteHead {
  id: string
  code: string
  status: string
  /** Folio de CHOME ERP si la nota se importó (ver `isImportedClosedNote`). */
  externalRef?: string | null
  workOrderId: string | null
  equipmentStopped: boolean
  createdAt: string
}

/** Estados de una OC que aún espera entrega: enviada o con recepción parcial. Borrador, recibida, cerrada y cancelada no prometen nada. */
export const ORDER_PENDING_STATUSES = ["sent", "partially_office_received", "office_received", "partially_received"] as const
const PLAIN_DATE = /^\d{4}-\d{2}-\d{2}$/

/**
 * Desde cuándo está cada nota en su estado: el momento de su último evento (`mant_parts_note_events`, append-only; el último
 * evento dice el estado actual). El máximo de `created_at` es el de mayor `seq`: el tiempo no retrocede.
 */
async function loadStatusSince(noteIds: readonly string[]): Promise<Map<string, string>> {
  const rows = await db
    .select({ noteId: mantPartsNoteEvents.noteId, at: sql<string>`max(${mantPartsNoteEvents.createdAt})` })
    .from(mantPartsNoteEvents)
    .where(inArray(mantPartsNoteEvents.noteId, [...noteIds]))
    .groupBy(mantPartsNoteEvents.noteId)
  return new Map(rows.map((row) => [row.noteId, iso(row.at)]))
}

/**
 * La entrega estimada de lo que aún no llega: la fecha más próxima de las OC vivas que compran líneas de la nota y todavía no
 * llegaron completas. `purchase_orders.estimated_delivery` es texto libre: sólo cuenta si es una fecha `YYYY-MM-DD`. Sin OC
 * con fecha (la compra aún no se emite, o se emitió sin fecha) no hay dato: la app no inventa uno.
 */
async function loadEstimatedDelivery(pendingOrderIdsByNote: ReadonlyMap<string, readonly string[]>): Promise<Map<string, string>> {
  const orderIds = [...new Set([...pendingOrderIdsByNote.values()].flat())]
  const result = new Map<string, string>()
  if (orderIds.length === 0) return result
  const orders = await db
    .select({ id: purchaseOrders.id, estimatedDelivery: purchaseOrders.estimatedDelivery })
    .from(purchaseOrders)
    .where(and(inArray(purchaseOrders.id, orderIds), isNull(purchaseOrders.deletedAt), inArray(purchaseOrders.status, [...ORDER_PENDING_STATUSES])))
  const dateOf = new Map(orders.flatMap((order) => (order.estimatedDelivery && PLAIN_DATE.test(order.estimatedDelivery) ? [[order.id, order.estimatedDelivery] as const] : [])))
  for (const [noteId, ids] of pendingOrderIdsByNote) {
    const dates = ids.flatMap((id) => dateOf.get(id) ?? []).sort()
    if (dates[0]) result.set(noteId, dates[0])
  }
  return result
}

/**
 * La entrega estimada de cada nota a partir de sus líneas y de su estado calculado (`loadLineStates`): una sola cuenta para la
 * app del mecánico, la ficha de la nota y la fila de seguimiento de «Mis pendientes» (M13). Cuentan las líneas que aún esperan lo
 * comprado (ni rechazadas ni llegadas completas); sus OC vivas dan la fecha más próxima. Una nota sin fecha no entra en el mapa.
 */
export async function estimatedDeliveryOfNotes(
  lines: ReadonlyArray<{ id: string; noteId: string; quantity: number }>,
  states: ReadonlyMap<string, NoteLineState>,
): Promise<Map<string, string>> {
  const pendingOrderIds = new Map<string, string[]>()
  for (const line of lines) {
    const state = states.get(line.id)!
    if (state.stage === "rechazado" || state.arrived >= line.quantity) continue
    const orderIds = state.purchases.flatMap((purchase) => purchase.orderId ?? [])
    if (orderIds.length > 0) pendingOrderIds.set(line.noteId, [...(pendingOrderIds.get(line.noteId) ?? []), ...orderIds])
  }
  return loadEstimatedDelivery(pendingOrderIds)
}

/** Cada NP con su entrada de catálogo (líneas con etapa, llegado y usado), en pocas consultas para todas a la vez. */
async function withLines<T extends NoteHead>(notes: readonly T[]): Promise<Array<{ note: T; entry: CatalogPartsNote }>> {
  if (notes.length === 0) return []
  const items = await db
    .select()
    .from(mantPartsNoteItems)
    .where(inArray(mantPartsNoteItems.noteId, notes.map((note) => note.id)))
    .orderBy(asc(mantPartsNoteItems.noteId), asc(mantPartsNoteItems.sortOrder))
  const noteById = new Map(notes.map((note) => [note.id, note]))
  const states = await loadLineStates(items.map((item) => {
    const note = noteById.get(item.noteId)!
    return {
      id: item.id, noteId: item.noteId, workOrderId: note.workOrderId, productId: item.productId, resolution: item.resolution, sortOrder: item.sortOrder,
      noteCreatedAt: note.createdAt, quantity: Number(item.quantity), importedClosed: isImportedClosedNote(note),
    }
  }))

  const [statusSince, estimatedDelivery] = await Promise.all([
    loadStatusSince(notes.map((note) => note.id)),
    estimatedDeliveryOfNotes(items.map((item) => ({ id: item.id, noteId: item.noteId, quantity: Number(item.quantity) })), states),
  ])

  return notes.map((note) => {
    const lines = items.filter((item) => item.noteId === note.id).map((item) => {
      const state = states.get(item.id)!
      return {
        id: item.id,
        description: item.description,
        quantity: Number(item.quantity),
        unit: item.unitOfMeasure,
        partNumber: item.partNumber,
        stage: state.stage,
        arrived: state.arrived,
        used: state.used,
        rejectionReason: item.resolution === "rechazada" ? item.resolutionReason : null,
      }
    })
    const entry: CatalogPartsNote = {
      id: note.id,
      code: note.code,
      status: note.status as PartsNoteStatus,
      equipmentStopped: note.equipmentStopped,
      createdAt: iso(note.createdAt),
      statusSince: statusSince.get(note.id) ?? iso(note.createdAt),
      estimatedDelivery: estimatedDelivery.get(note.id) ?? null,
      lines,
    }
    return { note, entry }
  })
}

/** La entrega estimada de esas notas (`estimatedDeliveryOfNotes`), por id de nota; las que no tienen fecha no aparecen. */
export async function loadEstimatedDeliveryByNote(noteIds: readonly string[]): Promise<Map<string, string>> {
  if (noteIds.length === 0) return new Map()
  const notes = await db
    .select({
      id: mantPartsNotes.id,
      code: mantPartsNotes.code,
      status: mantPartsNotes.status,
      externalRef: mantPartsNotes.externalRef,
      workOrderId: mantPartsNotes.workOrderId,
      equipmentStopped: mantPartsNotes.equipmentStopped,
      createdAt: mantPartsNotes.createdAt,
    })
    .from(mantPartsNotes)
    .where(inArray(mantPartsNotes.id, [...noteIds]))
  return new Map((await withLines(notes)).flatMap(({ note, entry }) => (entry.estimatedDelivery ? [[note.id, entry.estimatedDelivery] as const] : [])))
}

/**
 * Las NP de las OT indicadas con sus líneas ya calculadas (etapa, llegado, usado).
 * El catálogo del teléfono excluye las anuladas; la OT web las muestra con su estado.
 */
export async function loadPartsNotesForWorkOrders(workOrderIds: readonly string[], options: { includeVoided: boolean }): Promise<Map<string, CatalogPartsNote[]>> {
  const byWorkOrder = new Map<string, CatalogPartsNote[]>()
  if (workOrderIds.length === 0) return byWorkOrder
  const notes = await db
    .select({
      id: mantPartsNotes.id,
      code: mantPartsNotes.code,
      status: mantPartsNotes.status,
      externalRef: mantPartsNotes.externalRef,
      workOrderId: mantPartsNotes.workOrderId,
      equipmentStopped: mantPartsNotes.equipmentStopped,
      createdAt: mantPartsNotes.createdAt,
    })
    .from(mantPartsNotes)
    .where(and(inArray(mantPartsNotes.workOrderId, [...workOrderIds]), options.includeVoided ? undefined : ne(mantPartsNotes.status, "anulada")))
    .orderBy(asc(mantPartsNotes.createdAt), asc(mantPartsNotes.id))

  for (const { note, entry } of await withLines(notes)) {
    // Sólo las NP con OT entran en el mapa por OT: la consulta ya filtra por ellas; el guard es para el tipo.
    if (!note.workOrderId) continue
    byWorkOrder.set(note.workOrderId, [...(byWorkOrder.get(note.workOrderId) ?? []), entry])
  }
  return byWorkOrder
}

/** Cuántas notas propias baja el catálogo como máximo: un tope de seguridad, las más nuevas primero. */
export const OWN_PARTS_NOTES_LIMIT = 150
/** Las cerradas, rechazadas y anuladas se conservan este tiempo en el teléfono («Mis notas»). */
export const OWN_PARTS_NOTES_CLOSED_DAYS = 30

/**
 * Mis notas de pedido (con y sin OT) para el catálogo del teléfono: SÓLO las que pidió `userId`
 * (`requested_by_user_id`), las abiertas y las cerradas, rechazadas o anuladas de los últimos 30 días. Cada una trae su
 * faena, su OT y equipo si los hay, la urgencia, la observación y el motivo de «En espera» o «Anulada»; sus líneas, lo
 * mismo que las de la OT (etapa, llegado, usado y motivo del rechazo).
 */
export async function loadOwnPartsNotes(userId: string, now: number = Date.now()): Promise<CatalogPartsNote[]> {
  const since = new Date(now - OWN_PARTS_NOTES_CLOSED_DAYS * 86_400_000).toISOString()
  const notes = await db
    .select({
      id: mantPartsNotes.id,
      code: mantPartsNotes.code,
      status: mantPartsNotes.status,
      externalRef: mantPartsNotes.externalRef,
      workOrderId: mantPartsNotes.workOrderId,
      equipmentStopped: mantPartsNotes.equipmentStopped,
      createdAt: mantPartsNotes.createdAt,
      updatedAt: mantPartsNotes.updatedAt,
      clientOpId: mantPartsNotes.clientOpId,
      urgent: mantPartsNotes.urgent,
      notes: mantPartsNotes.notes,
      holdReason: mantPartsNotes.holdReason,
      voidReason: mantPartsNotes.voidReason,
      worksiteId: mantPartsNotes.worksiteId,
      worksiteName: worksites.name,
      workOrderFolio: mantWorkOrders.folio,
      snapshot: mantWorkOrders.equipmentSnapshot,
    })
    .from(mantPartsNotes)
    .innerJoin(worksites, eq(worksites.id, mantPartsNotes.worksiteId))
    .leftJoin(mantWorkOrders, eq(mantWorkOrders.id, mantPartsNotes.workOrderId))
    .where(and(
      eq(mantPartsNotes.requestedByUserId, userId),
      or(notInArray(mantPartsNotes.status, [...PARTS_NOTE_CLOSED_STATUSES]), gte(mantPartsNotes.updatedAt, since)),
    ))
    .orderBy(desc(mantPartsNotes.createdAt), desc(mantPartsNotes.id))
    .limit(OWN_PARTS_NOTES_LIMIT)

  return (await withLines(notes)).map(({ note, entry }): CatalogPartsNote => ({
    ...entry,
    clientOpId: note.clientOpId,
    urgent: note.urgent,
    notes: note.notes,
    statusReason: note.status === "en_espera" ? note.holdReason : note.status === "anulada" ? note.voidReason : null,
    worksiteId: note.worksiteId,
    worksiteName: note.worksiteName,
    workOrderId: note.workOrderId,
    workOrderFolio: note.workOrderFolio,
    equipmentCode: note.snapshot?.code ?? null,
    equipmentPlate: note.snapshot?.plate ?? null,
    updatedAt: iso(note.updatedAt),
  }))
}

/** Lo que el catálogo del teléfono agrega a cada OT: sus NP no anuladas y los repuestos reservados sin usar. */
export async function loadCatalogPartsForWorkOrders(workOrderIds: readonly string[]): Promise<{
  notes: Map<string, CatalogPartsNote[]>
  available: Map<string, CatalogPartsAvailable[]>
}> {
  const [notes, available] = await Promise.all([
    loadPartsNotesForWorkOrders(workOrderIds, { includeVoided: false }),
    listAvailableForWorkOrders(workOrderIds),
  ])
  const byWorkOrder = new Map<string, CatalogPartsAvailable[]>()
  for (const { workOrderId, ...part } of available) byWorkOrder.set(workOrderId, [...(byWorkOrder.get(workOrderId) ?? []), part])
  return { notes, available: byWorkOrder }
}

/** Líneas de registros vigentes enlazados a la OT, con lo que pasó con su stock. */
async function loadConsumptions(workOrderId: string): Promise<WorkOrderPartsOverview["consumptions"]> {
  const rows = await db
    .select({
      recordPartId: mantRecordParts.id,
      recordId: mantRecordParts.recordId,
      recordFolio: mantRecords.folio,
      productId: mantRecordParts.productId,
      description: mantRecordParts.description,
      quantity: mantRecordParts.quantity,
      source: mantRecordParts.source,
      stockStatus: mantRecordParts.stockStatus,
      stockNote: mantRecordParts.stockNote,
    })
    .from(mantRecordParts)
    .innerJoin(mantRecords, eq(mantRecords.id, mantRecordParts.recordId))
    .where(and(eq(mantRecords.workOrderId, workOrderId), eq(mantRecords.status, "vigente")))
    .orderBy(asc(mantRecords.signedAt), asc(mantRecords.id), asc(mantRecordParts.sortOrder))
  return rows.map((row) => ({
    ...row,
    quantity: Number(row.quantity),
    source: row.source as RecordPartSource,
    stockStatus: row.stockStatus as RecordPartStockStatus,
  }))
}

/**
 * La sección «Repuestos» de la OT: sus NP, lo reservado y sin usar, y lo consumido. El
 * alcance es el de la OT (`workOrderVisibility`): quien no la ve recibe todo vacío.
 */
export async function loadWorkOrderPartsOverview(viewer: MantViewer, workOrderId: string): Promise<WorkOrderPartsOverview> {
  const empty: WorkOrderPartsOverview = { notes: [], available: [], consumptions: [] }
  const [ot] = await db
    .select({
      status: mantWorkOrders.status,
      worksiteId: mantWorkOrders.worksiteId,
      requestedByUserId: mantWorkOrders.requestedByUserId,
      assignedToUserId: mantWorkOrders.assignedToUserId,
      vehicleWorksiteId: fuelVehicles.worksiteId,
    })
    .from(mantWorkOrders)
    .innerJoin(fuelVehicles, eq(fuelVehicles.id, mantWorkOrders.vehicleId))
    .where(eq(mantWorkOrders.id, workOrderId))
    .limit(1)
  if (!ot || !canSeeWorkOrder(workOrderVisibility(viewer), ot)) return empty

  const [notes, available, consumptions] = await Promise.all([
    loadPartsNotesForWorkOrders([workOrderId], { includeVoided: true }),
    listAvailableForWorkOrders([workOrderId]),
    loadConsumptions(workOrderId),
  ])
  return { notes: notes.get(workOrderId) ?? [], available, consumptions }
}
