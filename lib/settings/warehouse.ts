/**
 * Ajustes del dominio Bodega.
 *
 * Hoy hay uno: cuántos días hacia atrás puede fecharse una entrega a un
 * trabajador. El tope existe desde ENT-003 (auditoría 2026-09-14) porque sin él
 * una entrega podía fecharse en un período del PDTP ya informado; hasta ahora
 * era la constante 90 de `lib/validation/operations.ts`, sin forma de cambiarla
 * sin un despliegue.
 *
 * La validación de la fecha **no** lee este ajuste: `lib/validation/operations.ts`
 * expone funciones que reciben el máximo (el servidor lo lee y se lo pasa). Así
 * el esquema puro se puede probar sin base y ningún componente cliente consulta
 * la BD.
 */
import { db } from "@/db"
import { getNumberSetting, updateSettings, type SettingsActor, type SettingsClient } from "./core"
import { SETTING_KEYS } from "./keys"

/** Días de retroactividad aceptados por defecto en una entrega a trabajador. */
export const DEFAULT_WAREHOUSE_BACKDATING_DAYS = 90
export const WAREHOUSE_BACKDATING_DAYS_MIN = 0
export const WAREHOUSE_BACKDATING_DAYS_MAX = 365

/**
 * Plazo vigente, en días. Un valor fuera de rango se acota (core lo hace) y un
 * valor corrupto cae al default: un ajuste roto no puede impedir registrar una
 * entrega.
 */
export async function getWarehouseBackdatingDays(client: SettingsClient = db): Promise<number> {
  return getNumberSetting(
    SETTING_KEYS.warehouseDeliveryBackdatingDays,
    {
      default: DEFAULT_WAREHOUSE_BACKDATING_DAYS,
      min: WAREHOUSE_BACKDATING_DAYS_MIN,
      max: WAREHOUSE_BACKDATING_DAYS_MAX,
    },
    client,
  )
}

export async function updateWarehouseBackdatingDays(
  days: number,
  actor: SettingsActor,
  client?: SettingsClient,
): Promise<number> {
  if (!Number.isFinite(days) || !Number.isInteger(days)) {
    throw new Error("Los días de retroactividad deben ser un número entero")
  }
  if (days < WAREHOUSE_BACKDATING_DAYS_MIN || days > WAREHOUSE_BACKDATING_DAYS_MAX) {
    throw new Error(
      `Los días de retroactividad deben estar entre ${WAREHOUSE_BACKDATING_DAYS_MIN} y ${WAREHOUSE_BACKDATING_DAYS_MAX}`,
    )
  }
  await updateSettings(
    [{ key: SETTING_KEYS.warehouseDeliveryBackdatingDays, value: days }],
    { actor, entityType: "warehouse_settings", entityId: "delivery_backdating" },
    client,
  )
  return days
}
