/**
 * De la nota de pedido aprobada a la OC en borrador, sin pasar por el formulario (NP-7, F17, D32).
 *
 * Armar la OC de una solicitud que nació de una nota costaba tres pantallas: /compras → «Generar OC» (el formulario) → la OC en
 * borrador → «Emitir». Cuando el formulario no tiene nada que decidir —cada línea ya trae proveedor, precio y catálogo— sólo
 * repite lo que la nota ya dijo. Este módulo salta ESE paso y nada más: crea el borrador con la creación de OC de siempre
 * (`createOrdersBySupplier`, que toma los bloqueos en el orden ítems → solicitud padre) y deja la OC en BORRADOR. No se emite
 * sola: revisar el borrador antes de emitir es una decisión de producto (2026-10-06) y D32 la conserva.
 *
 * Quién puede y qué se puede lo decide el servidor: la lista de /compras lo pregunta aquí para saber si ofrece el atajo, y la
 * acción vuelve a preguntarlo antes de crear (`createNoteDraftOrder`). Lo que falta para que el atajo valga se dice con su
 * motivo y se sigue por el formulario, que sigue siendo el camino general.
 */

import { and, asc, eq, inArray, type SQL } from "drizzle-orm"
import { db } from "@/db"
import { productSuppliers, products, purchaseRequestItems, purchaseRequests, suppliers } from "@/db/schema"
import { pendingPurchaseWhere } from "@/lib/adquisiciones/pending-purchase"
import { worksiteScopeSqlFor } from "@/lib/auth/scope"
import { requiresCatalog } from "@/lib/purchasing/requires-catalog"
import { countOf } from "@/lib/utils"
import { createOrdersBySupplier, type CreateOrderItemInput } from "./purchase-orders-create"
import { uncataloguedPartsMessage } from "./purchase-orders-status"

/** Una línea pendiente de compra de una solicitud, con todo lo que el atajo necesita para decidir. */
export interface NoteDraftLine {
  itemId: string
  requestId: string
  requestCode: string
  worksiteId: string
  requestType: string
  productId: string | null
  /** Nombre del producto del catálogo, o el texto libre con que se pidió. */
  name: string
  productNameFree: string | null
  isService: boolean
  quantity: number
  unitOfMeasure: string
  partsNoteItemId: string | null
  workOrderId: string | null
  suggestedSupplierId: string | null
  supplierName: string | null
  supplierIsActive: boolean | null
  supplierPaymentTerms: string | null
  /** Lo que estimó quien pidió (la nota lo trae del catálogo al enviarse a compra). */
  estimatedUnitPrice: number | null
  /** Precio del catálogo para ESTE proveedor, si lo hay. */
  catalogUnitPrice: number | null
  awardedQuotationId: string | null
  sortOrder: number
}

export interface NoteDraftPlan {
  requestId: string
  requestCode: string
  worksiteId: string
  supplierId: string
  supplierName: string
  paymentTerms: string | null
  items: CreateOrderItemInput[]
}

export type NoteDraftCheck =
  /** La solicitud no compra líneas de una nota de pedido (o no le queda nada por comprar): no hay atajo que ofrecer. */
  | { kind: "not_applicable" }
  /** Viene de una nota, pero algo obliga a pasar por el formulario. `reason` dice qué, en lenguaje de quien compra. */
  | { kind: "blocked"; reason: string }
  | { kind: "ready"; plan: NoteDraftPlan }

const positive = (value: number | null): value is number => value != null && Number.isFinite(value) && value > 0

/**
 * Decide, sobre las líneas pendientes de UNA solicitud, si la OC puede nacer sin el formulario. Pura: lo que lee la base lo
 * trae `loadNoteDraftLines`, así la lista y la acción deciden con la misma regla.
 *
 * El orden de los motivos es el orden en que se arreglan: primero el catálogo (sin producto no hay precio ni stock), después
 * el proveedor y por último el precio.
 */
export function evaluateNoteDraft(lines: readonly NoteDraftLine[]): NoteDraftCheck {
  if (lines.length === 0) return { kind: "not_applicable" }
  // Sólo el atajo de la nota: una solicitud con una línea que no viene de nota (o mezclada) sigue por el formulario sin ofrecer nada.
  if (lines.some((line) => !line.partsNoteItemId)) return { kind: "not_applicable" }
  const first = lines[0]!

  // La misma regla que `createOrderAction` (NP-6): un repuesto de una nota entra al stock con su producto, así que se cataloga ANTES.
  const uncatalogued = lines.filter((line) => requiresCatalog({
    requestType: line.requestType,
    productId: line.productId,
    workOrderId: line.workOrderId,
    partsNoteItemId: line.partsNoteItemId,
  }))
  if (uncatalogued.length > 0) {
    return { kind: "blocked", reason: uncataloguedPartsMessage(uncatalogued.map((line) => line.productNameFree)) }
  }

  // Un servicio puede entrar a la OC con el costo por definir, y eso se decide a mano.
  if (lines.some((line) => line.isService)) {
    return { kind: "blocked", reason: "Hay servicios con costo por definir: arma la orden en el formulario." }
  }
  // Una oferta adjudicada a varias líneas no dice cuánto vale cada una: el reparto lo hace quien compra.
  if (lines.some((line) => line.awardedQuotationId)) {
    return { kind: "blocked", reason: "Tiene una cotización adjudicada: revisa sus precios en el formulario." }
  }

  const withoutSupplier = lines.filter((line) => !line.suggestedSupplierId)
  if (withoutSupplier.length > 0) {
    return { kind: "blocked", reason: `Falta el proveedor sugerido en ${countOf(withoutSupplier.length, "línea")}: elígelo en el formulario.` }
  }
  const inactive = lines.find((line) => line.supplierIsActive === false)
  if (inactive) {
    return { kind: "blocked", reason: `${inactive.supplierName ?? "El proveedor sugerido"} está desactivado como proveedor: elige otro en el formulario.` }
  }
  if (new Set(lines.map((line) => line.suggestedSupplierId)).size > 1) {
    return { kind: "blocked", reason: "Las líneas tienen proveedores distintos: arma las órdenes en el formulario." }
  }

  const priced = lines.map((line) => ({ line, unitPrice: positive(line.estimatedUnitPrice) ? line.estimatedUnitPrice : positive(line.catalogUnitPrice) ? line.catalogUnitPrice : null }))
  const unpriced = priced.filter((entry) => entry.unitPrice === null)
  if (unpriced.length > 0) {
    return { kind: "blocked", reason: `Falta el precio de ${countOf(unpriced.length, "línea")}: complétalo en el formulario.` }
  }

  return {
    kind: "ready",
    plan: {
      requestId: first.requestId,
      requestCode: first.requestCode,
      worksiteId: first.worksiteId,
      supplierId: first.suggestedSupplierId!,
      supplierName: first.supplierName ?? "",
      paymentTerms: first.supplierPaymentTerms,
      items: priced.map(({ line, unitPrice }, index) => ({
        requestItemId: line.itemId,
        productId: line.productId,
        productNameFree: line.productNameFree,
        quantity: line.quantity,
        unitOfMeasure: line.unitOfMeasure,
        unitPrice,
        discount: 0,
        notes: null,
        sortOrder: index,
      })),
    },
  }
}

/**
 * Las líneas que hoy esperan OC de esas solicitudes, con el MISMO predicado de la cola de Compras (`pendingPurchaseWhere`: sin
 * cobertura activa, solicitud viva) y el alcance de faena de quien pregunta (`scope`, el predicado de la cola).
 */
export async function loadNoteDraftLines(requestIds: readonly string[], scope: SQL | undefined): Promise<Map<string, NoteDraftLine[]>> {
  const byRequest = new Map<string, NoteDraftLine[]>()
  if (requestIds.length === 0) return byRequest
  const rows = await db
    .select({
      itemId: purchaseRequestItems.id,
      requestId: purchaseRequestItems.requestId,
      requestCode: purchaseRequests.code,
      worksiteId: purchaseRequests.worksiteId,
      requestType: purchaseRequests.requestType,
      productId: purchaseRequestItems.productId,
      productName: products.name,
      productNameFree: purchaseRequestItems.productNameFree,
      isService: products.isService,
      quantity: purchaseRequestItems.quantity,
      unitOfMeasure: purchaseRequestItems.unitOfMeasure,
      partsNoteItemId: purchaseRequestItems.partsNoteItemId,
      workOrderId: purchaseRequestItems.workOrderId,
      suggestedSupplierId: purchaseRequestItems.suggestedSupplierId,
      supplierName: suppliers.name,
      supplierIsActive: suppliers.isActive,
      supplierPaymentTerms: suppliers.paymentTerms,
      estimatedUnitPrice: purchaseRequestItems.estimatedUnitPrice,
      catalogUnitPrice: productSuppliers.unitPrice,
      awardedQuotationId: purchaseRequestItems.awardedQuotationId,
      sortOrder: purchaseRequestItems.sortOrder,
    })
    .from(purchaseRequestItems)
    .innerJoin(purchaseRequests, eq(purchaseRequestItems.requestId, purchaseRequests.id))
    .leftJoin(products, eq(products.id, purchaseRequestItems.productId))
    .leftJoin(suppliers, eq(suppliers.id, purchaseRequestItems.suggestedSupplierId))
    // Una fila por (producto, proveedor): el índice único de `product_suppliers` lo garantiza.
    .leftJoin(productSuppliers, and(
      eq(productSuppliers.productId, purchaseRequestItems.productId),
      eq(productSuppliers.supplierId, purchaseRequestItems.suggestedSupplierId),
    ))
    .where(pendingPurchaseWhere(scope, inArray(purchaseRequestItems.requestId, [...requestIds])))
    .orderBy(asc(purchaseRequestItems.requestId), asc(purchaseRequestItems.sortOrder), asc(purchaseRequestItems.id))

  for (const row of rows) {
    const list = byRequest.get(row.requestId) ?? []
    list.push({
      ...row,
      name: row.productName ?? row.productNameFree ?? "(sin nombre)",
      isService: row.isService ?? false,
    })
    byRequest.set(row.requestId, list)
  }
  return byRequest
}

/** Qué atajo ofrece cada solicitud de la página de Compras. Una solicitud sin líneas por comprar no aparece en el mapa. */
export async function checkNoteDraftOrders(requestIds: readonly string[], scope: SQL | undefined): Promise<Map<string, NoteDraftCheck>> {
  const lines = await loadNoteDraftLines(requestIds, scope)
  return new Map([...lines].map(([requestId, requestLines]) => [requestId, evaluateNoteDraft(requestLines)]))
}

/** El atajo no procede; el mensaje es el motivo, tal como se le dice a quien compra. */
export class NoteDraftOrderRefusal extends Error {
  constructor(message: string) {
    super(message)
    this.name = "NoteDraftOrderRefusal"
  }
}

export interface NoteDraftOrderResult {
  orderId: string
  requestCode: string
  supplierName: string
  lineCount: number
}

/**
 * Crea la OC en BORRADOR de una solicitud que compra líneas de una nota de pedido. Vuelve a decidir aquí, con el alcance de quien
 * llama, si el atajo procede: la lista pudo quedar vieja (otro comprador armó la OC, un proveedor se desactivó) y la
 * interfaz nunca es la frontera. La creación es la de siempre: bloqueo ítems → solicitud padre, cobertura y proveedor activo
 * revalidados bajo bloqueo, y la auditoría de la OC.
 */
export async function createNoteDraftOrder(input: {
  requestId: string
  actor: { userId: string; email?: string | null }
  scope: string[] | "all"
}): Promise<NoteDraftOrderResult> {
  const check = (await checkNoteDraftOrders([input.requestId], worksiteScopeSqlFor(input.scope, purchaseRequests.worksiteId))).get(input.requestId)
  if (!check || check.kind === "not_applicable") {
    throw new NoteDraftOrderRefusal("Esta solicitud ya no tiene ítems por comprar de una nota de pedido: actualiza la pantalla.")
  }
  if (check.kind === "blocked") throw new NoteDraftOrderRefusal(check.reason)

  const { plan } = check
  const [orderId] = await createOrdersBySupplier({
    worksiteId: plan.worksiteId,
    worksiteScope: input.scope,
    createdBy: input.actor.userId,
    userEmail: input.actor.email ?? undefined,
    paymentTerms: plan.paymentTerms,
    orders: [{ supplierId: plan.supplierId, items: plan.items }],
  })
  return { orderId: orderId!, requestCode: plan.requestCode, supplierName: plan.supplierName, lineCount: plan.items.length }
}
