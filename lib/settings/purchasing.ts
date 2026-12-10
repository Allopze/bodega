/**
 * Ajustes de Compras: la regla de cotizaciones y los días de atraso de una OC.
 *
 * Los dos números que gobiernan «cuándo una solicitud puede enviarse sin sus
 * cotizaciones» vivían como constantes (3 cotizaciones; servicios sin umbral) y
 * el tercero —los días para considerar atrasada una orden de compra— no existía:
 * el aviso era una idea del plan. Aquí quedan las claves, los rangos y el
 * get/update, con la lectura degradando al default si el valor guardado no sirve
 * (ver `lib/settings/core.ts`).
 *
 * Lo que NO vive aquí: el umbral de repuestos (`ops.repuestos.quotation_threshold_clp`).
 * Esa clave ya existía en `lib/services/system-settings.ts` con su pantalla en
 * `/admin/parametros-operativos`; moverla obligaría a reescribir la pantalla de
 * infraestructura sin ganar nada, así que el servidor lee las dos fuentes y las
 * pasa juntas a la regla (`lib/requests/quotation-requirement.ts`).
 */
import { db } from "@/db"
import { SETTING_KEYS } from "./keys"
import {
  getNumberSetting,
  updateSettings,
  type SettingsActor,
  type SettingsClient,
} from "./core"

/** Valores con los que la plataforma se comportaba antes de este ajuste. */
export const QUOTATION_RULES_DEFAULTS = {
  /** Tres cotizaciones, o menos con una justificación. */
  minCount: 3,
  /**
   * 0 = el monto nunca exime a una solicitud de servicios: conserva la regla de
   * siempre. Se sube para que un servicio barato pueda enviarse con lo estimado.
   */
  servicesThresholdClp: 0,
} as const

/** Siete días: una semana de gracia sobre la entrega prometida por el proveedor. */
export const OC_OVERDUE_DAYS_DEFAULT = 7

export const QUOTATION_RULES_RANGES = {
  minCount: { min: 1, max: 10 },
  servicesThresholdClp: { min: 0, max: 50_000_000 },
} as const

export const OC_OVERDUE_DAYS_RANGE = { min: 1, max: 90 } as const

export interface QuotationRules {
  /** Cotizaciones exigidas para enviar sin justificación. */
  minCount: number
  /** Monto bajo el cual servicios no exige cotizaciones. 0 = nunca exime. */
  servicesThresholdClp: number
}

export interface QuotationRulesInput {
  minCount?: number | null
  servicesThresholdClp?: number | null
}

/** Las cotizaciones exigidas nunca bajan de 1: sin ninguna cotización no hay con qué adjudicar. */
export async function getQuotationRules(client: SettingsClient = db): Promise<QuotationRules> {
  const minCount = await getNumberSetting(
    SETTING_KEYS.purchasingQuotationMinCount,
    { default: QUOTATION_RULES_DEFAULTS.minCount, ...QUOTATION_RULES_RANGES.minCount },
    client,
  )
  const servicesThresholdClp = await getNumberSetting(
    SETTING_KEYS.purchasingQuotationServicesThresholdClp,
    { default: QUOTATION_RULES_DEFAULTS.servicesThresholdClp, ...QUOTATION_RULES_RANGES.servicesThresholdClp },
    client,
  )
  return {
    // `getNumberSetting` acota al rango, pero un valor decimal guardado a mano
    // (2,5 cotizaciones) no tiene sentido: se trunca al entero.
    minCount: Math.trunc(minCount),
    servicesThresholdClp: Math.trunc(servicesThresholdClp),
  }
}

function assertRange(label: string, value: number, range: { min: number; max: number }): number {
  if (!Number.isFinite(value) || !Number.isInteger(value)) {
    throw new Error(`${label} debe ser un número entero`)
  }
  if (value < range.min || value > range.max) {
    throw new Error(`${label} debe estar entre ${range.min} y ${range.max.toLocaleString("es-CL")}`)
  }
  return value
}

/**
 * Guarda lo que venga informado; lo que llega `undefined` no se toca. Valida los
 * rangos antes de escribir y deja una sola fila de auditoría para el lote.
 */
export async function updateQuotationRules(
  input: QuotationRulesInput,
  actor: SettingsActor,
  client?: SettingsClient,
): Promise<QuotationRules> {
  const entries: { key: string; value: number }[] = []
  if (input.minCount !== undefined && input.minCount !== null) {
    entries.push({
      key: SETTING_KEYS.purchasingQuotationMinCount,
      value: assertRange("El mínimo de cotizaciones", input.minCount, QUOTATION_RULES_RANGES.minCount),
    })
  }
  if (input.servicesThresholdClp !== undefined && input.servicesThresholdClp !== null) {
    entries.push({
      key: SETTING_KEYS.purchasingQuotationServicesThresholdClp,
      value: assertRange("El umbral de servicios", input.servicesThresholdClp, QUOTATION_RULES_RANGES.servicesThresholdClp),
    })
  }
  if (entries.length > 0) {
    await updateSettings(entries, { actor, entityType: "purchasing_settings", entityId: "quotation_rules" }, client)
  }
  return getQuotationRules(client ?? db)
}

/** Días de atraso a partir de los cuales una OC con entrega estimada vencida avisa. */
export async function getOcOverdueDays(client: SettingsClient = db): Promise<number> {
  const days = await getNumberSetting(
    SETTING_KEYS.purchasingOcOverdueDays,
    { default: OC_OVERDUE_DAYS_DEFAULT, ...OC_OVERDUE_DAYS_RANGE },
    client,
  )
  return Math.trunc(days)
}

export async function updateOcOverdueDays(
  days: number,
  actor: SettingsActor,
  client?: SettingsClient,
): Promise<number> {
  const value = assertRange("Los días de atraso de una OC", days, OC_OVERDUE_DAYS_RANGE)
  await updateSettings(
    [{ key: SETTING_KEYS.purchasingOcOverdueDays, value }],
    { actor, entityType: "purchasing_settings", entityId: "oc_overdue" },
    client,
  )
  return value
}
