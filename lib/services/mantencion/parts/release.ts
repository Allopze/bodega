/**
 * Liberación de reservas de repuestos (ADR mantención 0001): al cerrar o anular la
 * OT, y a mano por jefatura. Orden de bloqueo en `allocations.ts`.
 */

import { and, asc, eq, sql } from "drizzle-orm"
import type { Tx } from "@/db"
import { mantPartsAllocations, mantPartsAllocationSources, mantWorkOrderEvents } from "@/db/schema"
import { nanoid } from "@/lib/id"
import { recordAudit } from "@/lib/audit"
import { REASON_MIN_LENGTH } from "@/lib/validation/reason-thresholds"
import { consumedSql, roundQty, toCents } from "@/lib/services/stock-reservations"
import { planReleaseToLinesTx, returnReleasedLinesTx, type ReturnedNoteLine } from "../parts-notes/line-release"
import { allocationRemainingTx, lockForStockTx } from "./allocations"
import { PartsValidationError, type ReleasedAllocation } from "./types"

function formatQty(quantity: number): string {
  return roundQty(quantity).toLocaleString("es-CL", { maximumFractionDigits: 2 })
}

/**
 * Libera las reservas activas de la OT al cerrarla o anularla: lo no usado pasa a
 * stock libre. Corre dentro de la transición (OT bloqueada `FOR UPDATE`). Reabrir
 * la OT no vuelve a reservar.
 */
export async function releaseWorkOrderAllocationsTx(tx: Tx, input: {
  workOrderId: string
  actorUserId: string
  userEmail?: string
  reason: string
}): Promise<{ released: ReleasedAllocation[] }> {
  const rows = await tx
    .select({
      id: mantPartsAllocations.id,
      productId: mantPartsAllocations.productId,
      worksiteId: mantPartsAllocations.worksiteId,
      quantity: mantPartsAllocations.quantity,
      // Envuelto: como campo directo de un select de una sola tabla, Drizzle quita los prefijos
      // de tabla y la subconsulta compararía `allocation_id` con su propio `id` (consumido = 0).
      consumed: sql<number>`(${consumedSql})`.mapWith(Number),
    })
    .from(mantPartsAllocations)
    .where(and(eq(mantPartsAllocations.workOrderId, input.workOrderId), eq(mantPartsAllocations.status, "activa")))
    .orderBy(asc(mantPartsAllocations.id))
    .for("update")
  const now = new Date().toISOString()
  const released: ReleasedAllocation[] = []
  for (const row of rows) {
    const quantity = Math.max(0, roundQty(Number(row.quantity) - Number(row.consumed)))
    await tx.update(mantPartsAllocations)
      .set({ status: "liberada", releasedQuantity: quantity, releasedByUserId: input.actorUserId, releasedAt: now, releaseReason: input.reason, updatedAt: now })
      .where(eq(mantPartsAllocations.id, row.id))
    if (toCents(quantity) > 0) released.push({ allocationId: row.id, productId: row.productId, worksiteId: row.worksiteId, quantity })
  }
  if (released.length > 0) {
    await tx.insert(mantWorkOrderEvents).values({
      id: nanoid(),
      workOrderId: input.workOrderId,
      type: "parts_released",
      reason: input.reason,
      changeSet: { items: released },
      actorUserId: input.actorUserId,
    })
    await recordAudit({
      userId: input.actorUserId,
      userEmail: input.userEmail,
      action: "status_change",
      entityType: "mant_parts_allocation",
      entityId: input.workOrderId,
      newState: { released },
      reason: input.reason,
    }, tx)
  }
  return { released }
}

/**
 * Libera a mano parte de una reserva (jefatura, con motivo). Toma sus propios bloqueos: OT → faena → fila de stock
 * (`lockForStockTx`) → líneas de nota de pedido y su NP. Las líneas «desde stock» que la reserva alimentaba vuelven a
 * pendiente (o se rechazan solas si su OT terminó) y la nota se recalcula, todo en esta transacción
 * (`parts-notes/line-release.ts`). Una reserva que queda en cero se cierra: ya no reserva nada.
 */
export async function releaseAllocationTx(tx: Tx, input: {
  allocationId: string
  quantity: number
  reason: string
  actorUserId: string
  userEmail?: string
}): Promise<{ released: number; returnedLines: ReturnedNoteLine[] }> {
  const reason = input.reason.trim()
  if (reason.length < REASON_MIN_LENGTH) throw new PartsValidationError(`Indica el motivo (al menos ${REASON_MIN_LENGTH} caracteres).`, "reason")
  const [allocation] = await tx
    .select({ workOrderId: mantPartsAllocations.workOrderId, worksiteId: mantPartsAllocations.worksiteId, productId: mantPartsAllocations.productId, status: mantPartsAllocations.status })
    .from(mantPartsAllocations)
    .where(eq(mantPartsAllocations.id, input.allocationId))
    .limit(1)
  if (!allocation || allocation.status !== "activa") throw new PartsValidationError("Esa reserva ya no está activa.", "allocationId")
  await lockForStockTx(tx, { workOrderIds: [allocation.workOrderId], worksiteId: allocation.worksiteId, productIds: [allocation.productId] })
  const quantity = roundQty(input.quantity)
  const remaining = await allocationRemainingTx(tx, input.allocationId)
  if (toCents(quantity) <= 0 || toCents(quantity) > toCents(remaining)) {
    throw new PartsValidationError(`Puedes liberar hasta ${formatQty(remaining)}.`, "quantity")
  }

  // A qué líneas de nota corresponde lo liberado (y su bloqueo), antes de escribir nada.
  const plan = await planReleaseToLinesTx(tx, { allocationId: input.allocationId, workOrderId: allocation.workOrderId, quantity })
  const now = new Date().toISOString()
  const [after] = await tx.update(mantPartsAllocations)
    .set({ quantity: sql`${mantPartsAllocations.quantity} - ${quantity}`, updatedAt: now })
    .where(eq(mantPartsAllocations.id, input.allocationId))
    .returning({ quantity: mantPartsAllocations.quantity })
  for (const row of plan.sourceRows) {
    await tx.insert(mantPartsAllocationSources).values({
      id: nanoid(), allocationId: input.allocationId, source: "liberacion", quantity: -row.quantity, noteItemId: row.noteItemId, actorUserId: input.actorUserId, reason,
    })
  }
  // Una reserva que queda en cero no tiene nada usado (lo restante nunca baja de lo consumido): se cierra como liberada.
  const closed = !!after && toCents(Number(after.quantity)) === 0
  if (closed) {
    await tx.update(mantPartsAllocations)
      .set({ status: "liberada", releasedQuantity: quantity, releasedByUserId: input.actorUserId, releasedAt: now, releaseReason: reason, updatedAt: now })
      .where(and(eq(mantPartsAllocations.id, input.allocationId), eq(mantPartsAllocations.status, "activa")))
  }
  const returnedLines = await returnReleasedLinesTx(tx, {
    plan, allocationId: input.allocationId, reason, actor: { userId: input.actorUserId, email: input.userEmail },
  })
  await tx.insert(mantWorkOrderEvents).values({
    id: nanoid(),
    workOrderId: allocation.workOrderId,
    type: "parts_released",
    reason,
    changeSet: {
      items: [{ allocationId: input.allocationId, productId: allocation.productId, worksiteId: allocation.worksiteId, quantity }],
      ...(returnedLines.length > 0 ? { lines: returnedLines.map((line) => ({ itemId: line.itemId, noteCode: line.noteCode, quantity: line.quantity, outcome: line.outcome })) } : {}),
    },
    actorUserId: input.actorUserId,
  })
  await recordAudit({
    userId: input.actorUserId, userEmail: input.userEmail, action: "update", entityType: "mant_parts_allocation",
    entityId: input.allocationId, newState: { released: quantity, ...(closed ? { status: "liberada" } : {}) }, reason, worksiteId: allocation.worksiteId,
  }, tx)
  return { released: quantity, returnedLines }
}
