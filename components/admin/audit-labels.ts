/**
 * components/admin/audit-labels.ts — Cómo se lee la bitácora en pantalla.
 *
 * UIUX-33: la columna «Acción» del log imprimía `update`, `status_change` o
 * `cancel` y la de «Entidad», `mant_device_credential` o `fleet_operation_shift`
 * (108 tipos distintos en la base, 17 con etiqueta). Quien audita —«¿quién anuló
 * esta entrega?»— tenía que descifrar nombres de tabla, y la búsqueda le exigía
 * escribir el nombre técnico en inglés.
 *
 * Las claves de la base no cambian: esto es sólo lo que se lee. El mapa vive
 * aquí porque es presentación de Administración; si otra bitácora lo necesita,
 * se mueve a `lib/` sin tocar estos consumidores.
 */

export const AUDIT_ACTION_LABELS: Record<string, string> = {
  create:
  "Creación",
  update:
  "Modificación",
  status_change: "Cambio de estado",
  delete:
  "Eliminación",
  cancel:
  "Anulación",
  login:
  "Inicio de sesión",
  export:
  "Exportación",
  close:
  "Cierre de período",
}

const AUDIT_ACTION_VARIANTS: Record<string, "success" | "info" | "warning" | "danger" | "default"> = {
  create:
  "success",
  update:
  "info",
  status_change: "warning",
  delete:
  "danger",
  cancel:
  "danger",
  login:
  "default",
  export:
  "default",
  close:
  "warning",
}

/** Variante visual de la acción; desconocida cae en neutro. */
export function auditActionVariant(action: string) {
  return AUDIT_ACTION_VARIANTS[action] ?? "default"
}

/** Etiqueta de la acción. Un valor nuevo se dice con palabras, no en crudo. */
export function auditActionLabel(action: string): string {
  return AUDIT_ACTION_LABELS[action] ?? humanizeSlug(action)
}

export const AUDIT_ENTITY_LABELS: Record<string, string> = {
  // Acceso y configuración
  user: "Usuario",
  user_invitation: "Invitación de usuario",
  user_invitation_resend: "Reenvío de invitación",
  role: "Rol",
  system_setting: "Configuración del sistema",
  system_settings: "Configuración del sistema",
  operational_settings: "Parámetros operativos",
  module_toggle: "Interruptor de módulo",
  submodule_toggle: "Interruptor de submódulo",
  notification: "Notificación",
  rate_limit: "Bloqueo por intentos",
  cron_run: "Ejecución programada",
  backup_health: "Salud de respaldos",
  board_data_export: "Exportación de tablero",
  chart_data_export: "Exportación de indicadores",
  template: "Plantilla de correo",
  email_template: "Plantilla de correo",
  smtp_delivery_test: "Prueba de envío de correo",
  resend_settings: "Configuración de correo",
  brevo_settings: "Clave de Brevo",
  email_routing_settings: "Ruta de envío de correo",
  dte_portal_settings: "Configuración DTE",
  dte_portal_settings_encryption: "Cifrado de credenciales DTE",
  cloudreve_storage_settings: "Configuración Cloudreve",
  talana_settings: "Configuración Talana",
  fuel_copec_settings: "Configuración Copec",
  fuel_visionlink_settings: "Configuración VisionLink",
  fleet_wialon_settings: "Configuración Wialon",
  fleet_onway_settings: "Configuración OnWay",
  fleet_onway_interactive_auth: "Autorización interactiva OnWay",
  billing_chipax_settings: "Configuración Chipax",
  billing_sales_settings: "Automatización de ventas",
  generated_documents_settings: "Configuración de documentos",
  test_settings: "Configuración de pruebas",
  pdf_engine_settings: "Configuración del motor PDF",
  code_sequence: "Serie de folios",
  // Recursos Humanos
  hr_person: "Ficha de Recursos Humanos",
  hr_absence: "Ausencia",
  hr_vacation_entry: "Ajuste de vacaciones",
  hr_document: "Documento laboral",
  hr_worksite: "Apertura de faena en Recursos Humanos",
  hr_transfer: "Traslado desde Talana",
  hr_transfer_item: "Diferencia del traslado",
  hr_talana_outbox: "Envío a Talana",
  hr_transfer_settings: "Configuración del traslado",
  // Maestros
  worksite: "Faena",
  worksite_alias: "Alias de faena",
  worker: "Trabajador",
  worker_position: "Cargo",
  worker_position_alias: "Alias de cargo",
  worker_capability: "Competencia de trabajador",
  worker_driver_license: "Licencia de conducir",
  cost_center: "Centro de costo",
  supplier: "Proveedor",
  product: "Producto",
  product_category: "Categoría de producto",
  stock_item: "Ítem de bodega",
  inventory_movement: "Movimiento de inventario",
  service_equipment: "Equipo de servicio",
  epp_product_family: "Familia de EPP",
  epp_import_batch: "Importación de EPP",
  // Abastecimiento
  purchase_request: "Solicitud de compra",
  request_item: "Ítem de solicitud",
  purchase_order: "Orden de compra",
  purchase_order_item: "Ítem de orden de compra",
  purchase_order_invoice: "Factura de compra",
  purchase_order_invoice_item_allocation: "Imputación de factura",
  purchase_order_invoice_receipts: "Recepción de factura",
  purchase_order_invoice_reconciliation: "Conciliación de factura",
  request: "Solicitud",
  requirement: "Requerimiento",
  receipt: "Recepción",
  delivery: "Entrega",
  delivery_item: "Ítem de entrega",
  dispatch_guide: "Guía de despacho",
  contract: "Contrato",
  contract_vehicle_assignment: "Asignación de vehículo a contrato",
  // Mandantes
  client_portal_access: "Acceso de un mandante",
  client_report: "Informe a un mandante",
  // Facturación
  billing_invoice: "Factura de venta",
  billing_invoices: "Facturas de venta",
  billing_invoice_link: "Vínculo de factura",
  billing_invoice_payment: "Pago de factura",
  billing_proposal: "Propuesta de facturación",
  billing_collection_action: "Gestión de cobranza",
  billing_duplicate_candidate: "Candidato a duplicado",
  billing_duplicate_scan: "Barrido de duplicados",
  billing_reconciliation_run: "Conciliación de facturación",
  billing_sync_run: "Sincronización de facturación",
  billing_cobranza: "Cobranza",
  // Flota
  fleet_vehicle: "Vehículo",
  fleet_owner: "Empresa propietaria",
  fleet_document: "Documento de vehículo",
  fleet_transfer: "Traslado de equipo",
  fleet_transfers_export: "Exportación de traslados",
  fleet_export: "Exportación de flota",
  fleet_admin_setting: "Configuración de flota",
  fleet_gps_device_link: "Vínculo de GPS",
  fleet_gps_sync_run: "Sincronización GPS",
  fleet_gps_driver_mapping: "Vínculo de conductor GPS",
  fleet_operation_shift: "Turno de operación",
  fleet_operation_shift_import: "Importación de turnos",
  fleet_operation_day_mark: "Marca de día operativo",
  fleet_vehicle_worksite_intervals: "Estadías por faena",
  // Combustibles
  fuel_vehicle: "Equipo de combustible",
  fuel_load: "Carga de combustible",
  fuel_load_import: "Importación de cargas",
  fuel_loads_export: "Exportación de cargas",
  fuel_equipment_load: "Carga de equipo",
  fuel_equipment_type: "Tipo de equipo",
  fuel_product: "Producto de combustible",
  fuel_supplier: "Proveedor de combustible",
  fuel_mandante: "Mandante",
  fuel_storage_location: "Estanque de combustible",
  fuel_supply_medium: "Medio de suministro",
  fuel_anomaly_case: "Caso de anomalía",
  fuel_anomaly_comment: "Comentario de anomalía",
  fuel_anomaly_rule: "Regla de anomalía",
  fuel_monthly_statement: "Estado de cuenta mensual",
  fuel_statement: "Estado de cuenta",
  fuel_payment: "Pago de combustible",
  fuel_tae_submission: "Envío TAE",
  fuel_tae_evidence: "Evidencia TAE",
  fuel_tae_import_batch: "Importación TAE",
  fuel_tae_loading_point: "Punto de carga TAE",
  fuel_tae_public_link: "Enlace público TAE",
  fuel_tae_vehicle_mapping: "Vínculo TAE de equipo",
  fuel_tae_worker_mapping: "Vínculo TAE de trabajador",
  fuel_consumption_record: "Registro de consumo",
  fuel_import_batch: "Importación de combustible",
  fuel_control_import_batch: "Importación de control",
  fuel_cycle_movement: "Movimiento de ciclo",
  fuel_cycle_movement_import: "Importación de ciclo",
  fuel_provider_period_coverage: "Cobertura del proveedor",
  fuel_provider_rejection: "Rechazo del proveedor",
  fuel_provider_mapping: "Vínculo de proveedor",
  fuel_reconciliation_export: "Exportación de conciliación",
  fuel_seal_movement: "Movimiento de sello",
  fuel_operation_batch: "Operación en lote",
  fuel_operation_record: "Registro operacional",
  fuel_control_series_recompute: "Recálculo de serie",
  fuel_control_settings: "Configuración de control",
  // Mantención
  mant_equipment: "Equipo",
  mant_equipment_export: "Exportación de equipos",
  mant_equipment_import: "Importación de equipos",
  mant_historical_import: "Importación histórica",
  mant_historical_record: "Registro histórico",
  mant_history_export: "Exportación de historial",
  mant_record: "Registro de mantención",
  mant_record_void_request: "Pedido de anulación de registro",
  mant_record_milestone: "Hito de mantención",
  mant_record_observation: "Observación de registro",
  mant_record_part: "Repuesto de registro",
  mant_records_export: "Exportación de registros",
  mant_schedule: "Pauta preventiva",
  mant_schedule_assignment: "Asignación de pauta",
  mant_schedule_export: "Exportación de pautas",
  mant_schedule_matrices: "Matrices de pautas",
  mant_work_order: "Orden de trabajo",
  mant_work_orders_export: "Exportación de órdenes",
  mant_parts_note: "Nota de pedido",
  mant_parts_notes_export: "Exportación de notas de pedido",
  mant_parts_allocation: "Reserva de repuestos",
  mant_device_credential: "Credencial de dispositivo",
  mant_brand: "Marca de equipo",
  mant_seed: "Carga inicial de mantención",
  mant_workshop_update: "Actualización de taller",
  mant_panel_pdf: "PDF del panel de mantención",
  // Prevención
  prevention_incident: "Incidente",
  prevention_incident_register: "Registro de incidente",
  prevention_deviation: "Desviación",
  prevention_capa: "Acción correctiva",
  prevention_capa_action: "Acción correctiva",
  prevention_capa_register: "Registro de acción correctiva",
  prevention_committee: "Comité paritario",
  prevention_committee_program_activity: "Actividad del comité",
  prevention_container: "Contenedor",
  prevention_emergency_plan: "Plan de emergencia",
  prevention_emergency_resource: "Recurso de emergencia",
  prevention_emergency_resource_import_batch: "Importación de inventario de faena",
  prevention_emergency_resource_service_case: "Recarga de recurso",
  prevention_legal_register: "Registro legal",
  prevention_material_environmental_indicators: "Indicadores ambientales",
  prevention_pdtp_program: "Programa de trabajo preventivo",
  prevention_privacy_request: "Solicitud de privacidad",
  prevention_risk_matrix_version: "Versión de matriz de riesgo",
  prevention_risk_review_trigger: "Disparador de revisión de riesgo",
  prevention_safety_indicators: "Indicadores de seguridad",
  emergency_plan: "Plan de emergencia",
  emergency_scenario_type: "Tipo de escenario",
  committee: "Comité",
  committee_program: "Programa del comité",
  meeting: "Reunión",
  drill: "Simulacro",
  drill_slot: "Franja de simulacro",
  capa_action: "Acción correctiva",
  certification_dossier: "Expediente de certificación",
  risk_factor: "Factor de riesgo",
  risk_matrix: "Matriz de riesgo",
  risk_map_layout: "Distribución del mapa de riesgo",
  inspection_run: "Ejecución de inspección",
  inspection_template: "Plantilla de inspección",
  inspection_program: "Programa de inspecciones",
  sst_document: "Documento SST",
  sst_document_type: "Tipo de documento SST",
  sst_document_category: "Categoría de documento SST",
  sst_document_taxonomy: "Taxonomía documental",
  sst_document_version: "Versión de documento",
  sst_document_distribution: "Distribución de documento",
  sst_followup: "Seguimiento SST",
  training: "Capacitación",
  training_occurrence_evidence: "Evidencia de capacitación",
  work_permit: "Permiso de trabajo",
  // TI
  it_asset: "Activo de TI",
  it_asset_assignment: "Asignación de activo",
  it_asset_retirement: "Baja de activo",
  it_asset_type: "Tipo de activo",
  it_ticket: "Ticket de TI",
  it_license: "Licencia de software",
  it_license_assignment: "Asignación de licencia",
  it_inventory: "Inventario de TI",
  it_access_system: "Sistema de acceso",
  it_maintenance: "Mantención de TI",
  // Soporte y operación
  feedback_report: "Reporte de soporte",
  operational_integrity_case: "Caso de integridad",
  traceability_integrity_case: "Caso de integridad de trazabilidad",
  operational_control_report: "Reporte de control operacional",
  physical_inventory_count: "Inventario físico",
  spare_parts_catalog_export: "Exportación de catálogo de repuestos",
  storage_orphan_sweep: "Barrido de archivos huérfanos",
  runtime_identity: "Identidad de ejecución",
  // Historial de Riesgos y requisitos legales: la clave es `risk_legal:<dominio>[:<submódulo>]`.
  "risk_legal:risk": "Riesgos (historial)",
  "risk_legal:risk:miper": "MIPER",
  "risk_legal:risk:matrix": "Matriz de riesgo (MIPER)",
  "risk_legal:legal": "Requisitos legales",
  "risk_legal:pdtp_coverage": "Cobertura PDTP de requisitos legales",
  "risk_legal:import": "Importación de riesgos y requisitos",
}

/** Slugs técnicos que no se muestran tal cual aunque no estén en el mapa. */
function humanizeSlug(value: string): string {
  const cleaned = value.replace(/[:_]+/g, " ").replace(/\s+/g, " ").trim()
  if (!cleaned) return "—"
  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1)
}

/** Etiqueta de la entidad. Un tipo nuevo se humaniza en vez de salir en crudo. */
export function auditEntityLabel(entityType: string): string {
  return AUDIT_ENTITY_LABELS[entityType] ?? humanizeSlug(entityType)
}
