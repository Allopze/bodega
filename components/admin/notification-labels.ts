/**
 * components/admin/notification-labels.ts — Nombre visible de cada aviso.
 *
 * UIUX-33 (ADM-37): la tabla de notificaciones de Administración imprimía
 * `system_alert`, `request_submitted` o `miper_signature_pending` en la columna
 * «Tipo». El administrador leía códigos de programador y no podía cruzar la fila
 * con la campana, que nombra el mismo aviso con su título. El mapa dice qué es
 * cada aviso, en el vocabulario que ya usa la plataforma.
 */

export const NOTIFICATION_TYPE_LABELS: Record<string, string> = {
  // Abastecimiento
  request_submitted: "Solicitud enviada",
  request_approved: "Solicitud aprobada",
  request_rejected: "Solicitud rechazada",
  request_item_shortfall: "Ítem de solicitud recortado",
  oc_created: "Orden de compra creada",
  oc_sent: "Orden de compra enviada",
  purchase_order_overdue: "Orden de compra atrasada",
  receipt_done: "Recepción registrada",
  dispatch_done: "Guía de despacho cerrada",
  // PPA
  ppa_stopped: "PPA detenido",
  ppa_pending_review: "PPA por revisar",
  ppa_authorized: "PPA autorizado",
  ppa_rejected: "PPA rechazado",
  // Soporte
  feedback_submitted: "Reporte de soporte recibido",
  feedback_status_updated: "Reporte de soporte actualizado",
  feedback_sla_due_soon: "Soporte: SLA por vencer",
  feedback_sla_overdue: "Soporte: SLA vencido",
  // Sistema
  system_alert: "Alerta del sistema",
  // Combustible
  fuel_statement_due_soon: "Estado de cuenta por vencer",
  fuel_statement_overdue: "Estado de cuenta vencido",
  fuel_loads_unassigned: "Cargas sin asignar",
  // Documentos SST
  sst_document_expiring: "Documento SST por vencer",
  sst_document_expired: "Documento SST vencido",
  // Flota
  fleet_document_due_soon: "Documento de vehículo por vencer",
  fleet_document_overdue: "Documento de vehículo vencido",
  driver_license_due_soon: "Licencia de conducir por vencer",
  driver_license_overdue: "Licencia de conducir vencida",
  driver_license_missing: "Licencia de conducir faltante",
  // Riesgo y privacidad
  risk_review_due_soon: "Revisión de riesgo por vencer",
  risk_review_overdue: "Revisión de riesgo vencida",
  privacy_request_due_soon: "Solicitud de privacidad por vencer",
  privacy_request_overdue: "Solicitud de privacidad vencida",
  // TI
  ti_warranty_expiring: "Garantía de activo por vencer",
  ti_license_renewal: "Renovación de licencia",
  ti_repair_stuck: "Reparación detenida",
  ti_ticket_stale: "Ticket de TI sin movimiento",
  ti_ticket_sla_due_soon: "Ticket de TI por vencer",
  ti_ticket_sla_overdue: "Ticket de TI vencido",
  ti_ticket_created: "Ticket de TI creado",
  ti_ticket_assigned: "Ticket de TI asignado",
  ti_ticket_resolved: "Ticket de TI resuelto",
  ti_ticket_waiting_user: "Ticket de TI espera tu respuesta",
  ti_ticket_comment: "Comentario en ticket de TI",
  // PDTP
  pdtp_period_closed: "Mes del PDTP cerrado",
  pdtp_execution_rejected: "Registro del PDTP rechazado",
  // MIPER
  miper_row_intolerable: "MIPER: fila intolerable",
  miper_review_pending: "MIPER por revisar",
  miper_review_returned: "MIPER devuelta con observaciones",
  miper_signature_pending: "MIPER pendiente de firma",
  miper_signature_overdue: "MIPER: firma vencida",
  miper_occurrence_overdue: "MIPER: ocurrencia vencida",
  miper_occurrence_not_done: "MIPER: ocurrencia no realizada",
  // Mantención
  mant_ot_created: "Orden de trabajo creada",
  mant_ot_assigned: "Orden de trabajo asignada",
  mant_ot_finished: "Orden de trabajo terminada",
  mant_ot_received: "Orden de trabajo recibida",
  mant_ot_rejected: "Orden de trabajo devuelta",
  mant_ot_closed: "Orden de trabajo cerrada",
  mant_ot_unassigned: "Orden de trabajo sin asignar",
  mant_ot_voided: "Orden de trabajo anulada",
  mant_ot_parts_received: "Repuestos de OT recibidos",
  mant_np_created: "Nota de pedido creada",
  mant_np_rejected: "Línea de nota de pedido rechazada",
  mant_np_stock_pending: "Nota de pedido sin stock",
  mant_np_arrived: "Nota de pedido recibida en faena",
  mant_record_observed: "Registro observado",
  mant_record_replied: "Observación respondida",
  mant_record_voided: "Registro anulado",
  mant_record_void_requested: "Anulación de registro solicitada",
  mant_np_status: "Estado de nota de pedido",
  mant_sync_rejected: "Envío del teléfono rechazado",
  mant_correction_requested: "Corrección solicitada",
  request_item_stock_covered: "Línea cubierta con stock",
  mant_np_request_cancelled: "Compra de nota de pedido cancelada",
  request_stock_delivery_asked: "Piden una entrega desde bodega",
  // Recursos Humanos
  hr_absence_requested: "Ausencia por resolver",
  hr_absence_approved: "Ausencia aprobada",
  hr_absence_rejected: "Ausencia rechazada",
  hr_absence_cancelled: "Ausencia anulada",
  hr_absence_registered: "Ausencia registrada por Recursos Humanos",
  hr_certificate_missing: "Falta un certificado",
  hr_contract_ending: "Contrato por terminar",
  hr_vacation_accumulated: "Vacaciones acumuladas",
  hr_transfer_problem: "Traslado desde Talana con problemas",
}

/** Etiqueta del tipo de aviso. Un valor nuevo se humaniza, no se imprime en crudo. */
export function notificationTypeLabel(type: string): string {
  const label = NOTIFICATION_TYPE_LABELS[type]
  if (label) return label
  const words = type.replace(/_+/g, " ").trim()
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : "—"
}

/** Tipos que no son la rutina diaria: son a los que la tabla marca con insignia. */
const HIGHLIGHTED_TYPES = new Set([
  "system_alert",
  "feedback_sla_overdue",
  "fuel_statement_overdue",
  "sst_document_expired",
  "fleet_document_overdue",
  "driver_license_overdue",
  "miper_signature_overdue",
  "miper_occurrence_overdue",
])

export function isHighlightedNotification(type: string): boolean {
  return HIGHLIGHTED_TYPES.has(type)
}
