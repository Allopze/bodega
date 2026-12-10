/**
 * Ajustes del módulo de Combustible.
 *
 * Dos grupos, con vidas distintas:
 *
 * - **Tolerancia de la cuadratura de ciclo** (`fuel.cycle.normal_pct`,
 *   `fuel.cycle.warning_pct`): un valor global y, opcionalmente, uno por faena
 *   en `worksite_fuel_settings`. Una faena con estanque propio no se cuadra
 *   igual que una que sólo recibe camión aljibe, así que la comparación de
 *   ciclo acepta afinar el criterio sin cambiar el global.
 * - **Días de aviso del estado de cuenta** (`fuel.statement.warning_days`): el
 *   plazo con que se avisa que un estado de cuenta está por vencer.
 *
 * Regla de lectura: ningún componente cliente resuelve esto por su cuenta. El
 * servidor lee y pasa el valor por props (los umbrales llegan a la cuadratura
 * en el resultado de `getFuelCycleComparison`).
 *
 * Columnas nulas dentro de una fila de faena = «usar el global» para ese
 * umbral. Sin fila = los dos umbrales globales.
 */
import { eq } from "drizzle-orm"
import { db } from "@/db"
import { worksiteFuelSettings } from "@/db/schema"
import { recordAudit } from "@/lib/audit"
import { getNumberSetting, updateSettings, type SettingsActor, type SettingsClient } from "./core"
import { SETTING_KEYS } from "./keys"

/* ── Defaults y rangos ───────────────────────────────────────────────────── */

/** Diferencia (%) hasta la que la cuadratura se considera normal. */
export const DEFAULT_FUEL_CYCLE_NORMAL_PCT = 2
/** Diferencia (%) hasta la que la cuadratura es advertencia; sobre esto, crítica. */
export const DEFAULT_FUEL_CYCLE_WARNING_PCT = 5
export const FUEL_CYCLE_PCT_MIN = 0
export const FUEL_CYCLE_PCT_MAX = 100

/** Días de anticipación con que se avisa un estado de cuenta por vencer. */
export const DEFAULT_FUEL_STATEMENT_WARNING_DAYS = 5
export const FUEL_STATEMENT_WARNING_DAYS_MIN = 1
export const FUEL_STATEMENT_WARNING_DAYS_MAX = 30

/* ── Tolerancia de la cuadratura ─────────────────────────────────────────── */

export interface FuelCycleThresholds {
  /** Hasta este porcentaje de diferencia la cuadratura es «normal». */
  normalPct: number
  /** Sobre `normalPct` y hasta este porcentaje es «advertencia». */
  warningPct: number
}

export interface ResolvedFuelCycleThresholds extends FuelCycleThresholds {
  /** De dónde salió el par: del ajuste global o de una fila de la faena. */
  source: "global" | "worksite"
  /** La faena consultada, o `null` cuando se pidió el global. */
  worksiteId: string | null
}

export const DEFAULT_FUEL_CYCLE_THRESHOLDS: FuelCycleThresholds = {
  normalPct: DEFAULT_FUEL_CYCLE_NORMAL_PCT,
  warningPct: DEFAULT_FUEL_CYCLE_WARNING_PCT,
}

function assertPct(value: number, label: string): number {
  if (!Number.isFinite(value)) throw new Error(`${label} debe ser un número`)
  if (value < FUEL_CYCLE_PCT_MIN || value > FUEL_CYCLE_PCT_MAX) {
    throw new Error(`${label} debe estar entre ${FUEL_CYCLE_PCT_MIN} y ${FUEL_CYCLE_PCT_MAX}`)
  }
  return value
}

/**
 * El umbral de advertencia no puede quedar por debajo del normal: con esa
 * combinación el semáforo salta de «normal» a «crítico» y la advertencia nunca
 * ocurre, que es justo el tramo que la pantalla promete.
 */
function assertThresholdOrder(normalPct: number, warningPct: number): void {
  if (warningPct < normalPct) {
    throw new Error(
      `El umbral de advertencia (${warningPct} %) no puede ser menor que el normal (${normalPct} %)`,
    )
  }
}

async function readGlobalThresholds(client: SettingsClient): Promise<FuelCycleThresholds> {
  const normalPct = await getNumberSetting(
    SETTING_KEYS.fuelCycleNormalPct,
    { default: DEFAULT_FUEL_CYCLE_NORMAL_PCT, min: FUEL_CYCLE_PCT_MIN, max: FUEL_CYCLE_PCT_MAX },
    client,
  )
  const warningPct = await getNumberSetting(
    SETTING_KEYS.fuelCycleWarningPct,
    { default: DEFAULT_FUEL_CYCLE_WARNING_PCT, min: FUEL_CYCLE_PCT_MIN, max: FUEL_CYCLE_PCT_MAX },
    client,
  )
  return { normalPct, warningPct }
}

/**
 * Tolerancia vigente para una faena (o la global si no se pasa faena).
 *
 * Una columna nula de la fila de la faena hereda el global de ese umbral, así
 * se puede afinar sólo la advertencia y dejar la normal como está.
 */
export async function getFuelCycleThresholds(
  worksiteId?: string | null,
  client: SettingsClient = db,
): Promise<ResolvedFuelCycleThresholds> {
  const global = await readGlobalThresholds(client)
  if (!worksiteId) return { ...global, source: "global", worksiteId: null }

  const [row] = await client
    .select({
      cycleNormalPct: worksiteFuelSettings.cycleNormalPct,
      cycleWarningPct: worksiteFuelSettings.cycleWarningPct,
    })
    .from(worksiteFuelSettings)
    .where(eq(worksiteFuelSettings.worksiteId, worksiteId))
    .limit(1)

  if (!row) return { ...global, source: "global", worksiteId }

  const rowNormal = row.cycleNormalPct === null ? null : Number(row.cycleNormalPct)
  const rowWarning = row.cycleWarningPct === null ? null : Number(row.cycleWarningPct)
  if (rowNormal === null && rowWarning === null) {
    // Fila sin overrides: equivale a no tener fila.
    return { ...global, source: "global", worksiteId }
  }
  return {
    normalPct: rowNormal ?? global.normalPct,
    warningPct: rowWarning ?? global.warningPct,
    source: "worksite",
    worksiteId,
  }
}

/** Guarda el par global. Audita el lote; si nada cambió, no escribe. */
export async function updateFuelCycleThresholds(
  input: FuelCycleThresholds,
  actor: SettingsActor,
  client?: SettingsClient,
): Promise<FuelCycleThresholds> {
  const normalPct = assertPct(input.normalPct, "El umbral normal")
  const warningPct = assertPct(input.warningPct, "El umbral de advertencia")
  assertThresholdOrder(normalPct, warningPct)

  await updateSettings(
    [
      { key: SETTING_KEYS.fuelCycleNormalPct, value: normalPct },
      { key: SETTING_KEYS.fuelCycleWarningPct, value: warningPct },
    ],
    { actor, entityType: "fuel_settings", entityId: "cycle" },
    client,
  )
  return { normalPct, warningPct }
}

export interface WorksiteFuelThresholdsInput {
  worksiteId: string
  /** `null` = usar el global para ese umbral. */
  normalPct: number | null
  /** `null` = usar el global para ese umbral. */
  warningPct: number | null
}

/**
 * Guarda (o limpia) la tolerancia de una faena.
 *
 * `normalPct` y `warningPct` en `null` borran la fila: la faena vuelve al par
 * global. Los valores efectivos se validan contra el global ya resuelto, no
 * contra la fila: si la advertencia heredada fuera menor que el normal nuevo,
 * el semáforo quedaría sin tramo de advertencia.
 */
export async function saveWorksiteFuelThresholds(
  input: WorksiteFuelThresholdsInput,
  actor: SettingsActor,
  client?: SettingsClient,
): Promise<ResolvedFuelCycleThresholds> {
  const worksiteId = input.worksiteId?.trim()
  if (!worksiteId) throw new Error("Falta la faena")
  const normalPct = input.normalPct === null ? null : assertPct(input.normalPct, "El umbral normal")
  const warningPct = input.warningPct === null ? null : assertPct(input.warningPct, "El umbral de advertencia")

  const run = async (tx: SettingsClient): Promise<ResolvedFuelCycleThresholds> => {
    const global = await readGlobalThresholds(tx)
    const effectiveNormal = normalPct ?? global.normalPct
    const effectiveWarning = warningPct ?? global.warningPct
    assertThresholdOrder(effectiveNormal, effectiveWarning)

    const [before] = await tx
      .select({
        cycleNormalPct: worksiteFuelSettings.cycleNormalPct,
        cycleWarningPct: worksiteFuelSettings.cycleWarningPct,
      })
      .from(worksiteFuelSettings)
      .where(eq(worksiteFuelSettings.worksiteId, worksiteId))
      .limit(1)

    const oldState = before
      ? { cycleNormalPct: before.cycleNormalPct, cycleWarningPct: before.cycleWarningPct }
      : undefined

    if (normalPct === null && warningPct === null) {
      if (before) {
        await tx.delete(worksiteFuelSettings).where(eq(worksiteFuelSettings.worksiteId, worksiteId))
        await recordAudit({
          userId: actor.userId,
          userEmail: actor.userEmail,
          action: "delete",
          entityType: "worksite_fuel_settings",
          entityId: worksiteId,
          oldState,
          newState: { cycleNormalPct: null, cycleWarningPct: null },
        }, tx)
      }
      return { ...global, source: "global", worksiteId }
    }

    // Guardar sin cambios no escribe ni audita: la pantalla manda todas las
    // faenas en un solo envío y no todas cambian.
    const currentNormal = before?.cycleNormalPct == null ? null : Number(before.cycleNormalPct)
    const currentWarning = before?.cycleWarningPct == null ? null : Number(before.cycleWarningPct)
    if (before && currentNormal === normalPct && currentWarning === warningPct) {
      return { normalPct: effectiveNormal, warningPct: effectiveWarning, source: "worksite", worksiteId }
    }

    const now = new Date().toISOString()
    await tx
      .insert(worksiteFuelSettings)
      .values({
        worksiteId,
        cycleNormalPct: normalPct,
        cycleWarningPct: warningPct,
        updatedAt: now,
        updatedBy: actor.userId,
      })
      .onConflictDoUpdate({
        target: worksiteFuelSettings.worksiteId,
        set: { cycleNormalPct: normalPct, cycleWarningPct: warningPct, updatedAt: now, updatedBy: actor.userId },
      })

    // `create` cuando la faena no tenía fila: es el alta del override.
    await recordAudit({
      userId: actor.userId,
      userEmail: actor.userEmail,
      action: before ? "update" : "create",
      entityType: "worksite_fuel_settings",
      entityId: worksiteId,
      oldState,
      newState: { cycleNormalPct: normalPct, cycleWarningPct: warningPct },
    }, tx)

    return {
      normalPct: effectiveNormal,
      warningPct: effectiveWarning,
      source: "worksite",
      worksiteId,
    }
  }

  if (client) return run(client)
  return db.transaction((tx) => run(tx as unknown as SettingsClient))
}

/* ── Aviso de estado de cuenta ───────────────────────────────────────────── */

export async function getFuelStatementWarningDays(client: SettingsClient = db): Promise<number> {
  return getNumberSetting(
    SETTING_KEYS.fuelStatementWarningDays,
    {
      default: DEFAULT_FUEL_STATEMENT_WARNING_DAYS,
      min: FUEL_STATEMENT_WARNING_DAYS_MIN,
      max: FUEL_STATEMENT_WARNING_DAYS_MAX,
    },
    client,
  )
}

export async function updateFuelStatementWarningDays(
  days: number,
  actor: SettingsActor,
  client?: SettingsClient,
): Promise<number> {
  if (!Number.isFinite(days) || !Number.isInteger(days)) {
    throw new Error("Los días de aviso deben ser un número entero")
  }
  if (days < FUEL_STATEMENT_WARNING_DAYS_MIN || days > FUEL_STATEMENT_WARNING_DAYS_MAX) {
    throw new Error(
      `Los días de aviso deben estar entre ${FUEL_STATEMENT_WARNING_DAYS_MIN} y ${FUEL_STATEMENT_WARNING_DAYS_MAX}`,
    )
  }
  await updateSettings(
    [{ key: SETTING_KEYS.fuelStatementWarningDays, value: days }],
    { actor, entityType: "fuel_settings", entityId: "statement_warning" },
    client,
  )
  return days
}
