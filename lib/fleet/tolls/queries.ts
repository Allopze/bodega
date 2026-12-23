import { and, desc, eq, gte, inArray, lt, sql } from "drizzle-orm"
import { db } from "@/db"
import { systemSettings, tollQueries, tollQueryShots } from "@/db/schema"
import { nanoid } from "@/lib/id"
import { addDaysToPlainDate, chileHour, todayInChile } from "@/lib/utils"
import type { ActionState } from "@/lib/validation/masters"
import { reception } from "./lots"
import { operators } from "./options"
import { credentialDates, readTollAccess } from "./settings"

export type TollQuery = typeof tollQueries.$inferSelect

/** Marca de vida del servicio `peajes`, el único que atiende la cola. */
export const workerKey = "fleet.tolls.worker"
/** El servicio late cada 10 s, pero resolver un CAPTCHA lo ocupa unos minutos. Pasado esto, está caído. */
export const SILENT_MS = 10 * 60_000

const MAX_AUTO_PER_MONTH = 10
/** Fallas seguidas de una cuenta tras las que la consulta automática espera una mano. */
const MAX_FAILURES = 3
/** Una consulta larga deja unos 60 pasos; el tope sólo evita que una que se repite llene la fila. */
const MAX_STEPS = 300
const SHOT_DAYS = 30

const ago = (ms: number) => new Date(Date.now() - ms).toISOString()

/** Pone consultas en la cola; sin mes, sólo se prueba el ingreso. La que ya está pendiente o en curso no se repite. */
export async function enqueueQueries(items: { account: string; month: string | null }[], author: string | null): Promise<number> {
  if (!items.length) return 0
  const added = await db
    .insert(tollQueries)
    .values(items.map((item) => ({ id: nanoid(), author, ...item })))
    .onConflictDoNothing()
    .returning({ id: tollQueries.id })
  return added.length
}

/** Pide entrar al portal y salir, sin leer cobros: dice si la clave guardada sirve. */
export async function enqueueLogin(account: string, author: string): Promise<ActionState> {
  if (!(await readTollAccess()).credentials.has(account)) return { ok: false, message: "Guarda primero el usuario y la clave." }
  const added = await enqueueQueries([{ account, month: null }], author)
  return added ? { ok: true, message: "Prueba de ingreso en cola." } : { ok: true, unchanged: true, message: "La prueba ya estaba en la cola." }
}

/** Cierra lo que quedó a medias y toma la consulta más antigua, si no hay otra en curso. */
export async function claimQuery(): Promise<TollQuery | null> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(431934)`)
    const now = new Date().toISOString()
    await tx
      .update(tollQueries)
      .set({
        status: sql`case when ${tollQueries.cancelRequestedAt} is null then 'failed' else 'cancelled' end`,
        finishedAt: now,
        error: sql`case when ${tollQueries.cancelRequestedAt} is null then 'La consulta se interrumpió antes de terminar.' end`,
      })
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

/** Late por el servicio y, si hay una, por la consulta en curso. Dice si alguien pidió detenerla. */
export async function beat(queryId?: string): Promise<{ cancelled: boolean }> {
  const now = new Date().toISOString()
  await db
    .insert(systemSettings)
    .values({ key: workerKey, value: now, updatedAt: now })
    .onConflictDoUpdate({ target: systemSettings.key, set: { value: now, updatedAt: now } })
  if (!queryId) return { cancelled: false }
  const [row] = await db
    .update(tollQueries)
    .set({ heartbeatAt: now })
    .where(and(eq(tollQueries.id, queryId), eq(tollQueries.status, "running")))
    .returning({ cancelRequestedAt: tollQueries.cancelRequestedAt })
  return { cancelled: Boolean(row?.cancelRequestedAt) }
}

/** Deja constancia de lo que va haciendo el servicio. */
export async function addStep(id: string, text: string) {
  const step = JSON.stringify([{ at: new Date().toISOString(), text: text.slice(0, 300) }])
  await db
    .update(tollQueries)
    .set({ steps: sql`${tollQueries.steps} || ${step}::jsonb` })
    .where(and(eq(tollQueries.id, id), sql`jsonb_array_length(${tollQueries.steps}) < ${MAX_STEPS}`))
}

export async function saveShot(queryId: string, image: Buffer) {
  const value = { image: image.toString("base64") }
  await db.insert(tollQueryShots).values({ queryId, ...value }).onConflictDoUpdate({ target: tollQueryShots.queryId, set: value })
}

export async function readShot(queryId: string): Promise<Buffer | null> {
  const [row] = await db.select({ image: tollQueryShots.image }).from(tollQueryShots).where(eq(tollQueryShots.queryId, queryId))
  return row ? Buffer.from(row.image, "base64") : null
}

export async function pruneShots() {
  await db.delete(tollQueryShots).where(lt(tollQueryShots.createdAt, ago(SHOT_DAYS * 86_400_000)))
}

export type QueryOutcome = Pick<TollQuery, "coverage" | "passes" | "error" | "notices" | "repeated">
export const NOTHING: QueryOutcome = { coverage: null, passes: null, error: null, notices: [], repeated: [] }

export async function finishQuery(id: string, outcome: QueryOutcome) {
  await db
    .update(tollQueries)
    .set({ ...outcome, status: outcome.error ? "failed" : "done", finishedAt: new Date().toISOString() })
    .where(and(eq(tollQueries.id, id), eq(tollQueries.status, "running")))
}

/** El servicio ya cerró el navegador de una consulta que alguien pidió detener. */
export async function closeCancelled(id: string) {
  await db
    .update(tollQueries)
    .set({ ...NOTHING, status: "cancelled", finishedAt: new Date().toISOString() })
    .where(and(eq(tollQueries.id, id), eq(tollQueries.status, "running")))
}

/**
 * Detiene una consulta. La que espera se cancela en el acto; la que corre, cuando el servicio lo
 * vea en su próximo latido. Devuelve `null` si ya había terminado.
 */
export async function cancelQuery(id: string): Promise<"cancelled" | "stopping" | null> {
  const now = new Date().toISOString()
  const [waiting] = await db
    .update(tollQueries)
    .set({ status: "cancelled", finishedAt: now })
    .where(and(eq(tollQueries.id, id), eq(tollQueries.status, "pending")))
    .returning({ id: tollQueries.id })
  if (waiting) return "cancelled"
  const [running] = await db
    .update(tollQueries)
    .set({ cancelRequestedAt: now })
    .where(and(eq(tollQueries.id, id), eq(tollQueries.status, "running")))
    .returning({ id: tollQueries.id })
  return running ? "stopping" : null
}

/** Saca de la cola todo lo que espera, de una cuenta o de todas. */
export async function cancelPending(account?: string): Promise<number> {
  const rows = await db
    .update(tollQueries)
    .set({ status: "cancelled", finishedAt: new Date().toISOString() })
    .where(and(eq(tollQueries.status, "pending"), account ? eq(tollQueries.account, account) : undefined))
    .returning({ id: tollQueries.id })
  return rows.length
}

/** El servicio se apaga con una consulta a medias (un deploy): vuelve a la cola en vez de perderse. */
export async function releaseQuery(id: string) {
  await db
    .update(tollQueries)
    .set({ status: "pending", startedAt: null, heartbeatAt: null })
    .where(and(eq(tollQueries.id, id), eq(tollQueries.status, "running"), sql`${tollQueries.cancelRequestedAt} is null`))
  await closeCancelled(id)
}

/** Si el ingreso no pasó, insistir con los demás meses sólo arriesga bloquear la cuenta. */
export async function dropPending(account: string, reason: string) {
  await db
    .update(tollQueries)
    .set({ status: "failed", finishedAt: new Date().toISOString(), error: reason })
    .where(and(eq(tollQueries.account, account), eq(tollQueries.status, "pending")))
}

/**
 * Meses cerrados de un año que faltan por cerrar, sólo de cuentas con clave guardada y sin pausa. Un mes traído
 * por archivo completo también cuenta como recibido: no hay que volver a pedirlo.
 */
export async function missingMonths(year: string, today = todayInChile()): Promise<{ account: string; month: string }[]> {
  const [{ credentials, paused }, cells] = await Promise.all([readTollAccess(), reception(year, false)])
  const missing: { account: string; month: string }[] = []
  for (let n = 12; n >= 1; n--) {
    const month = year + "-" + String(n).padStart(2, "0")
    if (month >= today.slice(0, 7)) continue
    for (const account of Object.keys(operators)) {
      const cell = cells[month + account]
      if (credentials.has(account) && !paused.has(account) && (!cell || cell.state === "incompleta")) missing.push({ account, month })
    }
  }
  return missing
}

/**
 * Meses de un rango para las cuentas elegidas, el más reciente primero. Lo que ya está cerrado sólo se
 * vuelve a leer si se pide con `again`; las cuentas sin clave quedan fuera.
 */
export async function rangeMonths(
  { accounts, from, to, again }: { accounts: string[]; from: string; to: string; again: boolean },
  today = todayInChile(),
): Promise<{ account: string; month: string }[]> {
  const last = to < today.slice(0, 7) ? to : today.slice(0, 7)
  const months: string[] = []
  for (let month = last; month >= from; month = addDaysToPlainDate(month + "-01", -1).slice(0, 7)) months.push(month)
  const years = [...new Set(months.map((month) => month.slice(0, 4)))]
  const [{ credentials }, ...cells] = await Promise.all([readTollAccess(), ...years.map((year) => reception(year, false))])
  const received = Object.assign({}, ...cells) as Awaited<ReturnType<typeof reception>>
  return months.flatMap((month) =>
    accounts
      .filter((account) => credentials.has(account))
      .filter((account) => again || !received[month + account] || received[month + account]!.state === "incompleta")
      .map((account) => ({ account, month })),
  )
}

/**
 * Consulta automática del mes anterior: desde el día y la hora elegidos en Administración, un intento
 * diario por cuenta hasta cerrarla. Se detiene tras tres fallas seguidas hasta que alguien la pida a mano con
 * éxito o cambie la clave: insistir con un acceso rechazado puede bloquear la cuenta.
 */
export async function enqueueAutomatic(now = new Date()): Promise<number> {
  const today = todayInChile(now)
  const { auto, day, hour, credentials, paused } = await readTollAccess()
  if (!auto || Number(today.slice(8)) < day || chileHour(now) < hour) return 0

  const month = addDaysToPlainDate(today.slice(0, 8) + "01", -1).slice(0, 7)
  const accounts = [...credentials.keys()].filter((account) => !paused.has(account))
  if (!accounts.length) return 0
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
    const recent = own.filter((q) => (q.status === "done" || q.status === "failed") && q.finishedAt && !(Date.parse(q.createdAt) < saved)).slice(0, MAX_FAILURES)
    return recent.length < MAX_FAILURES || recent.some((q) => q.status !== "failed")
  })
  return enqueueQueries(due.map((account) => ({ account, month })), null)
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
