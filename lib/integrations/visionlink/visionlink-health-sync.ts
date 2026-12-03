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
 * `fault_key` y sólo se reescribe la fila si subió `occurrences` o `received_at`. La primera corrida
 * —con la tabla vacía— se autocarga el histórico (`FAULTS_HISTORY_DAYS`), partido en ventanas porque la
 * API acepta 3 meses por consulta. Los huecos se cierran solos: si el cron estuvo caído, la corrida
 * siguiente pide desde el día (UTC) del último hallazgo menos `FAULTS_LOOKBACK_DAYS`, sin pasar del tope
 * histórico. Una ventana que la API rechaza se anota en `failedWindows` y no detiene a las demás; sólo si
 * fallan todas la corrida falla. El cron horario cuenta esas ventanas como falla del paso, salvo la más
 * antigua de una carga histórica cuando la API contesta 400 (pasó el tope de 24 meses: `beyondRetention`).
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
  mergeFaultRows,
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
  /**
   * Ventanas de fallas que la API rechazó, con su código y el estado HTTP si lo hubo; `from`/`to` son fechas
   * `YYYY-MM-DD`. `beyondRetention` es la única que no cuenta como falla: la ventana más antigua de una carga
   * histórica que la API rechazó con 400 por pasar su tope de 24 meses.
   */
  failedWindows: FailedFaultsWindow[]
}

export interface FailedFaultsWindow {
  from: string
  to: string
  code: string
  status: number | null
  beyondRetention: boolean
}

interface FaultsOutcome {
  faultsFrom: string
  faultsTo: string
  faultsInserted: number
  faultsUpdated: number
  failedWindows: FailedFaultsWindow[]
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
  const historyStart = addDaysToPlainDate(today, -FAULTS_HISTORY_DAYS)
  const from = options.from ?? await defaultFaultsFrom(today)
  // Una carga que llega hasta el tope de 24 meses: la API puede rechazar con 400 su ventana más antigua.
  const historicalLoad = from <= historyStart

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
      const status = error.status ?? null
      const beyondRetention = historicalLoad && position === windows.length - 1 && error.code === "VISIONLINK_HTTP_ERROR" && status === 400
      result.failedWindows.push({ from: window.startDate, to: window.endDate, code: error.code, status, beyondRetention })
      logger.warn("[visionlink-health] Ventana de fallas rechazada por VisionLink", { from: window.startDate, to: window.endDate, code: error.code, status, beyondRetention })
      continue
    }

    const written = await saveFaults(fetched, nowDate.toISOString())
    result.faultsInserted += written.inserted
    result.faultsUpdated += written.updated
  }

  // Si ninguna ventana respondió no hay nada que dar por sincronizado.
  if (windows.length > 0 && result.failedWindows.length === windows.length) throw lastError
  return result
}

/**
 * Desde cuándo pedir fallas cuando nadie dio un rango. Tabla vacía: todo el histórico. Con datos: los
 * últimos `FAULTS_LOOKBACK_DAYS` días, o —si el último hallazgo es más viejo que eso— desde el día UTC de
 * ese hallazgo menos `FAULTS_LOOKBACK_DAYS`, para que un corte del cron se recupere solo. Nunca antes del
 * tope histórico. Se mide `first_seen_at` (cuándo lo vio esta plataforma) y no `occurred_at`: lo que importa
 * es hasta cuándo se estuvo mirando, no cuándo ocurrió la última falla.
 */
async function defaultFaultsFrom(today: string): Promise<string> {
  const historyStart = addDaysToPlainDate(today, -FAULTS_HISTORY_DAYS)
  const [row] = await db
    .select({ lastSeenDay: sql<string | null>`to_char(max(${visionlinkFaults.firstSeenAt}) at time zone 'UTC', 'YYYY-MM-DD')` })
    .from(visionlinkFaults)
  if (!row?.lastSeenDay) return historyStart
  const routine = addDaysToPlainDate(today, -FAULTS_LOOKBACK_DAYS)
  const afterGap = addDaysToPlainDate(row.lastSeenDay, -FAULTS_LOOKBACK_DAYS)
  const from = afterGap < routine ? afterGap : routine
  return from < historyStart ? historyStart : from
}

/**
 * Upsert por `fault_key`. Una falla que llega igual de nuevo no se toca (`setWhere`): el sync horario
 * vuelve a pedir dos días y reescribir cientos de filas iguales cada hora sería ruido. `occurrences` y
 * `received_at` sólo suben (`greatest`): una página atrasada o repetida con menos no los pisa, y un valor
 * ausente en la fila nueva no borra el que ya había. Si alguno cambió se reescribe también `updated_at`.
 */
async function saveFaults(fetched: VisionLinkFault[], seenAt: string): Promise<{ inserted: number; updated: number }> {
  // Un INSERT … ON CONFLICT no puede tocar la misma fila dos veces y las páginas pueden repetir fallas:
  // las repetidas se funden con la misma regla del upsert (el mayor `occurrences` y `received_at`).
  const byKey = new Map<string, VisionLinkFaultRow>()
  for (const fault of fetched) {
    const row = faultToRow(fault)
    if (!row) continue
    // `first_seen_at` lo fija el reloj de la corrida (y no el de la base) para que el hueco se mida con el mismo reloj.
    const seen = { ...row, firstSeenAt: seenAt }
    const previous = byKey.get(row.faultKey)
    byKey.set(row.faultKey, previous ? mergeFaultRows(previous, seen) : seen)
  }

  let inserted = 0
  let updated = 0
  const rows = [...byKey.values()]
  for (let index = 0; index < rows.length; index += BATCH) {
    const written = await db.insert(visionlinkFaults)
      .values(rows.slice(index, index + BATCH))
      .onConflictDoUpdate({
        target: visionlinkFaults.faultKey,
        // `greatest` de Postgres ignora los NULL: ni el valor ausente de la fila nueva ni el de la guardada ganan.
        set: {
          receivedAt: sql`greatest(excluded.received_at, ${visionlinkFaults.receivedAt})`,
          occurrences: sql`greatest(excluded.occurrences, ${visionlinkFaults.occurrences})`,
          updatedAt: sql`now()`,
        },
        setWhere: sql`greatest(excluded.occurrences, ${visionlinkFaults.occurrences}) is distinct from ${visionlinkFaults.occurrences} or greatest(excluded.received_at, ${visionlinkFaults.receivedAt}) is distinct from ${visionlinkFaults.receivedAt}`,
      })
      .returning({ inserted: sql<boolean>`(xmax = 0)` })
    for (const row of written) {
      if (row.inserted) inserted++
      else updated++
    }
  }
  return { inserted, updated }
}
