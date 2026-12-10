/**
 * Ajustes del módulo TI: horas de SLA por prioridad, anticipación del aviso y
 * días de cada alerta (garantía, licencia, reparación y ticket estancado).
 *
 * Los defaults NO se reinventan acá: son los que los módulos puros de
 * `lib/services/ti` ya aplicaban —24/48/120/240 h, 24 h de aviso, 30/14/14/5
 * días— y este archivo los importa de `ticket-sla.ts`, `warranty.ts`,
 * `license-renewal.ts` y `repair-age.ts`. Si un llamador todavía no pasa el
 * valor configurado, sigue viendo exactamente lo que veía antes de existir esta
 * pantalla; y si alguien cambia el default, lo cambia en un solo lugar.
 *
 * Dos reglas heredadas de la fundación (`lib/settings/core.ts`):
 *  - el cliente se recibe como parámetro: leer con `db` dentro de una
 *    transacción abierta cuelga PGlite, que tiene una sola conexión;
 *  - un valor corrupto degrada al default, nunca rompe la pantalla que lo lee.
 *
 * Los ajustes se guardan como dos grupos (`sla` y `alerts`) para que la
 * auditoría diga qué se cambió sin mezclar horas de compromiso con días de
 * aviso.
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
import { LICENSE_RENEWAL_SOON_DAYS } from "@/lib/services/ti/license-renewal"
import { REPAIR_STUCK_DAYS } from "@/lib/services/ti/repair-age"
import {
  DEFAULT_TICKET_SLA_HOURS,
  DEFAULT_TICKET_SLA_WARNING_HOURS,
  TICKET_PRIORITIES,
  TICKET_STALE_DAYS,
  type TiTicketPriority,
} from "@/lib/services/ti/ticket-sla"
import { WARRANTY_EXPIRING_DAYS } from "@/lib/services/ti/warranty"

/** `entityType` de las filas de auditoría de esta pantalla. */
export const TI_SETTINGS_ENTITY = "ti_settings"

export interface TiSlaSettings {
  hours: Record<TiTicketPriority, number>
  /** Horas antes del vencimiento en que se avisa «por vencer». */
  warningHours: number
}

export interface TiAlertSettings {
  warrantyDays: number
  licenseDays: number
  repairDays: number
  staleTicketDays: number
}

export interface TiSettings {
  sla: TiSlaSettings
  alerts: TiAlertSettings
}

/* ── Claves ───────────────────────────────────────────────────────────────── */

export const TI_SLA_KEYS: Record<TiTicketPriority, string> = {
  critica: SETTING_KEYS.tiSlaHoursCritical,
  alta: SETTING_KEYS.tiSlaHoursHigh,
  normal: SETTING_KEYS.tiSlaHoursNormal,
  baja: SETTING_KEYS.tiSlaHoursLow,
}

export const TI_ALERT_KEYS = {
  warrantyDays: SETTING_KEYS.tiAlertsWarrantyDays,
  licenseDays: SETTING_KEYS.tiAlertsLicenseDays,
  repairDays: SETTING_KEYS.tiAlertsRepairDays,
  staleTicketDays: SETTING_KEYS.tiAlertsStaleTicketDays,
} as const

/* ── Rangos (contrato del plan, una sola fuente) ──────────────────────────── */

/** Horas de compromiso por prioridad; el tope es un año (8760 h). */
export const TI_SLA_HOURS_SPECS: Record<TiTicketPriority, NumberSettingSpec> = {
  critica: { default: DEFAULT_TICKET_SLA_HOURS.critica, min: 1, max: 8_760 },
  alta: { default: DEFAULT_TICKET_SLA_HOURS.alta, min: 1, max: 8_760 },
  normal: { default: DEFAULT_TICKET_SLA_HOURS.normal, min: 1, max: 8_760 },
  baja: { default: DEFAULT_TICKET_SLA_HOURS.baja, min: 1, max: 8_760 },
}

/** Anticipación del aviso «por vencer»; el tope es el mes completo (720 h). */
export const TI_SLA_WARNING_HOURS_SPEC: NumberSettingSpec = {
  default: DEFAULT_TICKET_SLA_WARNING_HOURS,
  min: 1,
  max: 720,
}

export const TI_ALERT_DAY_SPECS: Record<keyof TiAlertSettings, NumberSettingSpec> = {
  warrantyDays: { default: WARRANTY_EXPIRING_DAYS, min: 1, max: 365 },
  licenseDays: { default: LICENSE_RENEWAL_SOON_DAYS, min: 1, max: 365 },
  repairDays: { default: REPAIR_STUCK_DAYS, min: 1, max: 365 },
  staleTicketDays: { default: TICKET_STALE_DAYS, min: 1, max: 90 },
}

/**
 * Rango en forma serializable para la pantalla. El formulario es un componente
 * de cliente y no puede importar este módulo (arrastra `@/db`): la página le
 * pasa estos números ya resueltos, sin repetir rangos en el `.tsx`.
 */
export interface TiSettingRange {
  min?: number
  max?: number
  default: number
}

export interface TiSettingRanges {
  sla: Record<TiTicketPriority, TiSettingRange>
  warning: TiSettingRange
  alerts: Record<keyof TiAlertSettings, TiSettingRange>
}

function toRange(spec: NumberSettingSpec): TiSettingRange {
  return { min: spec.min, max: spec.max, default: spec.default }
}

export function tiSettingRanges(): TiSettingRanges {
  const sla = {} as Record<TiTicketPriority, TiSettingRange>
  for (const priority of TICKET_PRIORITIES) sla[priority] = toRange(TI_SLA_HOURS_SPECS[priority])
  const alerts = {} as Record<keyof TiAlertSettings, TiSettingRange>
  for (const field of Object.keys(TI_ALERT_DAY_SPECS) as Array<keyof TiAlertSettings>) {
    alerts[field] = toRange(TI_ALERT_DAY_SPECS[field])
  }
  return { sla, warning: toRange(TI_SLA_WARNING_HOURS_SPEC), alerts }
}

/* ── Lectura ──────────────────────────────────────────────────────────────── */

export async function getTiSlaSettings(client: SettingsClient = db): Promise<TiSlaSettings> {
  const hours = {} as Record<TiTicketPriority, number>
  // Secuencial a propósito: son cinco claves y PGlite comparte una conexión.
  for (const priority of TICKET_PRIORITIES) {
    hours[priority] = await getNumberSetting(TI_SLA_KEYS[priority], TI_SLA_HOURS_SPECS[priority], client)
  }
  const warningHours = await getNumberSetting(SETTING_KEYS.tiSlaWarningHours, TI_SLA_WARNING_HOURS_SPEC, client)
  return { hours, warningHours }
}

export async function getTiAlertSettings(client: SettingsClient = db): Promise<TiAlertSettings> {
  return {
    warrantyDays: await getNumberSetting(TI_ALERT_KEYS.warrantyDays, TI_ALERT_DAY_SPECS.warrantyDays, client),
    licenseDays: await getNumberSetting(TI_ALERT_KEYS.licenseDays, TI_ALERT_DAY_SPECS.licenseDays, client),
    repairDays: await getNumberSetting(TI_ALERT_KEYS.repairDays, TI_ALERT_DAY_SPECS.repairDays, client),
    staleTicketDays: await getNumberSetting(TI_ALERT_KEYS.staleTicketDays, TI_ALERT_DAY_SPECS.staleTicketDays, client),
  }
}

/**
 * El umbral de «reparación demorada» suelto. `listAssets`/`countAssets` lo
 * necesitan sólo cuando se aplica el filtro `?reparacion=demorada`; leer el
 * grupo completo por una clave sería pagar cuatro consultas por una.
 */
export async function getTiRepairStuckDays(client: SettingsClient = db): Promise<number> {
  return getNumberSetting(TI_ALERT_KEYS.repairDays, TI_ALERT_DAY_SPECS.repairDays, client)
}

export async function getTiSettings(client: SettingsClient = db): Promise<TiSettings> {
  return {
    sla: await getTiSlaSettings(client),
    alerts: await getTiAlertSettings(client),
  }
}

/* ── Escritura (auditada por `updateSettings`) ────────────────────────────── */

function assertIntegerInSpec(value: number, spec: NumberSettingSpec, label: string): number {
  if (!Number.isFinite(value)) throw new Error(`${label}: debe ser un número entero`)
  const rounded = Math.round(value)
  const min = spec.min ?? Number.NEGATIVE_INFINITY
  const max = spec.max ?? Number.POSITIVE_INFINITY
  if (rounded < min || rounded > max) {
    throw new Error(Number.isFinite(max)
      ? `${label}: debe estar entre ${min} y ${max}`
      : `${label}: debe ser mayor o igual a ${min}`)
  }
  return rounded
}

export interface TiSlaInput {
  /** Si una prioridad no viene, conserva su valor actual. */
  hours?: Partial<Record<TiTicketPriority, number>>
  warningHours?: number
}

export async function updateTiSlaSettings(
  input: TiSlaInput,
  actor: SettingsActor,
  client?: SettingsClient,
): Promise<TiSlaSettings> {
  const entries: SettingEntry[] = []
  if (input.hours) {
    for (const priority of TICKET_PRIORITIES) {
      const value = input.hours[priority]
      if (value === undefined) continue
      entries.push({
        key: TI_SLA_KEYS[priority],
        value: assertIntegerInSpec(value, TI_SLA_HOURS_SPECS[priority], `SLA de prioridad ${priority}`),
      })
    }
  }
  if (input.warningHours !== undefined) {
    entries.push({
      key: SETTING_KEYS.tiSlaWarningHours,
      value: assertIntegerInSpec(input.warningHours, TI_SLA_WARNING_HOURS_SPEC, "Aviso previo al vencimiento"),
    })
  }
  if (entries.length > 0) {
    await updateSettings(entries, { actor, entityType: TI_SETTINGS_ENTITY, entityId: "sla" }, client)
  }
  return getTiSlaSettings(client ?? db)
}

export type TiAlertInput = Partial<TiAlertSettings>

export async function updateTiAlertSettings(
  input: TiAlertInput,
  actor: SettingsActor,
  client?: SettingsClient,
): Promise<TiAlertSettings> {
  const labels: Record<keyof TiAlertSettings, string> = {
    warrantyDays: "Días de aviso de garantía",
    licenseDays: "Días de aviso de licencia",
    repairDays: "Días para considerar demorada una reparación",
    staleTicketDays: "Días para considerar estancado un ticket",
  }
  const entries: SettingEntry[] = []
  for (const field of Object.keys(TI_ALERT_DAY_SPECS) as Array<keyof TiAlertSettings>) {
    const value = input[field]
    if (value === undefined) continue
    entries.push({
      key: TI_ALERT_KEYS[field],
      value: assertIntegerInSpec(value, TI_ALERT_DAY_SPECS[field], labels[field]),
    })
  }
  if (entries.length > 0) {
    await updateSettings(entries, { actor, entityType: TI_SETTINGS_ENTITY, entityId: "alerts" }, client)
  }
  return getTiAlertSettings(client ?? db)
}
