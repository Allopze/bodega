/**
 * Umbrales de Analítica: monto de anomalía mensual por vehículo, concentración
 * de proveedor y recurrencia de entregas de EPP.
 *
 * Las tres claves ya existían en `system_settings` desde antes de esta pantalla,
 * pero no tenían escritor: sólo `getAnalyticsAlertThresholds()` las leía con un
 * parser local que además rechazaba el `0` del monto. Acá viven la lectura, los
 * rangos y la escritura auditada; `lib/services/analytics-module/helpers.ts`
 * conserva su función pública pero delega en este módulo, de modo que los
 * umbrales tienen una sola fuente.
 *
 * Los defaults no cambian (5.000.000 CLP, 60 %, 3 entregas): son los que el
 * tablero venía aplicando cuando la clave no existía.
 */
import { db } from "@/db"
import { SETTING_KEYS } from "./keys"
import {
  getNumberSetting,
  updateSettings,
  type NumberSettingSpec,
  type SettingEntry,
  type SettingsActor,
  type SettingsClient,
} from "./core"

/** `entityType` de las filas de auditoría de esta pantalla. */
export const ANALYTICS_SETTINGS_ENTITY = "analytics_settings"

export interface AnalyticsSettings {
  vehicleMonthlyAnomalyAmount: number
  supplierConcentrationPct: number
  eppRecurringDeliveryCount: number
}

export const ANALYTICS_SETTING_KEYS: Record<keyof AnalyticsSettings, string> = {
  vehicleMonthlyAnomalyAmount: SETTING_KEYS.analyticsVehicleMonthlyAnomalyAmount,
  supplierConcentrationPct: SETTING_KEYS.analyticsSupplierConcentrationPct,
  eppRecurringDeliveryCount: SETTING_KEYS.analyticsEppRecurringDeliveryCount,
}

/**
 * Rangos del contrato: el monto admite `0` (equivale a no filtrar por monto),
 * la concentración es un porcentaje 0–100 y la recurrencia exige al menos una
 * entrega. El monto no lleva tope: es un peso chileno y cualquier techo
 * inventado mentiría sobre el gasto real de un vehículo.
 */
export const ANALYTICS_SETTING_SPECS: Record<keyof AnalyticsSettings, NumberSettingSpec> = {
  vehicleMonthlyAnomalyAmount: { default: 5_000_000, min: 0 },
  supplierConcentrationPct: { default: 60, min: 0, max: 100 },
  eppRecurringDeliveryCount: { default: 3, min: 1, max: 100 },
}

/** Los defaults en la forma que consume el tablero. */
export const DEFAULT_ANALYTICS_SETTINGS: AnalyticsSettings = {
  vehicleMonthlyAnomalyAmount: ANALYTICS_SETTING_SPECS.vehicleMonthlyAnomalyAmount.default,
  supplierConcentrationPct: ANALYTICS_SETTING_SPECS.supplierConcentrationPct.default,
  eppRecurringDeliveryCount: ANALYTICS_SETTING_SPECS.eppRecurringDeliveryCount.default,
}

/**
 * Rango serializable para la pantalla. El formulario es un componente de
 * cliente y no puede importar este módulo (arrastra `@/db`): la página le pasa
 * estos números ya resueltos, sin repetir rangos en el `.tsx`.
 */
export interface AnalyticsSettingRange {
  min?: number
  max?: number
  default: number
}

export function analyticsSettingRanges(): Record<keyof AnalyticsSettings, AnalyticsSettingRange> {
  const ranges = {} as Record<keyof AnalyticsSettings, AnalyticsSettingRange>
  for (const field of Object.keys(ANALYTICS_SETTING_SPECS) as Array<keyof AnalyticsSettings>) {
    const spec = ANALYTICS_SETTING_SPECS[field]
    ranges[field] = { min: spec.min, max: spec.max, default: spec.default }
  }
  return ranges
}

export async function getAnalyticsSettings(client: SettingsClient = db): Promise<AnalyticsSettings> {
  return {
    vehicleMonthlyAnomalyAmount: await getNumberSetting(
      ANALYTICS_SETTING_KEYS.vehicleMonthlyAnomalyAmount,
      ANALYTICS_SETTING_SPECS.vehicleMonthlyAnomalyAmount,
      client,
    ),
    supplierConcentrationPct: await getNumberSetting(
      ANALYTICS_SETTING_KEYS.supplierConcentrationPct,
      ANALYTICS_SETTING_SPECS.supplierConcentrationPct,
      client,
    ),
    eppRecurringDeliveryCount: await getNumberSetting(
      ANALYTICS_SETTING_KEYS.eppRecurringDeliveryCount,
      ANALYTICS_SETTING_SPECS.eppRecurringDeliveryCount,
      client,
    ),
  }
}

function assertInSpec(value: number, spec: NumberSettingSpec, label: string): number {
  if (!Number.isFinite(value)) throw new Error(`${label}: debe ser un número`)
  const min = spec.min ?? Number.NEGATIVE_INFINITY
  const max = spec.max ?? Number.POSITIVE_INFINITY
  if (value < min || value > max) {
    throw new Error(Number.isFinite(max)
      ? `${label}: debe estar entre ${min} y ${max}`
      : `${label}: debe ser mayor o igual a ${min}`)
  }
  return value
}

/** Si una clave no viene, conserva su valor actual. */
export async function updateAnalyticsSettings(
  input: Partial<AnalyticsSettings>,
  actor: SettingsActor,
  client?: SettingsClient,
): Promise<AnalyticsSettings> {
  const labels: Record<keyof AnalyticsSettings, string> = {
    vehicleMonthlyAnomalyAmount: "Monto de anomalía mensual por vehículo",
    supplierConcentrationPct: "Concentración de proveedor",
    eppRecurringDeliveryCount: "Entregas de EPP para considerar recurrencia",
  }
  const entries: SettingEntry[] = []
  for (const field of Object.keys(ANALYTICS_SETTING_SPECS) as Array<keyof AnalyticsSettings>) {
    const value = input[field]
    if (value === undefined) continue
    entries.push({
      key: ANALYTICS_SETTING_KEYS[field],
      value: assertInSpec(value, ANALYTICS_SETTING_SPECS[field], labels[field]),
    })
  }
  if (entries.length > 0) {
    await updateSettings(entries, { actor, entityType: ANALYTICS_SETTINGS_ENTITY, entityId: "thresholds" }, client)
  }
  return getAnalyticsSettings(client ?? db)
}
