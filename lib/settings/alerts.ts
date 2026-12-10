/**
 * Días de aviso de las alertas que dependen de una fecha límite.
 *
 * Tres barridos avisaban con un 30 fijo escrito en el código:
 *
 *  - `alerts.maintenance_document_warning_days` — el seguro de un equipo
 *    (`lib/services/mantencion/equipment-life.ts`, antes `INSURANCE_WARNING_DAYS`).
 *  - `alerts.risk_review_warning_days` — la revisión de la matriz de riesgos
 *    (`lib/services/deadline-reminders.ts`, antes `DEADLINE_WARNING_DAYS`).
 *  - `alerts.privacy_request_warning_days` — la solicitud de derechos del titular
 *    (ídem). Tope 30: el plazo legal de respuesta es de 30 días, avisar «antes»
 *    de un plazo que ya venció no es una alerta sino un adorno.
 *
 * La flota y las licencias NO están aquí: siguen con `fleet.document.warning_days`,
 * que ya existía y se edita en `/admin/flota-catalogos`. Duplicar esa clave en dos
 * pantallas dejaría dos números para la misma ventana.
 */
import { db } from "@/db"
import { getNumberSetting, updateSettings, type SettingsActor, type SettingsClient } from "./core"
import { SETTING_KEYS } from "./keys"

export interface AlertsSettings {
  /** Días antes del vencimiento del seguro de un equipo para avisar «por vencer». */
  maintenanceDocumentWarningDays: number
  /** Días antes del plazo de una revisión de la matriz de riesgos. */
  riskReviewWarningDays: number
  /** Días antes del plazo legal de una solicitud de derechos del titular (máximo 30). */
  privacyRequestWarningDays: number
}

export type AlertsSettingKey = keyof AlertsSettings

export const ALERTS_DEFAULTS: AlertsSettings = {
  maintenanceDocumentWarningDays: 30,
  riskReviewWarningDays: 30,
  privacyRequestWarningDays: 30,
}

/** Un solo lugar para clave, rango y rótulo: la pantalla y la validación leen de aquí. */
export interface AlertSettingSpec {
  key: AlertsSettingKey
  settingKey: string
  label: string
  description: string
  defaultValue: number
  min: number
  max: number
}

export const ALERTS_SETTINGS_SPECS: readonly AlertSettingSpec[] = [
  {
    key: "maintenanceDocumentWarningDays",
    settingKey: SETTING_KEYS.alertsMaintenanceDocumentWarningDays,
    label: "Seguro de equipos",
    description: "Cuántos días antes del vencimiento del seguro de un equipo se avisa «por vencer» en su ficha y en la hoja de vida.",
    defaultValue: ALERTS_DEFAULTS.maintenanceDocumentWarningDays,
    min: 1,
    max: 365,
  },
  {
    key: "riskReviewWarningDays",
    settingKey: SETTING_KEYS.alertsRiskReviewWarningDays,
    label: "Revisión de la matriz de riesgos",
    description: "Cuántos días antes del plazo de una revisión de la MIPER se avisa a Prevención y a su asignado.",
    defaultValue: ALERTS_DEFAULTS.riskReviewWarningDays,
    min: 1,
    max: 365,
  },
  {
    key: "privacyRequestWarningDays",
    settingKey: SETTING_KEYS.alertsPrivacyRequestWarningDays,
    label: "Solicitudes de derechos del titular",
    description: "Cuántos días antes del plazo legal de una solicitud se avisa a quien la gestiona. El plazo de respuesta es de 30 días: el aviso no puede empezar después de que venció.",
    defaultValue: ALERTS_DEFAULTS.privacyRequestWarningDays,
    min: 1,
    max: 30,
  },
]

export function alertSpec(key: AlertsSettingKey): AlertSettingSpec {
  const spec = ALERTS_SETTINGS_SPECS.find((item) => item.key === key)
  if (!spec) throw new Error(`Ajuste de alerta desconocido: ${key}`)
  return spec
}

/** Valida un día de aviso de un campo concreto; lanza con un mensaje mostrable. */
export function parseAlertDays(key: AlertsSettingKey, raw: string | number | null | undefined): number {
  const spec = alertSpec(key)
  if (raw === null || raw === undefined || (typeof raw === "string" && raw.trim() === "")) {
    throw new Error(`Falta «${spec.label}»`)
  }
  const value = Number(typeof raw === "string" ? raw.trim() : raw)
  if (!Number.isFinite(value) || !Number.isInteger(value)) {
    throw new Error(`«${spec.label}» debe ser un número entero de días`)
  }
  if (value < spec.min || value > spec.max) {
    throw new Error(`«${spec.label}» debe estar entre ${spec.min} y ${spec.max} días`)
  }
  return value
}

async function readDays(key: AlertsSettingKey, client: SettingsClient): Promise<number> {
  const spec = alertSpec(key)
  return getNumberSetting(spec.settingKey, { default: spec.defaultValue, min: spec.min, max: spec.max }, client)
}

/** Los tres valores de una vez: un barrido no debe pagar tres lecturas. */
export async function getAlertsSettings(client: SettingsClient = db): Promise<AlertsSettings> {
  return {
    maintenanceDocumentWarningDays: await readDays("maintenanceDocumentWarningDays", client),
    riskReviewWarningDays: await readDays("riskReviewWarningDays", client),
    privacyRequestWarningDays: await readDays("privacyRequestWarningDays", client),
  }
}

/** Días de aviso del seguro de un equipo (`equipment-life.ts`). */
export async function getMaintenanceDocumentWarningDays(client: SettingsClient = db): Promise<number> {
  return readDays("maintenanceDocumentWarningDays", client)
}

/** Días de aviso de la revisión de la matriz de riesgos (`deadline-reminders.ts`). */
export async function getRiskReviewWarningDays(client: SettingsClient = db): Promise<number> {
  return readDays("riskReviewWarningDays", client)
}

/** Días de aviso de una solicitud de derechos del titular (`deadline-reminders.ts`). */
export async function getPrivacyRequestWarningDays(client: SettingsClient = db): Promise<number> {
  return readDays("privacyRequestWarningDays", client)
}

/**
 * Guarda los campos recibidos (los ausentes no se tocan) en una sola
 * transacción y con una sola fila de auditoría.
 */
export async function updateAlertsSettings(
  input: Partial<Record<AlertsSettingKey, string | number>>,
  actor: SettingsActor,
  client?: SettingsClient,
): Promise<AlertsSettings> {
  const entries: Array<{ key: string; value: number }> = []
  for (const spec of ALERTS_SETTINGS_SPECS) {
    const raw = input[spec.key]
    if (raw === undefined) continue
    entries.push({ key: spec.settingKey, value: parseAlertDays(spec.key, raw) })
  }
  if (entries.length === 0) throw new Error("No hay ningún día de aviso que guardar")
  await updateSettings(entries, { actor, entityType: "alerts_settings", entityId: "batch" }, client)
  const stored = await getAlertsSettings(client ?? db)
  return stored
}
