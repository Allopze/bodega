import { eq } from "drizzle-orm"
import { db, type Tx } from "@/db"
import {
  purchaseRequests,
  purchaseRequestItems,
  requestItemAttributes,
  approvalDecisions,
  products,
} from "@/db/schema"
import { nanoid } from "@/lib/id"
import { nextCodeTx } from "@/lib/code-sequences"
import { recordAudit } from "@/lib/audit"
import { linkNoteItemsToRequestTx, unlinkNoteItemsFromRequestTx } from "@/lib/services/mantencion/parts-notes/resolve"
import { assertLinkedWorkOrderOpen, fleetVehicleProblem } from "./linked-work-order"
import { assertPartsNoteLineBuyable, partsNoteLineHasWorkOrder } from "./linked-parts-note"
import type { RequestModuleConfig, RequestServiceInput } from "../request-config"
import type { Session } from "next-auth"

/**
 * Campos libres que describen el equipo. Con un equipo de flota elegido los dice
 * el registro del vehículo, así que no se guardan como atributos del ítem: dos
 * fuentes para el mismo dato terminaban contradiciéndose.
 */
const FREE_EQUIPMENT_FIELDS = new Set(["equipmentName", "patent", "brand", "model"])

/**
 * Con un repuesto de catálogo el N° de parte lo dice el producto: guardarlo
 * también como atributo del ítem sería una segunda fuente que se desfasa en
 * cuanto alguien corrige el catálogo.
 */
const CATALOG_PART_FIELDS = new Set(["partNumber"])

/**
 * Valida el vínculo del ítem con la flota: el equipo existe, está activo y es de
 * la faena de la solicitud, y la OT —si viene— es una orden abierta de ese mismo
 * equipo. La base lo exige también (FK y CHECK), pero con mensajes que sólo
 * entiende quien mantiene el esquema.
 */
async function assertItemFleetLink(
  tx: Tx,
  worksiteId: string,
  item: { vehicleId?: string | null; workOrderId?: string | null },
): Promise<void> {
  const vehicleId = item.vehicleId?.trim() || null
  const workOrderId = item.workOrderId?.trim() || null
  if (!vehicleId) {
    if (workOrderId) throw new Error("La OT exige elegir el equipo de flota")
    return
  }

  const problem = await fleetVehicleProblem(tx, worksiteId, vehicleId)
  if (problem) throw new Error(problem)

  if (!workOrderId) return
  await assertLinkedWorkOrderOpen(tx, { workOrderId, vehicleId })
}

/**
 * El producto elegido para un ítem de repuestos existe, es un repuesto de
 * catálogo y sigue activo. El CHECK de la base impide que un EPP o un servicio
 * sea repuesto, pero nada impide que el cliente mande el id de un EPP: sin esta
 * lectura una solicitud de repuestos podía colgar de cualquier producto.
 *
 * `alreadySaved`: el borrador ya tenía ese repuesto guardado. Si lo desactivaron
 * después, volver a guardar (el autoguardado lo hace solo) no puede fallar: el
 * repuesto se conserva y es el envío el que lo frena
 * (`inactiveRequestProductsMessage`). Sólo se rechaza elegir uno ya inactivo.
 */
async function assertCatalogSparePart(tx: Tx, productId: string, alreadySaved: boolean): Promise<void> {
  const [product] = await tx
    .select({ name: products.name, sku: products.sku, isActive: products.isActive, isSparePart: products.isSparePart })
    .from(products)
    .where(eq(products.id, productId))
  if (!product) throw new Error("El repuesto elegido ya no existe en el catálogo")
  if (!product.isSparePart) throw new Error(`«${product.name}» no es un repuesto del catálogo`)
  if (!product.isActive && !alreadySaved) {
    throw new Error(`El repuesto «${product.name}» (${product.sku}) está inactivo: elige otro o descríbelo con texto libre`)
  }
}

export async function persistDraft(
  config: Pick<RequestModuleConfig, "requestType" | "codePrefix" | "attributeNames">,
  session: Session,
  data: RequestServiceInput,
): Promise<string> {
  const isEdit = !!data.id
  const requestId = data.id ?? nanoid()
  const now = new Date().toISOString()
  const year = new Date().getFullYear()

  await db.transaction(async (tx) => {
    // Repuestos que el borrador ya tenía guardados (ver `assertCatalogSparePart`).
    const savedProductIds = new Set<string>()
    // Líneas de nota de pedido que el borrador ya compraba: sólo las nuevas se vinculan, y
    // una ya guardada no frena el autoguardado si la NP cambió después. Se identifican por la
    // línea y no por el ítem: el formulario no conoce los ids de los ítems que guardó, así que
    // cada autoguardado los recrea con ids nuevos.
    const savedNoteItemIds = new Set<string>()
    if (isEdit) {
      // DAT-3: lockeado — sin esto, un submitRequest concurrente puede mover
      // la solicitud a 'submitted' con ítems 'requested' justo entre esta
      // lectura y el DELETE de más abajo, que igual borraría esos ítems ya
      // enviados y crearía 'draft' nuevos bajo una solicitud que ya no lo es.
      const [existing] = await tx
        .select({ id: purchaseRequests.id, requesterId: purchaseRequests.requesterId, status: purchaseRequests.status })
        .from(purchaseRequests)
        .where(eq(purchaseRequests.id, requestId))
        .for("update")
      if (!existing) throw new Error("Solicitud no encontrada")
      if (existing.status !== "draft") {
        throw new Error("Solo se puede editar una solicitud en borrador")
      }
      if (existing.requesterId !== session.user.id) {
        throw new Error("Solo el solicitante puede editar su propia solicitud")
      }

      await tx.update(purchaseRequests).set({
        worksiteId:   data.worksiteId,
        urgency:      data.urgency,
        deliveryMode: data.deliveryMode ?? "directo_faena",
        requiredDate: data.requiredDate,
        notes:        data.justification || null,
        updatedAt:    now,
      }).where(eq(purchaseRequests.id, requestId))

      await tx.delete(approvalDecisions).where(
        eq(approvalDecisions.requestId, requestId),
      )

      for (const saved of await tx
        .select({
          productId: purchaseRequestItems.productId,
          partsNoteItemId: purchaseRequestItems.partsNoteItemId,
        })
        .from(purchaseRequestItems)
        .where(eq(purchaseRequestItems.requestId, requestId))) {
        if (saved.productId) savedProductIds.add(saved.productId)
        if (saved.partsNoteItemId) savedNoteItemIds.add(saved.partsNoteItemId)
      }
      await tx.delete(purchaseRequestItems).where(eq(purchaseRequestItems.requestId, requestId))
    } else {
      const code = await nextCodeTx(tx, config.codePrefix, year)
      await tx.insert(purchaseRequests).values({
        id:          requestId,
        code,
        worksiteId:  data.worksiteId,
        requesterId: session.user.id,
        requestType: config.requestType,
        urgency:     data.urgency,
        deliveryMode: data.deliveryMode ?? "directo_faena",
        requiredDate: data.requiredDate,
        notes:       data.justification || null,
        status:      "draft",
        createdAt:   now,
        updatedAt:   now,
      })

      await recordAudit({
        userId:     session.user.id,
        userEmail:  session.user.email ?? undefined,
        action:     "create",
        entityType: "purchase_request",
        entityId:   requestId,
        entityCode: code,
        newState:   { status: "draft", requestType: config.requestType },
      }, tx)
    }

    const noteLinks: Array<{ noteItemId: string; requestItemId: string }> = []
    const keptNoteItemIds = new Set<string>()

    for (const [i, item] of data.items.entries()) {
      const itemId = item.id ?? nanoid()
      // Sólo una solicitud de repuestos compra líneas de nota de pedido. La línea dice si su NP tiene OT: con OT, el ítem
      // nombra esa OT y su equipo; sin OT (ADR 0001, 2026-11-27), el ítem se pide sin OT y con el equipo de cargo de la línea.
      let partsNoteItemId = config.requestType === "repuestos" ? (item.partsNoteItemId?.trim() || null) : null
      const lineHasWorkOrder = partsNoteItemId ? await partsNoteLineHasWorkOrder(tx, partsNoteItemId) : false
      // Una línea de nota SIN OT trae su equipo de la línea (`chargeVehicleId`), no del formulario: lo que el formulario mande
      // como equipo se ignora, así que un equipo que ya no sirve (trasladado o de baja) no puede frenar la compra.
      const lineSetsVehicle = !!partsNoteItemId && !lineHasWorkOrder
      if (!lineSetsVehicle) await assertItemFleetLink(tx, data.worksiteId, item)
      let vehicleId = item.vehicleId?.trim() || null
      let workOrderId = lineSetsVehicle || vehicleId ? (item.workOrderId?.trim() || null) : null
      // Una línea de una nota CON OT sólo se compra con esa OT: sin OT en el ítem no se vincula (la línea queda pendiente).
      if (partsNoteItemId && lineHasWorkOrder && !workOrderId) partsNoteItemId = null
      if (partsNoteItemId) {
        const alreadySaved = savedNoteItemIds.has(partsNoteItemId)
        const linked = await assertPartsNoteLineBuyable(tx, { partsNoteItemId, workOrderId, worksiteId: data.worksiteId }, { alreadySaved, actor: session })
        if (linked.workOrderId === null) {
          workOrderId = null
          // El equipo de cargo se impone sólo si todavía vale para la faena de la solicitud (misma regla que `assertItemFleetLink`):
          // si no, el ítem va sin equipo y el cargo se conserva en la línea de la nota.
          vehicleId = linked.chargeVehicleId && !(await fleetVehicleProblem(tx, data.worksiteId, linked.chargeVehicleId))
            ? linked.chargeVehicleId
            : null
        }
        if (!alreadySaved) noteLinks.push({ noteItemId: partsNoteItemId, requestItemId: itemId })
        keptNoteItemIds.add(partsNoteItemId)
      }
      // Sólo repuestos ofrece catálogo; servicios sigue siendo texto libre.
      const productId = config.requestType === "repuestos" ? (item.productId?.trim() || null) : null
      if (productId) await assertCatalogSparePart(tx, productId, savedProductIds.has(productId))

      await tx.insert(purchaseRequestItems).values({
        id:              itemId,
        requestId,
        productId,
        // Un ítem de catálogo se nombra por su producto, como el de EPP: el
        // nombre libre quedaría como una copia que se desfasa del catálogo.
        productNameFree: productId ? null : item.description,
        quantity:        item.quantity,
        unitOfMeasure:   item.unitOfMeasure,
        status:          "draft",
        urgency:         data.urgency,
        requiredDate:    data.requiredDate,
        workerId:        null,
        sortOrder:       item.sortOrder ?? i,
        notes:           item.notes ?? null,
        vehicleId,
        workOrderId,
        partsNoteItemId,
        estimatedUnitPrice: item.estimatedUnitPrice ?? null,
        suggestedSupplierId: item.suggestedSupplierId || null,
        supplierHint:    item.supplierHint?.trim() || null,
        createdAt:       now,
        updatedAt:       now,
      })

      for (const [fieldName, displayName] of Object.entries(config.attributeNames)) {
        if (vehicleId && FREE_EQUIPMENT_FIELDS.has(fieldName)) continue
        if (productId && CATALOG_PART_FIELDS.has(fieldName)) continue
        const value = item[fieldName as keyof RequestServiceInput["items"][number]]
        if (typeof value === "string" && value.trim()) {
          await tx.insert(requestItemAttributes).values({
            id:            nanoid(),
            requestItemId: itemId,
            attributeId:   null,
            attributeName: displayName,
            value:         value.trim(),
          })
        }
      }
    }

    // La línea de la nota pasa a «en compra» en la misma transacción que el ítem: si el
    // servicio de notas la rechaza, la solicitud no queda a medias.
    if (noteLinks.length > 0) {
      await linkNoteItemsToRequestTx(tx, { links: noteLinks, actorUserId: session.user.id })
    }
    // Una línea que el borrador compraba y que la nueva versión ya no trae vuelve a
    // «pendiente» si nadie más la compra (después de reescribir los ítems: si no, el
    // ítem viejo contaría como comprador).
    const droppedNoteItemIds = [...savedNoteItemIds].filter((noteItemId) => !keptNoteItemIds.has(noteItemId))
    if (droppedNoteItemIds.length > 0) {
      await unlinkNoteItemsFromRequestTx(tx, { noteItemIds: droppedNoteItemIds, actorUserId: session.user.id })
    }
  })

  return requestId
}
