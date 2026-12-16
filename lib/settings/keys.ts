/**
 * Claves de los ajustes de negocio que no son `ops.*` ni `fleet.document.*`.
 *
 * Un solo lugar para que los servicios, las pantallas y las pruebas no
 * inventen strings paralelos. Las claves existentes de
 * `lib/services/system-settings.ts` se quedan allí: moverlas obligaría a
 * reescribir la pantalla de parámetros operativos sin ganar nada.
 */
export const SETTING_KEYS = {
  // Impuestos (versionados por fecha; ver lib/settings/versioned-rates.ts)
  taxIva: "tax.iva",
  fuelIecFixed: "fuel.iec_fixed",
  fuelIecVariable: "fuel.iec_variable",

  // Compras y aprobaciones
  purchasingQuotationMinCount: "purchasing.quotation.min_count",
  purchasingQuotationServicesThresholdClp: "purchasing.quotation.services_threshold_clp",
  purchasingOcOverdueDays: "purchasing.oc.overdue_days",

  // Mantención
  mantNextThresholdPct: "mant.next_threshold_pct",

  // Días de aviso (flota usa fleet.document.warning_days, ya existente)
  alertsMaintenanceDocumentWarningDays: "alerts.maintenance_document_warning_days",
  alertsRiskReviewWarningDays: "alerts.risk_review_warning_days",
  alertsPrivacyRequestWarningDays: "alerts.privacy_request_warning_days",

  // Prevención: plazos CAPA
  preventionCapaTargetDaysCritical: "prevention.capa.target_days_critical",
  preventionCapaTargetDaysHigh: "prevention.capa.target_days_high",
  preventionCapaTargetDaysMedium: "prevention.capa.target_days_medium",
  preventionCapaTargetDaysLow: "prevention.capa.target_days_low",
  preventionCapaEscalationDays: "prevention.capa.escalation_days",

  // TI: SLA y avisos
  tiSlaHoursCritical: "ti.sla.hours_critical",
  tiSlaHoursHigh: "ti.sla.hours_high",
  tiSlaHoursNormal: "ti.sla.hours_normal",
  tiSlaHoursLow: "ti.sla.hours_low",
  tiSlaWarningHours: "ti.sla.warning_hours",
  tiAlertsWarrantyDays: "ti.alerts.warranty_days",
  tiAlertsLicenseDays: "ti.alerts.license_days",
  tiAlertsRepairDays: "ti.alerts.repair_days",
  tiAlertsStaleTicketDays: "ti.alerts.stale_ticket_days",

  // Analítica (claves que ya existían, sin escritor)
  analyticsVehicleMonthlyAnomalyAmount: "analytics:vehicle_monthly_anomaly_amount",
  analyticsSupplierConcentrationPct: "analytics:supplier_concentration_pct",
  analyticsEppRecurringDeliveryCount: "analytics:epp_recurring_delivery_count",

  // Combustibles
  fuelCycleNormalPct: "fuel.cycle.normal_pct",
  fuelCycleWarningPct: "fuel.cycle.warning_pct",
  fuelStatementWarningDays: "fuel.statement.warning_days",

  // Bodega
  warehouseDeliveryBackdatingDays: "warehouse.delivery_backdating_days",

  // Facturación
  billingMatchAmountToleranceClp: "billing.match.amount_tolerance_clp",
  billingMatchDateWindowDays: "billing.match.date_window_days",

  // Informe diario de flota (GPS y ralentí); ver lib/settings/fleet-report.ts
  fleetReportEnabled: "fleet.daily_report.enabled",
  fleetReportRecipientIds: "fleet.daily_report.recipient_ids",
  fleetReportSectionSpeeding: "fleet.daily_report.section.speeding",
  fleetReportSectionRoute: "fleet.daily_report.section.route",
  fleetReportSectionIdle: "fleet.daily_report.section.idle",
  fleetReportSectionGps: "fleet.daily_report.section.gps",
  fleetReportSectionOperational: "fleet.daily_report.section.operational",
  fleetReportSectionCoverage: "fleet.daily_report.section.coverage",
  fleetReportSpeedingDetailLimit: "fleet.daily_report.speeding_detail_limit",
  fleetGpsSpeedingGapMinutes: "fleet.gps.speeding_gap_minutes",
  fleetGpsRouteDeviationKm: "fleet.gps.route_deviation_km",
  fleetGpsRouteDeviationMinMinutes: "fleet.gps.route_deviation_min_minutes",
  fleetGpsRouteBaselineDays: "fleet.gps.route_baseline_days",
  fleetGpsRouteMinBaselineDays: "fleet.gps.route_min_baseline_days",
  fleetGpsSilentHours: "fleet.gps.silent_hours",
} as const

export type SettingKey = (typeof SETTING_KEYS)[keyof typeof SETTING_KEYS]

/** Claves que viven en `setting_rate_versions`, no en `system_settings`. */
export const VERSIONED_RATE_KEYS = [
  SETTING_KEYS.taxIva,
  SETTING_KEYS.fuelIecFixed,
  SETTING_KEYS.fuelIecVariable,
] as const

export type VersionedRateKey = (typeof VERSIONED_RATE_KEYS)[number]
