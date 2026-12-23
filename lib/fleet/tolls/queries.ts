import { and, desc, eq, gte, inArray, lt, sql } from "drizzle-orm"
import { db } from "@/db"
import { systemSettings, tollQueries } from "@/db/schema"
import { nanoid } from "@/lib/id"
import { addDaysToPlainDate, chileHour, todayInChile } from "@/lib/utils"
import { reception } from "./lots"
import { operators } from "./options"
import { credentialDates, readTollAccess } from "./settings"

export type TollQuery = typeof tollQueries.$inferSelect

/** Marca de vida del servicio `peajes`, el único que atiende la cola. */
const workerKey = "fleet.tolls.worker"
/** El servicio late cada 30 s, pero resolver un CAPTCHA lo ocupa unos minutos. Pasado esto, está caído. */
const SILENT_MS = 10 * 60_000

const MAX_AUTO_PER_MONTH = 10
/** Fallas seguidas de una cuenta tras las que la consulta automática espera una mano. */
const MAX_FAILURES = 3

const ago = (ms: number) => new Date(Date.now() - ms).toISOString()

/** Pone consultas en la cola. La que ya está pendiente o en curso no se repite. */
export async function enqueueQueries(items: { account: string; month: string }[], author: string | null): Promise<number> {
  if (!items.length) return 0
  const added = await db
    .insert(tollQueries)
    .values(items.map((item) => ({ id: nanoid(), author, ...item })))
    .onConflictDoNothing()
    .returning({ id: tollQueries.id })
  return added.length
}

/** Cierra lo que quedó a medias y toma la consulta más antigua, si no hay otra en curso. */
export async function claimQuery(): Promise<TollQuery | null> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(431934)`)
    const now = new Date().toISOString()
    await tx
      .update(tollQueries)
      .set({ status: "failed", finishedAt: now, error: "La consulta se interrumpió antes de terminar." })
      .where(and(eq(tollQueries.status, "running"), lt(tollQueries.heartbeatAt, ago(SILENT_MS))))
    const [busy] = await tx.select({ id: tollQueries.id }).from(tollQueries).where(eq(tollQueries.status, "running")).limit(1)
    if (busy) return null
    const [next] = await tx
      .select({ id: tollQueries.id })
      .from(tollQueries)
      .where(eq(tollQueries.status, "pending"))
      // Lo pedido por una persona pasa antes que lo automático.
      .orderBy(sql`${tollQueries.author} is null`, tollQueries.createdAt, tollQueries.account, desc(tollQueries.month))
      .limit(1)
    if (!next) return null
    const [claimed] = await tx
      .update(tollQueries)
      .set({ status: "running", startedAt: now, heartbeatAt: now })
      .where(eq(tollQueries.id, next.id))
      .returning()
    return claimed ?? null
  })
}

/** Late por el servicio y, si hay una, por la consulta en curso. */
export async function beat(queryId?: string) {
  const now = new Date().toISOString()
  await db
    .insert(systemSettings)
    .values({ key: workerKey, value: now, updatedAt: now })
    .onConflictDoUpdate({ target: systemSettings.key, set: { value: now, updatedAt: now } })
  if (queryId)
    await db.update(tollQueries).set({ heartbeatAt: now }).where(and(eq(tollQueries.id, queryId), eq(tollQueries.status, "running")))
}

export type QueryOutcome = Pick<TollQuery, "coverage" | "passes" | "error" | "notices" | "repeated">

export async function finishQuery(id: string, outcome: QueryOutcome) {
  await db
    .update(tollQueries)
    .set({ ...outcome, status: outcome.error ? "failed" : "done", finishedAt: new Date().toISOString() })
    .where(and(eq(tollQueries.id, id), eq(tollQueries.status, "running")))
}

/** El servicio se apaga con una consulta a medias (un deploy): vuelve a la cola en vez de perderse. */
export async function releaseQuery(id: string) {
  await db
    .update(tollQueries)
    .set({ status: "pending", startedAt: null, heartbeatAt: null })
    .where(and(eq(tollQueries.id, id), eq(tollQueries.status, "running")))
}

/** Si el ingreso no pasó, insistir con los demás meses sólo arriesga bloquear la cuenta. */
export async function dropPending(account: string, reason: string) {
  await db
    .update(tollQueries)
    .set({ status: "failed", finishedAt: new Date().toISOString(), error: reason })
    .where(and(eq(tollQueries.account, account), eq(tollQueries.status, "pending")))
}

/**
 * Meses cerrados de un año que faltan por cerrar, sólo de cuentas con clave guardada. Un mes traído
 * por archivo completo también cuenta como recibido: no hay que volver a pedirlo.
 */
export async function missingMonths(year: string, today = todayInChile()): Promise<{ account: string; month: string }[]> {
  const [{ credentials }, cells] = await Promise.all([readTollAccess(), reception(year, false)])
  const missing: { account: string; month: string }[] = []
  for (let n = 12; n >= 1; n--) {
    const month = year + "-" + String(n).padStart(2, "0")
    if (month >= today.slice(0, 7)) continue
    for (const account of Object.keys(operators)) {
      const cell = cells[month + account]
      if (credentials.has(account) && (!cell || cell.state === "incompleta")) missing.push({ account, month })
    }
  }
  return missing
}

/**
 * Consulta automática del mes anterior: desde el día 2 a las 7:00 de Chile, un intento diario por
 * cuenta hasta cerrarla. Se detiene tras tres fallas seguidas hasta que alguien la pida a mano con
 * éxito o cambie la clave: insistir con un acceso rechazado puede bloquear la cuenta.
 */
export async function enqueueAutomatic(now = new Date()): Promise<number> {
  const today = todayInChile(now)
  if (Number(today.slice(8)) < 2 || chileHour(now) < 7) return 0
  const { auto, credentials } = await readTollAccess()
  if (!auto || !credentials.size) return 0

  const month = addDaysToPlainDate(today.slice(0, 8) + "01", -1).slice(0, 7)
  const accounts = [...credentials.keys()]
  const [cells, since, history] = await Promise.all([
    reception(month.slice(0, 4), false),
    credentialDates(),
    db
      .select()
      .from(tollQueries)
      .where(and(inArray(tollQueries.account, accounts), gte(tollQueries.createdAt, new Date(now.getTime() - 60 * 86_400_000).toISOString())))
      .orderBy(desc(tollQueries.createdAt)),
  ])
  const due = accounts.filter((account) => {
    if (cells[month + account]?.official) return false
    const own = history.filter((q) => q.account === account)
    if (own.some((q) => q.month === month && todayInChile(q.createdAt) === today)) return false
    if (own.filter((q) => q.month === month && !q.author).length >= MAX_AUTO_PER_MONTH) return false
    const saved = Date.parse(since.get(account) ?? "")
    const recent = own.filter((q) => q.finishedAt && !(Date.parse(q.createdAt) < saved)).slice(0, MAX_FAILURES)
    return recent.length < MAX_FAILURES || recent.some((q) => q.status !== "failed")
  })
  return enqueueQueries(due.map((account) => ({ account, month })), null)
}

export type QueryRow = Pick<TollQuery, "id" | "account" | "month" | "status" | "coverage" | "error" | "notices" | "repeated"> & {
  at: string
}

/** Última consulta de cada cuenta y mes de un año, y si el servicio que las atiende responde. */
export async function queryBoard(year: string): Promise<{ queries: QueryRow[]; workerAlive: boolean }> {
  const [rows, [worker]] = await Promise.all([
    db
      .selectDistinctOn([tollQueries.month, tollQueries.account])
      .from(tollQueries)
      .where(and(gte(tollQueries.month, year + "-01"), lt(tollQueries.month, year + "-99")))
      .orderBy(desc(tollQueries.month), tollQueries.account, desc(tollQueries.createdAt)),
    db.select({ value: systemSettings.value }).from(systemSettings).where(eq(systemSettings.key, workerKey)),
  ])
  return {
    queries: rows.map((q) => ({
      id: q.id,
      account: q.account,
      month: q.month,
      status: q.status,
      coverage: q.coverage,
      error: q.error,
      notices: q.notices,
      repeated: q.repeated,
      at: q.finishedAt ?? q.startedAt ?? q.createdAt,
    })),
    workerAlive: Boolean(worker) && Date.now() - Date.parse(worker!.value) < SILENT_MS,
  }
}

/** Consultas terminadas hace más de `days`, para borrar sus descargas. */
export async function finishedBefore(days: number, ids: string[]): Promise<string[]> {
  if (!ids.length) return []
  const rows = await db
    .select({ id: tollQueries.id })
    .from(tollQueries)
    .where(and(inArray(tollQueries.id, ids), lt(tollQueries.finishedAt, ago(days * 86_400_000))))
  return rows.map((row) => row.id)
}
