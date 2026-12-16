import { and, asc, eq, or, sql, type SQL } from "drizzle-orm"
import { after } from "next/server"
import { db } from "@/db"
import { preventionInspectionIntakePages } from "@/db/schema"
import { withCronLock } from "@/lib/services/cron-lock"
import { FIELD_INK_THRESHOLD } from "@/lib/services/inspection-forms/header-fields"
import { preparePageCrops } from "@/lib/services/inspection-forms/prepare-page"
import {
  HEADER_FIELDS,
  HEADER_READ_MAX_ATTEMPTS,
  HEADER_READ_STALE_MINUTES,
  HEADER_READER_VERSION,
  type HeaderField,
  type PaperHeaderRead,
} from "@/lib/services/inspection-forms/header-read"
import { DETAIL_READER_VERSION, type DetailInk, type PaperDetailRead } from "@/lib/services/inspection-forms/detail-read"
import type { PaperInkPresence } from "@/lib/services/inspection-forms/paper-read"
import {
  PaperReaderError,
  paperReaderHealthy,
  transcribeDetailMosaic,
  transcribeHeaderMosaic,
} from "@/lib/services/inspection-forms/paper-reader-client"
import { loadPaperReaderSettings, type PaperReaderConfig } from "@/lib/services/inspection-forms/paper-reader-settings"
import { readBuffer } from "@/lib/storage/helpers"
import { resolveInspectionEvidenceFile } from "@/lib/storage/config"
import { logger } from "@/lib/logger"

/* ── Lectura de lo manuscrito, en segundo plano (2026-12-10) ─────────────────
 * Una página tarda ~20 s en el lector local, así que no se lee en la subida:
 * la subida deja la página PENDIENTE y esto la lee después, de a una (el
 * servidor del modelo atiende una petición a la vez). Son dos lecturas por
 * página, cada una con su mosaico y su estado:
 *
 *   - `extraction.header`: fecha, equipo, turno y horómetros (la medida del
 *     2026-12-10, sin cambios);
 *   - `extraction.detail` (2026-12-16): operador, área, control de mantención,
 *     observaciones y lo solucionado durante el turno.
 *
 * La propuesta para el formulario se arma al abrir la revisión
 * (`suggestFromHeader`, `suggestFromDetail`), porque depende de la flota, de los
 * horómetros conocidos y de los operadores de la faena de ese momento.
 *
 * Quién la dispara: la subida (`after()` de la ruta) y la cola y la revisión al
 * abrirse, por si el lector estaba caído al subir. Al terminar cada página, las
 * limpias se registran solas (`paper-intake-auto-register.ts`, 2026-12-16). Un candado de Postgres
 * (`withCronLock`, sin bitácora) deja una sola corrida a la vez en todo el
 * servidor; cada página se toma con `FOR UPDATE SKIP LOCKED`. Las páginas que ya
 * tenían el encabezado leído antes del detalle se toman igual: sólo se les lee
 * lo que falta.
 */

const JOB_NAME = "paper-header-reads"
/** Una lectura que quedó «leyendo» más que esto murió con el proceso: se vuelve a tomar. */
const STALE_READING_MINUTES = HEADER_READ_STALE_MINUTES
/** Espera antes de reintentar una página que falló. */
const RETRY_AFTER_MINUTES = 5
/** Veces que una lectura vuelve a la cola sin gastar intento porque el proveedor externo no atendía. */
const MAX_DEFERRALS = 3

type PartKey = "header" | "detail"
type PartJson = PaperHeaderRead | PaperDetailRead

const PART_VERSION: Record<PartKey, string> = { header: HEADER_READER_VERSION, detail: DETAIL_READER_VERSION }
const PART_PATH: Record<PartKey, SQL> = { header: sql.raw(`'{header}'`), detail: sql.raw(`'{detail}'`) }
const PART_KEY: Record<PartKey, SQL> = { header: sql.raw(`'header'`), detail: sql.raw(`'detail'`) }
const AUTO_REGISTER_KEY = sql.raw(`'autoRegister'::text`)

function partState(key: PartKey, previous: Partial<PartJson> | null, patch: Partial<PartJson>): PartJson {
  return {
    readerVersion: PART_VERSION[key],
    attempts: previous?.attempts ?? 0,
    status: "queued",
    ...previous,
    ...patch,
    updatedAt: new Date().toISOString(),
  } as PartJson
}

async function writePart(pageId: string, key: PartKey, value: PartJson, options: { resetAutoRegister?: boolean } = {}): Promise<void> {
  // Sólo esa clave: el resto de la lectura (marcas, folio, la otra parte) no se toca. Una lectura nueva
  // borra lo que decidió el registro automático: se vuelve a decidir con lo recién leído.
  const updated = sql`jsonb_set(${preventionInspectionIntakePages.extraction}, ${PART_PATH[key]}, ${JSON.stringify(value)}::jsonb)`
  await db.update(preventionInspectionIntakePages)
    .set({ extraction: options.resetAutoRegister ? sql`(${updated}) - ${AUTO_REGISTER_KEY}` : updated })
    .where(eq(preventionInspectionIntakePages.id, pageId))
}

/** Condición SQL: la parte `key` de la página espera lectura (o reintento). */
function needsRead(key: PartKey): SQL {
  const part = sql`${preventionInspectionIntakePages.extraction}->${PART_KEY[key]}`
  return sql`(
    ${part} IS NULL
    OR ${part}->>'status' = 'queued'
    OR (
      ${part}->>'status' IN ('reading', 'failed')
      AND coalesce((${part}->>'attempts')::int, 0) < ${HEADER_READ_MAX_ATTEMPTS}
      AND (${part}->>'updatedAt')::timestamptz < now() - CASE
        WHEN ${part}->>'status' = 'reading'
          THEN ${sql.raw(`interval '${STALE_READING_MINUTES} minutes'`)}
        ELSE ${sql.raw(`interval '${RETRY_AFTER_MINUTES} minutes'`)}
      END
    )
  )`
}

interface ClaimedPage {
  id: string
  path: string
  /** La parte tomada («leyendo», con el intento sumado); `null` si esa parte no hacía falta. */
  header: PartJson | null
  detail: PartJson | null
  /** La tinta que midió la subida (control, observaciones, solucionado), para filtrar lo leído del detalle. */
  ink: PaperInkPresence | null
}

/** Toma la próxima página con algo por leer y marca «leyendo» lo que se le va a leer (suma un intento a cada parte). */
async function claimNextPage(): Promise<ClaimedPage | null> {
  return db.transaction(async (tx) => {
    const [row] = await tx.select({
      id: preventionInspectionIntakePages.id,
      path: preventionInspectionIntakePages.path,
      header: sql<Partial<PaperHeaderRead> | null>`${preventionInspectionIntakePages.extraction}->'header'`,
      detail: sql<Partial<PaperDetailRead> | null>`${preventionInspectionIntakePages.extraction}->'detail'`,
      ink: sql<PaperInkPresence | null>`${preventionInspectionIntakePages.extraction}->'ink'`,
      needsHeader: sql<boolean>`${needsRead("header")}`,
      needsDetail: sql<boolean>`${needsRead("detail")}`,
    })
      .from(preventionInspectionIntakePages)
      .where(and(eq(preventionInspectionIntakePages.status, "pending"), or(needsRead("header"), needsRead("detail"))))
      .orderBy(asc(preventionInspectionIntakePages.createdAt), asc(preventionInspectionIntakePages.id))
      .limit(1)
      .for("update", { skipLocked: true })
    if (!row) return null
    const take = (key: PartKey, previous: Partial<PartJson> | null) =>
      partState(key, previous, { status: "reading", attempts: (previous?.attempts ?? 0) + 1, error: null })
    const header = row.needsHeader ? take("header", row.header) : null
    const detail = row.needsDetail ? take("detail", row.detail) : null
    let extraction: SQL = sql`${preventionInspectionIntakePages.extraction}`
    if (header) extraction = sql`jsonb_set(${extraction}, ${PART_PATH.header}, ${JSON.stringify(header)}::jsonb)`
    if (detail) extraction = sql`jsonb_set(${extraction}, ${PART_PATH.detail}, ${JSON.stringify(detail)}::jsonb)`
    await tx.update(preventionInspectionIntakePages).set({ extraction }).where(eq(preventionInspectionIntakePages.id, row.id))
    return { id: row.id, path: row.path, header, detail, ink: row.ink }
  })
}

type PartOutcome = "done" | "failed" | "unavailable"

/** Una lectura tomada que no se intentó (el proveedor dejó de atender a mitad de la página): vuelve a la cola tal cual. */
async function releasePart(pageId: string, key: PartKey, part: PartJson): Promise<void> {
  await writePart(pageId, key, partState(key, part, { status: "queued", attempts: Math.max(0, part.attempts - 1) }))
    .catch((error) => logger.error("[paper-header-reads] no se pudo devolver la lectura a la cola", error))
}

/** Falla de la página entera (sin tabla, sin archivo): marca fallada cada parte tomada. */
async function failParts(page: ClaimedPage, error: string, final: boolean): Promise<void> {
  for (const key of ["header", "detail"] as const) {
    const part = page[key]
    if (!part) continue
    await writePart(page.id, key, partState(key, part, { status: "failed", error, ...(final ? { attempts: HEADER_READ_MAX_ATTEMPTS } : {}) }))
      .catch((writeError) => logger.error("[paper-header-reads] no se pudo guardar la falla", writeError))
  }
}

/**
 * Transcribe una parte y guarda el resultado. Nunca lanza. `unavailable`: el
 * proveedor no atendía (red, 429, 5xx); la parte vuelve a la cola con el intento
 * devuelto, con tope para que una página no trabe la cola para siempre.
 */
async function readPart(
  config: PaperReaderConfig,
  page: ClaimedPage,
  key: PartKey,
  part: PartJson,
  read: () => Promise<{ raw: PartJson["raw"]; ink: PartJson["ink"]; model: string | null; ms: number }>,
): Promise<PartOutcome> {
  try {
    const { raw, ink, model, ms } = await read()
    await writePart(page.id, key, partState(key, part, { status: "done", raw, ink, provider: config.provider, model, ms, error: null } as Partial<PartJson>), { resetAutoRegister: true })
    return "done"
  } catch (error) {
    const deferred = part.deferred ?? 0
    if (error instanceof PaperReaderError && error.transient && deferred < MAX_DEFERRALS) {
      logger.warn("[paper-header-reads] el lector no atendió; la lectura vuelve a la cola", { pageId: page.id, part: key, error: error.message })
      await writePart(page.id, key, partState(key, part, {
        status: "queued", attempts: Math.max(0, part.attempts - 1), deferred: deferred + 1, error: error.message.slice(0, 200),
      })).catch((writeError) => logger.error("[paper-header-reads] no se pudo devolver la lectura a la cola", writeError))
      return "unavailable"
    }
    logger.warn("[paper-header-reads] no se pudo leer la página", { pageId: page.id, part: key, error: error instanceof Error ? error.message : String(error) })
    await writePart(page.id, key, partState(key, part, {
      status: "failed", error: error instanceof Error ? error.message.slice(0, 200) : "Error desconocido",
    })).catch((writeError) => logger.error("[paper-header-reads] no se pudo guardar la falla", writeError))
    return "failed"
  }
}

/**
 * Lee lo que se tomó de una página y guarda el resultado. Nunca lanza: una
 * página que falla no frena la cola. `unavailable`: el proveedor dejó de atender;
 * lo que faltaba de la página vuelve a la cola y la corrida para.
 */
async function readClaimedPage(config: PaperReaderConfig, page: ClaimedPage): Promise<PartOutcome> {
  let prepared: Awaited<ReturnType<typeof preparePageCrops>>
  try {
    const absolute = resolveInspectionEvidenceFile(page.path)
    if (!absolute) throw new Error("Ruta de la página inválida.")
    prepared = await preparePageCrops(await readBuffer(absolute), { header: Boolean(page.header), detail: Boolean(page.detail) })
  } catch (error) {
    logger.warn("[paper-header-reads] no se pudo preparar la página", { pageId: page.id, error: error instanceof Error ? error.message : String(error) })
    await failParts(page, error instanceof Error ? error.message.slice(0, 200) : "Error desconocido", false)
    return "failed"
  }
  if (!prepared) {
    // Sin tabla no hay encabezado ni detalle que ubicar: reintentar no cambia nada.
    await failParts(page, "No se reconoció la tabla de la página.", true)
    return "failed"
  }

  const outcomes: PartOutcome[] = []
  if (page.header) {
    const header = prepared.header
    outcomes.push(header
      ? await readPart(config, page, "header", page.header, async () => {
        const ink = Object.fromEntries(HEADER_FIELDS.map((field) => [field, header.ink[field] >= FIELD_INK_THRESHOLD])) as Record<HeaderField, boolean>
        const { values, model, ms } = await transcribeHeaderMosaic(config, header.mosaic)
        return { raw: values, ink, model, ms }
      })
      : "failed")
  }
  if (page.detail) {
    const detail = prepared.detail
    if (outcomes.includes("unavailable")) {
      await releasePart(page.id, "detail", page.detail)
    } else {
      outcomes.push(detail
        ? await readPart(config, page, "detail", page.detail, async () => {
          const ink: DetailInk = {
            ...detail.ink,
            control: page.ink?.controlMantencion ?? null,
            observaciones: page.ink?.observaciones ?? null,
            solucionado: page.ink?.solucionado ?? null,
          }
          const { values, model, ms } = await transcribeDetailMosaic(config, detail.mosaic)
          return { raw: values, ink, model, ms }
        })
        : "failed")
    }
  }
  if (outcomes.includes("unavailable")) return "unavailable"
  return outcomes.includes("failed") ? "failed" : "done"
}

export interface DrainResult {
  /** Páginas leídas por completo en esta corrida. */
  read: number
  /** Páginas con alguna lectura fallada. */
  failed: number
  /** Páginas limpias que se registraron solas (las recién leídas y las que esperaban decisión). */
  registered: number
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
  if (!config) return { read: 0, failed: 0, registered: 0, skipped: "disabled" }
  const healthy = await paperReaderHealthy(config)
  rememberAvailability(healthy)
  if (!healthy) return { read: 0, failed: 0, registered: 0, skipped: "unavailable" }
  const deadline = Date.now() + (options.deadlineMs ?? 30 * 60_000)
  const result: DrainResult = { read: 0, failed: 0, registered: 0 }
  while (Date.now() < deadline) {
    const page = await claimNextPage()
    if (!page) break
    const outcome = await readClaimedPage(config, page)
    if (outcome === "unavailable") {
      rememberAvailability(false)
      result.skipped = "unavailable"
      break
    }
    if (outcome === "done") {
      result.read++
      // Recién leída: si quedó limpia, se registra sola ahora y la cola ya la muestra registrada.
      result.registered += await registerCleanPages([page.id])
    } else {
      result.failed++
    }
  }
  // Las leídas en otra corrida o antes de encender el registro automático, que siguen sin decisión.
  if (result.skipped !== "unavailable") result.registered += await registerCleanPages()
  if (result.read + result.failed + result.registered > 0) logger.info("[paper-header-reads] corrida", result)
  return result
}

/**
 * El registro automático de las páginas limpias. Vive en `paper-intake-auto-register.ts`, que
 * importa `paper-intake.ts`, que a su vez dispara esta corrida: se importa al usarlo para no cerrar
 * un ciclo entre módulos. Nunca lanza: si falla, las páginas quedan para revisar como siempre.
 */
async function registerCleanPages(pageIds?: string[]): Promise<number> {
  try {
    const { autoRegisterReadPages } = await import("./paper-intake-auto-register")
    return (await autoRegisterReadPages(pageIds ? { pageIds } : {})).registered
  } catch (error) {
    logger.error("[paper-header-reads] falló el registro automático de las páginas limpias", error)
    return 0
  }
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
