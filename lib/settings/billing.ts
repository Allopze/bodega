/**
 * Ajustes del dominio Facturación.
 *
 * Sólo la conciliación de pagos: cuánta diferencia de monto se acepta entre un
 * movimiento bancario y una factura, y cuántos días alrededor del vencimiento se
 * busca el pago. Antes eran dos variables del `.env`
 * (`BILLING_MATCH_AMOUNT_TOLERANCE_CLP`, `BILLING_MATCH_DATE_WINDOW_DAYS`) que
 * sólo cambiaba un despliegue; el `.env` queda como respaldo cuando la clave no
 * está guardada.
 *
 * La lectura con respaldo de entorno vive en
 * `lib/services/billing/config.ts` (`loadReconciliationConfig`), que es quien
 * conoce el `.env`; acá no se lee `process.env` para no tener dos fuentes.
 */
import { db } from "@/db"
import { getNumberSetting, updateSettings, type SettingsActor, type SettingsClient } from "./core"
import { SETTING_KEYS } from "./keys"

export interface BillingMatchSettings {
  /** Diferencia máxima, en pesos, para considerar que un movimiento calza con una factura. */
  amountToleranceClp: number
  /** Días de ventana alrededor del vencimiento para buscar el pago. */
  dateWindowDays: number
}

export const DEFAULT_BILLING_MATCH_SETTINGS: BillingMatchSettings = {
  amountToleranceClp: 1_000,
  dateWindowDays: 60,
}

export const BILLING_MATCH_AMOUNT_MIN = 0
export const BILLING_MATCH_AMOUNT_MAX = 100_000
export const BILLING_MATCH_WINDOW_MIN = 1
export const BILLING_MATCH_WINDOW_MAX = 365

/**
 * Valores vigentes.
 *
 * `fallback` es lo que declara el `.env` (o el default histórico cuando no hay
 * `.env`): se usa sólo para las claves que no están guardadas. Así el respaldo
 * del despliegue sigue mandando mientras nadie guarde nada desde la pantalla.
 */
export async function getBillingMatchSettings(
  fallback: Partial<BillingMatchSettings> = {},
  client: SettingsClient = db,
): Promise<BillingMatchSettings> {
  const amountToleranceClp = await getNumberSetting(
    SETTING_KEYS.billingMatchAmountToleranceClp,
    {
      default: fallback.amountToleranceClp ?? DEFAULT_BILLING_MATCH_SETTINGS.amountToleranceClp,
      min: BILLING_MATCH_AMOUNT_MIN,
      max: BILLING_MATCH_AMOUNT_MAX,
    },
    client,
  )
  const dateWindowDays = await getNumberSetting(
    SETTING_KEYS.billingMatchDateWindowDays,
    {
      default: fallback.dateWindowDays ?? DEFAULT_BILLING_MATCH_SETTINGS.dateWindowDays,
      min: BILLING_MATCH_WINDOW_MIN,
      max: BILLING_MATCH_WINDOW_MAX,
    },
    client,
  )
  return { amountToleranceClp, dateWindowDays }
}

function assertIntegerInRange(value: number, min: number, max: number, label: string): number {
  if (!Number.isFinite(value) || !Number.isInteger(value)) {
    throw new Error(`${label} debe ser un número entero`)
  }
  if (value < min || value > max) {
    throw new Error(`${label} debe estar entre ${min.toLocaleString("es-CL")} y ${max.toLocaleString("es-CL")}`)
  }
  return value
}

export async function updateBillingMatchSettings(
  input: BillingMatchSettings,
  actor: SettingsActor,
  client?: SettingsClient,
): Promise<BillingMatchSettings> {
  const amountToleranceClp = assertIntegerInRange(
    input.amountToleranceClp,
    BILLING_MATCH_AMOUNT_MIN,
    BILLING_MATCH_AMOUNT_MAX,
    "La tolerancia de monto",
  )
  const dateWindowDays = assertIntegerInRange(
    input.dateWindowDays,
    BILLING_MATCH_WINDOW_MIN,
    BILLING_MATCH_WINDOW_MAX,
    "La ventana de fechas en días",
  )

  await updateSettings(
    [
      { key: SETTING_KEYS.billingMatchAmountToleranceClp, value: amountToleranceClp },
      { key: SETTING_KEYS.billingMatchDateWindowDays, value: dateWindowDays },
    ],
    { actor, entityType: "billing_settings", entityId: "reconciliation" },
    client,
  )
  return { amountToleranceClp, dateWindowDays }
}
