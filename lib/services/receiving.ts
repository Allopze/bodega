/**
 * Receiving service — register receipt of goods from a purchase order.
 * Handles receipt + receipt items + OC quantity updates + item status transitions
 * + worksite stock ingress.
 */

import { eq, and, asc, inArray, notInArray, ne } from "drizzle-orm"
import { db, type Tx } from "@/db"
import {
  receipts, receiptItems,
  dispatchGuides,
  purchaseOrders, purchaseOrderItems,
  purchaseRequestItems,
  products,
} from "@/db/schema"
import { nanoid } from "@/lib/id"
import { codeYear, formatQty, requiresWholeQuantity } from "@/lib/utils"
import { nextCodeTx } from "@/lib/code-sequences"
import { recordAudit } from "@/lib/audit"
import { receiveItemTx, receiveOfficeItemTx } from "./item-state"
import { applyMovementTx } from "./stock"
import { OFFICE_ORIGIN_LABEL, officeWorksiteStatus, prepareDispatchGuideForOfficeReceiptTx, resolveOfficeWorksite } from "./dispatch-guides"
import { notifyManyUser, notifyAfterCommit } from "./notifications"
import { notifyWorkOrderPartsReceived } from "./mantencion/work-orders/notifications"
import { notifyPartsNoteLinesArrived } from "./mantencion/parts-notes/notifications"
import { addToAllocationTx, freeStockTx, lockForStockTx } from "./mantencion/parts"
import { recalcNotesOfLinesTx } from "./mantencion/parts-notes/arrival-reversal"
import { closeOrderTx } from "./purchasing-module/receiving"
import {
  collectRequesterShortfallNoticesTx,
  flushRequesterShortfallNotifications,
  type PendingRequesterNotification,
  type RequesterShortfall,
} from "./requester-shortfall-notify"
import { RECEIVABLE_ORDER_STATUSES } from "@/lib/work-queue-labels"
import { persistPurchaseOrderInvoiceReconciliationTx } from "./purchasing-module/invoice-reconciliation-service"
import { completeEmergencyResourceServiceCaseTx, type EmergencyServiceCertificate } from "./emergency-resource-service"
import { CLIENT_SUBMISSION_MISMATCH_MESSAGE } from "./client-submission"
import { isUniqueViolation } from "@/lib/action-error"

/* ── Types ──────────────────────────────────────────────────────────────────── */

export interface ReceiptItemInput {
  purchaseOrderItemId: string
  quantityReceived:    number
  quantityRejected?:   number
  quantityDamaged?:    number
  notes?:              string | null
  maintenanceDate?:    string | null
  nextExpiryDate?:     string | null
  certificate?:        EmergencyServiceCertificate | null
}

export interface RegisterReceiptInput {
  purchaseOrderId:  string
  receivedBy:       string
  userEmail?:       string
  stage:            "office" | "faena"
  worksiteId?:      string | null
  dispatchGuideNo?: string | null
  notes?:           string | null
  items:            ReceiptItemInput[]
  /**
   * Id del envío del formulario (`lib/services/client-submission.ts`). Con él,
   * un reintento de la misma recepción devuelve la ya registrada en vez de
   * ingresar el stock otra vez.
   */
  clientSubmissionId?: string | null
}

export interface RegisterReceiptResult {
  receiptId: string
  /** `true` si el envío ya estaba registrado: no se movió nada y no se avisó a nadie. */
  replayed:  boolean
}

const RECEIPT_SUBMISSION_INDEX = "uq_receipts_client_submission"

/**
 * La recepción que ya registró este envío, o `null`. Si el id existe pero lo usó
 * otra persona u otra OC, rechaza: el id deduplica, no autoriza.
 */
async function findReceiptSubmission(
  client: Pick<Tx, "select">,
  input: Pick<RegisterReceiptInput, "clientSubmissionId" | "receivedBy" | "purchaseOrderId">,
): Promise<string | null> {
  if (!input.clientSubmissionId) return null
  const [existing] = await client
    .select({ id: receipts.id, receivedBy: receipts.receivedBy, purchaseOrderId: receipts.purchaseOrderId })
    .from(receipts)
    .where(eq(receipts.clientSubmissionId, input.clientSubmissionId))
    .limit(1)
  if (!existing) return null
  if (existing.receivedBy !== input.receivedBy || existing.purchaseOrderId !== input.purchaseOrderId) {
    throw new Error(CLIENT_SUBMISSION_MISMATCH_MESSAGE)
  }
  return existing.id
}

/**
 * Id de la bodega-oficina, o `null` si el despliegue no la tiene configurada.
 *
 * `resolveOfficeWorksite` lanza a propósito donde se va a mover stock —
 * equivocarse de bodega corrompe el kardex—, pero acá sólo se usa para
 * *comparar* contra la faena de la OC (ver `REC-001`). Una instalación sin
 * oficina configurada no debe impedir una recepción en faena.
 */
async function officeWorksiteIdOrNull(client: Parameters<typeof resolveOfficeWorksite>[0]): Promise<string | null> {
  const status = await officeWorksiteStatus(client)
  return status.ok ? status.worksite.id : null
}

function isRealIsoDate(value: string | null | undefined): value is string {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const date = new Date(`${value}T00:00:00.000Z`)
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value
}

/* ── Register receipt ────────────────────────────────────────────────────────── */

type Arrival = { requesterId: string; requestId: string; code: string; requestItemIds: Set<string> }

/** Aviso al solicitante de que sus ítems de una solicitud llegaron a la etapa. */
function arrivalNotice(stage: RegisterReceiptInput["stage"], place: string, arrival: Arrival) {
  const count = arrival.requestItemIds.size
  const subject = count === 1
    ? `El ítem de tu solicitud ${arrival.code}`
    : `${count} ítems de tu solicitud ${arrival.code}`
  return {
    type: "receipt_done" as const,
    title: stage === "office" ? `Pedido recibido en ${place}` : "Tu pedido llegó a faena",
    body: stage === "office"
      ? count === 1
        ? `${subject} llegó al checkpoint de ${place} y se prepara su traslado a faena.`
        : `${subject} llegaron al checkpoint de ${place} y se preparan para su traslado a faena.`
      : count === 1
        ? `${subject} fue recepcionado en faena y está disponible para entrega.`
        : `${subject} fueron recepcionados en faena y están disponibles para entrega.`,
    entityType: "purchase_request",
    entityId: arrival.requestId,
    entityHref: `/solicitudes/${arrival.requestId}`,
  }
}

/**
 * Repuestos (ADR mantención 0001): lo que se recibe entra al stock y, si el ítem de
 * solicitud trae OT, se reserva. Regla de bloqueo 3: ANTES del ciclo de ítems y de
 * cualquier movimiento de un repuesto se toman, en el orden global, las OT de las
 * líneas, la faena de stock y las filas de stock (`lockForStockTx`, ordenadas).
 *
 * Primero las líneas de OC de esos repuestos (`FOR UPDATE`, por id): el ciclo las
 * vuelve a bloquear después y la guía las bloquea antes que el stock, así que tomar
 * el stock sin ellas invertiría el orden y abriría un deadlock entre una recepción
 * en oficina y el despacho de una guía de la misma OC.
 */
async function lockSparePartStockTx(tx: Tx, input: {
  purchaseOrderId: string
  items: ReceiptItemInput[]
  stockWorksiteId: string
}): Promise<void> {
  const receivedIds = input.items.filter((item) => item.quantityReceived > 0).map((item) => item.purchaseOrderItemId)
  if (receivedIds.length === 0) return
  const lines = await tx
    .select({ id: purchaseOrderItems.id, productId: purchaseOrderItems.productId, requestItemId: purchaseOrderItems.requestItemId })
    .from(purchaseOrderItems)
    .innerJoin(products, eq(products.id, purchaseOrderItems.productId))
    .where(and(
      inArray(purchaseOrderItems.id, receivedIds),
      eq(purchaseOrderItems.purchaseOrderId, input.purchaseOrderId),
      eq(products.isSparePart, true),
    ))
  if (lines.length === 0) return

  await tx.select({ id: purchaseOrderItems.id }).from(purchaseOrderItems)
    .where(inArray(purchaseOrderItems.id, lines.map((line) => line.id)))
    .orderBy(asc(purchaseOrderItems.id))
    .for("update")

  const requestItemIds = lines.flatMap((line) => (line.requestItemId ? [line.requestItemId] : []))
  const workOrders = requestItemIds.length === 0 ? [] : await tx
    .select({ workOrderId: purchaseRequestItems.workOrderId })
    .from(purchaseRequestItems)
    .where(inArray(purchaseRequestItems.id, requestItemIds))
  await lockForStockTx(tx, {
    workOrderIds: workOrders.flatMap((row) => (row.workOrderId ? [row.workOrderId] : [])),
    worksiteId: input.stockWorksiteId,
    productIds: lines.flatMap((line) => (line.productId ? [line.productId] : [])),
  })
}

export async function registerReceipt(
  input: RegisterReceiptInput,
  worksiteIds: string[] | 'all' = 'all',
): Promise<string> {
  return (await registerReceiptOnce(input, worksiteIds)).receiptId
}

/**
 * `registerReceipt` que además dice si el envío era un reintento ya registrado
 * (`replayed`), para que la acción descarte lo que subió de nuevo (certificados).
 */
export async function registerReceiptOnce(
  input: RegisterReceiptInput,
  worksiteIds: string[] | 'all' = 'all',
): Promise<RegisterReceiptResult> {
  if (input.items.length === 0) {
    throw new Error("At least one received item is required")
  }
  const itemIds = input.items.map((item) => item.purchaseOrderItemId)
  if (new Set(itemIds).size !== itemIds.length) {
    throw new Error("Receipt contains duplicated order items")
  }

  const receiptId = nanoid()
  const now       = new Date().toISOString()
  // NP-11: el año del código es el de Chile (codeYear), no el del servidor.
  const year      = codeYear()

  // notifyAfterCommit sólo difiere al microtask: dentro del tx se drenaría en el
  // siguiente await, antes del COMMIT. Se acumulan y se disparan al salir.
  //
  // Un aviso de llegada por solicitud, no por línea: una recepción de 12 líneas
  // mandaba 12 correos idénticos al mismo solicitante (producción, 2026-10-05).
  // Mismo criterio que la aprobación masiva (`requester-approval-notify.ts`).
  const arrivals = new Map<string, Arrival>()
  let arrivalPlace = OFFICE_ORIGIN_LABEL
  // Líneas que pidió una OT de mantención y que esta recepción dejó COMPLETAS en
  // faena, por OT. La recepción parcial no avisa: mantención no puede actuar
  // hasta que el repuesto está entero. Un aviso por OT y recepción.
  const partsArrivals = new Map<string, Set<string>>()
  // De esas líneas, las que nacieron de una nota de pedido: su autor también recibe aviso.
  const partsNoteLines = new Map<string, Set<string>>()
  // ADR 0001 (2026-11-27): líneas de NP SIN OT que esta recepción atendió en faena. Su estado se recalcula al final.
  const noteLinesWithoutOt = new Set<string>()
  // De esas, las compras que esta recepción dejó COMPLETAS en faena: su autor recibe aviso (la nota con OT lo recibe por la OT).
  const noteArrivalsWithoutOt = new Set<string>()
  const countArrival = (requestItemId: string, request: { id: string; code: string; requesterId: string | null }) => {
    if (!request.requesterId) return
    const arrival = arrivals.get(request.id)
      ?? { requesterId: request.requesterId, requestId: request.id, code: request.code, requestItemIds: new Set<string>() }
    arrival.requestItemIds.add(requestItemId)
    arrivals.set(request.id, arrival)
  }
  // `E2E-001`: avisos de saldo recortado. Van por separado porque se resuelven
  // al final de la transacción (necesitan el código de la recepción y hay que
  // deduplicarlos contra los que devuelve el cierre automático de la OC).
  let shortfallNotices: PendingRequesterNotification[] = []

  const outcome = await db.transaction(async (tx): Promise<{ replayOf: string } | { code: string }> => {
    arrivals.clear()
    partsArrivals.clear()
    partsNoteLines.clear()
    noteLinesWithoutOt.clear()
    noteArrivalsWithoutOt.clear()
    shortfallNotices = []
    const shortfalls: RequesterShortfall[] = []
    // Read order INSIDE the transaction to avoid stale status checks.
    const [order] = await tx.select().from(purchaseOrders)
      .where(eq(purchaseOrders.id, input.purchaseOrderId)).for("update")
    if (!order) throw new Error(`Purchase order ${input.purchaseOrderId} not found`)
    if (worksiteIds !== 'all' && !worksiteIds.includes(order.worksiteId)) {
      throw new Error("No tienes acceso a esta faena")
    }
    // El reintento de un envío ya registrado se reconoce ANTES de validar el
    // estado: la primera recepción pudo dejar la OC recibida, y entonces el
    // reintento chocaría con «no se puede recibir» en vez de mostrar lo hecho.
    // El bloqueo de la OC (arriba) serializa dos envíos simultáneos: el segundo
    // llega acá con el primero ya confirmado y lo encuentra.
    const replayOf = await findReceiptSubmission(tx, input)
    if (replayOf) return { replayOf }
    if (!RECEIVABLE_ORDER_STATUSES.includes(order.status)) {
      throw new Error(`Cannot receive against order in state '${order.status}'`)
    }
    const directFaena = order.deliveryMode === "directo_faena"
    if (directFaena && input.stage === "office") {
      throw new Error("Esta OC es de despacho directo a faena; no registra llegada a oficina")
    }
    if (!directFaena && input.stage === "faena" && order.status === "sent") {
      throw new Error("Debes registrar primero la llegada a oficina antes de recibir en faena")
    }
    if (!directFaena && input.stage === "faena") {
      const [guide] = await tx
        .select({ id: dispatchGuides.id, code: dispatchGuides.code, status: dispatchGuides.status })
        .from(dispatchGuides)
        .where(and(
          eq(dispatchGuides.purchaseOrderId, input.purchaseOrderId),
          notInArray(dispatchGuides.status, ["cancelled"]),
        ))
        .limit(1)
      if (guide) {
        throw new Error(`La recepción final debe cotejarse con la guía ${guide.code} desde Recepciones`)
      }
    }

    const worksiteId = order.worksiteId
    if (input.worksiteId && input.worksiteId !== worksiteId) {
      throw new Error("La faena de recepción debe coincidir con la OC")
    }
    const office = input.stage === "office" ? await resolveOfficeWorksite(tx) : null
    arrivalPlace = office?.name ?? OFFICE_ORIGIN_LABEL
    const receiptWorksiteId = office?.id ?? worksiteId

    /**
     * REC-001 (auditoría 2026-09-14): una OC `via_oficina` cuya faena de destino
     * ES la bodega-oficina ingresaba el mismo stock dos veces en la misma
     * bodega —una al registrar la llegada a oficina y otra al "recibir en
     * faena"—, porque el destino de ambos movimientos era el mismo id. No hay
     * traslado que documentar: `prepareDispatchGuideForOfficeReceiptTx` ya
     * devuelve `null` en ese caso, así que tampoco existe una GDI que compense.
     * La etapa de faena sigue siendo obligatoria (cierra la OC y avanza el ítem
     * de solicitud), pero no vuelve a mover el saldo.
     *
     * Misma guarda que `returnStockToOfficeTx`: "la bodega de Oficina no puede
     * devolverse el saldo a sí misma".
     *
     * En `directo_faena` la mercadería nunca pasó por oficina, así que la etapa
     * de faena es el único ingreso y debe emitirse aunque el destino sea la
     * propia oficina.
     */
    const faenaStockWorksiteId = input.stage === "faena" && !directFaena
      ? (await officeWorksiteIdOrNull(tx)) === worksiteId ? null : worksiteId
      : worksiteId

    const txCode = await nextCodeTx(tx, "REC", year)

    await tx.insert(receipts).values({
      id:              receiptId,
      code:            txCode,
      purchaseOrderId: input.purchaseOrderId,
      receivedBy:      input.receivedBy,
      receivedAt:      now,
      locationType:    input.stage,
      worksiteId: receiptWorksiteId,
      dispatchGuideNo: input.dispatchGuideNo ?? null,
      status:          "closed",
      notes:           input.notes ?? null,
      clientSubmissionId: input.clientSubmissionId ?? null,
      createdAt:       now,
    })

    // La faena donde el repuesto queda guardado: la de la oficina en su etapa, la de destino en faena
    // (en REC-001 es la propia oficina: no hay movimiento, pero la reserva sí se crea ahí).
    const sparePartStockWorksiteId = office?.id ?? faenaStockWorksiteId ?? worksiteId
    await lockSparePartStockTx(tx, {
      purchaseOrderId: input.purchaseOrderId,
      items: input.items,
      stockWorksiteId: sparePartStockWorksiteId,
    })

    for (const ri of input.items) {
      const qtyRec = ri.quantityReceived
      const qtyRej = ri.quantityRejected ?? 0
      const qtyDmg = ri.quantityDamaged  ?? 0

      // Lock the OC item row to serialize concurrent receipts on the same item.
      const [lockedOcItem] = await tx
        .select()
        .from(purchaseOrderItems)
        .where(eq(purchaseOrderItems.id, ri.purchaseOrderItemId))
        .for("update")

      if (!lockedOcItem || lockedOcItem.purchaseOrderId !== input.purchaseOrderId) {
        throw new Error(`OC item ${ri.purchaseOrderItemId} not in this order`)
      }

      const requestItem = lockedOcItem.requestItemId
        ? await tx.query.purchaseRequestItems.findFirst({
          where: eq(purchaseRequestItems.id, lockedOcItem.requestItemId),
          columns: { id: true, emergencyResourceId: true, workOrderId: true, partsNoteItemId: true },
        })
        : null
      const isEmergencyService = Boolean(requestItem?.emergencyResourceId)
      if (isEmergencyService && input.stage === "faena" && qtyRec > 0) {
        if (!ri.maintenanceDate) throw new Error("La recepción del extintor exige fecha de mantención.")
        if (!ri.nextExpiryDate) throw new Error("La recepción del extintor exige próximo vencimiento.")
        if (!isRealIsoDate(ri.maintenanceDate)) throw new Error("La fecha de mantención del extintor es inválida.")
        if (!isRealIsoDate(ri.nextExpiryDate)) throw new Error("El próximo vencimiento del extintor es inválido.")
        if (ri.nextExpiryDate <= ri.maintenanceDate) throw new Error("El próximo vencimiento debe ser posterior a la mantención.")
      }

      // Office stage caps at the ordered quantity; faena stage caps at what already arrived at
      // office for via_oficina OCs, or directly at the ordered quantity for directo_faena OCs.
      const currentReceived = input.stage === "office"
        ? (lockedOcItem.quantityOfficeReceived ?? 0)
        : (lockedOcItem.quantityReceived ?? 0)
      const dispositionCapacity = input.stage === "office"
        ? lockedOcItem.quantity
        : directFaena
          ? lockedOcItem.quantity
          : (lockedOcItem.quantityOfficeReceived ?? 0)

      if (!Number.isFinite(qtyRec) || qtyRec < 0) {
        throw new Error("Received quantity cannot be negative")
      }
      if (qtyRej < 0 || qtyDmg < 0) {
        throw new Error("Rejected and damaged quantities cannot be negative")
      }
      // Lo que se cuenta llega entero. El formulario ya avanza de a 1 según la
      // unidad (`quantityStep`), pero un «1,5» tipeado o un payload armado a
      // mano registraba medio casco: la columna es `real` y lo aceptaba.
      if (requiresWholeQuantity(lockedOcItem.unitOfMeasure)) {
        const fractional = [qtyRec, qtyRej, qtyDmg].find((qty) => !Number.isInteger(qty))
        if (fractional !== undefined) {
          const product = lockedOcItem.productId
            ? await tx.query.products.findFirst({ where: eq(products.id, lockedOcItem.productId), columns: { name: true } })
            : null
          const name = product?.name ?? lockedOcItem.productNameFree ?? "Esta línea"
          throw new Error(`${name} se registra en cantidades enteras (${lockedOcItem.unitOfMeasure}); indicaste ${formatQty(fractional)}.`)
        }
      }
      // M-3: una línea 100% rechazada/dañada llega con qtyRec = 0. Se acepta
      // mientras haya alguna cantidad (recibida, rechazada o dañada); no suma
      // stock ni avanza el ítem de solicitud.
      if (qtyRec + qtyRej + qtyDmg <= 0) {
        throw new Error("Registra al menos una cantidad (recibida, rechazada o dañada)")
      }
      const dispositions = await tx
        .select({
          quantityReceived: receiptItems.quantityReceived,
          quantityRejected: receiptItems.quantityRejected,
          quantityDamaged: receiptItems.quantityDamaged,
        })
        .from(receiptItems)
        .innerJoin(receipts, eq(receiptItems.receiptId, receipts.id))
        .where(and(
          eq(receiptItems.purchaseOrderItemId, ri.purchaseOrderItemId),
          eq(receipts.locationType, input.stage),
        ))
      const alreadyDisposed = dispositions.reduce(
        (total, disposition) => total
          + disposition.quantityReceived
          + disposition.quantityRejected
          + disposition.quantityDamaged,
        0,
      )
      const requestedDisposition = qtyRec + qtyRej + qtyDmg
      if (requestedDisposition > dispositionCapacity - alreadyDisposed) {
        // El saldo descuenta lo recibido + lo rechazado + lo dañado en esta etapa.
        // Se informan ambas cifras: el id interno de la línea no le decía nada al
        // recepcionista y era lo único que salía en pantalla.
        const pending = dispositionCapacity - alreadyDisposed
        throw new Error(`La disposición excede el saldo pendiente de la línea: quedan ${pending} y estás registrando ${requestedDisposition} (disposition exceeds pending quantity)`)
      }

      const totalNowReceived = currentReceived + qtyRec
      const lineStatus = qtyRec === 0
        ? (qtyDmg > qtyRej ? "damaged" : "rejected")
        : (totalNowReceived >= lockedOcItem.quantity ? "received" : "partially_received")
      const receiptItemId = nanoid()
      await tx.insert(receiptItems).values({
        id:                  receiptItemId,
        receiptId,
        purchaseOrderItemId: ri.purchaseOrderItemId,
        quantityReceived:    qtyRec,
        quantityRejected:    qtyRej,
        quantityDamaged:     qtyDmg,
        status:              lineStatus,
        notes:               ri.notes ?? null,
      })

      /**
       * `E2E-001` (punto 2 de 3): lo rechazado o dañado consume el cupo de la
       * etapa sin sumar stock ni avanzar el ítem de solicitud. El saldo queda
       * muerto —la única salida es cerrar o anular la OC— y hasta acá el
       * solicitante no se enteraba: sólo recibía aviso cuando su ítem llegaba a
       * oficina (`receipt_done`) o completo a faena. Se avisa en las dos etapas:
       * un rechazo en oficina también significa "no llega entero".
       */
      if (lockedOcItem.requestItemId && qtyRej + qtyDmg > 0) {
        shortfalls.push({
          requestItemId: lockedOcItem.requestItemId,
          missingQuantity: qtyRej + qtyDmg,
          cause: "recepcion_rechazo",
          documentCode: txCode,
        })
      }

      // Sin cantidad buena recibida no hay avance de OC, stock ni ítem: solo queda
      // el registro del rechazo/daño en receiptItems.
      if (qtyRec > 0) {
        await tx
          .update(purchaseOrderItems)
          .set(input.stage === "office"
            ? { quantityOfficeReceived: totalNowReceived }
            : { quantityReceived: totalNowReceived })
          .where(eq(purchaseOrderItems.id, ri.purchaseOrderItemId))

        if (input.stage === "office" && lockedOcItem.requestItemId) {
          const reqItem = await tx.query.purchaseRequestItems.findFirst({
            where: eq(purchaseRequestItems.id, lockedOcItem.requestItemId),
            with: { request: { columns: { requesterId: true, code: true, id: true } } },
          })
          if (reqItem?.request) countArrival(reqItem.id, reqItem.request)
        }

        if (input.stage === "office" && lockedOcItem.requestItemId) {
          await receiveOfficeItemTx(tx, lockedOcItem.requestItemId, input.receivedBy, {
            fullReceived: totalNowReceived >= lockedOcItem.quantity,
            userEmail: input.userEmail,
          })
        }

        if (input.stage === "faena" && lockedOcItem.requestItemId) {
          const fullReceived = totalNowReceived >= lockedOcItem.quantity
          await receiveItemTx(tx, lockedOcItem.requestItemId, input.receivedBy, {
            fullReceived,
            userEmail: input.userEmail,
          })
          // La línea de NP sin OT espera lo que la faena recibe de su OC: se recalcula al final de la transacción.
          const [noteLink] = await tx
            .select({ noteItemId: purchaseRequestItems.partsNoteItemId, workOrderId: purchaseRequestItems.workOrderId })
            .from(purchaseRequestItems)
            .where(eq(purchaseRequestItems.id, lockedOcItem.requestItemId))
            .limit(1)
          if (noteLink?.noteItemId && !noteLink.workOrderId) noteLinesWithoutOt.add(noteLink.noteItemId)

          // F-7: notify the original requester when the item is fully received at faena.
          if (fullReceived) {
            const reqItem = await tx.query.purchaseRequestItems.findFirst({
              where: eq(purchaseRequestItems.id, lockedOcItem.requestItemId),
              columns: { id: true, workOrderId: true, partsNoteItemId: true },
              with: { request: { columns: { requesterId: true, code: true, id: true } } },
            })
            if (reqItem?.request) countArrival(reqItem.id, reqItem.request)
            if (reqItem?.partsNoteItemId && !reqItem.workOrderId) noteArrivalsWithoutOt.add(reqItem.id)
            if (reqItem?.workOrderId) {
              const lines = partsArrivals.get(reqItem.workOrderId) ?? new Set<string>()
              lines.add(reqItem.id)
              partsArrivals.set(reqItem.workOrderId, lines)
              if (reqItem.partsNoteItemId) {
                const noteLines = partsNoteLines.get(reqItem.workOrderId) ?? new Set<string>()
                noteLines.add(reqItem.id)
                partsNoteLines.set(reqItem.workOrderId, noteLines)
              }
            }

            if (isEmergencyService && fullReceived && qtyRej === 0 && qtyDmg === 0) {
              await completeEmergencyResourceServiceCaseTx(tx, {
                requestItemId: lockedOcItem.requestItemId,
                receiptItemId,
                actorUserId: input.receivedBy,
                maintenanceDate: ri.maintenanceDate!,
                nextExpiryDate: ri.nextExpiryDate!,
                certificate: ri.certificate,
              })
            }
          }
        }

        const stockWorksiteId = input.stage === "office" ? office?.id : faenaStockWorksiteId
        if (lockedOcItem.productId) {
          const product = await tx.query.products.findFirst({
            where: eq(products.id, lockedOcItem.productId),
          })
          // Un servicio del catálogo es evidencia y costo, no una unidad física: conserva
          // su historial de recepción pero nunca crea saldo ni kárdex que alguien pueda
          // entregar después. Todo lo demás —repuestos incluidos (ADR mantención 0001,
          // D1)— entra al stock de la bodega donde se recibe.
          if (product && !product.isService) {
            if (stockWorksiteId) {
              await applyMovementTx(tx, {
                worksiteId: stockWorksiteId,
                productId:   lockedOcItem.productId,
                type:        "ingreso_oc",
                quantity:    qtyRec,
                referenceType: "receipt",
                referenceId: receiptId,
                performedBy: input.receivedBy,
                userEmail:   input.userEmail,
                notes:       `Recepción ${txCode}, ${input.stage === "office" ? `ingreso en ${office?.name ?? OFFICE_ORIGIN_LABEL}` : `guía ${input.dispatchGuideNo ?? "s/n"}`}`,
              })
            }
            // El repuesto que llega a la faena para una OT queda reservado para ella (D5). En la
            // oficina no: ahí es stock de la oficina y la reserva nace al despachar la guía (D11).
            // Si la OT ya cerró o se anuló, `addToAllocationTx` devuelve `null` y el stock queda libre.
            if (product.isSparePart && input.stage === "faena" && requestItem?.workOrderId) {
              // REC-001 (sin movimiento: el stock ya estaba en la oficina): sólo se reserva lo que
              // sigue libre ahí. Entre la llegada y esta etapa pudo darse de baja, y reservar de más
              // bloquearía toda salida posterior de ese repuesto en la oficina.
              const reservable = stockWorksiteId
                ? qtyRec
                : Math.min(qtyRec, await freeStockTx(tx, sparePartStockWorksiteId, lockedOcItem.productId))
              if (reservable > 0) await addToAllocationTx(tx, {
                workOrderId: requestItem.workOrderId,
                worksiteId: sparePartStockWorksiteId,
                productId: lockedOcItem.productId,
                quantity: reservable,
                source: "recepcion",
                receiptId,
                requestItemId: requestItem.id,
                noteItemId: requestItem.partsNoteItemId ?? null,
                actorUserId: input.receivedBy,
                userEmail: input.userEmail,
              })
            }
          }
        }
      }
    }

    if (input.stage === "office") {
      await prepareDispatchGuideForOfficeReceiptTx(tx, {
        receiptId,
        purchaseOrderId: input.purchaseOrderId,
        preparedBy: input.receivedBy,
        userEmail: input.userEmail,
      })
    }

    const rolledUpStatus = await rollupOrderReceiptStatus(input.purchaseOrderId, tx, order.deliveryMode)

    // Fully received closes the order in the same transaction: there's no separate
    // "receiving in progress" state to sit in once every item has arrived.
    // `E2E-001`: el aviso del rechazo/daño se resuelve antes del cierre
    // automático para que, si ambos hablan del mismo faltante, el que sobreviva
    // a la deduplicación sea el que nombra la causa concreta (el rechazo).
    const receiptNotices = await collectRequesterShortfallNoticesTx(tx, shortfalls)

    let closeNotices: PendingRequesterNotification[] = []
    if (rolledUpStatus === "received") {
      closeNotices = await closeOrderTx(
        tx,
        { ...order, status: "received" },
        input.receivedBy,
        "Cierre automático: recepción completa",
        { userEmail: input.userEmail },
      )
    }
    shortfallNotices = [...receiptNotices, ...closeNotices]

    // La cantidad aceptada del proveedor es un eje de conciliación. Se
    // recalcula dentro del mismo commit para que ficha, cola y exportación no
    // observen una recepción nueva con una proyección tributaria anterior.
    await persistPurchaseOrderInvoiceReconciliationTx(tx, input.purchaseOrderId)

    // Las notas de pedido sin OT que esta recepción atiende: al final, después de la orden de compra (el orden de bloqueo
    // de la recepción: la nota es lo último). Con OT no hace falta: su llegada pasa por la reserva (`addToAllocationTx`).
    if (noteLinesWithoutOt.size > 0) {
      await recalcNotesOfLinesTx(tx, {
        noteItemIds: [...noteLinesWithoutOt],
        reason: `Recepción ${txCode}`,
        actorUserId: input.receivedBy,
        userEmail: input.userEmail,
      })
    }

    await recordAudit({
      userId:     input.receivedBy,
      userEmail:  input.userEmail,
      action:     "create",
      entityType: "receipt",
      entityId:   receiptId,
      entityCode: txCode,
      newState:   {
        purchaseOrderId: input.purchaseOrderId,
        stage:           input.stage,
        worksiteId,
        itemCount:       input.items.length,
      },
    }, tx)
    return { code: txCode }
  }).catch(async (error: unknown) => {
    // Respaldo del índice único: si dos envíos iguales llegaran a escribir a la
    // vez sin pasar por el bloqueo de la OC, el segundo cae acá y devuelve el
    // primero.
    if (input.clientSubmissionId && isUniqueViolation(error, RECEIPT_SUBMISSION_INDEX)) {
      const replayOf = await findReceiptSubmission(db, input)
      if (replayOf) return { replayOf }
    }
    throw error
  })

  if ("replayOf" in outcome) return { receiptId: outcome.replayOf, replayed: true }

  for (const arrival of arrivals.values()) {
    notifyAfterCommit(() => notifyManyUser([arrival.requesterId], arrivalNotice(input.stage, arrivalPlace, arrival)))
  }
  // Mantención: una vez por OT, con las líneas que quedaron completas en esta recepción.
  for (const [workOrderId, lines] of partsArrivals) {
    const noteLines = partsNoteLines.get(workOrderId)
    notifyAfterCommit(() => notifyWorkOrderPartsReceived({
      workOrderId, receiptId, actorUserId: input.receivedBy, itemCount: lines.size,
      ...(noteLines?.size ? { requestItemIds: [...noteLines] } : {}),
    }))
  }
  // Notas de pedido sin OT: una vez por recepción, al autor de cada nota (idempotente por nota y recepción).
  if (noteArrivalsWithoutOt.size > 0) {
    notifyAfterCommit(() => notifyPartsNoteLinesArrived({ receiptId, actorUserId: input.receivedBy, requestItemIds: [...noteArrivalsWithoutOt] }))
  }
  flushRequesterShortfallNotifications(shortfallNotices)

  return { receiptId, replayed: false }
}

/* ── Roll up OC status based on received quantities ────────────────────────────  */

/**
 * REC-003: se exporta porque la anulación de una recepción necesita recalcular
 * exactamente lo mismo que el registro. Duplicar la regla habría sido la vía
 * para que el reverso y el avance dejaran de coincidir.
 */
export async function rollupOrderReceiptStatus(
  orderId: string,
  tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
  deliveryMode: string,
): Promise<string | null> {
  const ocItems = await tx
    .select({
      quantity:               purchaseOrderItems.quantity,
      quantityOfficeReceived: purchaseOrderItems.quantityOfficeReceived,
      quantityReceived:       purchaseOrderItems.quantityReceived,
    })
    .from(purchaseOrderItems)
    .where(and(
      eq(purchaseOrderItems.purchaseOrderId, orderId),
      ne(purchaseOrderItems.status, "cancelled"),
    ))

  if (ocItems.length === 0) return null

  // Deterministic rollup from item quantities. For via_oficina OCs office is always
  // first, so the invariant quantityReceived ≤ quantityOfficeReceived ≤ quantity holds,
  // giving a monotonic chain: sent → partially_office_received → office_received →
  // partially_received → received. directo_faena OCs skip office entirely and derive
  // status from faena quantities alone.
  const allFaena  = ocItems.every((i) => (i.quantityReceived       ?? 0) >= i.quantity)
  const anyFaena  = ocItems.some( (i) => (i.quantityReceived       ?? 0) > 0)

  let newStatus: string
  if (deliveryMode === "directo_faena") {
    // Direct-to-faena OCs never pass through the office checkpoint; status is
    // derived purely from faena-received quantities.
    if (allFaena)      newStatus = "received"
    else if (anyFaena) newStatus = "partially_received"
    else return null
  } else {
    const allOffice = ocItems.every((i) => (i.quantityOfficeReceived ?? 0) >= i.quantity)
    const anyOffice = ocItems.some( (i) => (i.quantityOfficeReceived ?? 0) > 0)
    if (allFaena)        newStatus = "received"
    else if (anyFaena)   newStatus = "partially_received"
    else if (allOffice)  newStatus = "office_received"
    else if (anyOffice)  newStatus = "partially_office_received"
    else return null
  }

  const now = new Date().toISOString()
  await tx
    .update(purchaseOrders)
    .set({ status: newStatus, updatedAt: now })
    // Never pull a manually closed/cancelled order back into the receiving flow.
    .where(and(
      eq(purchaseOrders.id, orderId),
      notInArray(purchaseOrders.status, ["closed", "cancelled"]),
    ))

  return newStatus
}
