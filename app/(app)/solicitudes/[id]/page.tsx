import type { Metadata } from "next"
import { notFound, redirect } from "next/navigation"
import { db } from "@/db"
import {
  purchaseRequests,
  worksites, products, productAttributes, workers, serviceEquipment,
  statusHistory, users, suppliers, productSuppliers,
  approvalDecisions, purchaseRequestItems,
  repuestoQuotations, serviceQuotations,
  purchaseOrders, purchaseOrderItems,
  fuelVehicles, mantWorkOrders,
} from "@/db/schema"
import { PRODUCT_UNIT_CODES } from "@/lib/products/units"
import { and, asc, desc, eq, inArray, or, sql } from "drizzle-orm"
import { can, canAccessWorksite, requireAuth } from "@/lib/auth/can"
import { canViewRequestDetail } from "./access"
import { decideRequestCancelAccess, partsNotesOfRequest } from "@/lib/requests/request-service-module/cancel-access"
import { isRequestCancellable } from "@/lib/services/requests-cancel.constants"
import { isDeleteBlockingItemStatus, isRequestDeletable } from "@/lib/services/requests-delete.constants"
import { requestHasIssuedOrder } from "@/lib/services/requests-delete"
import { QUOTATION_TYPES } from "@/lib/request-types"
import { getOperationalSettings, getPdfMaxSizeMb } from "@/lib/services/system-settings"
import { getQuotationRules } from "@/lib/settings/purchasing"
import { listVehicleOptionsForRequests } from "@/lib/services/request-vehicle-options"
import { listSpareParts } from "@/lib/services/spare-parts-catalog"
import { buildSparePartOptions, sparePartFacts } from "../spare-part-options"
import { attributeDisplayName, isFreePartNumberAttribute } from "@/lib/products/spare-part-display"
import { vehicleLabel } from "@/lib/services/fleet"
import { buildRequirementHint } from "./requirement-hint"
import { PageHeader, Breadcrumbs } from "@/components/ui/page-header"
import { PageContainer } from "@/components/ui/page-container"
import { StateBadge } from "@/components/states/state-badge"
import { RequestForm } from "../request-form"
import { QuotationPanel } from "../../repuestos/quotation-panel"
import { ServiceQuotationPanel } from "../../servicios/quotation-panel"
import { DuplicateButton } from "./duplicate-button"
import { EntityTimeline } from "@/components/states/entity-timeline"
import { RequestProgressPanel } from "@/components/states/request-progress-panel"
import { loadItemStageInfo } from "@/lib/services/request-stage-info"
import Link from "next/link"
import { Button } from "@/components/ui/button"
import {
  buildRequestProgress,
  CLOSED_REQUEST_STATUSES,
  PURCHASE_ITEM_STATUSES,
  RECEIVE_ITEM_STATUSES,
  DELIVERY_ITEM_STATUSES,
  RECEIVABLE_ORDER_STATUSES,
  orderRegistrableReception,
} from "@/lib/work-queue"
import { RequestPeoplePanel } from "../request-people-panel"
import { getDocumentChain } from "@/lib/services/document-chain"
import { getWarehouseDeliveryAsk } from "@/lib/services/stock-delivery-request-notify"
import { parseWarehouseAskFlash, WAREHOUSE_ASK_PARAM } from "../warehouse-ask-flash"
import { WarehouseAskToast } from "./warehouse-ask-toast"
import { DocumentChainStrip } from "@/components/documents/document-chain-strip"


export const metadata: Metadata = { title: "Solicitud de compra" }

export default async function SolicitudPage({ params, searchParams }: {
  params: Promise<{ id: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  let session
  try { session = await requireAuth() }
  catch { redirect(`/forbidden?desde=${encodeURIComponent("/solicitudes")}`) }

  const { id } = await params
  // F110: tras «Pedir entrega a bodega» en el formulario se llega con la marca de lo que pasó con el pedido.
  const warehouseAskFlash = parseWarehouseAskFlash((await searchParams)[WAREHOUSE_ASK_PARAM])

  const request = await db.query.purchaseRequests.findFirst({
    where: eq(purchaseRequests.id, id),
    with:  {
      items: {
        orderBy: (i, { asc }) => [asc(i.sortOrder)],
        with: { attributes: true },
      },
      worksite:   true,
      requester:  true,
    },
  })

  if (!request) notFound()

  const isQuotation = QUOTATION_TYPES.has(request.requestType)



  // View permission is per request type: repuestos/servicios carry their own
  // namespaces, epp/otro use requests:*. All quotation-type viewers also hold
  // requests:view_own, so the unified list/detail remain reachable for them.
  // El predicado vive en `./access` porque es una regla de autorización y
  // merece prueba propia (REQ-001).
  const isOwner = request.requesterId === session.user.id
  if (!canViewRequestDetail(session, request)) notFound()

  // El botón sólo aparece si el servicio lo va a aceptar: sin ítems comprados
  // o entregados y sin OC emitida (una OC en borrador se elimina con ella).
  const canDelete = (isOwner || can(session, "requests:delete"))
    && isRequestDeletable(request.status)
    && !request.items.some((item) => isDeleteBlockingItemStatus(item.status))
    && !(request.status !== "draft" && await requestHasIssuedOrder(request.id))

  // ── Quotation panel data (repuestos/servicios) ─────────────────────────────
  const isEditable = request.status === "draft"
  const canUploadQuotation = isOwner && isEditable
  const canApproveQuotation =
    request.requestType === "repuestos" ? can(session, "repuestos:approve")
    : request.requestType === "servicios" ? can(session, "servicios:approve")
    : false

  const quotationsRaw = !isQuotation
    ? []
    : request.requestType === "repuestos"
      ? await db.query.repuestoQuotations.findMany({
          where: eq(repuestoQuotations.requestId, request.id),
          with: { supplier: { columns: { id: true, name: true } } },
          orderBy: (q, { asc }) => asc(q.createdAt),
        })
      : await db.query.serviceQuotations.findMany({
          where: eq(serviceQuotations.requestId, request.id),
          with: { supplier: { columns: { id: true, name: true } } },
          orderBy: (q, { asc }) => asc(q.createdAt),
        })

  const quotations = quotationsRaw.map((q) => ({
    id:               q.id,
    supplierId:       q.supplierId,
    supplierNameFree: q.supplierNameFree,
    supplierName:     q.supplier?.name ?? null,
    fileName:         q.fileName,
    totalAmount:      Number(q.totalAmount),
    status:           q.status as "pending" | "selected" | "rejected",
    notes:            q.notes,
    createdAt:        q.createdAt,
  }))

  // Collect productIds referenced by items so we can load them even if
  // they were deactivated (e.g. after a bulk EPP deactivation from admin).
  const referencedProductIds = request.items
    .map((i) => i.productId)
    .filter((id): id is string => id != null)

  // El catálogo completo se carga para los borradores que permiten agregar
  // ítems y para las solicitudes EPP/otros del solicitante con líneas aún
  // pendientes; el resto de las fichas solo necesita los productos referidos.
  const canEditItems = request.status === "draft"
  const canLoadPendingItemEditOptions = isOwner
    && can(session, "requests:create")
    && canAccessWorksite(session, request.worksiteId)
    && ["epp", "otro"].includes(request.requestType)
    && ["submitted", "in_review", "partially_approved"].includes(request.status)
    && request.items.some((item) => item.status === "requested")
  const canLoadItemEditOptions = canEditItems || canLoadPendingItemEditOptions
  // El buscador de repuestos sólo se ofrece mientras el borrador de una
  // solicitud de repuestos se puede editar y la persona puede pedirlos.
  const canPickSpareParts = canEditItems && request.requestType === "repuestos" && can(session, "repuestos:create")

  // Sólo los colaboradores que los ítems ya nombran: la ficha es de consulta y
  // no ofrece el padrón completo, pero sí tiene que decir para quién es cada ítem.
  const referencedWorkerIds = [...new Set(
    request.items.map((i) => i.workerId).filter((id): id is string => id != null),
  )]
  const referencedWorkers = referencedWorkerIds.length === 0
    ? []
    : await db
        .select({ id: workers.id, firstName: workers.firstName, lastName: workers.lastName })
        .from(workers)
        .where(inArray(workers.id, referencedWorkerIds))
  const workerNameById = new Map(
    referencedWorkers.map((worker) => [worker.id, `${worker.firstName} ${worker.lastName}`]),
  )

  // Mismo criterio para el equipo: la ficha debe decir sobre qué instrumento es
  // el servicio, sin cargar el registro completo.
  const referencedEquipmentIds = [...new Set(
    request.items.map((i) => i.equipmentId).filter((id): id is string => id != null),
  )]
  const referencedEquipment = referencedEquipmentIds.length === 0
    ? []
    : await db
        .select({ id: serviceEquipment.id, code: serviceEquipment.code, name: serviceEquipment.name })
        .from(serviceEquipment)
        .where(inArray(serviceEquipment.id, referencedEquipmentIds))
  const equipmentLabelById = new Map(
    referencedEquipment.map((equipment) => [equipment.id, `${equipment.code} · ${equipment.name}`]),
  )
  const equipmentCodeById = new Map(
    referencedEquipment.map((equipment) => [equipment.id, equipment.code]),
  )

  // Y para el equipo de flota y la OT a los que el pedido está vinculado: la ficha
  // los muestra por su etiqueta (`KA-135 · RBYD-98`, folio de la OT), no por el id.
  const referencedVehicleIds = [...new Set(
    request.items.map((i) => i.vehicleId).filter((id): id is string => id != null),
  )]
  const referencedVehicles = referencedVehicleIds.length === 0
    ? []
    : await db
        .select({ id: fuelVehicles.id, code: fuelVehicles.code, plate: fuelVehicles.plate, operationalStatus: fuelVehicles.operationalStatus })
        .from(fuelVehicles)
        .where(inArray(fuelVehicles.id, referencedVehicleIds))
  const vehicleLabelById = new Map(referencedVehicles.map((vehicle) => [vehicle.id, vehicleLabel(vehicle)]))
  const vehicleStatusById = new Map(referencedVehicles.map((vehicle) => [vehicle.id, vehicle.operationalStatus]))

  const referencedWorkOrderIds = [...new Set(
    request.items.map((i) => i.workOrderId).filter((id): id is string => id != null),
  )]
  const referencedWorkOrders = referencedWorkOrderIds.length === 0
    ? []
    : await db
        .select({ id: mantWorkOrders.id, folio: mantWorkOrders.folio })
        .from(mantWorkOrders)
        .where(inArray(mantWorkOrders.id, referencedWorkOrderIds))
  const workOrderFolioById = new Map(referencedWorkOrders.map((order) => [order.id, order.folio]))

  // Los repuestos del catálogo no se ofrecen en el catálogo general (tienen su
  // buscador); sólo se cargan los que la solicitud ya referencia, para decir cuál es.
  const sparePartsOnlyIfReferenced = referencedProductIds.length > 0
    ? or(eq(products.isSparePart, false), inArray(products.id, referencedProductIds))
    : eq(products.isSparePart, false)

  const [allWorksites, allProducts, allAttrs, productSupplierRows, timelineEvents, approvalDecisionRows, allSuppliers, maxFileSizeMb, editableWorkers, operationalSettings, quotationRules, vehicleOptions, allEquipment, catalogSpareParts, warehouseAsk] = await Promise.all([
    db.select().from(worksites).where(eq(worksites.isActive, true)).orderBy(asc(worksites.name)),
    canLoadItemEditOptions
      ? db.select().from(products).where(and(
          referencedProductIds.length > 0
            ? or(eq(products.isActive, true), inArray(products.id, referencedProductIds))
            : eq(products.isActive, true),
          sparePartsOnlyIfReferenced,
        )).orderBy(asc(products.name))
      : referencedProductIds.length === 0
        ? Promise.resolve([])
        : db.select().from(products).where(inArray(products.id, referencedProductIds)).orderBy(asc(products.name)),
    !canLoadItemEditOptions && referencedProductIds.length === 0
      ? Promise.resolve([])
      : db.select().from(productAttributes)
          .where(canLoadItemEditOptions ? undefined : inArray(productAttributes.productId, referencedProductIds))
          .orderBy(asc(productAttributes.sortOrder)),
    !canLoadItemEditOptions && referencedProductIds.length === 0
      ? Promise.resolve([])
      : db
          .select({
            productId:  productSuppliers.productId,
            supplierId: productSuppliers.supplierId,
            isPreferred: productSuppliers.isPreferred,
          })
          .from(productSuppliers)
          .where(canLoadItemEditOptions ? undefined : inArray(productSuppliers.productId, referencedProductIds))
          .orderBy(desc(productSuppliers.isPreferred)),
    db
      .select({
        id:          statusHistory.id,
        fromStatus:  statusHistory.fromStatus,
        toStatus:    statusHistory.toStatus,
        changedBy:   statusHistory.changedBy,
        changedAt:   statusHistory.changedAt,
        reason:      statusHistory.reason,
        userName:    users.name,
        userEmail:   users.email,
      })
      .from(statusHistory)
      .leftJoin(users, eq(statusHistory.changedBy, users.id))
      .where(
        and(
          eq(statusHistory.entityType, "purchase_request"),
          eq(statusHistory.entityId, request.id),
        ),
      )
      .orderBy(desc(statusHistory.changedAt)),
    db
      .select({
        id:             approvalDecisions.id,
        requestItemId:  approvalDecisions.requestItemId,
        type:           approvalDecisions.type,
        decidedAt:      approvalDecisions.decidedAt,
        reason:         approvalDecisions.reason,
        modifiedQty:    approvalDecisions.modifiedQty,
        roleContext:    approvalDecisions.roleContext,
        decidedByName:  users.name,
        decidedByEmail: users.email,
        itemName:       sql<string>`coalesce(${products.name}, ${purchaseRequestItems.productNameFree}, 'Ítem solicitado')`,
      })
      .from(approvalDecisions)
      .leftJoin(users, eq(approvalDecisions.decidedBy, users.id))
      .leftJoin(purchaseRequestItems, eq(approvalDecisions.requestItemId, purchaseRequestItems.id))
      .leftJoin(products, eq(purchaseRequestItems.productId, products.id))
      .where(eq(approvalDecisions.requestId, request.id))
      .orderBy(desc(approvalDecisions.decidedAt)),
    db.select().from(suppliers).where(eq(suppliers.isActive, true)).orderBy(asc(suppliers.name)),
    getPdfMaxSizeMb(),
    canLoadPendingItemEditOptions
      ? db.select({
          id: workers.id, firstName: workers.firstName, lastName: workers.lastName, rut: workers.rut,
          sizeTop: workers.sizeTop, sizeBottom: workers.sizeBottom, sizeShoe: workers.sizeShoe,
          sizeGloves: workers.sizeGloves, sizeHelmet: workers.sizeHelmet,
        }).from(workers)
          .where(and(
            eq(workers.worksiteId, request.worksiteId),
            or(
              eq(workers.isActive, true),
              referencedWorkerIds.length > 0 ? inArray(workers.id, referencedWorkerIds) : undefined,
            ),
          ))
          .orderBy(asc(workers.lastName), asc(workers.firstName))
      : Promise.resolve([]),
    getOperationalSettings(),
    // La misma regla de cotizaciones que el envío: el borrador de la ficha avisa
    // con el mínimo y el umbral de servicios configurados, no con los históricos.
    getQuotationRules(),
    // El selector de flota sólo se ofrece mientras el borrador se puede editar.
    canEditItems && isQuotation ? listVehicleOptionsForRequests(session) : Promise.resolve([]),
    canLoadItemEditOptions
      ? db.select({
          id: serviceEquipment.id, code: serviceEquipment.code, name: serviceEquipment.name,
          kind: serviceEquipment.kind, worksiteId: serviceEquipment.worksiteId,
        }).from(serviceEquipment)
          .where(eq(serviceEquipment.isActive, true))
          .orderBy(asc(serviceEquipment.code))
      : Promise.resolve([]),
    // El buscador pregunta al servidor mientras se escribe: aquí sólo los
    // repuestos que la solicitud ya referencia, con su precio y proveedor
    // (precargan y sueltan el estimado al cambiarlos).
    canPickSpareParts && referencedProductIds.length > 0
      ? listSpareParts({ ids: referencedProductIds, includeInactive: true })
      : Promise.resolve([]),
    // F110: si alguien pidió que bodega entregue lo que ya hay, el seguimiento lo dice.
    getWarehouseDeliveryAsk(request.id),
  ])

  const decidedItemIds = new Set(approvalDecisionRows.flatMap((decision) => decision.requestItemId ? [decision.requestItemId] : []))
  const editableRequestItemIds = canLoadPendingItemEditOptions
    ? request.items
        .filter((item) => item.status === "requested" && !decidedItemIds.has(item.id))
        .map((item) => item.id)
    : []

  const worksiteOptions = allWorksites
    .filter((w) => canAccessWorksite(session, w.id))
    .map((w) => ({
      id:          w.id,
      name:        w.name,
    }))

  // Sólo los instrumentos de las faenas visibles, como en «Nueva solicitud».
  const visibleWorksiteIds = new Set(worksiteOptions.map((worksite) => worksite.id))
  const equipmentOptions = allEquipment.filter((equipment) => visibleWorksiteIds.has(equipment.worksiteId))

  const activeSupplierIds = new Set(allSuppliers.map((supplier) => supplier.id))
  const preferredSupplierByProduct = new Map<string, string>()
  // First pass: prefer suppliers explicitly marked as isPreferred
  for (const row of productSupplierRows) {
    if (row.isPreferred && activeSupplierIds.has(row.supplierId) && !preferredSupplierByProduct.has(row.productId)) {
      preferredSupplierByProduct.set(row.productId, row.supplierId)
    }
  }
  // Second pass: fill gaps with any active non-preferred supplier
  for (const row of productSupplierRows) {
    if (!preferredSupplierByProduct.has(row.productId) && activeSupplierIds.has(row.supplierId)) {
      preferredSupplierByProduct.set(row.productId, row.supplierId)
    }
  }

  // Repuestos que la solicitud ya referencia (aunque estén inactivos); al editar
  // un borrador de repuestos, con los datos completos del catálogo.
  const sparePartOptions = buildSparePartOptions({
    catalog: catalogSpareParts,
    referenced: allProducts.filter((product) => product.isSparePart),
    activeSupplierIds,
    visibleVehicleIds: new Set(vehicleOptions.map((vehicle) => vehicle.id)),
  })
  const sparePartById = new Map(sparePartOptions.map((part) => [part.id, part]))

  const productOptions = allProducts.filter((p) => !p.isSparePart).map((p) => ({
    id:             p.id,
    sku:            p.sku,
    name:           p.name,
    isEpp:          p.isEpp,
    isService:      p.isService,
    requiresWorker: p.requiresWorker,
    equipmentKind:  p.equipmentKind,
    unitOfMeasure:  p.unitOfMeasure,
    categoryName:   p.categoryId,
    referencePrice: p.referencePrice,
    isInactive:     !p.isActive,
    familyId:       p.familyId,
    preferredSupplierId: preferredSupplierByProduct.get(p.id) ?? null,
    attributes:     allAttrs
      .filter((a) => a.productId === p.id)
      .map((a) => ({ id: a.id, name: a.name, type: a.type, isRequired: a.isRequired, drivesQuantity: a.drivesQuantity, options: a.options })),
  }))

  const supplierOptions = allSuppliers.map((s) => ({
    id:   s.id,
    name: s.name,
  }))

  const editableWorkerOptions = editableWorkers.map((worker) => ({
    id: worker.id,
    firstName: worker.firstName,
    lastName: worker.lastName,
    rut: worker.rut,
    sizeTop: worker.sizeTop,
    sizeBottom: worker.sizeBottom,
    sizeShoe: worker.sizeShoe,
    sizeGloves: worker.sizeGloves,
    sizeHelmet: worker.sizeHelmet,
  }))

  const documentChain = await getDocumentChain(session, { kind: "request", id: request.id })

  const productNameById = new Map(allProducts.map((product) => [product.id, product.name]))
  const catalogPartAttributes = (productId: string | null) => {
    const part = productId ? sparePartById.get(productId) : undefined
    return part ? sparePartFacts(part).map((fact) => ({ name: fact.label, value: fact.value })) : []
  }
  // F42: desde cuándo está cada ítem en su etapa y cuándo llega su OC.
  const stageInfo = await loadItemStageInfo(request.items)
  const progress = buildRequestProgress(
    request.status,
    request.items.map((item) => ({
      id:            item.id,
      statusSince:   stageInfo.get(item.id)?.statusSince ?? null,
      estimatedArrival: stageInfo.get(item.id)?.estimatedArrival ?? null,
      productName:   item.productId ? (productNameById.get(item.productId) ?? item.productNameFree ?? "Ítem solicitado") : (item.productNameFree ?? "Ítem solicitado"),
      status:        item.status,
      quantity:      item.quantity,
      unitOfMeasure: item.unitOfMeasure,
      attributes:    [
        // Con un repuesto de catálogo, SKU, N° de parte y marca salen del producto;
        // el N° de parte libre (que queda si Compras lo catalogó al armar la OC)
        // no se repite.
        ...catalogPartAttributes(item.productId),
        ...item.attributes
          .filter((attribute) => !(item.productId && sparePartById.has(item.productId) && isFreePartNumberAttribute(attribute.attributeName)))
          .map((attribute) => ({
            name: attributeDisplayName(attribute.attributeName),
            value: attribute.value,
          })),
      ],
    })),
  )

  // A-17: la solicitud enunciaba el siguiente paso ("el módulo de órdenes de
  // compra debe generar la orden") sin ofrecerlo. Con A-06 el destino ya acepta
  // el ítem, así que el CTA lleva directo a la OC con ese ítem preseleccionado.
  //
  // El CTA cubría sólo la etapa Compra: una vez emitida la OC el panel quedaba
  // sin acción y la solicitud no enlazaba ni siquiera a su propia OC, así que el
  // siguiente paso sólo se alcanzaba entrando a /recepcion a buscar la OC a
  // mano. Ahora las tres etapas accionables ofrecen su destino.
  const purchasableItem = request.items.find((item) => PURCHASE_ITEM_STATUSES.has(item.status))
  const receivableItem  = request.items.find((item) => RECEIVE_ITEM_STATUSES.has(item.status))
  const deliverableItem = request.items.find((item) => DELIVERY_ITEM_STATUSES.has(item.status))

  // La OC sólo hace falta para el CTA de recepción, y se filtra por los mismos
  // estados que acepta /recepcion/nueva: un ítem puede seguir en `purchased`
  // con la OC ya cerrada, y el enlace rebotaría.
  const candidateOrders = receivableItem
    ? await db
        .select({
          id:           purchaseOrders.id,
          status:       purchaseOrders.status,
          deliveryMode: purchaseOrders.deliveryMode,
        })
        .from(purchaseOrderItems)
        .innerJoin(purchaseOrders, eq(purchaseOrders.id, purchaseOrderItems.purchaseOrderId))
        .where(and(
          eq(purchaseOrderItems.requestItemId, receivableItem.id),
          inArray(purchaseOrders.status, RECEIVABLE_ORDER_STATUSES),
        ))
        .orderBy(asc(purchaseOrders.createdAt))
    : []

  // F41: «Registrar recepción» sólo cuando hay algo que registrar y esta persona
  // puede registrarlo. Antes bastaba que la OC estuviera en un estado recibible:
  // con la OC recién enviada a la oficina, quien sólo recibe en faena veía el
  // botón y entraba a un formulario cuya única etapa estaba bloqueada («Disponible
  // una vez registrada la llegada a oficina»). Es la condición de la cola de
  // Mis pendientes (`orderRegistrableReception`), más la llegada rezagada a la oficina de una OC ya parcial en faena.
  const pendingOrder = candidateOrders.find((order) => {
    const registrable = orderRegistrableReception(order, {
      office: can(session, "receiving:register_office"),
      faena: can(session, "receiving:register_faena"),
    })
    return registrable.office || registrable.faena
  })
  const purchaseCta = CLOSED_REQUEST_STATUSES.has(request.status)
    ? undefined
    : purchasableItem && can(session, "purchasing:create_order")
      ? (
        <Button size="sm" variant="primary" asChild>
          <Link href={`/compras/nueva?faena=${request.worksiteId}&item=${purchasableItem.id}`}>
            Crear orden de compra
          </Link>
        </Button>
      )
    // Recepción antes que entrega: un ítem parcialmente recibido admite ambas,
    // y la etapa que muestra el stepper es Recepción mientras quede por llegar.
    : pendingOrder
      ? (
        <Button size="sm" variant="primary" asChild>
          <Link href={`/recepcion/nueva?oc=${pendingOrder.id}`}>
            Registrar recepción
          </Link>
        </Button>
      )
    : deliverableItem && can(session, "deliveries:create")
      ? (
        <Button size="sm" variant="primary" asChild>
          <Link href={`/entregas?faena=${request.worksiteId}&item=${deliverableItem.id}`}>
            Registrar entrega
          </Link>
        </Button>
      )
    : undefined

  // A7 (D34): la solicitud que nace de una nota de pedido también la cancela quien resuelve, compra o aprueba notas.
  // El botón sólo se ofrece a quien el servidor va a aceptar; a quien no, se le dice quién puede.
  const partsNoteCodes = request.items.some((item) => item.partsNoteItemId)
    ? (await partsNotesOfRequest(request.id)).map((note) => note.code)
    : []
  const cancelAccess = isRequestCancellable(request.status)
    ? decideRequestCancelAccess(session, { requesterId: request.requesterId, worksiteId: request.worksiteId, noteCodes: partsNoteCodes })
    : null

  const editRequest = {
    id:           request.id,
    code:         request.code,
    worksiteId:   request.worksiteId,
    requestType:  request.requestType,
    urgency:      request.urgency,
    // Sin esto la ficha mostraba siempre "Vía oficina", aunque la jefatura ya
    // hubiera cambiado el despacho al aprobar.
    deliveryMode: request.deliveryMode,
    requiredDate: request.requiredDate ?? request.items.find((item) => item.requiredDate)?.requiredDate ?? null,
    status:       request.status,
    notes:        request.notes,
    canDelete,
    canCancel:    cancelAccess?.allowed ?? false,
    cancelHint:   cancelAccess && !cancelAccess.allowed && partsNoteCodes.length > 0 ? cancelAccess.message : null,
    items: request.items.map((item) => ({
      id:                  item.id,
      updatedAt:           item.updatedAt,
      productId:           item.productId,
      productNameFree:     item.productNameFree,
      quantity:            item.quantity,
      unitOfMeasure:       item.unitOfMeasure,
      urgency:             item.urgency ?? "normal",
      suggestedSupplierId: item.suggestedSupplierId,
      supplierHint:        item.supplierHint,
      notes:               item.notes,
      status:              item.status,
      workerId:            item.workerId,
      workerName:          item.workerId ? (workerNameById.get(item.workerId) ?? null) : null,
      equipmentCode:       item.equipmentId ? (equipmentCodeById.get(item.equipmentId) ?? null) : null,
      equipmentLabel:      item.equipmentId ? (equipmentLabelById.get(item.equipmentId) ?? null) : null,
      vehicleId:           item.vehicleId,
      vehicleLabel:        item.vehicleId ? (vehicleLabelById.get(item.vehicleId) ?? null) : null,
      workOrderId:         item.workOrderId,
      workOrderFolio:      item.workOrderId ? (workOrderFolioById.get(item.workOrderId) ?? null) : null,
      partsNoteItemId:     item.partsNoteItemId,
      estimatedUnitPrice:  item.estimatedUnitPrice,
      attributes:          item.attributes.map((a) => ({
        attributeId:   a.attributeId,
        attributeName: a.attributeName,
        value:         a.value,
      })),
    })),
  }

  // Cómo está la solicitud frente a la regla única de cotizaciones: los paneles lo
  // muestran en lugar del «mínimo 3…» fijo.
  const requirementHint = isQuotation
    ? buildRequirementHint({
        requestType: request.requestType,
        status: request.status,
        urgency: request.urgency,
        notes: request.notes,
        thresholdClp: operationalSettings.repuestosQuotationThresholdClp,
        quotationTotals: quotations.filter((quotation) => quotation.status === "pending").map((quotation) => quotation.totalAmount),
        items: request.items,
        vehicleStatusById,
      })
    : null

  return (
    <PageContainer width="workbench">
      <PageHeader
        title={request.code}
        description={`Solicitado por ${request.requester?.name ?? "—"} · ${request.worksite?.name ?? "—"}`}
        actions={
          <div className="flex items-center gap-2">
            <StateBadge state={request.status} entity="request" />
            {can(session, "requests:create") && (
              <DuplicateButton requestId={request.id} requestType={request.requestType} />
            )}
          </div>
        }
        breadcrumb={
          <Breadcrumbs items={[
            { label: "Inicio",   href: "/dashboard"   },
            { label: "Solicitudes", href: "/solicitudes" },
            { label: request.code                        },
          ]} />
        }
      />
      <div className="space-y-6">
        <DocumentChainStrip
          chain={documentChain}
          current={{ kind: "request", id: request.id }}
          currentCode={request.code}
        />
        <WarehouseAskToast flash={warehouseAskFlash} requestId={request.id} />
        <RequestProgressPanel progress={progress} action={purchaseCta} warehouseAsk={warehouseAsk} />
        <RequestPeoplePanel
          requesterName={request.requester?.name}
          requesterEmail={request.requester?.email}
          createdAt={request.createdAt}
          submittedAt={request.submittedAt}
          decisions={approvalDecisionRows}
        />
        {isQuotation && request.requestType === "repuestos" && (
          <QuotationPanel
            requestId={request.id}
            requestStatus={request.status}
            quotations={quotations}
            canUpload={canUploadQuotation}
            canApprove={canApproveQuotation}
            requirementHint={requirementHint}
          />
        )}
        {isQuotation && request.requestType === "servicios" && (
          <ServiceQuotationPanel
            requestId={request.id}
            requestStatus={request.status}
            quotations={quotations}
            canUpload={canUploadQuotation}
            canApprove={canApproveQuotation}
            requirementHint={requirementHint}
          />
        )}
        <RequestForm
          worksites={worksiteOptions}
          units={PRODUCT_UNIT_CODES}
          products={productOptions}
          spareParts={sparePartOptions}
          suppliers={supplierOptions}
          workers={editableWorkerOptions}
          equipment={equipmentOptions}
          vehicles={vehicleOptions}
          quotationThresholdClp={operationalSettings.repuestosQuotationThresholdClp}
          servicesQuotationThresholdClp={quotationRules.servicesThresholdClp}
          quotationMinCount={quotationRules.minCount}
          attachedQuotationTotals={quotations.filter((quotation) => quotation.status === "pending").map((quotation) => quotation.totalAmount)}
          editableItemIds={editableRequestItemIds}
          editRequest={editRequest}
          maxFileSizeMb={maxFileSizeMb}
          userRoles={session.user.roles}
          userPermissions={session.user.permissions}
        />
        <EntityTimeline entityType="request" events={timelineEvents} />
      </div>
    </PageContainer>
  )
}
