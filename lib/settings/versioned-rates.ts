/**
 * Tasas con vigencia (IVA, IEC fijo y variable).
 *
 * La pregunta que responde no es «cuánto vale hoy» sino «cuánto valía el día
 * del documento». Por eso la tabla tiene una fila por `(key, effective_from)` y
 * la lectura toma la más reciente que no supere la fecha pedida.
 *
 * Una vigencia pasada no se edita ni se borra: reescribirla cambiaría totales
 * ya emitidos. La corrección se hace agregando una vigencia nueva; si el cambio
 * ya ocurrió, se registra con la fecha de hoy (no se retrocede).
 */
import { and, desc, eq, lte } from "drizzle-orm"
import { db } from "@/db"
import { settingRateVersions } from "@/db/schema"
import { recordAudit } from "@/lib/audit"
import { todayInChile } from "@/lib/utils"
import type { SettingsActor, SettingsClient } from "./core"

export interface RateVersionRow {
  key: string
  effectiveFrom: string
  value: number
  note: string | null
  createdAt: string
  createdBy: string | null
  createdByEmail: string | null
}

export interface RateVersionInput {
  key: string
  effectiveFrom: string
  value: number
  note?: string | null
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/

function assertIsoDate(value: string): string {
  const trimmed = value.trim()
  if (!ISO_DATE.test(trimmed)) throw new Error("La fecha de vigencia debe ser YYYY-MM-DD")
  const parsed = new Date(`${trimmed}T00:00:00Z`)
  if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== trimmed) {
    throw new Error("La fecha de vigencia no es una fecha válida")
  }
  return trimmed
}

function assertRate(value: number): number {
  if (!Number.isFinite(value) || value < 0) {
    throw new Error("La tasa debe ser un número mayor o igual a 0")
  }
  return value
}

function rowToRate(row: typeof settingRateVersions.$inferSelect): RateVersionRow {
  return {
    key: row.key,
    effectiveFrom: row.effectiveFrom,
    value: Number(row.value),
    note: row.note,
    createdAt: row.createdAt,
    createdBy: row.createdBy,
    createdByEmail: row.createdByEmail,
  }
}

/**
 * Tasa vigente en `isoDate`: la última fila con `effective_from <= fecha`.
 * Si el documento es anterior a la primera vigencia registrada, devuelve el
 * fallback (el `.env` o el default histórico) en vez de inventar una tasa.
 */
export async function getRateAt(
  key: string,
  isoDate: string,
  fallback: number,
  client: SettingsClient = db,
): Promise<number> {
  const date = assertIsoDate(isoDate)
  const [row] = await client
    .select({ value: settingRateVersions.value })
    .from(settingRateVersions)
    .where(and(
      eq(settingRateVersions.key, key),
      lte(settingRateVersions.effectiveFrom, date),
    ))
    .orderBy(desc(settingRateVersions.effectiveFrom))
    .limit(1)
  if (!row) return fallback
  const parsed = Number(row.value)
  return Number.isFinite(parsed) ? parsed : fallback
}

export async function getCurrentRate(
  key: string,
  fallback: number,
  client: SettingsClient = db,
): Promise<number> {
  return getRateAt(key, todayInChile(), fallback, client)
}

export async function listRateVersions(
  key: string,
  client: SettingsClient = db,
): Promise<RateVersionRow[]> {
  const rows = await client
    .select()
    .from(settingRateVersions)
    .where(eq(settingRateVersions.key, key))
    .orderBy(desc(settingRateVersions.effectiveFrom))
  return rows.map(rowToRate)
}

export async function addRateVersion(
  input: RateVersionInput,
  actor: SettingsActor,
  client: SettingsClient = db,
): Promise<RateVersionRow> {
  const key = input.key.trim()
  if (!key) throw new Error("La clave de la tasa no puede estar vacía")
  const effectiveFrom = assertIsoDate(input.effectiveFrom)
  const today = todayInChile()
  if (effectiveFrom < today) {
    throw new Error("No se puede agregar una vigencia pasada; registra el cambio con la fecha de hoy")
  }
  const value = assertRate(input.value)

  const [existing] = await client
    .select({ value: settingRateVersions.value })
    .from(settingRateVersions)
    .where(and(
      eq(settingRateVersions.key, key),
      eq(settingRateVersions.effectiveFrom, effectiveFrom),
    ))
    .limit(1)
  if (existing) throw new Error("Ya existe una vigencia para esa fecha")

  await client.insert(settingRateVersions).values({
    key,
    effectiveFrom,
    value: String(value),
    note: input.note?.trim() || null,
    createdBy: actor.userId,
    createdByEmail: actor.userEmail,
  })

  await recordAudit({
    userId: actor.userId,
    userEmail: actor.userEmail,
    action: "create",
    entityType: "setting_rate_version",
    entityId: `${key}@${effectiveFrom}`,
    newState: { key, effectiveFrom, value, note: input.note ?? null },
  }, client)

  const [row] = await client
    .select()
    .from(settingRateVersions)
    .where(and(
      eq(settingRateVersions.key, key),
      eq(settingRateVersions.effectiveFrom, effectiveFrom),
    ))
    .limit(1)
  if (!row) throw new Error("No se pudo leer la vigencia recién creada")
  return rowToRate(row)
}

/**
 * Solo una vigencia estrictamente futura se puede corregir. Lo que ya rige no
 * se toca: los documentos que la usaron quedarían con otro total.
 */
export async function updateFutureRateVersion(
  input: RateVersionInput,
  actor: SettingsActor,
  client: SettingsClient = db,
): Promise<RateVersionRow> {
  const key = input.key.trim()
  const effectiveFrom = assertIsoDate(input.effectiveFrom)
  const today = todayInChile()
  if (effectiveFrom <= today) {
    throw new Error("Solo se puede corregir una vigencia futura")
  }
  const value = assertRate(input.value)

  const [before] = await client
    .select()
    .from(settingRateVersions)
    .where(and(
      eq(settingRateVersions.key, key),
      eq(settingRateVersions.effectiveFrom, effectiveFrom),
    ))
    .limit(1)
  if (!before) throw new Error("La vigencia no existe")

  await client
    .update(settingRateVersions)
    .set({ value: String(value), note: input.note?.trim() || null })
    .where(and(
      eq(settingRateVersions.key, key),
      eq(settingRateVersions.effectiveFrom, effectiveFrom),
    ))

  await recordAudit({
    userId: actor.userId,
    userEmail: actor.userEmail,
    action: "update",
    entityType: "setting_rate_version",
    entityId: `${key}@${effectiveFrom}`,
    oldState: { value: Number(before.value), note: before.note },
    newState: { value, note: input.note ?? null },
  }, client)

  return {
    ...rowToRate(before),
    value,
    note: input.note?.trim() || null,
  }
}

export async function removeFutureRateVersion(
  input: { key: string; effectiveFrom: string },
  actor: SettingsActor,
  client: SettingsClient = db,
): Promise<void> {
  const key = input.key.trim()
  const effectiveFrom = assertIsoDate(input.effectiveFrom)
  const today = todayInChile()
  if (effectiveFrom <= today) {
    throw new Error("Solo se puede eliminar una vigencia futura")
  }

  const [before] = await client
    .select()
    .from(settingRateVersions)
    .where(and(
      eq(settingRateVersions.key, key),
      eq(settingRateVersions.effectiveFrom, effectiveFrom),
    ))
    .limit(1)
  if (!before) throw new Error("La vigencia no existe")

  await client
    .delete(settingRateVersions)
    .where(and(
      eq(settingRateVersions.key, key),
      eq(settingRateVersions.effectiveFrom, effectiveFrom),
    ))

  await recordAudit({
    userId: actor.userId,
    userEmail: actor.userEmail,
    action: "delete",
    entityType: "setting_rate_version",
    entityId: `${key}@${effectiveFrom}`,
    oldState: { key, effectiveFrom, value: Number(before.value), note: before.note },
  }, client)
}
