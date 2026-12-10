/**
 * Ajustes de Mantención: el umbral de «Próxima».
 *
 * Un equipo está «Próxima» cuando le falta ese porcentaje o menos del intervalo
 * base de su pauta. Era un 15 % fijo en `lib/mantencion/status.ts`; ahora el
 * negocio lo edita en `/admin/parametros/mantencion` y viaja igual que los demás
 * ajustes: el servidor lo lee, la función pura lo recibe como argumento y la
 * pantalla lo pinta.
 *
 * Dos unidades, a propósito:
 *  - `getMantNextThresholdPct` devuelve el **porcentaje** (15), que es lo que se
 *    edita, se guarda y se muestra;
 *  - `getMantNextThreshold` devuelve la **fracción** (0,15), que es la unidad de
 *    `NEXT_THRESHOLD` y de `equipmentStatus`.
 * Mezclarlas sin querer mueve el semáforo 100 veces; por eso los nombres lo dicen.
 */
import { db } from "@/db"
import { getNumberSetting, updateSettings, type SettingsActor, type SettingsClient } from "./core"
import { SETTING_KEYS } from "./keys"

/** Predeterminado: falta ≤ 15 % del intervalo base para estar «Próxima». */
export const MANT_NEXT_THRESHOLD_DEFAULT_PCT = 15
/** Rango del contrato del plan (WS3): 1–50. */
export const MANT_NEXT_THRESHOLD_MIN_PCT = 1
export const MANT_NEXT_THRESHOLD_MAX_PCT = 50

export interface MantSettings {
  /** Umbral de «Próxima» en % del intervalo base (15 = 15 %). */
  nextThresholdPct: number
}

export const MANT_SETTINGS_DEFAULTS: MantSettings = {
  nextThresholdPct: MANT_NEXT_THRESHOLD_DEFAULT_PCT,
}

/**
 * Valida lo que llega de un formulario o de una clave guardada a mano.
 * Devuelve el número o lanza con un mensaje que se puede mostrar tal cual.
 */
export function parseMantNextThresholdPct(raw: string | number | null | undefined): number {
  if (raw === null || raw === undefined || (typeof raw === "string" && raw.trim() === "")) {
    throw new Error("Falta el umbral de «Próxima»")
  }
  const value = Number(typeof raw === "string" ? raw.trim().replace(",", ".") : raw)
  if (!Number.isFinite(value)) throw new Error("El umbral de «Próxima» debe ser un número")
  if (value < MANT_NEXT_THRESHOLD_MIN_PCT || value > MANT_NEXT_THRESHOLD_MAX_PCT) {
    throw new Error(`El umbral de «Próxima» debe estar entre ${MANT_NEXT_THRESHOLD_MIN_PCT} y ${MANT_NEXT_THRESHOLD_MAX_PCT} %`)
  }
  return value
}

/** El umbral configurado, en % del intervalo base. Un valor corrupto cae al default. */
export async function getMantNextThresholdPct(client: SettingsClient = db): Promise<number> {
  return getNumberSetting(SETTING_KEYS.mantNextThresholdPct, {
    default: MANT_NEXT_THRESHOLD_DEFAULT_PCT,
    min: MANT_NEXT_THRESHOLD_MIN_PCT,
    max: MANT_NEXT_THRESHOLD_MAX_PCT,
  }, client)
}

/** El mismo umbral como fracción (0,15): la unidad de `equipmentStatus`. */
export async function getMantNextThreshold(client: SettingsClient = db): Promise<number> {
  return (await getMantNextThresholdPct(client)) / 100
}

export async function getMantSettings(client: SettingsClient = db): Promise<MantSettings> {
  return { nextThresholdPct: await getMantNextThresholdPct(client) }
}

/**
 * Guarda el umbral y deja una fila de auditoría con el valor anterior y el
 * nuevo (`updateSettings` hace las dos cosas en una transacción).
 */
export async function updateMantSettings(
  input: { nextThresholdPct: string | number },
  actor: SettingsActor,
  client?: SettingsClient,
): Promise<MantSettings> {
  const nextThresholdPct = parseMantNextThresholdPct(input.nextThresholdPct)
  await updateSettings([{ key: SETTING_KEYS.mantNextThresholdPct, value: nextThresholdPct }], {
    actor,
    entityType: "mantencion_settings",
    entityId: "batch",
  }, client)
  return { nextThresholdPct }
}
