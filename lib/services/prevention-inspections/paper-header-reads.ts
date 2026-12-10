import { and, asc, eq, sql } from "drizzle-orm"
import { after } from "next/server"
import { db } from "@/db"
import { preventionInspectionIntakePages } from "@/db/schema"
import { withCronLock } from "@/lib/services/cron-lock"
import { prepareHeader, FIELD_INK_THRESHOLD } from "@/lib/services/inspection-forms/header-fields"
import {
  HEADER_FIELDS,
  HEADER_READ_MAX_ATTEMPTS,
  HEADER_READ_STALE_MINUTES,
  HEADER_READER_VERSION,
  type HeaderField,
  type PaperHeaderRead,
} from "@/lib/services/inspection-forms/header-read"
import {
  PaperReaderError,
  paperReaderHealthy,
  transcribeHeaderMosaic,
} from "@/lib/services/inspection-forms/paper-reader-client"
import { loadPaperReaderSettings, type PaperReaderConfig } from "@/lib/services/inspection-forms/paper-reader-settings"
import { readBuffer } from "@/lib/storage/helpers"
import { resolveInspectionEvidenceFile } from "@/lib/storage/config"
import { logger } from "@/lib/logger"

/* ── Lectura de lo manuscrito del encabezado, en segundo plano (2026-12-10) ──
 * Una página tarda ~20 s en el lector local, así que no se lee en la subida:
 * la subida deja la página PENDIENTE y esto la lee después, de a una (el
 * servidor del modelo atiende una petición a la vez). Lo leído queda en
 * `extraction.header` de la página; la propuesta para el formulario se arma al
 * abrir la revisión (`suggestFromHeader`), porque depende de la flota y de los
 * horómetros conocidos de ese momento.
 *
 * Quién la dispara: la subida (`after()` de la ruta) y la cola y la revisión al
 * abrirse, por si el lector estaba caído al subir. Un candado de Postgres
 * (`withCronLock`, sin bitácora) deja una sola corrida a la vez en todo el
 * servidor; cada página se toma con `FOR UPDATE SKIP LOCKED`.
 */

const JOB_NAME = "paper-header-reads"
/** Una lectura que quedó «leyendo» más que esto murió con el proceso: se vuelve a tomar. */
const STALE_READING_MINUTES = HEADER_READ_STALE_MINUTES
/** Espera antes de reintentar una página que falló. */
const RETRY_AFTER_MINUTES = 5
/** Veces que una página vuelve a la cola sin gastar intento porque el proveedor externo no atendía. */
const MAX_DEFERRALS = 3

type HeaderJson = PaperHeaderRead

function headerState(previous: Partial<HeaderJson> | null, patch: Partial<HeaderJson>): HeaderJson {
  return {
    readerVersion: HEADER_READER_VERSION,
    attempts: previous?.attempts ?? 0,
    status: "queued",
    ...previous,
    ...patch,
    updatedAt: new Date().toISOString(),
  }
}

async function writeHeader(pageId: string, header: HeaderJson): Promise<void> {
  // Sólo la clave `header`: el resto de la lectura (marcas, folio) no se toca.
  await db.update(preventionInspectionIntakePages)
    .set({ extraction: sql`jsonb_set(${preventionInspectionIntakePages.extraction}, '{header}', ${JSON.stringify(header)}::jsonb)` })
    .where(eq(preventionInspectionIntakePages.id, pageId))
}

/** Condición SQL: páginas pendientes cuyo encabezado espera lectura (o reintento). */
const NEEDS_READ = sql`(
  ${preventionInspectionIntakePages.extraction}->'header' IS NULL
  OR ${preventionInspectionIntakePages.extraction}->'header'->>'status' = 'queued'
  OR (
    ${preventionInspectionIntakePages.extraction}->'header'->>'status' IN ('reading', 'failed')
    AND coalesce((${preventionInspectionIntakePages.extraction}->'header'->>'attempts')::int, 0) < ${HEADER_READ_MAX_ATTEMPTS}
    AND (${preventionInspectionIntakePages.extraction}->'header'->>'updatedAt')::timestamptz < now() - CASE
      WHEN ${preventionInspectionIntakePages.extraction}->'header'->>'status' = 'reading'
        THEN ${sql.raw(`interval '${STALE_READING_MINUTES} minutes'`)}
      ELSE ${sql.raw(`interval '${RETRY_AFTER_MINUTES} minutes'`)}
    END
  )
)`

/** Toma la próxima página por leer y la marca «leyendo» (suma un intento). */
async function claimNextPage(): Promise<{ id: string; path: string; header: HeaderJson } | null> {
  return db.transaction(async (tx) => {
    const [row] = await tx.select({
      id: preventionInspectionIntakePages.id,
      path: preventionInspectionIntakePages.path,
      header: sql<Partial<HeaderJson> | null>`${preventionInspectionIntakePages.extraction}->'header'`,
    })
      .from(preventionInspectionIntakePages)
      .where(and(eq(preventionInspectionIntakePages.status, "pending"), NEEDS_READ))
      .orderBy(asc(preventionInspectionIntakePages.createdAt), asc(preventionInspectionIntakePages.id))
      .limit(1)
      .for("update", { skipLocked: true })
    if (!row) return null
    const header = headerState(row.header, { status: "reading", attempts: (row.header?.attempts ?? 0) + 1, error: null })
    await tx.update(preventionInspectionIntakePages)
      .set({ extraction: sql`jsonb_set(${preventionInspectionIntakePages.extraction}, '{header}', ${JSON.stringify(header)}::jsonb)` })
      .where(eq(preventionInspectionIntakePages.id, row.id))
    return { id: row.id, path: row.path, header }
  })
}

/**
 * Lee una página ya tomada y guarda el resultado. Nunca lanza: una página que
 * falla no frena la cola. `unavailable`: el proveedor no atendía (red, 429,
 * 5xx); la página vuelve a la cola con el intento devuelto y la corrida para.
 */
async function readClaimedPage(config: PaperReaderConfig, page: { id: string; path: string; header: HeaderJson }): Promise<"done" | "failed" | "unavailable"> {
  try {
    const absolute = resolveInspectionEvidenceFile(page.path)
    if (!absolute) throw new Error("Ruta de la página inválida.")
    const prepared = await prepareHeader(await readBuffer(absolute))
    if (!prepared) {
      // Sin tabla no hay encabezado que ubicar: reintentar no cambia nada.
      await writeHeader(page.id, headerState(page.header, {
        status: "failed", attempts: HEADER_READ_MAX_ATTEMPTS, error: "No se reconoció la tabla de la página.",
      }))
      return "failed"
    }
    const ink = Object.fromEntries(HEADER_FIELDS.map((field) => [field, prepared.ink[field] >= FIELD_INK_THRESHOLD])) as Record<HeaderField, boolean>
    const { values, model, ms } = await transcribeHeaderMosaic(config, prepared.mosaic)
    await writeHeader(page.id, headerState(page.header, { status: "done", raw: values, ink, provider: config.provider, model, ms, error: null }))
    return "done"
  } catch (error) {
    // Con tope: una página que siempre hace fallar al proveedor no puede trabar la cola.
    const deferred = page.header.deferred ?? 0
    if (error instanceof PaperReaderError && error.transient && deferred < MAX_DEFERRALS) {
      logger.warn("[paper-header-reads] el lector no atendió; la página vuelve a la cola", { pageId: page.id, error: error.message })
      await writeHeader(page.id, headerState(page.header, {
        status: "queued", attempts: Math.max(0, page.header.attempts - 1), deferred: deferred + 1, error: error.message.slice(0, 200),
      })).catch((writeError) => logger.error("[paper-header-reads] no se pudo devolver la página a la cola", writeError))
      return "unavailable"
    }
    logger.warn("[paper-header-reads] no se pudo leer el encabezado", { pageId: page.id, error: error instanceof Error ? error.message : String(error) })
    await writeHeader(page.id, headerState(page.header, {
      status: "failed", error: error instanceof Error ? error.message.slice(0, 200) : "Error desconocido",
    })).catch((writeError) => logger.error("[paper-header-reads] no se pudo guardar la falla", writeError))
    return "failed"
  }
}

export interface DrainResult {
  read: number
  failed: number
  /** Por qué no se leyó nada: lector apagado o sin responder. */
  skipped?: "disabled" | "unavailable"
}

/**
 * Lee todas las páginas que esperan, de a una, hasta vaciar la cola o pasar
 * `deadlineMs`. Si el lector no responde no toca ninguna página (no gasta
 * intentos): se reintenta en el próximo disparo.
 */
export async function drainPaperHeaderReads(options: { deadlineMs?: number } = {}): Promise<DrainResult> {
  const { config } = await loadPaperReaderSettings()
  if (!config) return { read: 0, failed: 0, skipped: "disabled" }
  const healthy = await paperReaderHealthy(config)
  rememberAvailability(healthy)
  if (!healthy) return { read: 0, failed: 0, skipped: "unavailable" }
  const deadline = Date.now() + (options.deadlineMs ?? 30 * 60_000)
  const result: DrainResult = { read: 0, failed: 0 }
  while (Date.now() < deadline) {
    const page = await claimNextPage()
    if (!page) break
    const outcome = await readClaimedPage(config, page)
    if (outcome === "unavailable") {
      rememberAvailability(false)
      result.skipped = "unavailable"
      break
    }
    if (outcome === "done") result.read++
    else result.failed++
  }
  if (result.read + result.failed > 0) logger.info("[paper-header-reads] corrida", result)
  return result
}

/*
 * El compose apunta la app al lector local por defecto, pero el servicio puede
 * no estar (el deploy no lo levantó por memoria, falló la descarga del modelo,
 * se cayó). Para la pantalla, «encendido» es que responda: si no, las páginas
 * se ven como con el lector apagado (se teclea) en vez de quedar «Leyendo la
 * letra» para siempre. Lo que llegó a leerse se sigue mostrando igual.
 */
const AVAILABILITY_TTL_MS = 30_000
/** Corto: se pregunta al armar la cola o la revisión, no puede demorarlas. */
const AVAILABILITY_TIMEOUT_MS = 1_500
let availability: { checkedAt: number; ok: boolean } | null = null
let availabilityCheck: Promise<boolean> | null = null

function rememberAvailability(ok: boolean) {
  availability = { checkedAt: Date.now(), ok }
}

/** `true` si el lector está configurado y respondió en los últimos 30 s. */
export async function paperHeaderReaderAvailable(): Promise<boolean> {
  const { config } = await loadPaperReaderSettings()
  if (!config) return false
  if (availability && Date.now() - availability.checkedAt < AVAILABILITY_TTL_MS) return availability.ok
  availabilityCheck ??= paperReaderHealthy(config, AVAILABILITY_TIMEOUT_MS)
    .then((ok) => { rememberAvailability(ok); return ok })
    .finally(() => { availabilityCheck = null })
  return availabilityCheck
}

/** Olvida la última respuesta del lector (pruebas). */
export function forgetPaperReaderAvailability(): void {
  availability = null
  availabilityCheck = null
}

/**
 * Dispara la lectura en segundo plano si hay lector y nadie más la está
 * corriendo. Vuelve enseguida: la corrida sigue en un `after()` (el servidor la
 * espera en un apagado ordenado). Fuera de un request (scripts, pruebas) la
 * corrida sigue igual, sin `after()`.
 */
export function kickPaperHeaderReads(): void {
  // La configuración vive en la BD: se consulta ya dentro del segundo plano, y
  // sin lector encendido ni se pide el candado.
  const execution = Promise.resolve()
    .then(() => loadPaperReaderSettings())
    .then(({ config }) => config ? withCronLock(JOB_NAME, () => drainPaperHeaderReads(), { ledger: false }) : undefined)
    .then(() => undefined, (error: unknown) => { logger.error("[paper-header-reads] falló la corrida", error) })
  try {
    after(() => execution)
  } catch {
    // Fuera de un request `after()` lanza; la corrida ya está en marcha.
  }
}
