/**
 * Stock service — applyMovement is the ONLY place stock is mutated.
 * Every ingress and egress goes through this function atomically.
 */

import { eq, and, sql } from "drizzle-orm"
import { db, type Tx } from "@/db"
import { deliveries, deliveryItems, products, worksites, worksiteStock, inventoryMovements, stockAdjustments, stockReturns } from "@/db/schema"
import { nanoid } from "@/lib/id"
import { recordAudit } from "@/lib/audit"
import { nextCodeTx } from "@/lib/code-sequences"
import { guardSparePartEgressTx, isReservationCheckedEgress, SPARE_PART_FORBIDDEN_MESSAGE, SPARE_PART_MOVEMENT_TYPES } from "@/lib/services/stock-reservations"
import { planAdjustmentCutTx } from "@/lib/services/mantencion/parts-notes/line-release"
import { reconcileNotesAfterStockAdjustment } from "@/lib/services/mantencion/parts-notes/line-reconcile"
import { assertCentesimas, fromCents, normalizeStockQuantity, roundQty, toCents } from "@/lib/stock/quantity"
import { codeYear } from "@/lib/utils"

/* ── Movement types ─────────────────────────────────────────────────────────── */
export type MovementType =
  | "ingreso_oc"           // + : received from purchase order
  | "egreso_entrega"       // - : delivered to worker
  | "ingreso_devolucion"   // + : returned from worker/faena
  | "egreso_desecho"       // - : discarded from worksite stock
  | "retiro_epp_trabajador" // 0 : retired used EPP from a worker, audit only
  | "ajuste"               // +/-: manual inventory adjustment with mandatory reason
  | "egreso_traslado"      // - : salida por guía de despacho interna (oficina → faena)
  | "ingreso_traslado"     // + : entrada por guía de despacho interna en la faena destino
  | "ingreso_anulacion"    // + : reverso de una entrega anulada (el egreso nunca debió existir)
  | "egreso_anulacion"     // - : reverso de una recepción anulada (el ingreso nunca debió existir)
  | "egreso_mantencion"    // - : repuesto usado en una OT, declarado en el registro del mecánico (ADR mantención 0001)
/* ── Apply movement ─────────────────────────────────────────────────────────── */

export interface ApplyMovementInput {
  worksiteId:    string
  productId:     string
  type:          MovementType
  quantity:      number          // positive = in, negative = out
  referenceType?: string          // 'purchase_order' | 'delivery'
  referenceId?:   string
  performedBy:    string
  userEmail?:     string
  reason?:        string
  notes?:         string
  /**
   * Id del movimiento, para quien necesita guardarlo (la línea del registro de
   * mantención lo enlaza). Sin él, se genera uno.
   */
  movementId?:    string
}

export interface RegisterStockReturnInput {
  deliveryItemId: string
  quantity: number
  performedBy: string
  userEmail?: string
  reason: string
  notes?: string
}

/**
 * Atomically apply an inventory movement at worksite level.
 *
 * - Validates the worksite exists and is active.
 * - Blocks outbound movements that would drive stock negative.
 * - Upserts worksiteStock.
 * - Writes an inventoryMovements record.
 * - Calls recordAudit.
 *
 * Returns the new stock level after the movement.
 */
export async function applyMovement(input: ApplyMovementInput): Promise<number> {
  return await db.transaction(async (tx) => {
    return await applyMovementTx(tx, input)
  })
}

/**
 * Documentos manuales de stock que comparten cabecera (`stock_adjustments`):
 * folio, motivo obligatorio y autor. Lo unico que cambia es el movimiento que
 * emiten y el prefijo del folio.
 */
export type StockDocumentKind = "ajuste" | "desecho"

const STOCK_DOCUMENT_SHAPE: Record<StockDocumentKind, { movementType: MovementType; prefix: string }> = {
  ajuste:  { movementType: "ajuste",         prefix: "AJU" },
  desecho: { movementType: "egreso_desecho", prefix: "DES" },
}

export interface StockDocumentResult {
  id: string
  code: string
  /** Magnitud pedida por quien registró el documento. */
  requestedQuantity: number
  /** Magnitud que el kardex realmente descontó (ver STK-001). */
  appliedQuantity: number
}

/**
 * Registra un documento manual de stock y su movimiento, en una transaccion.
 *
 * `quantity` sigue la convencion de `applyMovementTx` para los ajustes (positivo
 * entra, negativo sale). Para un desecho la rama del motor espera la magnitud en
 * positivo y ella misma descuenta, asi que la cabecera guarda el signo negativo
 * y el movimiento recibe el valor absoluto.
 *
 * Devuelve lo pedido y lo efectivamente aplicado: no siempre coinciden en una
 * baja, y quien llama debe poder decirlo en pantalla (STK-001).
 */
export async function registerStockDocument(
  input: ApplyMovementInput & { kind: StockDocumentKind },
): Promise<StockDocumentResult> {
  const result = await db.transaction((tx) => registerStockDocumentTx(tx, input))
  // Un ajuste que baja el stock de un repuesto puede haber rebajado reservas: las líneas de nota de pedido que se apoyaban
  // en ellas se devuelven a pendiente ahora, ya confirmado el ajuste y en otra transacción (ADR 0001 D21).
  if (input.kind === "ajuste" && input.quantity < 0) {
    await reconcileNotesAfterStockAdjustment({
      worksiteId: input.worksiteId,
      productIds: [input.productId],
      actor: { userId: input.performedBy, email: input.userEmail },
      reason: `${result.code}: ${input.reason?.trim() ?? ""}`.trim(),
    })
  }
  return result
}

/**
 * Lo mismo dentro de una transacción ajena: para cuando el documento es una
 * mitad de una operación mayor —el traspaso de saldo entre dos SKU que son el
 * mismo producto— y no puede quedar registrado sin la otra.
 */
export async function registerStockDocumentTx(
  tx: Tx,
  input: ApplyMovementInput & { kind: StockDocumentKind },
): Promise<StockDocumentResult> {
  const shape = STOCK_DOCUMENT_SHAPE[input.kind]
  if (!shape) throw new Error("Tipo de documento de stock desconocido")

  assertCentesimas(input.quantity)
  const magnitude = roundQty(Math.abs(input.quantity))
  if (input.kind === "desecho" && magnitude <= 0) {
    throw new Error("La cantidad de un movimiento de desecho debe ser mayor que cero")
  }

  const id = nanoid()
  // NP-11: el año del folio es el de Chile (codeYear), no el del servidor, que puede estar en UTC.
  const code = await nextCodeTx(tx, shape.prefix, codeYear())
  await tx.insert(stockAdjustments).values({
    id,
    code,
    kind: input.kind,
    worksiteId: input.worksiteId,
    productId: input.productId,
    // La cabecera guarda siempre el efecto sobre el saldo: un desecho resta.
    quantity: input.kind === "desecho" ? -magnitude : input.quantity,
    reason: input.reason?.trim() ?? "", notes: input.notes ?? null, createdBy: input.performedBy,
  })
  await applyMovementTx(tx, {
    ...input,
    type: shape.movementType,
    quantity: input.kind === "desecho" ? magnitude : input.quantity,
    referenceType: "stock_adjustment",
    referenceId: id,
  })

  /**
   * STK-001 (auditoría 2026-09-13): la cabecera se escribe antes de mover el
   * saldo, con la cantidad PEDIDA, y la rama de desecho de `applyMovementTx`
   * recorta a lo disponible. Con 3 unidades en bodega, una baja de 10
   * terminaba con éxito, el kardex anotaba −3 y el folio DES declaraba −10:
   * un descuadre que ningún conteo posterior puede explicar.
   *
   * Un documento con folio siempre tiene efecto real —el propio esquema lo
   * exige con `stock_adjustments_quantity_nonzero`—, así que la divergencia no
   * se puede "reconciliar" escribiendo 0 en la cabecera: se rechaza y la
   * transacción completa se deshace, sin folio a medias.
   *
   * El registro sin folio sigue disponible para el caso legítimo de dar de
   * baja algo que ya salió de bodega (EPP entregado y descartado por el
   * trabajador): ese camino usa `applyMovement` directamente, sin documento.
   */
  const [applied] = await tx
    .select({ quantity: inventoryMovements.quantity })
    .from(inventoryMovements)
    .where(and(
      eq(inventoryMovements.referenceType, "stock_adjustment"),
      eq(inventoryMovements.referenceId, id),
    ))
    .limit(1)
  const appliedQuantity = Math.abs(normalizeStockQuantity(applied?.quantity))
  if (input.kind === "desecho" && toCents(appliedQuantity) !== toCents(magnitude)) {
    throw new Error(
      `Stock insuficiente para la baja: disponible ${appliedQuantity}, solicitado ${magnitude}. ` +
      "Ajusta la cantidad o registra primero el ingreso que falta.",
    )
  }

  return { id, code, requestedQuantity: magnitude, appliedQuantity }
}

export async function registerStockAdjustment(input: ApplyMovementInput): Promise<StockDocumentResult> {
  if (input.type !== "ajuste") throw new Error("El documento no corresponde a un ajuste de stock")
  return registerStockDocument({ ...input, kind: "ajuste" })
}

/** Baja por desecho. `quantity` es la magnitud a retirar, siempre positiva. */
export async function registerStockDiscard(
  input: Omit<ApplyMovementInput, "type"> & { reason: string },
): Promise<StockDocumentResult> {
  return registerStockDocument({ ...input, type: "egreso_desecho", kind: "desecho" })
}

export async function registerStockReturn(
  input: RegisterStockReturnInput,
  worksiteIds: string[] | "all" = "all",
): Promise<{ id: string; code: string }> {
  if (!input.deliveryItemId || !Number.isFinite(input.quantity) || input.quantity <= 0) {
    throw new Error("La devolución debe indicar una entrega y una cantidad mayor que cero")
  }
  return db.transaction(async (tx) => {
    // The delivery item is the serialization point: every return against this
    // source locks the same row before calculating its remaining balance.
    const [deliveryItem] = await tx
      .select({
        id: deliveryItems.id,
        deliveryId: deliveryItems.deliveryId,
        productId: deliveryItems.productId,
        quantity: deliveryItems.quantity,
        worksiteId: deliveries.worksiteId,
        destinationType: deliveries.destinationType,
        voidedAt: deliveries.voidedAt,
      })
      .from(deliveryItems)
      .innerJoin(deliveries, eq(deliveryItems.deliveryId, deliveries.id))
      .where(eq(deliveryItems.id, input.deliveryItemId))
      .for("update")

    if (!deliveryItem || deliveryItem.destinationType !== "faena" || !deliveryItem.worksiteId || !deliveryItem.productId) {
      throw new Error("La línea de entrega no está disponible para devolución a stock")
    }
    // La anulación ya repuso ese stock: devolverlo otra vez lo duplicaría.
    if (deliveryItem.voidedAt) {
      throw new Error("La entrega fue anulada: su stock ya volvió a la bodega")
    }
    if (worksiteIds !== "all" && !worksiteIds.includes(deliveryItem.worksiteId)) {
      throw new Error("No tienes acceso a esta faena")
    }

    const previousReturns = await tx
      .select({ quantity: stockReturns.quantity })
      .from(stockReturns)
      .where(eq(stockReturns.deliveryItemId, deliveryItem.id))
    // Saldo en centésimas enteras: lo devuelto y lo pedido no se comparan como floats (ADR 0001, NP-2).
    assertCentesimas(input.quantity)
    const returnedCents = previousReturns.reduce((sum, item) => sum + toCents(item.quantity), 0)
    const remainingCents = toCents(deliveryItem.quantity) - returnedCents
    if (toCents(input.quantity) > remainingCents) {
      throw new Error(`La cantidad excede el saldo de la entrega. Máximo devolvible: ${fromCents(remainingCents)}`)
    }

    const id = nanoid()
    const code = await nextCodeTx(tx, "DEV", codeYear())
    await tx.insert(stockReturns).values({
      id,
      code,
      worksiteId: deliveryItem.worksiteId,
      productId: deliveryItem.productId,
      deliveryItemId: deliveryItem.id,
      quantity: roundQty(input.quantity),
      reason: input.reason?.trim() ?? "", notes: input.notes ?? null, createdBy: input.performedBy,
    })
    await applyMovementTx(tx, {
      worksiteId: deliveryItem.worksiteId,
      productId: deliveryItem.productId,
      type: "ingreso_devolucion",
      quantity: input.quantity,
      referenceType: "delivery_return",
      referenceId: id,
      performedBy: input.performedBy,
      userEmail: input.userEmail,
      reason: input.reason?.trim(),
      notes: input.notes,
    })
    return { id, code }
  })
}

export async function applyMovementTx(tx: Tx, rawInput: ApplyMovementInput): Promise<number> {
  // El saldo es numeric(12,2) (ADR 0001, NP-2): una cantidad con más de dos decimales se rechaza, no se redondea al guardar.
  assertCentesimas(rawInput.quantity)
  const input: ApplyMovementInput = { ...rawInput, quantity: roundQty(rawInput.quantity) }
  // Lock compartido y no exclusivo: los movimientos concurrentes de una misma
  // faena siguen corriendo en paralelo entre sí, y sólo el cierre de faena —que
  // pide el lock exclusivo— espera a que terminen. Sin este lock, una recepción
  // podía colarse entre el conteo de saldo del cierre y la desactivación, y
  // dejar existencias atrapadas en una faena inactiva.
  const [ws] = await tx
    .select({ name: worksites.name, isActive: worksites.isActive })
    .from(worksites)
    .where(eq(worksites.id, input.worksiteId))
    .for("share")
    .limit(1)
  if (!ws) {
    throw new Error(`Worksite ${input.worksiteId} not found`)
  }
  if (!ws.isActive) {
    throw new Error(`Worksite '${ws.name}' is not active`)
  }

  // Repuestos (ADR mantención 0001, 2026-11-26): tienen stock por faena y se
  // reservan por OT. Su única salida operativa es el consumo en una OT
  // (`egreso_mantencion`); no se entregan, devuelven ni retiran a un trabajador.
  // Las demás salidas no pueden comerse lo reservado (`guardSparePartEgressTx`),
  // salvo el ajuste, que rebaja reservas. El consumo lo valida
  // `consumePartTx` bajo el mismo bloqueo antes de llegar aquí.
  const [product] = await tx
    .select({ isSparePart: products.isSparePart })
    .from(products)
    .where(eq(products.id, input.productId))
    .limit(1)
  if (product?.isSparePart === true) {
    if (!SPARE_PART_MOVEMENT_TYPES.has(input.type)) throw new Error(SPARE_PART_FORBIDDEN_MESSAGE)
    if (isReservationCheckedEgress(input.type, input.quantity)) {
      await guardSparePartEgressTx(tx, {
        worksiteId: input.worksiteId,
        productId: input.productId,
        type: input.type,
        quantity: input.quantity,
        performedBy: input.performedBy,
        reason: input.reason,
        // Lo que un ajuste le quita a una reserva se atribuye a las líneas de nota que la alimentaron (sólo lectura).
        planCut: planAdjustmentCutTx,
      })
    }
  }

  const now = new Date().toISOString()

  // ajuste requires a reason; quantity may be positive (ingreso) or negative (egreso)
  if (input.type === "ajuste") {
    if (!input.reason?.trim()) {
      throw new Error("El ajuste de inventario requiere un motivo")
    }
    if (input.quantity === 0) {
      throw new Error("La cantidad de ajuste no puede ser cero")
    }
  }

  // Retiring worn EPP from a worker is evidence of replacement, not an egress
  // from warehouse stock: the original unit was already deducted on delivery.
  if (input.type === "retiro_epp_trabajador") {
    if (!(input.quantity > 0)) {
      throw new Error("La cantidad de un retiro de EPP debe ser mayor que cero")
    }
    const [existing] = await tx
      .select()
      .from(worksiteStock)
      .where(and(
        eq(worksiteStock.worksiteId, input.worksiteId),
        eq(worksiteStock.productId, input.productId),
      ))
      .for("update")
    const currentQty = normalizeStockQuantity(existing?.quantity)

    await tx.insert(inventoryMovements).values({
      id: nanoid(),
      worksiteId: input.worksiteId,
      productId: input.productId,
      type: input.type,
      quantity: 0,
      referenceType: input.referenceType ?? null,
      referenceId: input.referenceId ?? null,
      stockBefore: currentQty,
      stockAfter: currentQty,
      performedBy: input.performedBy,
      reason: input.reason ?? null,
      notes: input.notes ?? null,
    })

    await recordAudit({
      userId: input.performedBy,
      userEmail: input.userEmail,
      action: "create",
      entityType: "inventory_movement",
      entityId: input.worksiteId,
      newState: {
        type: input.type,
        productId: input.productId,
        quantity: input.quantity,
        stockBefore: currentQty,
        stockAfter: currentQty,
      },
    }, tx)

    return currentQty
  }

  // egreso_desecho is a discard from warehouse stock.
  if (input.type === "egreso_desecho") {
    if (!(input.quantity > 0)) {
      throw new Error("La cantidad de un movimiento de desecho debe ser mayor que cero")
    }

    const [existing] = await tx
      .select()
      .from(worksiteStock)
      .where(and(
        eq(worksiteStock.worksiteId, input.worksiteId),
        eq(worksiteStock.productId, input.productId),
      ))
      .for("update")
    const currentQty = normalizeStockQuantity(existing?.quantity)
    /**
     * El recorte es deliberado: una baja puede documentar EPP que ya se entregó
     * y por tanto ya no está en bodega ("EPP ya entregado, descartado por
     * trabajador"), y ahí el movimiento es sólo registro. Lo que NO puede pasar
     * es que la cabecera del documento declare una magnitud distinta de la que
     * se aplicó — ver `registerStockDocument`, que reconcilia el folio con lo
     * efectivamente descontado (STK-001).
     */
    const deductQty = currentQty > 0 ? fromCents(Math.min(toCents(input.quantity), toCents(currentQty))) : 0
    const newQty = roundQty(currentQty - deductQty)

    if (deductQty > 0) {
      await tx.update(worksiteStock)
        .set({ quantity: newQty, lastMovementAt: now, updatedAt: now })
        .where(and(
          eq(worksiteStock.worksiteId, input.worksiteId),
          eq(worksiteStock.productId, input.productId),
        ))
    }

    await tx.insert(inventoryMovements).values({
      id: input.movementId ?? nanoid(),
      worksiteId: input.worksiteId,
      productId: input.productId,
      type: input.type,
      quantity: -deductQty,
      referenceType: input.referenceType ?? null,
      referenceId: input.referenceId ?? null,
      stockBefore: currentQty,
      stockAfter: newQty,
      performedBy: input.performedBy,
      reason: input.reason ?? null,
      notes: input.notes ?? null,
    })

    await recordAudit({
      userId: input.performedBy,
      userEmail: input.userEmail,
      action: "create",
      entityType: "inventory_movement",
      entityId: input.worksiteId,
      newState: {
        type: input.type,
        productId: input.productId,
        quantity: input.quantity,
        stockBefore: currentQty,
        stockAfter: newQty,
      },
    }, tx)

    return newQty
  }

  const { currentQty, newQty } = await applyStockDelta(tx, input, now)

  await tx.insert(inventoryMovements).values({
    id: input.movementId ?? nanoid(),
    worksiteId: input.worksiteId,
    productId: input.productId,
    type: input.type,
    quantity: input.quantity,
    referenceType: input.referenceType ?? null,
    referenceId: input.referenceId ?? null,
    stockBefore: currentQty,
    stockAfter: newQty,
    performedBy: input.performedBy,
    reason: input.reason ?? null,
    notes: input.notes ?? null,
  })

  await recordAudit({
    userId: input.performedBy,
    userEmail: input.userEmail,
    action: "create",
    entityType: "inventory_movement",
    entityId: input.worksiteId,
    newState: {
      type: input.type,
      productId: input.productId,
      quantity: input.quantity,
      stockBefore: currentQty,
      stockAfter: newQty,
    },
  }, tx)

  return newQty
}

async function applyStockDelta(tx: Tx, input: ApplyMovementInput, now: string) {
  if (input.quantity >= 0) {
    const [row] = await tx
      .insert(worksiteStock)
      .values({
        id: nanoid(),
        worksiteId: input.worksiteId,
        productId: input.productId,
        quantity: input.quantity,
        lastMovementAt: now,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: [worksiteStock.worksiteId, worksiteStock.productId],
        set: {
          quantity: sql`${worksiteStock.quantity} + ${input.quantity}::numeric`,
          lastMovementAt: now,
          updatedAt: now,
        },
      })
      .returning({
        stockBefore: sql<number>`${worksiteStock.quantity} - ${input.quantity}::numeric`,
        stockAfter: worksiteStock.quantity,
      })

    if (!row) throw new Error("No se pudo aplicar el movimiento de stock")
    return {
      currentQty: Number(row.stockBefore),
      newQty: Number(row.stockAfter),
    }
  }

  const [row] = await tx
    .update(worksiteStock)
    .set({
      quantity: sql`${worksiteStock.quantity} + ${input.quantity}::numeric`,
      lastMovementAt: now,
      updatedAt: now,
    })
    .where(
      and(
        eq(worksiteStock.worksiteId, input.worksiteId),
        eq(worksiteStock.productId, input.productId),
        sql`${worksiteStock.quantity} + ${input.quantity}::numeric >= 0`,
      ),
    )
    .returning({
      stockBefore: sql<number>`${worksiteStock.quantity} - ${input.quantity}::numeric`,
      stockAfter: worksiteStock.quantity,
    })

  if (row) {
    return {
      currentQty: Number(row.stockBefore),
      newQty: Number(row.stockAfter),
    }
  }

  const existing = await tx.query.worksiteStock.findFirst({
    where: and(
      eq(worksiteStock.worksiteId, input.worksiteId),
      eq(worksiteStock.productId, input.productId),
    ),
  })
  const currentQty = normalizeStockQuantity(existing?.quantity)
  throw new Error(
    `Stock insuficiente: disponible ${currentQty}, solicitado ${Math.abs(input.quantity)}`,
  )
}
