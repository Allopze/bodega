/**
 * Lectura y escritura de ajustes de negocio sobre `system_settings`.
 *
 * El repo ya tenía dos formas de hacer esto: los getters sueltos de
 * `lib/services/system-settings.ts` y el patrón de `encrypted-settings` para
 * grupos con secretos. Esto es la pieza que faltaba para los parámetros
 * numéricos por dominio: una lectura con default y una escritura auditada en
 * una sola transacción.
 *
 * Dos reglas que no son negociables:
 *  - el cliente se recibe como parámetro (PGlite de una sola conexión: leer con
 *    `db` dentro de una transacción abierta cuelga);
 *  - un valor corrupto degrada al default, nunca rompe la pantalla que lo lee.
 */
import { eq, sql } from "drizzle-orm"
import { db, type DB, type Tx } from "@/db"
import { systemSettings } from "@/db/schema"
import { recordAudit } from "@/lib/audit"

export type SettingsClient = Pick<DB, "select" | "insert" | "update" | "delete"> &
  Partial<Pick<DB, "execute">>

export interface SettingsActor {
  userId: string
  userEmail?: string
}

export type SettingValue = string | number | boolean

export interface SettingEntry {
  key: string
  value: SettingValue
}

function normalizeValue(value: SettingValue): string {
  if (typeof value === "boolean") return value ? "true" : "false"
  return String(value)
}

/** Valor crudo, o `null` si la clave no existe. */
export async function getSetting(
  key: string,
  client: SettingsClient = db,
): Promise<string | null> {
  const [row] = await client
    .select({ value: systemSettings.value })
    .from(systemSettings)
    .where(eq(systemSettings.key, key))
    .limit(1)
  return row?.value ?? null
}

export interface NumberSettingSpec {
  default: number
  min?: number
  max?: number
}

/**
 * Número entero o decimal según el spec. Un valor no numérico, vacío o fuera
 * de rango se acota al rango cuando hay rango, y cae al default cuando no es
 * un número. No lanza: un ajuste roto no puede tumbar la pantalla que lo lee.
 */
export async function getNumberSetting(
  key: string,
  spec: NumberSettingSpec,
  client: SettingsClient = db,
): Promise<number> {
  const raw = await getSetting(key, client)
  if (raw === null || raw.trim() === "") return spec.default
  const parsed = Number(raw)
  if (!Number.isFinite(parsed)) return spec.default
  let value = parsed
  if (spec.min !== undefined && value < spec.min) value = spec.min
  if (spec.max !== undefined && value > spec.max) value = spec.max
  return value
}

export async function getBooleanSetting(
  key: string,
  defaultValue: boolean,
  client: SettingsClient = db,
): Promise<boolean> {
  const raw = await getSetting(key, client)
  if (raw === null) return defaultValue
  const value = raw.trim().toLowerCase()
  if (value === "true" || value === "1") return true
  if (value === "false" || value === "0") return false
  return defaultValue
}

export interface JsonSettingSpec<T> {
  default: T
  validate?: (value: unknown) => value is T
}

export async function getJsonSetting<T>(
  key: string,
  spec: JsonSettingSpec<T>,
  client: SettingsClient = db,
): Promise<T> {
  const raw = await getSetting(key, client)
  if (raw === null || raw.trim() === "") return spec.default
  try {
    const parsed: unknown = JSON.parse(raw)
    if (spec.validate && !spec.validate(parsed)) return spec.default
    return parsed as T
  } catch {
    return spec.default
  }
}

export interface UpdateSettingsContext {
  actor: SettingsActor
  /** Ej. "purchasing_settings", "ti_settings", "billing_settings". */
  entityType: string
  entityId?: string
}

/**
 * Upsert de un lote de claves en una sola transacción, con una fila de
 * auditoría para el lote. Si no cambia nada, no escribe ni audita.
 *
 * Cuando se llama desde dentro de una transacción hay que pasar `client`:
 * abrir otra conexión contra PGlite (una sola) se queda esperando.
 */
export async function updateSettings(
  entries: readonly SettingEntry[],
  context: UpdateSettingsContext,
  client?: SettingsClient,
): Promise<Record<string, string>> {
  const run = async (tx: SettingsClient): Promise<Record<string, string>> => {
    // Serializa dos guardados simultáneos del mismo grupo: el `oldState` que se
    // audita tiene que ser el que realmente estaba antes de esta escritura.
    await tx.execute?.(sql`select pg_advisory_xact_lock(hashtext(${context.entityType}))`)

    const before: Record<string, string | null> = {}
    const after: Record<string, string> = {}
    const changes: string[] = []

    for (const entry of entries) {
      const key = entry.key.trim()
      if (!key) throw new Error("La clave del ajuste no puede estar vacía")
      const next = normalizeValue(entry.value)
      const previous = await getSetting(key, tx)
      before[key] = previous
      after[key] = next
      if (previous !== next) changes.push(key)
    }

    if (changes.length === 0) return after

    const now = new Date().toISOString()
    for (const key of changes) {
      const value = after[key]
      if (value === undefined) continue
      await tx
        .insert(systemSettings)
        .values({ key, value, updatedAt: now })
        .onConflictDoUpdate({
          target: systemSettings.key,
          set: { value, updatedAt: now },
        })
    }

    await recordAudit({
      userId: context.actor.userId,
      userEmail: context.actor.userEmail,
      action: "update",
      entityType: context.entityType,
      entityId: context.entityId ?? "batch",
      oldState: Object.fromEntries(changes.map((key) => [key, before[key]])),
      newState: Object.fromEntries(changes.map((key) => [key, after[key]])),
    }, tx)

    return after
  }

  if (client) return run(client)
  return db.transaction((tx) => run(tx as unknown as SettingsClient))
}

/** Atajo para leer varias claves de una vez (misma conexión). */
export async function getSettings(
  keys: readonly string[],
  client: SettingsClient = db,
): Promise<Record<string, string | null>> {
  const result: Record<string, string | null> = {}
  for (const key of keys) result[key] = await getSetting(key, client)
  return result
}

export type { DB, Tx }
