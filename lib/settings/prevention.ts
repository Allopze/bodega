/**
 * Parámetros de negocio de Prevención: plazos de la acción correctiva (CAPA).
 *
 * Dos ajustes, los dos numéricos y los dos en `system_settings`:
 *
 *  - `prevention.capa.target_days_{critical,high,medium,low}` — cuántos días
 *    tiene quien responde para cerrar la CAPA que nace de un hallazgo, según su
 *    criticidad (3/7/15/30 por defecto).
 *  - `prevention.capa.escalation_days` — desde cuántos días de atraso el
 *    recordatorio escala a quien puede cerrar la acción (3 por defecto).
 *
 * El plazo se congela al crear la CAPA: `targetDate` es una fecha persistida y
 * ninguna lectura de acá la recalcula. Cambiar el ajuste gobierna las acciones
 * que nazcan después, no las que ya tienen fecha comprometida — reescribir un
 * plazo ya informado al responsable sería cambiarle la meta a mitad de camino.
 *
 * El default, los rangos y el tipo viven en `lib/prevention/inspections.ts` junto a
 * `capaPriorityForCriticality`: ese módulo lo importa el cliente y no puede
 * arrastrar `@/db`.
 */
import { db } from "@/db"
import {
  CAPA_ESCALATION_DAYS_DEFAULT,
  CAPA_ESCALATION_DAYS_MAX,
  CAPA_ESCALATION_DAYS_MIN,
  CAPA_TARGET_DAYS_MAX,
  CAPA_TARGET_DAYS_MIN,
  DEFAULT_CAPA_TARGETS,
  type CapaTargets,
} from "@/lib/prevention/inspections"
import {
  getNumberSetting,
  updateSettings,
  type SettingEntry,
  type SettingsActor,
  type SettingsClient,
} from "./core"
import { SETTING_KEYS } from "./keys"

// Los rangos se reexportan para el código de servidor; el formulario de cliente
// los toma de `lib/prevention/inspections.ts` directo.
export {
  CAPA_ESCALATION_DAYS_DEFAULT,
  CAPA_ESCALATION_DAYS_MAX,
  CAPA_ESCALATION_DAYS_MIN,
  CAPA_TARGET_DAYS_MAX,
  CAPA_TARGET_DAYS_MIN,
}


/** Lo que se audita como grupo: `lib/settings/core.ts` firma la fila con esto. */
export const PREVENTION_SETTINGS_ENTITY_TYPE = "prevention_settings"
/** Plazos y escalamiento comparten grupo: se guardan y se auditan juntos. */
export const PREVENTION_CAPA_ENTITY_ID = "capa"

export const CAPA_TARGET_FIELDS = ["critical", "high", "medium", "low"] as const
export type CapaTargetField = (typeof CAPA_TARGET_FIELDS)[number]

export const CAPA_TARGET_FIELD_LABELS: Record<CapaTargetField, string> = {
  critical: "Crítica",
  high: "Alta",
  medium: "Media",
  low: "Baja",
}

const CAPA_TARGET_KEYS: Record<CapaTargetField, string> = {
  critical: SETTING_KEYS.preventionCapaTargetDaysCritical,
  high: SETTING_KEYS.preventionCapaTargetDaysHigh,
  medium: SETTING_KEYS.preventionCapaTargetDaysMedium,
  low: SETTING_KEYS.preventionCapaTargetDaysLow,
}

/** Plazos vigentes. Sin fila configurada devuelve el default histórico. */
export async function getCapaTargets(client: SettingsClient = db): Promise<CapaTargets> {
  const targets: CapaTargets = { ...DEFAULT_CAPA_TARGETS }
  // Secuencial y no `Promise.all`: sobre PGlite hay una sola conexión y el
  // resto de `lib/settings` ya lee así.
  for (const field of CAPA_TARGET_FIELDS) {
    targets[field] = await getNumberSetting(
      CAPA_TARGET_KEYS[field],
      { default: DEFAULT_CAPA_TARGETS[field], min: CAPA_TARGET_DAYS_MIN, max: CAPA_TARGET_DAYS_MAX },
      client,
    )
  }
  return targets
}

export interface CapaTargetsInput {
  critical?: number | string | null
  high?: number | string | null
  medium?: number | string | null
  low?: number | string | null
}

/** `subject` completa la frase: "El plazo «de la CAPA crítica» debe…". */
function parseDays(raw: number | string | null | undefined, subject: string, min: number, max: number): number {
  const missing = `Falta el plazo ${subject}.`
  if (raw === null || raw === undefined) throw new Error(missing)
  const text = typeof raw === "string" ? raw.trim().replace(",", ".") : raw
  if (text === "") throw new Error(missing)
  const value = Number(text)
  if (!Number.isFinite(value) || !Number.isInteger(value)) {
    throw new Error(`El plazo ${subject} debe ser un número entero de días.`)
  }
  if (value < min || value > max) {
    throw new Error(`El plazo ${subject} debe estar entre ${min} y ${max} días.`)
  }
  return value
}

/** Los cuatro plazos más el escalamiento, en un solo viaje. */
export interface CapaSettings {
  targets: CapaTargets
  escalationDays: number
}

export interface CapaSettingsInput {
  targets?: CapaTargetsInput
  escalationDays?: number | string | null
}

/**
 * Guarda los cinco valores en UNA transacción y UNA fila de auditoría.
 *
 * Un campo ausente conserva lo que había: el formulario manda todo, pero un
 * llamador parcial (por ejemplo, sólo la criticidad baja) no borra el resto.
 */
export async function updateCapaSettings(
  input: CapaSettingsInput,
  actor: SettingsActor,
  client?: SettingsClient,
): Promise<CapaSettings> {
  const entries: SettingEntry[] = []
  const targetsInput = input.targets ?? {}
  for (const field of CAPA_TARGET_FIELDS) {
    const raw = targetsInput[field]
    if (raw === undefined) continue
    entries.push({
      key: CAPA_TARGET_KEYS[field],
      value: parseDays(raw, `de la CAPA ${CAPA_TARGET_FIELD_LABELS[field].toLowerCase()}`, CAPA_TARGET_DAYS_MIN, CAPA_TARGET_DAYS_MAX),
    })
  }
  if (input.escalationDays !== undefined) {
    entries.push({
      key: SETTING_KEYS.preventionCapaEscalationDays,
      value: parseDays(input.escalationDays, "de escalamiento de la CAPA", CAPA_ESCALATION_DAYS_MIN, CAPA_ESCALATION_DAYS_MAX),
    })
  }

  if (entries.length > 0) {
    await updateSettings(entries, {
      actor,
      entityType: PREVENTION_SETTINGS_ENTITY_TYPE,
      entityId: PREVENTION_CAPA_ENTITY_ID,
    }, client)
  }

  // Secuencial: quien llama puede pasar un `tx` y sobre PGlite hay una sola
  // conexión; dos lecturas concurrentes dentro de la misma transacción no
  // aportan nada y sí complican el diagnóstico.
  const targets = await getCapaTargets(client)
  const escalationDays = await getCapaEscalationDays(client)
  return { targets, escalationDays }
}

export async function updateCapaTargets(
  input: CapaTargetsInput,
  actor: SettingsActor,
  client?: SettingsClient,
): Promise<CapaTargets> {
  return (await updateCapaSettings({ targets: input }, actor, client)).targets
}

/**
 * Días de atraso desde los que el recordatorio escala a jefatura.
 *
 * Lo lee `runPreventionCapaReminders`; `0` significa «escala en cuanto vence».
 */
export async function getCapaEscalationDays(client: SettingsClient = db): Promise<number> {
  return getNumberSetting(
    SETTING_KEYS.preventionCapaEscalationDays,
    {
      default: CAPA_ESCALATION_DAYS_DEFAULT,
      min: CAPA_ESCALATION_DAYS_MIN,
      max: CAPA_ESCALATION_DAYS_MAX,
    },
    client,
  )
}

export async function updateCapaEscalationDays(
  value: number | string | null | undefined,
  actor: SettingsActor,
  client?: SettingsClient,
): Promise<number> {
  return (await updateCapaSettings({ escalationDays: value }, actor, client)).escalationDays
}
