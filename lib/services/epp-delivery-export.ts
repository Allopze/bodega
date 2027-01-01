import { resolveProductSize } from "@/lib/products/product-size"
import { formatVariantProductName } from "@/lib/products/variant-grouping"
/**
 * EPP delivery history Excel export.
 * Respects RBAC worksite visibility (same pattern as stock-export.ts).
 */

import { and, asc, desc, eq, inArray, isNotNull, sql } from "drizzle-orm"
import { db } from "@/db"
import {
  deliveries, deliveryItems, eppProductFamilies,
  products, workers, worksites,
  purchaseRequestItems, purchaseRequests,
} from "@/db/schema"
import { isGlobalRole, visibleWorksiteIds } from "@/lib/auth/scope"
import { deliveryHistorySearchSql } from "@/lib/services/epp-delivery-search"
import { buildXlsxBuffer } from "@/lib/reports/export"
import type { Session } from "next-auth"
import { formatDate, todayInChile} from "@/lib/utils"
import { getProductAttributesByIds } from "@/lib/services/product-sizes"
import { listSignaturesBySubject } from "@/lib/services/prevention-signatures"
import { SIGNATURE_METHOD_LABELS, type SignatureMethod } from "@/lib/prevention/signatures"

/** PER-09: lo que dice la hoja cuando la familia del producto no declara certificación. */
export const NO_CERTIFICATION_CELL = "Sin certificación registrada"

export interface EppDeliveryExportFilters {
  worksiteId?: string
  /** La búsqueda del historial (`?q=`): el mismo predicado de la pantalla. */
  q?: string
}

/**
 * Build an Excel buffer with EPP delivery history for the authenticated user's scope.
 */
export async function getEppDeliveryExport(
  session: Session | null,
  filters: EppDeliveryExportFilters = {},
  maxRows = 10_000,
): Promise<{ buffer: ArrayBuffer; filename: string; truncated: boolean }> {
  const wsIds = visibleWorksiteIds(session)
  const worksiteScope = isGlobalRole(session)
    ? undefined
    : wsIds.length > 0 ? inArray(deliveries.worksiteId, wsIds) : sql<boolean>`false`

  const worksiteFilter = filters.worksiteId
    ? eq(deliveries.worksiteId, filters.worksiteId)
    : undefined

  const rows = await db
    .select({
      code:          deliveries.code,
      deliveryId:    deliveries.id,
      deliveredAt:   deliveries.deliveredAt,
      initialLoad:   deliveries.initialLoad,
      worksiteName:  worksites.name,
      workerFirst:   workers.firstName,
      workerLast:    workers.lastName,
      workerRut:     workers.rut,
      workerPos:     workers.position,
      hasSig:        deliveries.signaturePath,
      productId:     deliveryItems.productId,
      productName:   products.name,
      productSku:    products.sku,
      brand:         eppProductFamilies.brand,
      model:         eppProductFamilies.model,
      certification: eppProductFamilies.certification,
      quantity:      deliveryItems.quantity,
      quantityOriginal: deliveryItems.quantityOriginal,
      unitOfMeasure: deliveryItems.unitOfMeasure,
      requestCode:   purchaseRequests.code,
    })
    .from(deliveries)
    .innerJoin(worksites, eq(deliveries.worksiteId, worksites.id))
    .innerJoin(workers, eq(deliveries.workerId, workers.id))
    .innerJoin(deliveryItems, eq(deliveryItems.deliveryId, deliveries.id))
    .leftJoin(products, eq(deliveryItems.productId, products.id))
    .leftJoin(eppProductFamilies, eq(products.familyId, eppProductFamilies.id))
    .leftJoin(purchaseRequestItems, eq(deliveryItems.requestItemId, purchaseRequestItems.id))
    .leftJoin(purchaseRequests, eq(purchaseRequestItems.requestId, purchaseRequests.id))
    .where(and(
      eq(deliveries.destinationType, "worker"),
      isNotNull(deliveries.workerId),
      worksiteScope,
      worksiteFilter,
      deliveryHistorySearchSql(filters.q ?? ""),
    ))
    .orderBy(desc(deliveries.deliveredAt), asc(deliveries.code))
    .limit(maxRows + 1)

  const truncated = rows.length > maxRows
  const limited = truncated ? rows.slice(0, maxRows) : rows
  // La talla entregada es parte del registro: sin ella el export no distingue
  // el zapato 42 del 40, que son filas de catálogo distintas con el mismo nombre.
  const sizeById = await getProductAttributesByIds(
    limited.map((r) => r.productId).filter((id): id is string => Boolean(id)),
  )

  // Firma de la persona que recibe (PER-09): la vigente de cada entrega.
  const signatures = await listSignaturesBySubject("epp_delivery", [...new Set(limited.map((r) => r.deliveryId))])
  const signatureLabel = (deliveryId: string, initialLoad: boolean) => {
    const own = signatures.get(deliveryId)?.find((signature) => signature.role === "trabajador")
    if (own) return SIGNATURE_METHOD_LABELS[own.method as SignatureMethod] ?? own.method
    return initialLoad ? "No aplica (carga inicial)" : "Sin firma registrada"
  }

  const filename = `entregas-epp-${todayInChile()}.xlsx`
  const buffer = await buildXlsxBuffer({
    filenameBase:  "entregas-epp",
    worksheetName: "Entregas EPP",
    headers: [
      "Código", "Fecha entrega", "Faena",
      "Trabajador", "RUT", "Cargo",
      "EPP entregado", "Marca", "Modelo", "Certificación", "Talla", "SKU", "Cantidad", "U/M",
      "Cantidad originalmente registrada", "Regularizada",
      "Solicitud origen", "Firma de la persona", "Carga inicial", "Evidencia de firma histórica",
    ],
    rows: limited.map((r) => [
      r.code,
      r.deliveredAt ? formatDate(r.deliveredAt) : "",
      r.worksiteName,
      `${r.workerFirst} ${r.workerLast}`.trim(),
      r.workerRut,
      r.workerPos ?? "",
      formatVariantProductName(r.productName ?? "", r.productId ? sizeById.get(r.productId) : []),
      r.brand ?? "",
      r.model ?? "",
      r.certification?.trim() || NO_CERTIFICATION_CELL,
      (r.productId ? resolveProductSize(sizeById.get(r.productId) ?? [])?.label : null) ?? "",
      r.productSku ?? "",
      r.quantity,
      r.unitOfMeasure,
      r.quantityOriginal ?? "",
      r.quantityOriginal !== null ? "Sí" : "No",
      r.requestCode ?? "",
      signatureLabel(r.deliveryId, r.initialLoad),
      r.initialLoad ? "Sí" : "No",
      r.hasSig ? "Sí" : "—",
    ]),
  })

  return { buffer, filename, truncated }
}
