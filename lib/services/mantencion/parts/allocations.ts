/**
 * Núcleo de reservas de repuestos por OT (ADR mantención 0001, 2026-11-26).
 *
 * Una reserva activa por (OT, faena, producto). Los cálculos viven en
 * `lib/services/stock-reservations.ts`; aquí, las escrituras: aportar, rebajar,
 * liberar, consumir y revertir.
 *
 * ORDEN GLOBAL DE BLOQUEO (no lo rompas: es lo que impide los deadlocks):
 *   equipo → OT (`FOR UPDATE` en registro y transiciones; `FOR SHARE` ordenado
 *   por id en recepción, guía, NP y anulaciones) → faena (`FOR SHARE`) → filas
 *   de `worksite_stock` ordenadas por `product_id` (`FOR UPDATE`) → reservas.
 *
 * La fila (faena, producto) de `worksite_stock` es el mutex de las reservas de ese
 * par: ninguna reserva se lee para decidir ni se escribe sin tenerla bloqueada
 * (`lockForStockTx`). Dos caminos no la toman y se serializan por la fila de la
 * reserva en vez de por la de stock (ADR 0001, NP-4):
 *   - la liberación al cerrar o anular la OT (`releaseWorkOrderAllocationsTx`): bloquea
 *     la OT `FOR UPDATE` y sus reservas `FOR UPDATE`, y las pasa a `liberada`;
 *   - el ajuste de inventario (`guardSparePartEgressTx`): lee las reservas `FOR UPDATE`
 *     (sólo sus filas) y rebaja únicamente las que siguen `activa`; si ninguna fila
 *     cambia, aborta el ajuste.
 * Las filas de stock de varios productos se ordenan con `lib/stock/lock-order.ts`
 * (`COLLATE "C"` en SQL, unidades de código en JS), nunca con la collation de la base.
 *
 * Después del stock vienen las líneas de nota de pedido y, la última de todas, la fila
 * de cada NP (`parts-notes/*`). Lo que no puede tomar la OT ni las líneas después del
 * stock (el ajuste de inventario, `guardSparePartEgressTx`) sólo lee y deja el resto
 * para un segundo paso con los bloqueos en orden (ADR mantención 0001, D21).
 */

import { and, asc, desc, eq, inArray, sql } from "drizzle-orm"
import type { Tx } from "@/db"
import {
  mantPartsAllocations, mantPartsAllocationSources, mantRecordParts, mantRecords,
  mantWorkOrderEvents, mantWorkOrders, worksites, worksiteStock,
} from "@/db/schema"
import { nanoid } from "@/lib/id"
import { recordAudit } from "@/lib/audit"
import { OT_OPEN_STATUSES, otLabel } from "@/lib/mantencion/work-order-states"
import { activeReservationsTx, remainingSql, roundQty, toCents } from "@/lib/services/stock-reservations"
import { lockKeyOrder, sortLockKeys } from "@/lib/stock/lock-order"
import { recalcNoteStatusOfLineTx } from "../parts-notes/status"
import type { AllocationShrinkSource, AllocationSource } from "./types"

type Reader = Pick<Tx, "select">

const OPEN = OT_OPEN_STATUSES as readonly string[]

// ── Bloqueo ─────────────────────────────────────────────────────────────────

export type StockLocks = {
  workOrders: Map<string, { status: string; folio: string }>
  worksite: { name: string; isActive: boolean } | null
  /** Cantidad de cada fila (faena, producto) bloqueada, redondeada a centésimas. */
  stock: Map<string, number>
}

/**
 * Toma los bloqueos en el orden global: OT (`FOR SHARE`, por id) → faena
 * (`FOR SHARE`) → filas de stock (aseguradas con `INSERT … ON CONFLICT DO NOTHING`
 * y bloqueadas `FOR UPDATE` por `product_id`). Una OT que la transacción ya tiene
 * `FOR UPDATE` no espera. Llamarla dos veces en la misma transacción es inocuo.
 *
 * Asegurar la fila antes de bloquearla importa: sin fila, `FOR UPDATE` no bloquea
 * nada (Postgres no tiene bloqueos de rango) y dos primeras recepciones
 * concurrentes no quedarían serializadas.
 */
export async function lockForStockTx(tx: Tx, input: {
  workOrderIds?: readonly string[]
  worksiteId: string
  productIds: readonly string[]
}): Promise<StockLocks> {
  const workOrders = new Map<string, { status: string; folio: string }>()
  const otIds = [...new Set(input.workOrderIds ?? [])].sort()
  if (otIds.length > 0) {
    const rows = await tx
      .select({ id: mantWorkOrders.id, status: mantWorkOrders.status, folio: mantWorkOrders.folio })
      .from(mantWorkOrders)
      .where(inArray(mantWorkOrders.id, otIds))
      .orderBy(asc(mantWorkOrders.id))
      .for("share")
    for (const row of rows) workOrders.set(row.id, { status: row.status, folio: row.folio })
  }

  const [worksite] = await tx
    .select({ name: worksites.name, isActive: worksites.isActive })
    .from(worksites)
    .where(eq(worksites.id, input.worksiteId))
    .for("share")
    .limit(1)

  const stock = new Map<string, number>()
  const productIds = sortLockKeys(input.productIds)
  if (worksite && productIds.length > 0) {
    if (worksite.isActive) {
      const now = new Date().toISOString()
      await tx.insert(worksiteStock)
        .values(productIds.map((productId) => ({ id: nanoid(), worksiteId: input.worksiteId, productId, quantity: 0, updatedAt: now })))
        .onConflictDoNothing({ target: [worksiteStock.worksiteId, worksiteStock.productId] })
    }
    const rows = await tx
      .select({ productId: worksiteStock.productId, quantity: worksiteStock.quantity })
      .from(worksiteStock)
      .where(and(eq(worksiteStock.worksiteId, input.worksiteId), inArray(worksiteStock.productId, productIds)))
      .orderBy(lockKeyOrder(worksiteStock.productId))
      .for("update")
    for (const row of rows) stock.set(row.productId, roundQty(Number(row.quantity)))
  }
  return { workOrders, worksite: worksite ?? null, stock }
}

// ── Lecturas bajo bloqueo ───────────────────────────────────────────────────

/** Restante de una reserva (0 si está liberada o no existe). */
export async function allocationRemainingTx(tx: Reader, allocationId: string): Promise<number> {
  const [row] = await tx
    .select({ remaining: remainingSql })
    .from(mantPartsAllocations)
    .where(eq(mantPartsAllocations.id, allocationId))
    .limit(1)
  return roundQty(Number(row?.remaining ?? 0))
}

/** Stock libre de (faena, producto): stock − Σ restante de las reservas activas, nunca negativo. Exige `lockForStockTx`. */
export async function freeStockTx(tx: Tx, worksiteId: string, productId: string): Promise<number> {
  const [row] = await tx
    .select({ quantity: worksiteStock.quantity })
    .from(worksiteStock)
    .where(and(eq(worksiteStock.worksiteId, worksiteId), eq(worksiteStock.productId, productId)))
    .limit(1)
  const stock = roundQty(Number(row?.quantity ?? 0))
  const reservations = await activeReservationsTx(tx, worksiteId, productId)
  const reserved = reservations.reduce((sum, item) => sum + item.remaining, 0)
  return Math.max(0, roundQty(stock - reserved))
}

// ── Aportar y rebajar ───────────────────────────────────────────────────────

/**
 * Suma `quantity` a la reserva activa de (OT, faena, producto), creándola si no
 * existe, y deja la fila de origen y el evento `parts_allocated` de la OT.
 * Devuelve `null` (sin reserva: el stock queda libre) si la OT ya está cerrada o
 * anulada. Exige `lockForStockTx` con la OT y el producto.
 */
export async function addToAllocationTx(tx: Tx, input: {
  workOrderId: string
  worksiteId: string
  productId: string
  quantity: number
  source: AllocationSource
  noteItemId?: string | null
  requestItemId?: string | null
  receiptId?: string | null
  dispatchGuideId?: string | null
  actorUserId: string
  userEmail?: string
  reason?: string | null
}): Promise<{ allocationId: string } | null> {
  const quantity = roundQty(input.quantity)
  if (toCents(quantity) <= 0) throw new Error("La cantidad a reservar debe ser mayor que cero")

  const [ot] = await tx
    .select({ status: mantWorkOrders.status, folio: mantWorkOrders.folio, worksiteId: mantWorkOrders.worksiteId })
    .from(mantWorkOrders)
    .where(eq(mantWorkOrders.id, input.workOrderId))
    .limit(1)
  if (!ot || !OPEN.includes(ot.status)) return null

  const now = new Date().toISOString()
  const [existing] = await tx
    .select({ id: mantPartsAllocations.id })
    .from(mantPartsAllocations)
    .where(and(
      eq(mantPartsAllocations.workOrderId, input.workOrderId),
      eq(mantPartsAllocations.worksiteId, input.worksiteId),
      eq(mantPartsAllocations.productId, input.productId),
      eq(mantPartsAllocations.status, "activa"),
    ))
    .limit(1)

  let allocationId: string
  if (existing) {
    allocationId = existing.id
    await tx.update(mantPartsAllocations)
      .set({ quantity: sql`${mantPartsAllocations.quantity} + ${quantity}`, updatedAt: now })
      .where(eq(mantPartsAllocations.id, allocationId))
  } else {
    allocationId = nanoid()
    await tx.insert(mantPartsAllocations).values({
      id: allocationId,
      workOrderId: input.workOrderId,
      worksiteId: input.worksiteId,
      productId: input.productId,
      quantity,
      createdByUserId: input.actorUserId,
      createdAt: now,
      updatedAt: now,
    })
  }

  await tx.insert(mantPartsAllocationSources).values({
    id: nanoid(),
    allocationId,
    source: input.source,
    quantity,
    noteItemId: input.noteItemId ?? null,
    requestItemId: input.requestItemId ?? null,
    receiptId: input.receiptId ?? null,
    dispatchGuideId: input.dispatchGuideId ?? null,
    actorUserId: input.actorUserId,
    reason: input.reason ?? null,
  })
  await tx.insert(mantWorkOrderEvents).values({
    id: nanoid(),
    workOrderId: input.workOrderId,
    type: "parts_allocated",
    changeSet: { allocationId, productId: input.productId, worksiteId: input.worksiteId, quantity, source: input.source },
    actorUserId: input.actorUserId,
  })
  await recordAudit({
    userId: input.actorUserId,
    userEmail: input.userEmail,
    action: "create",
    entityType: "mant_parts_allocation",
    entityId: allocationId,
    entityCode: ot.folio,
    newState: { workOrderId: input.workOrderId, productId: input.productId, quantity, source: input.source },
    worksiteId: input.worksiteId,
  }, tx)
  // Lo que llega para una línea de nota puede completarla: la NP deja de esperar su compra (NP4-2). Sin escribir si el
  // estado no cambia. La OT ya está tomada `FOR SHARE` por `lockForStockTx`, así que esto sigue el orden global
  // (OT → faena → stock → reservas → fila de la NP).
  // El evento de la nota lleva a quien recibió o resolvió la llegada (y lo que la causó), no al sistema.
  if (input.noteItemId) await recalcNoteStatusOfLineTx(tx, input.noteItemId, { onlyIfChanged: true, actorUserId: input.actorUserId, reason: input.reason ?? null })
  return { allocationId }
}

/** El mensaje de consumo de una reserva, o `null` si nada se descontó de ella (sólo se liberó a mano: no es un consumo). */
async function consumerOf(tx: Reader, allocationId: string): Promise<string | null> {
  const [row] = await tx
    .select({ recordFolio: mantRecords.folio, workOrderFolio: mantWorkOrders.folio })
    .from(mantRecordParts)
    .innerJoin(mantRecords, eq(mantRecords.id, mantRecordParts.recordId))
    .innerJoin(mantPartsAllocations, eq(mantPartsAllocations.id, mantRecordParts.allocationId))
    .innerJoin(mantWorkOrders, eq(mantWorkOrders.id, mantPartsAllocations.workOrderId))
    .where(and(eq(mantRecordParts.allocationId, allocationId), eq(mantRecordParts.stockStatus, "descontado")))
    .orderBy(desc(mantRecords.receivedAt))
    .limit(1)
  if (!row) return null
  return `Ya se usó en el registro ${row.recordFolio ?? "sin folio"} de la ${otLabel(row.workOrderFolio)}.`
}

/**
 * Rebaja las reservas que aportó una recepción o una guía al anularse (o al cotejar
 * una diferencia). Si lo aportado ya se usó, rechaza con un mensaje que nombra el
 * registro y la OT. Llamar ANTES del movimiento de stock (`egreso_anulacion`), para
 * que la guarda del motor ya vea la reserva rebajada. Exige `lockForStockTx`.
 *
 * Cada rebaja lleva la línea de nota de pedido a la que se le quita lo que había aportado esa fuente (`note_item_id`
 * de la fila, igual que el aporte), así «Llegó» de la línea baja con lo que se anuló (ADR 0001 D19). Lo que no era de
 * ninguna línea sigue siendo una rebaja sin línea. Recalcular las notas es de quien llama (`arrival-reversal.ts`).
 */
export async function shrinkAllocationsForSourceTx(tx: Tx, input: {
  receiptId?: string | null
  dispatchGuideId?: string | null
  productId: string
  /** Cuánto se anula de ese producto; se rebaja hasta lo que esa fuente aportó. */
  quantity: number
  source: AllocationShrinkSource
  actorUserId: string
  reason: string
}): Promise<{ shrunk: number }> {
  if (!input.receiptId === !input.dispatchGuideId) throw new Error("Indica una recepción o una guía, no ambas")
  const bySource = input.receiptId
    ? eq(mantPartsAllocationSources.receiptId, input.receiptId)
    : eq(mantPartsAllocationSources.dispatchGuideId, input.dispatchGuideId as string)
  // Lo aportado por reserva y por línea de nota: la reserva decide cuánto se rebaja; la línea, a quién se atribuye.
  const contributions = await tx
    .select({
      allocationId: mantPartsAllocationSources.allocationId,
      noteItemId: mantPartsAllocationSources.noteItemId,
      contributed: sql<number>`sum(${mantPartsAllocationSources.quantity})`.mapWith(Number),
    })
    .from(mantPartsAllocationSources)
    .innerJoin(mantPartsAllocations, eq(mantPartsAllocations.id, mantPartsAllocationSources.allocationId))
    .where(and(bySource, eq(mantPartsAllocations.productId, input.productId), eq(mantPartsAllocations.status, "activa")))
    .groupBy(mantPartsAllocationSources.allocationId, mantPartsAllocationSources.noteItemId)
    .orderBy(asc(mantPartsAllocationSources.allocationId), asc(mantPartsAllocationSources.noteItemId))
  const byAllocation = new Map<string, Array<{ noteItemId: string | null; contributed: number }>>()
  for (const row of contributions) {
    byAllocation.set(row.allocationId, [...(byAllocation.get(row.allocationId) ?? []), { noteItemId: row.noteItemId, contributed: roundQty(Number(row.contributed)) }])
  }

  let pending = roundQty(input.quantity)
  let shrunk = 0
  for (const [allocationId, groups] of byAllocation) {
    if (toCents(pending) <= 0) break
    const contributed = roundQty(groups.reduce((sum, group) => sum + group.contributed, 0))
    if (toCents(contributed) <= 0) continue
    // Lo que queda reservado de la reserva decide cuánto se rebaja. Lo que la fuente aportó y ya se liberó a mano (`liberacion`,
    // sin recepción) ya no está reservado: no es un consumo y no impide anular (UI-NP-14). Sólo lo descontado de la OT lo impide,
    // y lo dice con el registro. Lo que sobra sin reserva lo decide la guarda del stock al egresar.
    const wanted = roundQty(Math.min(contributed, pending))
    const remaining = await allocationRemainingTx(tx, allocationId)
    const cut = roundQty(Math.max(0, Math.min(wanted, remaining)))
    if (toCents(cut) < toCents(wanted)) {
      const consumer = await consumerOf(tx, allocationId)
      if (consumer) throw new Error(consumer)
    }
    if (toCents(cut) <= 0) continue

    // A qué líneas se atribuye: a cada una hasta lo que esa fuente le aportó (en orden estable); el resto, sin línea.
    const parts: Array<{ noteItemId: string | null; quantity: number }> = []
    let left = cut
    for (const group of groups) {
      if (toCents(left) <= 0) break
      if (!group.noteItemId || toCents(group.contributed) <= 0) continue
      const take = roundQty(Math.min(group.contributed, left))
      parts.push({ noteItemId: group.noteItemId, quantity: take })
      left = roundQty(left - take)
    }
    if (toCents(left) > 0) parts.push({ noteItemId: null, quantity: left })

    await tx.update(mantPartsAllocations)
      .set({ quantity: sql`${mantPartsAllocations.quantity} - ${cut}`, updatedAt: new Date().toISOString() })
      .where(eq(mantPartsAllocations.id, allocationId))
    for (const part of parts) {
      await tx.insert(mantPartsAllocationSources).values({
        id: nanoid(),
        allocationId,
        source: input.source,
        quantity: -part.quantity,
        noteItemId: part.noteItemId,
        receiptId: input.receiptId ?? null,
        dispatchGuideId: input.dispatchGuideId ?? null,
        actorUserId: input.actorUserId,
        reason: input.reason,
      })
    }
    pending = roundQty(pending - cut)
    shrunk = roundQty(shrunk + cut)
  }
  return { shrunk }
}
