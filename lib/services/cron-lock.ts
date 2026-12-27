import { and, asc, desc, eq, gte, ne, sql } from "drizzle-orm"
import { after } from "next/server"
import { db } from "@/db"
import { cronRuns } from "@/db/schema"
import { nanoid } from "@/lib/id"
import { logger } from "@/lib/logger"

/** Un `detail` es para leerlo en una tabla, no para volcar un stack. */
const DETAIL_MAX = 500

/**
 * OBS-002 (auditoría 2026-09-14): abre la fila de la corrida. Si escribirla
 * falla, la corrida **sigue igual**: la bitácora es observabilidad, y una
 * observabilidad que puede tumbar el trabajo que observa es peor que ninguna.
 */
async function openRun(jobName: string): Promise<string | null> {
  const id = nanoid()
  try {
    await db.insert(cronRuns).values({ id, jobName })
    return id
  } catch (err) {
    logger.error(`[cron/${jobName}] no se pudo abrir la bitácora de corrida`, err)
    return null
  }
}

async function closeRun(
  id: string | null,
  startedAt: number,
  outcome: "success" | "skipped" | "failed",
  detail?: string,
): Promise<void> {
  if (!id) return
  try {
    await db.update(cronRuns).set({
      finishedAt: new Date().toISOString(),
      outcome,
      durationMs: Date.now() - startedAt,
      detail: detail?.slice(0, DETAIL_MAX) ?? null,
    }).where(eq(cronRuns.id, id))
  } catch (err) {
    logger.error("[cron] no se pudo cerrar la bitácora de corrida", err)
  }
}

/**
 * Envuelve `run` dejando constancia del desenlace. El error se vuelve a lanzar:
 * el contrato de cada ruta —salida HTTP y código de salida del runner— lo
 * decide la ruta, no esto.
 */
async function recorded<T>(
  jobName: string,
  run: () => Promise<T>,
): Promise<T> {
  const startedAt = Date.now()
  const runId = await openRun(jobName)
  try {
    const result = await run()
    await closeRun(runId, startedAt, "success")
    return result
  } catch (err) {
    await closeRun(runId, startedAt, "failed", err instanceof Error ? err.message : String(err))
    await alertCronFailure(jobName, err)
    throw err
  }
}

/**
 * PREV-I13: una corrida fallida de un cron de Prevención avisa por la
 * plataforma y por correo (una vez por job y por día; ver
 * `prevention-ops-alerts.ts`, que decide qué jobs cuentan). Import dinámico:
 * la bitácora no arrastra el correo a cada ruta que la usa. Igual que la
 * bitácora, el aviso nunca reemplaza al error original.
 */
async function alertCronFailure(jobName: string, err: unknown): Promise<void> {
  try {
    const { alertPreventionCronFailure } = await import("@/lib/services/prevention-ops-alerts")
    await alertPreventionCronFailure(jobName, err)
  } catch (alertErr) {
    logger.error(`[cron/${jobName}] no se pudo emitir la alerta de falla`, alertErr)
  }
}

/** Un disparo que se saltó porque otro estaba en curso también es información. */
async function recordSkip(jobName: string, reason: string): Promise<void> {
  const startedAt = Date.now()
  await closeRun(await openRun(jobName), startedAt, "skipped", reason)
}

export interface CronJobHealth {
  jobName: string
  lastStartedAt: string | null
  lastOutcome: string | null
  lastDurationMs: number | null
  lastDetail: string | null
}

/**
 * Última corrida conocida de cada job. Es la consulta que `OBS-002` echaba de
 * menos: sirve para responder «¿qué dejó de correr?» sin abrir veintiséis
 * pantallas.
 */
export async function getCronJobHealth(sinceDays = 30): Promise<CronJobHealth[]> {
  const since = new Date(Date.now() - sinceDays * 86_400_000).toISOString()
  const rows = await db
    .selectDistinctOn([cronRuns.jobName], {
      jobName: cronRuns.jobName,
      startedAt: cronRuns.startedAt,
      outcome: cronRuns.outcome,
      durationMs: cronRuns.durationMs,
      detail: cronRuns.detail,
    })
    .from(cronRuns)
    .where(gte(cronRuns.startedAt, since))
    .orderBy(cronRuns.jobName, desc(cronRuns.startedAt))

  return rows.map((row) => ({
    jobName: row.jobName,
    lastStartedAt: row.startedAt,
    lastOutcome: row.outcome,
    lastDurationMs: row.durationMs,
    lastDetail: row.detail,
  }))
}

/**
 * Lock de corrida para un cron, con `pg_try_advisory_lock`.
 *
 * Los jobs ya son idempotentes por CONTENIDO (`dedupeKey` de notificaciones,
 * `alertSentAt`, uniques de recordatorio), pero no por CORRIDA: dos disparos
 * solapados del scheduler leían ambos "todavía no notificado" antes de que
 * ninguno escribiera, y salía correo duplicado a prevencionistas y jefaturas,
 * además de contadores de recordatorio inflados en registros con valor legal.
 *
 * `try` y no `pg_advisory_lock`: si otra corrida está en curso, la segunda se
 * salta en vez de encolarse y agotar el timeout de la plataforma.
 *
 * ## Por qué se RESERVA una conexión
 *
 * `pg_try_advisory_lock` es un lock de SESIÓN: vive en la conexión que lo tomó
 * y sólo se suelta con `pg_advisory_unlock` EN ESA MISMA conexión, o cuando la
 * conexión se cierra. El pool tiene `max: 10`, así que un `db.execute` suelto
 * para el unlock puede caer en otra conexión: ahí Postgres devuelve `false` sin
 * lanzar, el `catch` no ve nada y el lock queda tomado hasta que `idle_timeout`
 * cierre la conexión original. El comentario anterior afirmaba que "el lock cae
 * al devolver la conexión al pool" — eso no existe en Postgres.
 *
 * `reserve()` saca una conexión del pool y la devuelve recién en `release()`,
 * así que lock y unlock comparten sesión por construcción.
 *
 * ## `ledger: false`
 *
 * Para un disparo que NO es el cron pero comparte su lock (el refresco en vivo
 * de Monitoreo GPS usa el de `fleet-onway-sync` para no navegar el portal
 * mientras el cron lee el detalle). No escribe en `cron_runs`: esa bitácora
 * responde si el planificador sigue invocando el cron, y un refresco por
 * minuto la llenaría de corridas que no son suyas.
 */
export async function withCronLock<T>(
  jobName: string,
  run: () => Promise<T>,
  options: { ledger?: boolean } = {},
): Promise<T | { skipped: true; reason: string }> {
  const key = `cron:${jobName}`
  const ledger = options.ledger ?? true
  const client = db.$client as unknown as {
    reserve?: () => Promise<{
      unsafe: (query: string, params?: unknown[]) => Promise<unknown>
      release: () => void
    }>
  }

  // Sin `reserve` (PGlite en pruebas, o un driver distinto) se cae al camino
  // anterior: menos garantía, pero el job igual corre.
  if (typeof client?.reserve !== "function") return runWithPooledLock(key, jobName, run, ledger)

  const connection = await client.reserve()
  try {
    const rows = await connection.unsafe("SELECT pg_try_advisory_lock(hashtext($1)) AS locked", [key]) as Array<{ locked: boolean }>
    if (!rows?.[0]?.locked) return await skipLockedRun(jobName, ledger)
    try {
      return ledger ? await recorded(jobName, run) : await run()
    } finally {
      // Mismo `connection`, así que el unlock no puede fallar por conexión
      // equivocada. Si aun así devuelve false, se registra: es una señal real.
      const unlocked = await connection.unsafe("SELECT pg_advisory_unlock(hashtext($1)) AS unlocked", [key])
        .then((result) => (result as Array<{ unlocked: boolean }>)?.[0]?.unlocked ?? false)
        .catch(() => false)
      if (!unlocked) logger.error(`[cron/${jobName}] no se pudo liberar el lock de corrida`)
    }
  } finally {
    connection.release()
  }
}

/** Lock tomado: el disparo se salta. Fuera de la bitácora no se avisa, porque solaparse es lo esperado. */
async function skipLockedRun(jobName: string, ledger: boolean): Promise<{ skipped: true; reason: string }> {
  if (ledger) {
    logger.warn(`[cron/${jobName}] otra corrida está en curso; se omite este disparo`)
    await recordSkip(jobName, "otra corrida en curso")
  }
  return { skipped: true, reason: "another run in progress" }
}

/** Camino sin conexión reservada. Ver el docblock: el unlock es best-effort. */
async function runWithPooledLock<T>(
  key: string,
  jobName: string,
  run: () => Promise<T>,
  ledger: boolean,
): Promise<T | { skipped: true; reason: string }> {
  const [acquired] = await db
    .execute<{ locked: boolean }>(sql`SELECT pg_try_advisory_lock(hashtext(${key})) AS locked`)
    .then((result) => (result as unknown as { rows: Array<{ locked: boolean }> }).rows ?? [])

  if (!acquired?.locked) return skipLockedRun(jobName, ledger)

  try {
    return ledger ? await recorded(jobName, run) : await run()
  } finally {
    await db.execute(sql`SELECT pg_advisory_unlock(hashtext(${key}))`).catch(() => {})
  }
}

/**
 * Si alguien tiene tomado ahora el lock de `jobName`. Es lo único que distingue
 * una corrida viva de una fila `running` de `cron_runs` que quedó abierta porque
 * el proceso murió a mitad.
 *
 * Lo mira en `pg_locks`, sin pedirlo. Preguntar tomándolo, aunque fuera un
 * instante, le respondía «en curso» a otra página que preguntaba a la vez, y le
 * hacía saltarse la corrida a quien justo partía.
 */
export async function isCronJobRunning(jobName: string): Promise<boolean> {
  const key = `cron:${jobName}`
  // Un lock de una sola llave de 64 bits queda partido: la mitad alta en `classid` y la baja en `objid`.
  const result = await db.execute(sql`
    SELECT 1 AS held FROM pg_locks
    WHERE locktype = 'advisory' AND objsubid = 1 AND granted
      AND database = (SELECT oid FROM pg_database WHERE datname = current_database())
      AND ((classid::bigint << 32) | objid::bigint) = hashtext(${key})::bigint
    LIMIT 1`)
  // postgres-js devuelve las filas como arreglo; PGlite, en `rows`.
  const rows = Array.isArray(result) ? result : (result as unknown as { rows?: unknown[] }).rows ?? []
  return rows.length > 0
}

/**
 * La primera corrida REAL de `jobName` iniciada en `since` o después: la que tomó
 * el lock. Los disparos que se saltaron mientras corría (otro clic, el cron
 * programado) dejan filas `skipped` más nuevas que no dicen nada de ella.
 */
export async function getCronRunSince(jobName: string, since: string) {
  const [row] = await db
    .select({ startedAt: cronRuns.startedAt, finishedAt: cronRuns.finishedAt, outcome: cronRuns.outcome, detail: cronRuns.detail })
    .from(cronRuns)
    .where(and(eq(cronRuns.jobName, jobName), gte(cronRuns.startedAt, since), ne(cronRuns.outcome, "skipped")))
    .orderBy(asc(cronRuns.startedAt))
    .limit(1)
  return row ?? null
}

/**
 * Arranca `run` bajo el lock de `jobName` y vuelve apenas el lock queda tomado,
 * sin esperar a que termine. Es para los botones que disparan una corrida larga:
 * detrás de Cloudflare una petición que no responde en ~100 s se corta (524), y
 * el navegador daba la corrida por perdida aunque el servidor la terminara. El
 * lock y la bitácora (`cron_runs`) son los mismos de la corrida programada, así
 * que el botón y el cron no se pisan. `after()` deja la corrida como trabajo
 * pendiente: un apagado ordenado del servidor la espera antes de salir.
 */
export async function startCronJobInBackground(jobName: string, run: () => Promise<unknown>): Promise<"started" | "busy"> {
  let markStarted: () => void = () => {}
  const started = new Promise<"started">((resolve) => { markStarted = () => resolve("started") })
  const execution = withCronLock(jobName, async () => {
    markStarted()
    return run()
  })
  const first = await Promise.race([
    started,
    execution.then((outcome) => (typeof outcome === "object" && outcome !== null && "skipped" in outcome ? "busy" as const : "started" as const)),
  ])
  if (first === "busy") return first
  const settled = execution.then(
    () => undefined,
    (error: unknown) => { logger.error(`[cron/${jobName}] falló la corrida iniciada a mano`, error) },
  )
  try {
    after(() => settled)
  } catch {
    // Fuera de un request (scripts, pruebas) `after()` lanza; la corrida sigue
    // igual porque `execution` ya está en marcha.
  }
  return first
}
