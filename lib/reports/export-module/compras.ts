import type { Session } from "next-auth"
import { and, count, desc, inArray } from "drizzle-orm"
import { db } from "@/db"
import { purchaseOrders, purchaseOrderItems, purchaseOrderInvoices, worksites, suppliers } from "@/db/schema"
import { comprasListParamsFromExport, comprasListWhere } from "@/lib/adquisiciones/compras-list-scope"
import { formatDate } from "@/lib/utils"
import { ocStatusLabel } from "./labels"
import { buildWorksiteFilter } from "./utils"
import type { ReportData, ExportFilters } from "./types"
import { invoiceNotVoided } from "@/lib/services/purchasing-module/invoice-scope"

export async function comprasList(session: Session | null, filters: ExportFilters, limit: number): Promise<ReportData> {
  // M10: el WHERE es el de la lista de `/compras` —bandeja o vista «OC
  // emitidas», pestaña de estado, búsqueda por código o proveedor, ventana por
  // fecha de emisión y `factura=pendiente`—, armado con las mismas funciones.
  // El alcance de faenas del rol es el mismo que aplica la página.
  const where = comprasListWhere(
    comprasListParamsFromExport(filters),
    buildWorksiteFilter(session, purchaseOrders.worksiteId),
  )

  const rows = await db
    .select({
      id:          purchaseOrders.id,
      code:        purchaseOrders.code,
      worksiteId:  purchaseOrders.worksiteId,
      supplierId:  purchaseOrders.supplierId,
      status:      purchaseOrders.status,
      invoiceReconciliationStatus: purchaseOrders.invoiceReconciliationStatus,
      totalAmount: purchaseOrders.totalAmount,
      createdAt:   purchaseOrders.createdAt,
    })
    .from(purchaseOrders)
    .where(where)
    // Mismo orden que la lista (el código desempata las OC de un mismo lote).
    .orderBy(desc(purchaseOrders.createdAt), desc(purchaseOrders.code))
    .limit(limit + 1)

  const rowLimitApplied = rows.length > limit
  const limited = rowLimitApplied ? rows.slice(0, limit) : rows

  const ids    = limited.map((o) => o.id)
  const wsIds  = [...new Set(limited.map((o) => o.worksiteId))]
  const supIds = [...new Set(limited.map((o) => o.supplierId))]
  const [wsRows, supRows, itemCounts, invoiceCounts] = await Promise.all([
    wsIds.length  ? db.select({ id: worksites.id, name: worksites.name }).from(worksites).where(inArray(worksites.id, wsIds)) : [],
    supIds.length ? db.select({ id: suppliers.id, name: suppliers.name }).from(suppliers).where(inArray(suppliers.id, supIds)) : [],
    ids.length ? db.select({ purchaseOrderId: purchaseOrderItems.purchaseOrderId, total: count() }).from(purchaseOrderItems).where(inArray(purchaseOrderItems.purchaseOrderId, ids)).groupBy(purchaseOrderItems.purchaseOrderId) : [],
    ids.length ? db.select({ purchaseOrderId: purchaseOrderInvoices.purchaseOrderId, total: count() }).from(purchaseOrderInvoices).where(and(inArray(purchaseOrderInvoices.purchaseOrderId, ids), invoiceNotVoided)).groupBy(purchaseOrderInvoices.purchaseOrderId) : [],
  ])
  const wsMap  = Object.fromEntries(wsRows.map((w) => [w.id, w.name]))
  const supMap = Object.fromEntries(supRows.map((s) => [s.id, s.name]))
  const cntMap = Object.fromEntries(itemCounts.map((c) => [c.purchaseOrderId, c.total]))
  const invMap = Object.fromEntries(invoiceCounts.map((c) => [c.purchaseOrderId, c.total]))

  return {
    filenameBase: "ordenes-de-compra",
    worksheetName: "Órdenes de compra",
    headers: ["Código OC", "Faena", "Proveedor", "Ítems", "Total", "Estado", "Facturas", "Conciliación", "Fecha"],
    rows: limited.map((o) => [
      o.code,
      wsMap[o.worksiteId] ?? o.worksiteId,
      supMap[o.supplierId] ?? o.supplierId,
      cntMap[o.id] ?? 0,
      o.totalAmount,
      ocStatusLabel(o.status),
      invMap[o.id] ?? 0,
      o.invoiceReconciliationStatus === "needs_review" ? "Revisión requerida"
        : o.invoiceReconciliationStatus === "partially_invoiced" ? "Facturación parcial"
        : o.invoiceReconciliationStatus === "awaiting_receipt" ? "Recepción pendiente"
        : o.invoiceReconciliationStatus === "accepted_exception" ? "Diferencias aceptadas"
        : o.invoiceReconciliationStatus === "matched" ? "Conciliada"
        : "Sin facturas",
      formatDate(o.createdAt),
    ]),
    rowLimitApplied,
  }
}
