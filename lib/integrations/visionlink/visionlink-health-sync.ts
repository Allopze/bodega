/**
 * Sincronización VisionLink (Faults History + Asset Summary) → `visionlink_faults` y
 * `visionlink_asset_status`.
 *
 * Se guarda por NÚMERO DE SERIE, sin cruzar con `fuel_vehicles`: el vínculo puede cargarse después y
 * las fallas de un equipo aún sin vincular no deben perderse (el cruce se hace al leer).
 *
 * Asset Summary es la foto actual de cada equipo: una fila por serie, reescrita en cada corrida.
 *
 * Faults History es un registro que crece. Cada corrida vuelve a pedir los últimos
 * `FAULTS_LOOKBACK_DAYS` días y la falla que ya estaba no se duplica: la llave es
 * `fault_key` y sólo se reescribe la fila si cambió `occurrences` o `received_at`. La primera corrida
 * —con la tabla vacía— se autocarga el histórico (`FAULTS_HISTORY_DAYS`), partido en ventanas porque la
 * API acepta 3 meses por consulta. Una ventana que la API rechaza (p. ej. un 400 por pasar el tope de
 * 24 meses) se anota en `failedWindows` y no detiene a las demás; sólo si fallan todas la corrida falla.
 *
 * Summary y Faults son consultas independientes: si una cae, la otra igual se guarda antes de lanzar.
 * Nunca se registran tokens ni cuerpos de respuesta: sólo el código del cliente.
 */
import { getTableColumns, sql, type SQL } from "drizzle-orm"
import { db } from "@/db"
import { visionlinkAssetStatus, visionlinkFaults } from "@/db/schema"
import { logger } from "@/lib/logger"
import { addDaysToPlainDate, todayInChile } from "@/lib/utils"
import {
  fetchVisionLinkAssetSummaries,
  fetchVisionLinkFaults,
  VisionLinkClientError,
  type VisionLinkCredentials,
  type VisionLinkErrorCode,
  type VisionLinkFault,
} from "./visionlink-client"
import {
  FAULTS_HISTORY_DAYS,
  FAULTS_LOOKBACK_DAYS,
  faultToRow,
  summaryToRow,
  type VisionLinkAssetStatusRow,
  type VisionLinkFaultRow,
} from "./visionlink-health"
import { splitRange } from "./visionlink-sync"

const BATCH = 500
/**
 * Días por ventana de fallas. La API acepta 3 meses por consulta (89 días es lo menos que dura un
 * trimestre de calendario); 88 deja margen para que la ventana más nueva, que termina en el instante
 * actual y no a la medianoche, tampoco pase de 89.
 */
const FAULTS_WINDOW_DAYS = 88

/**
 * Errores que son de UNA ventana (la API rechazó ese rango, tardó, o no terminó de paginar): se anotan
 * y se sigue. Credenciales rechazadas y límite de llamadas valen para todas: se propagan sin insistir.
 */
const WINDOW_ERROR_CODES: ReadonlySet<VisionLinkErrorCode> = new Set([
  "VISIONLINK_HTTP_ERROR",
  "VISIONLINK_TIMEOUT",
  "VISIONLINK_BAD_RESPONSE",
  "VISIONLINK_TRUNCATED",
])

export interface SyncVisionLinkHealthResult {
  /** Equipos de Asset Summary guardados (los que traen número de serie). */
  summaries: number
  /** Instantes ISO UTC del rango de fallas pedido: del inicio de la ventana más antigua al fin de la más nueva. */
  faultsFrom: string
  faultsTo: string
  faultsInserted: number
  /** Filas que ya existían y cambiaron (`occurrences` o `received_at`); las que vinieron iguales no cuentan. */
  faultsUpdated: number
  /** Ventanas de fallas que la API rechazó, con su código; `from`/`to` son fechas `YYYY-MM-DD`. */
  failedWindows: Array<{ from: string; to: string; code: string }>
}

interface FaultsOutcome {
  faultsFrom: string
  faultsTo: string
  faultsInserted: number
  faultsUpdated: number
  failedWindows: SyncVisionLinkHealthResult["failedWindows"]
}

type Options = { from?: string; to?: string; fetchImpl?: typeof fetch; now?: () => Date }

export async function syncVisionLinkHealth(
  credentials: VisionLinkCredentials,
  options: Options = {},
): Promise<SyncVisionLinkHealthResult> {
  const now = options.now ?? (() => new Date())

  let summaries = 0
  let summaryError: unknown = null
  try {
    summaries = await syncAssetSummaries(credentials, options.fetchImpl, now)
  } catch (error) {
    summaryError = error
  }

  let faults: FaultsOutcome | null = null
  let faultsError: unknown = null
  try {
    faults = await syncFaults(credentials, options, now)
  } catch (error) {
    faultsError = error
  }

  if (summaryError) {
    // Un solo error sale de la corrida; el otro queda al menos en el log, con su código y nada más.
    if (faultsError) logger.warn("[visionlink-health] También falló Faults History", { code: errorCode(faultsError) })
    throw summaryError
  }
  if (!faults) throw faultsError
  return { summaries, ...faults }
}

function errorCode(error: unknown): string {
  return error instanceof VisionLinkClientError ? error.code : "VISIONLINK_HEALTH_SYNC_FAILED"
}

async function syncAssetSummaries(credentials: VisionLinkCredentials, fetchImpl: typeof fetch | undefined, now: () => Date): Promise<number> {
  const fetched = await fetchVisionLinkAssetSummaries(credentials, { fetchImpl })
  const fetchedAt = now().toISOString()
  // Un INSERT … ON CONFLICT no puede tocar la misma fila dos veces: si la API repitiera una serie, gana la última.
  const bySerial = new Map<string, VisionLinkAssetStatusRow>()
  for (const summary of fetched) {
    const row = summaryToRow(summary, fetchedAt)
    if (row) bySerial.set(row.serialNumber, row)
  }

  // Todas las columnas menos la llave se reescriben desde la fila nueva.
  const { serialNumber: _key, ...updatable } = getTableColumns(visionlinkAssetStatus)
  const set = Object.fromEntries(
    Object.entries(updatable).map(([field, column]) => [field, sql.raw(`excluded."${column.name}"`)]),
  ) as Record<string, SQL>

  const rows = [...bySerial.values()]
  for (let index = 0; index < rows.length; index += BATCH) {
    await db.insert(visionlinkAssetStatus)
      .values(rows.slice(index, index + BATCH))
      .onConflictDoUpdate({ target: visionlinkAssetStatus.serialNumber, set })
  }
  return rows.length
}

async function syncFaults(credentials: VisionLinkCredentials, options: Options, now: () => Date): Promise<FaultsOutcome> {
  const nowDate = now()
  const today = todayInChile(nowDate)
  const to = options.to ?? today
  // Tabla vacía = primera corrida: baja el histórico completo. Con datos, sólo los últimos días.
  const from = options.from ?? addDaysToPlainDate(today, -((await hasFaults()) ? FAULTS_LOOKBACK_DAYS : FAULTS_HISTORY_DAYS))

  // De la ventana más nueva a la más antigua: si algo se corta, lo reciente ya quedó guardado.
  const windows = splitRange(from, to, FAULTS_WINDOW_DAYS).reverse()
  const result: FaultsOutcome = {
    faultsFrom: `${from}T00:00:00Z`, faultsTo: nowDate.toISOString(), faultsInserted: 0, faultsUpdated: 0, failedWindows: [],
  }
  let lastError: unknown = null

  for (const [position, window] of windows.entries()) {
    const startTime = `${window.startDate}T00:00:00Z`
    // La ventana más nueva termina ahora (o al cierre de `to`, sin pasar de ahora); las demás, a la medianoche siguiente.
    const dayAfter = Date.parse(`${addDaysToPlainDate(window.endDate, 1)}T00:00:00Z`)
    const endMs = position === 0
      ? (options.to === undefined ? nowDate.getTime() : Math.min(dayAfter, nowDate.getTime()))
      : dayAfter
    const endTime = new Date(endMs).toISOString()
    if (position === 0) result.faultsTo = endTime
    result.faultsFrom = startTime

    let fetched: VisionLinkFault[]
    try {
      fetched = await fetchVisionLinkFaults(credentials, { startTime, endTime }, { fetchImpl: options.fetchImpl })
    } catch (error) {
      if (!(error instanceof VisionLinkClientError) || !WINDOW_ERROR_CODES.has(error.code)) throw error
      lastError = error
      result.failedWindows.push({ from: window.startDate, to: window.endDate, code: error.code })
      logger.warn("[visionlink-health] Ventana de fallas rechazada por VisionLink", { from: window.startDate, to: window.endDate, code: error.code })
      continue
    }

    const written = await saveFaults(fetched)
    result.faultsInserted += written.inserted
    result.faultsUpdated += written.updated
  }

  // Si ninguna ventana respondió no hay nada que dar por sincronizado.
  if (windows.length > 0 && result.failedWindows.length === windows.length) throw lastError
  return result
}

async function hasFaults(): Promise<boolean> {
  const [row] = await db.select({ id: visionlinkFaults.id }).from(visionlinkFaults).limit(1)
  return !!row
}

/**
 * Upsert por `fault_key`. Una falla que llega igual de nuevo no se toca (`setWhere`): el sync horario
 * vuelve a pedir dos días y reescribir cientos de filas iguales cada hora sería ruido. Si cambió
 * `occurrences` o `received_at` se reescriben ambos y `updated_at`; un valor ausente en la fila nueva
 * no borra el que ya había.
 */
async function saveFaults(fetched: VisionLinkFault[]): Promise<{ inserted: number; updated: number }> {
  // Un INSERT … ON CONFLICT no puede tocar la misma fila dos veces y las páginas pueden repetir fallas.
  const byKey = new Map<string, VisionLinkFaultRow>()
  for (const fault of fetched) {
    const row = faultToRow(fault)
    if (row) byKey.set(row.faultKey, row)
  }

  let inserted = 0
  let updated = 0
  const rows = [...byKey.values()]
  for (let index = 0; index < rows.length; index += BATCH) {
    const written = await db.insert(visionlinkFaults)
      .values(rows.slice(index, index + BATCH))
      .onConflictDoUpdate({
        target: visionlinkFaults.faultKey,
        set: {
          receivedAt: sql`coalesce(excluded.received_at, ${visionlinkFaults.receivedAt})`,
          occurrences: sql`coalesce(excluded.occurrences, ${visionlinkFaults.occurrences})`,
          updatedAt: sql`now()`,
        },
        setWhere: sql`coalesce(excluded.occurrences, ${visionlinkFaults.occurrences}) is distinct from ${visionlinkFaults.occurrences} or coalesce(excluded.received_at, ${visionlinkFaults.receivedAt}) is distinct from ${visionlinkFaults.receivedAt}`,
      })
      .returning({ inserted: sql<boolean>`(xmax = 0)` })
    for (const row of written) {
      if (row.inserted) inserted++
      else updated++
    }
  }
  return { inserted, updated }
}
