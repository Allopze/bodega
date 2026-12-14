import { readClientSubmissionId } from "@/lib/services/client-submission"
import { earliestDeliveryDate } from "@/lib/validation/operations"
import type {
  DeliveryStockProductOption, DeliveryWorkerOption, DeliveryWorksiteOption, StockCoverableRequestItem,
} from "./delivery-form.types"

/**
 * Borrador local de la ENTREGA (OFF-4, D51). Lo tecleado sobrevive a una recarga o a una señal caída; no se envía solo.
 *
 * NUNCA entran la firma de quien recibe ni el comprobante (archivo): la firma se vuelve a pedir y el archivo a adjuntar. Tampoco
 * la «Carga inicial» —un modo que sólo el servidor ofrece a quien tiene el permiso y que se vuelve a marcar a propósito— ni una
 * fecha fuera del plazo de hoy. Al restaurar se revalida contra el stock y las solicitudes de hoy: un producto sin stock se
 * suelta, la cantidad se topa al stock y el vínculo con una solicitud (`requestItemId`) sólo sobrevive si la solicitud sigue
 * cubierta por el stock para ese trabajador; si no, la línea queda como entrega libre y se avisa. Nunca se re-vincula a ciegas.
 */

/** Los cuatro motivos que documenta la columna `return_reason`. */
export const RETURN_REASONS = ["desgastado", "dañado", "vencido", "otro"] as const

/**
 * ENT-002 (auditoría 2026-09-14): el canje "entrego nuevo, retiro usado" existía en el esquema (`delivery_items.return_*`), en
 * la impresión del comprobante y en la trazabilidad, pero ninguna pantalla lo registraba. Estos cinco campos son la pantalla
 * que faltaba; van en la línea del EPP nuevo porque es donde la tabla ya tiene las columnas.
 */
export type DeliveryLine = {
  productId: string
  /** Ítem de solicitud recibido que esta línea entrega (trazabilidad OC → entrega). */
  requestItemId?: string | null
  quantity: number
  notes: string | null
  returnProductId: string | null
  returnProductNameFree: string | null
  returnQuantity: number | null
  returnReason: string | null
  returnNotes: string | null
}

export interface DeliveryDraftState {
  sourceWorksiteId: string
  workerId: string
  deliveredAt: string
  lines: DeliveryLine[]
  receiverName: string
  notes: string
}

/** Una clave por apertura: «Entregar» desde un enlace (producto, solicitud o trabajador) no pisa el borrador libre. */
export function deliveryDraftKey(initial: { productId?: string; requestItemId?: string; workerId?: string; sourceWorksiteId?: string }): string {
  const parts = [initial.sourceWorksiteId, initial.productId, initial.requestItemId, initial.workerId].map((part) => part ?? "")
  return parts.every((part) => part === "") ? "entrega-nueva" : `entrega-nueva:${parts.join(":")}`
}

/** Los valores guardables. Sin firma, sin archivo y sin «Carga inicial»: ver la nota del módulo. */
export function buildDeliveryDraftValues(state: DeliveryDraftState): Record<string, string> {
  return {
    sourceWorksiteId: state.sourceWorksiteId,
    workerId: state.workerId,
    deliveredAt: state.deliveredAt,
    lines: JSON.stringify(state.lines),
    receiverName: state.receiverName,
    notes: state.notes,
  }
}

export interface DeliveryDraftContext {
  worksites: DeliveryWorksiteOption[]
  workers: DeliveryWorkerOption[]
  stockProducts: DeliveryStockProductOption[]
  coverableItems: StockCoverableRequestItem[]
  today: string
  backdatingDays: number
  /** «Entregar» desde EPP por entregar: ese vínculo lo validó la página para ese producto. */
  initialRequestItemId?: string
  initialProductId?: string
}

export interface RestoredDeliveryDraft {
  sourceWorksiteId: string
  workerId: string
  /** `null`: la fecha guardada ya no cabe en el plazo; queda la del formulario. */
  deliveredAt: string | null
  lines: DeliveryLine[]
  receiverName: string
  notes: string
  /** Líneas que cerraban una solicitud que el stock ya no cubre (o que es de otro trabajador). */
  unlinkedLines: number
  /** Líneas que ya no tienen stock en la bodega y se soltaron. */
  droppedLines: number
  submissionId: string | null
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)
const stringOr = (value: unknown, fallback = "") => (typeof value === "string" ? value : fallback)

function parseJson(value: unknown): unknown {
  if (typeof value !== "string") return null
  try { return JSON.parse(value) } catch { return null }
}

/** Lo restaurable del borrador, o `null` si no queda nada que valga (bodega o trabajador inexistentes y sin textos). */
export function readDeliveryDraft(
  values: Record<string, unknown>,
  submissionId: string | null | undefined,
  ctx: DeliveryDraftContext,
): RestoredDeliveryDraft | null {
  const savedSource = stringOr(values.sourceWorksiteId)
  if (!ctx.worksites.some((worksite) => worksite.id === savedSource)) return null

  // El trabajador es de la faena de la bodega desde la que se entrega: uno que ya no está, o que cambió de faena, se suelta.
  const savedWorker = ctx.workers.find((worker) => worker.id === stringOr(values.workerId))
  const workerId = savedWorker && savedWorker.worksiteId === savedSource ? savedWorker.id : ""

  const available = new Map(
    ctx.stockProducts
      .filter((product) => product.sourceWorksiteId === savedSource && product.stockQuantity > 0)
      .map((product) => [product.productId, product] as const),
  )
  const coverByRequestItemId = new Map(ctx.coverableItems.map((candidate) => [candidate.requestItemId, candidate] as const))
  const returnProductIds = new Set(
    ctx.stockProducts.filter((product) => product.sourceWorksiteId === savedSource && product.isEpp).map((product) => product.productId),
  )

  let unlinkedLines = 0
  let droppedLines = 0
  const lines: DeliveryLine[] = []
  const rawLines = parseJson(values.lines)
  for (const raw of Array.isArray(rawLines) ? rawLines : []) {
    if (!isRecord(raw) || typeof raw.productId !== "string") continue
    const product = available.get(raw.productId)
    if (!product || lines.some((line) => line.productId === raw.productId)) { droppedLines += product ? 0 : 1; continue }

    // El vínculo con la solicitud: sólo si hoy el stock la sigue cubriendo, en esta bodega, para este producto y trabajador.
    // Una solicitud cubierta se entrega exactamente por lo pedido, y eso tiene que caber en el stock.
    const savedLink = typeof raw.requestItemId === "string" && raw.requestItemId ? raw.requestItemId : null
    const cover = savedLink ? coverByRequestItemId.get(savedLink) : undefined
    const coverStillValid = Boolean(cover)
      && cover!.worksiteId === savedSource && cover!.productId === product.productId
      && (!cover!.workerId || cover!.workerId === workerId) && cover!.quantity <= product.stockQuantity
    // «EPP por entregar» (recibido en faena): no está entre las cubiertas, lo validó la página para su producto.
    const receivedItemLink = Boolean(savedLink) && savedLink === ctx.initialRequestItemId && product.productId === ctx.initialProductId
    let requestItemId: string | null = null
    let quantity = typeof raw.quantity === "number" && Number.isFinite(raw.quantity) ? raw.quantity : 0
    if (savedLink && coverStillValid) { requestItemId = savedLink; quantity = cover!.quantity }
    else if (savedLink && receivedItemLink) requestItemId = savedLink
    else if (savedLink) unlinkedLines += 1

    quantity = Math.min(Math.max(quantity, 0), product.stockQuantity)
    if (product.isEpp) quantity = Math.floor(quantity)
    if (quantity <= 0) { droppedLines += 1; continue }

    // El canje del EPP usado: un producto retirado que ya no es del catálogo de la bodega deja el canje sin declarar.
    const returnQuantity = typeof raw.returnQuantity === "number" && Number.isInteger(raw.returnQuantity) && raw.returnQuantity > 0 ? raw.returnQuantity : null
    const returnProductId = typeof raw.returnProductId === "string" && returnProductIds.has(raw.returnProductId) ? raw.returnProductId : null
    const returnFree = typeof raw.returnProductNameFree === "string" ? raw.returnProductNameFree : null
    const hasReturn = returnQuantity !== null && (returnProductId !== null || returnFree !== null)
    lines.push({
      productId: product.productId,
      requestItemId,
      quantity,
      notes: null,
      returnProductId: hasReturn ? returnProductId : null,
      returnProductNameFree: hasReturn && returnProductId === null ? returnFree : null,
      returnQuantity: hasReturn ? returnQuantity : null,
      returnReason: hasReturn && (RETURN_REASONS as readonly string[]).includes(stringOr(raw.returnReason)) ? stringOr(raw.returnReason) : null,
      returnNotes: null,
    })
  }

  const receiverName = stringOr(values.receiverName)
  const notes = stringOr(values.notes)
  if (lines.length === 0 && !workerId && !receiverName.trim() && !notes.trim()) return null

  const savedDate = stringOr(values.deliveredAt)
  const dateFits = /^\d{4}-\d{2}-\d{2}$/.test(savedDate)
    && savedDate >= earliestDeliveryDate(ctx.today, ctx.backdatingDays) && savedDate <= ctx.today
  return {
    sourceWorksiteId: savedSource,
    workerId,
    deliveredAt: dateFits ? savedDate : null,
    lines,
    receiverName,
    notes,
    unlinkedLines,
    droppedLines,
    submissionId: readClientSubmissionId(submissionId),
  }
}
