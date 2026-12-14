import { eq, inArray } from "drizzle-orm"
import type { Session } from "next-auth"
import { db } from "@/db"
import { mantPartsNoteItems, purchaseRequestItems, purchaseRequests, worksites } from "@/db/schema"
import { safeActionMessage } from "@/lib/action-error"
import { logger } from "@/lib/logger"
import { permissionForRequestType } from "@/lib/request-types"
import { deleteRequest } from "@/lib/services/requests-delete"
import { approveRepuestoWithoutQuotation, persistRepuestoDraft, submitRepuestoRequest } from "@/lib/services/repuestos"
import { getUserIdsWithPermission, notifyAfterCommit, notifyManyUser } from "@/lib/services/notifications"
import { listSpareParts } from "@/lib/services/spare-parts-catalog"
import { viewerFromSession } from "../access"
import { inWorksiteScope, NP_PERMISSIONS } from "./access"
import { assertCanApprove, loadNoteContext, NoteRefusal, NOT_FOUND_NOTE } from "./context"
import { loadPartsNotePrefill } from "./prefill"
import { whyNoteLinesAreLocked } from "./status"
import { notifyPartsNoteStatusChanged } from "./notifications"
import { unlinkNoteItemsFromRequestTx } from "./request-link"

/**
 * «Aceptar la nota = aprobar su compra» (ADR 0001, D30 a D32): envía a compra las líneas pendientes de UNA nota. Arma
 * una sola solicitud de repuestos con esas líneas (`partsNoteItemId`), la envía y la aprueba en el acto a nombre de quien
 * decide (decisión `approve` con `roleContext: 'mantencion_np'`). Así cae sola en la cola «Pendientes de orden de compra»
 * de /compras (`pendingPurchaseWhere`) y Compras genera la OC desde ahí.
 *
 * Aprueba SIEMPRE, con o sin precio y con o sin OT (D31): una nota nace sin precio y quien compra le pregunta al
 * proveedor si lo tiene antes de comprar, así que la regla de cotización/umbral no se evalúa. Se logra con
 * `partsNoteAcceptance` en `submitRepuestoRequest`, que sólo vale si todos los ítems compran una línea de nota.
 *
 * Reutiliza el camino de siempre —`loadPartsNotePrefill` (qué líneas se pueden comprar y con qué equipo/OT),
 * `persistRepuestoDraft`, `submitRepuestoRequest`, `approveRepuestoWithoutQuotation`—: ninguna regla se repite aquí.
 *
 * Quién: `mant:np:approve` y la faena de la nota en el alcance (D32; 2026-12-02, ADR 0001 D35: enviar a compra ES aprobar la
 * compra). `mant:np:purchase` sigue con «Comprar» a mano (`?np=`), y resolver las líneas (reservar, rechazar) sigue siendo de
 * `mant:np:manage`.
 *
 * Un rechazo del envío (la OT ya no está abierta, una línea ya no se puede comprar) borra el borrador —las líneas vuelven a
 * pendiente— y se propaga con su mensaje. Si lo que falla es la aprobación, la solicitud ya está enviada: queda esperando en
 * Aprobaciones y el resultado lo dice (`approved: false`), sin deshacer nada.
 */

export interface SendToPurchaseResult {
  requestId: string
  requestCode: string
  /** La solicitud quedó aprobada: ya espera su OC en Compras. `false`: quedó enviada y espera en Aprobaciones. */
  approved: boolean
  lineCount: number
  message: string
}

/** La nota no tiene líneas por enviar: quien acepta una nota sin líneas pendientes no tiene nada que comprar, y eso no es un fallo. */
export class NoLinesToSendError extends NoteRefusal {
  constructor(code: string) {
    super(`La nota ${code} no tiene líneas pendientes por enviar a compra.`)
    this.name = "NoLinesToSendError"
  }
}

/** Quien decide deja este contexto en la decisión de aprobación (columna de texto libre, sin CHECK). */
export const NOTE_APPROVAL_ROLE_CONTEXT = "mantencion_np"

const lineWord = (count: number) => (count === 1 ? "1 línea" : `${count} líneas`)

/** Precio estimado de cada repuesto de catálogo (sólo orienta a Compras, no decide nada): el que precarga el formulario de solicitudes, el último de compra o el de referencia. */
async function catalogPrices(productIds: ReadonlyArray<string | null>): Promise<Map<string, number>> {
  const ids = [...new Set(productIds.filter((id): id is string => !!id))]
  const prices = new Map<string, number>()
  if (ids.length === 0) return prices
  for (const part of await listSpareParts({ ids, includeInactive: true })) {
    const price = part.lastPrice != null && part.lastPrice > 0 ? part.lastPrice : part.referencePrice
    if (price != null && price > 0) prices.set(part.id, Math.round(price))
  }
  return prices
}

/**
 * El proveedor que la nota sugiere para cada línea (F17): la solicitud lo hereda para que Compras no lo vuelva a teclear y, si todas
 * las líneas traen proveedor y precio, pueda crear el borrador de la OC sin pasar por el formulario (`note-draft-order.ts`).
 */
async function noteLineSuppliers(noteItemIds: readonly string[]): Promise<Map<string, { suggestedSupplierId: string | null; supplierHint: string | null }>> {
  if (noteItemIds.length === 0) return new Map()
  const rows = await db
    .select({ id: mantPartsNoteItems.id, suggestedSupplierId: mantPartsNoteItems.suggestedSupplierId, supplierHint: mantPartsNoteItems.supplierHint })
    .from(mantPartsNoteItems)
    .where(inArray(mantPartsNoteItems.id, [...noteItemIds]))
  return new Map(rows.map((row) => [row.id, { suggestedSupplierId: row.suggestedSupplierId, supplierHint: row.supplierHint }]))
}

async function requestCodeOf(requestId: string): Promise<string> {
  const [row] = await db.select({ code: purchaseRequests.code }).from(purchaseRequests).where(eq(purchaseRequests.id, requestId))
  return row?.code ?? requestId
}

async function worksiteNameOf(worksiteId: string): Promise<string> {
  const [row] = await db.select({ name: worksites.name }).from(worksites).where(eq(worksites.id, worksiteId))
  return row?.name ?? "otra faena"
}

/**
 * Si la aprobación automática no pudo, la solicitud quedó enviada: se avisa a quienes aprueban repuestos, como al enviar una
 * solicitud a mano (`solicitudes/actions-module/submit.ts`). Después del commit y sin romper si el aviso falla.
 */
function notifyApprovers(input: { requestId: string; code: string; itemCount: number; actor: string }): void {
  notifyAfterCommit(() => getUserIdsWithPermission(permissionForRequestType("repuestos", "approve")).then((approverIds) =>
    notifyManyUser(approverIds, {
      type: "request_submitted",
      title: `Nueva solicitud: ${input.code}`,
      body: `${input.actor} envió una solicitud con ${input.itemCount} ítem${input.itemCount !== 1 ? "s" : ""}`,
      entityType: "purchase_request",
      entityId: input.requestId,
      entityHref: `/solicitudes/${input.requestId}`,
    }),
  ))
}

/**
 * El borrador que no pudo enviarse no puede dejar sus líneas «en compra» apuntando a nada: se borra y vuelven a pendiente.
 * Si el borrador no se borra (NP-12), sus ítems se desvinculan de las líneas y las líneas vuelven a pendiente, en la misma
 * transacción: no queda ninguna línea «en compra» sin solicitud visible.
 */
async function discardDraft(requestId: string, noteItemIds: string[], session: Session): Promise<void> {
  try {
    await deleteRequest(requestId, session.user.id, { userEmail: session.user.email ?? undefined })
  } catch (error) {
    logger.error("[sendPartsNoteLinesToPurchase] no se pudo borrar el borrador", error)
    try {
      await db.transaction(async (tx) => {
        await tx.update(purchaseRequestItems).set({ partsNoteItemId: null }).where(eq(purchaseRequestItems.requestId, requestId))
        await unlinkNoteItemsFromRequestTx(tx, { noteItemIds, actorUserId: session.user.id })
      })
    } catch (unlinkError) {
      logger.error("[sendPartsNoteLinesToPurchase] no se pudieron desvincular las líneas del borrador", unlinkError)
    }
  }
}

/** De dónde viene el envío: «aceptar» la nota entera, o «líneas» (por línea o en lote). Sólo cambia el texto de la justificación. */
export type SendToPurchaseOrigin = "aceptar" | "lineas"

export async function sendPartsNoteLinesToPurchase(
  session: Session,
  input: { noteId: string; lineIds?: string[]; origin?: SendToPurchaseOrigin },
): Promise<SendToPurchaseResult> {
  const viewer = viewerFromSession(session)
  if (!viewer.permissions.includes(NP_PERMISSIONS.approve)) {
    throw new NoteRefusal("No tienes permiso para aprobar notas de pedido: enviar una línea a compra es aprobar su compra.")
  }
  const note = await loadNoteContext(db, input.noteId)
  if (!note) throw new NoteRefusal(NOT_FOUND_NOTE)
  assertCanApprove(viewer, note)
  if (note.status === "en_espera") throw new NoteRefusal("La nota está en espera: acéptala primero.")
  const locked = whyNoteLinesAreLocked(note.status, note.code)
  if (locked) throw new NoteRefusal(locked)

  // Las líneas que se pueden comprar hoy (pendientes, o «en compra» cuyas compras murieron), con su equipo y su OT.
  const prefill = await loadPartsNotePrefill(viewer, input.noteId)
  if (!prefill) throw new NoLinesToSendError(note.code)
  const wanted = input.lineIds ? new Set(input.lineIds) : null
  if (wanted && wanted.size === 0) throw new NoteRefusal("Elige al menos una línea para enviar a compra.")
  const lines = wanted ? prefill.items.filter((line) => wanted.has(line.partsNoteItemId)) : prefill.items
  if (wanted && lines.length < wanted.size) {
    const missing = wanted.size - lines.length
    throw new NoteRefusal(`${missing === 1 ? "Una de las líneas ya no está pendiente" : `${missing} de las líneas ya no están pendientes`} en la nota ${note.code}: actualiza la pantalla.`)
  }

  const prices = await catalogPrices(lines.map((line) => line.productId))
  const suppliersByLine = await noteLineSuppliers(lines.map((line) => line.partsNoteItemId))
  const actor = session.user.name ?? session.user.email ?? "jefatura"
  const justification = input.origin === "aceptar"
    ? `Nota de pedido ${note.code} aceptada por ${actor}`
    : `Nota de pedido ${note.code} enviada a compra por ${actor}`
  // Con OT, la solicitud nace en la faena que abastece la NP (la de ejecución de la OT, o la actual del equipo; `stockWorksiteOf`).
  const withOrder = !!prefill.workOrderId
  const requestWorksiteId = withOrder ? prefill.worksiteId : note.worksiteId
  // `assertCanApprove` acepta la faena de la nota O la actual del equipo, pero la solicitud nace en UNA: quien envía tiene que tenerla
  // en su alcance, o la solicitud quedaría en una faena que no puede ver ni aprobar.
  if (!inWorksiteScope(viewer, requestWorksiteId)) {
    throw new NoteRefusal(withOrder
      ? `La faena donde se recibe este repuesto (${await worksiteNameOf(requestWorksiteId)}) no es de tu alcance: pide a quien la gestiona allí que la envíe a compra.`
      : "Esta nota de pedido es de una faena que no es de tu alcance.")
  }
  const requestId = await persistRepuestoDraft(session, {
    worksiteId: requestWorksiteId,
    urgency: prefill.urgency,
    // F15: nadie declaró una fecha (la nota no la tiene), así que la solicitud no la inventa: con «hoy» una urgencia de rutina
    // aparecía como vencida y lo detenido no se distinguía. La urgencia y el motivo dicen cuánto apura; la fecha queda vacía.
    requiredDate: null,
    justification,
    items: lines.map((line, index) => ({
      productId: line.productId,
      description: line.description,
      quantity: line.quantity,
      unitOfMeasure: line.unitOfMeasure,
      sortOrder: index,
      notes: line.partNumber ? `N° de parte: ${line.partNumber}` : null,
      vehicleId: withOrder ? prefill.vehicleId : line.chargeVehicleId,
      workOrderId: prefill.workOrderId,
      partsNoteItemId: line.partsNoteItemId,
      estimatedUnitPrice: (line.productId ? prices.get(line.productId) : undefined) ?? null,
      suggestedSupplierId: suppliersByLine.get(line.partsNoteItemId)?.suggestedSupplierId ?? null,
      supplierHint: suppliersByLine.get(line.partsNoteItemId)?.supplierHint ?? null,
    })),
  })

  try {
    await submitRepuestoRequest({ requestId, userId: session.user.id, userEmail: session.user.email ?? undefined, partsNoteAcceptance: true })
  } catch (error) {
    await discardDraft(requestId, lines.map((line) => line.partsNoteItemId).filter((id): id is string => !!id), session)
    throw error
  }

  // Las líneas ya quedaron «en compra» (el vínculo se confirmó al guardar el borrador): el autor de la nota lo sabe sin preguntar (M13).
  notifyAfterCommit(() => notifyPartsNoteStatusChanged([input.noteId]))
  const requestCode = await requestCodeOf(requestId)
  const done = { requestId, requestCode, lineCount: lines.length }
  try {
    await approveRepuestoWithoutQuotation({
      requestId,
      userId: session.user.id,
      userEmail: session.user.email ?? undefined,
      roleContext: NOTE_APPROVAL_ROLE_CONTEXT,
      justification,
      worksiteIds: viewer.isGlobal ? "all" : [...viewer.worksiteIds],
    })
  } catch (error) {
    logger.error("[sendPartsNoteLinesToPurchase] la solicitud quedó enviada sin aprobar", error)
    notifyApprovers({ requestId, code: requestCode, itemCount: lines.length, actor })
    const why = safeActionMessage(error, "no se pudo aprobar")
    return { ...done, approved: false, message: `La solicitud ${requestCode} quedó enviada a aprobación: ${why}.` }
  }
  return { ...done, approved: true, message: `${lineWord(lines.length)} a Compras (${requestCode}).` }
}
