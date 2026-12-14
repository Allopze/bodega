// ── Order creation ───────────────────────────────────────────────────────────
export { createOrderAction } from "./create-order"

// ── Borrador de OC desde una nota de pedido aprobada, sin el formulario ──────
export { createNoteDraftOrderAction } from "./note-draft-order"

// ── Order lifecycle (status progression) ─────────────────────────────────────
export { issueAndSendOrderAction } from "./order-status"

// ── Registro posterior del costo (servicios con costo pendiente) ─────────────
export { recordItemCostAction } from "./item-cost"

// ── Conciliación administrativa OC ↔ facturas ───────────────────────────────
export { acceptInvoiceReconciliationAction } from "./invoice-reconciliation"

// ── Catalogar al comprar (vincular o crear un repuesto desde la línea de la OC) ─
export { searchSparePartsForOcAction, linkSparePartForOcAction, createSparePartForOcAction, unlinkSparePartForOcAction, linkSparePartToDraftOrderAction, createSparePartForDraftOrderAction } from "./spare-part-link"
export type { SparePartChoice, SearchSparePartsResult, SparePartLinkResult, SparePartUnlinkResult } from "./spare-part-link"

// ── «No se consigue» desde la cola de Compras ────────────────────────────────
export { markItemUnavailableAction } from "./unavailable-item"

// ── Order termination ────────────────────────────────────────────────────────
export { closeOrderAction, cancelOrderAction, deleteOrderAction } from "./order-cancel"

// ── DTE (portal DTE FacturaEnLínea, Bandeja de Entrada) ───────────────────────
export { downloadDteDocumentXml } from "./dte-download-xml"
export type { DteXmlDownloadResult } from "./dte-download-xml"
export type { DteXmlDetail } from "@/lib/services/dte-portal/purchase-document-xml"
export { attachDteAsInvoice } from "./dte-use-invoice"
