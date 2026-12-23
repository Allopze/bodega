/** Lo que muestran Portales y el Panel sobre la cola de consultas. Sólo lee. */
import { and, desc, eq, gte, inArray, isNotNull, lt, sql } from "drizzle-orm"
import { db } from "@/db"
import { systemSettings, tollQueries, tollQueryShots, users, type TollQueryStep } from "@/db/schema"
import { credentialDates } from "./settings"
import { NO_LOGIN } from "./options"
import { SILENT_MS, workerKey, type TollQuery } from "./queries"

export type QueryRow = Pick<
  TollQuery,
  "id" | "account" | "month" | "status" | "coverage" | "passes" | "error" | "notices" | "repeated"
> & {
  /** Cuándo terminó, partió o se pidió, según el estado. */
  at: string
  /** Pidieron detenerla y el servicio todavía no cierra el navegador. */
  stopping: boolean
  /** `null` si la pidió la plataforma sola. */
  author: string | null
  minutes: number | null
  lastStep: string | null
}

const fields = {
  id: tollQueries.id,
  account: tollQueries.account,
  month: tollQueries.month,
  status: tollQueries.status,
  coverage: tollQueries.coverage,
  passes: tollQueries.passes,
  error: tollQueries.error,
  notices: tollQueries.notices,
  repeated: tollQueries.repeated,
  createdAt: tollQueries.createdAt,
  startedAt: tollQueries.startedAt,
  finishedAt: tollQueries.finishedAt,
  cancelRequestedAt: tollQueries.cancelRequestedAt,
  authorId: tollQueries.author,
  author: users.name,
  lastStep: sql<string | null>`${tollQueries.steps} -> -1 ->> 'text'`,
}

function toRow(q: Omit<TollQuery, "steps" | "heartbeatAt" | "author"> & { authorId: string | null; author: string | null; lastStep: string | null }): QueryRow {
  return {
    id: q.id,
    account: q.account,
    month: q.month,
    status: q.status,
    coverage: q.coverage,
    passes: q.passes,
    error: q.error,
    notices: q.notices,
    repeated: q.repeated,
    at: q.finishedAt ?? q.startedAt ?? q.createdAt,
    stopping: q.status === "running" && q.cancelRequestedAt !== null,
    author: q.authorId === null ? null : (q.author ?? "Una persona que ya no está"),
    minutes: q.startedAt && q.finishedAt ? Math.max(1, Math.round((Date.parse(q.finishedAt) - Date.parse(q.startedAt)) / 60_000)) : null,
    lastStep: q.lastStep,
  }
}

/** Última consulta de cada cuenta y mes de un año. */
export async function yearQueries(year: string): Promise<QueryRow[]> {
  const rows = await db
    .selectDistinctOn([tollQueries.month, tollQueries.account], fields)
    .from(tollQueries)
    .leftJoin(users, eq(users.id, tollQueries.author))
    .where(and(gte(tollQueries.month, year + "-01"), lt(tollQueries.month, year + "-99")))
    .orderBy(desc(tollQueries.month), tollQueries.account, desc(tollQueries.createdAt))
  return rows.map(toRow)
}

/** Las consultas más recientes, con lo que está en curso primero. */
export async function recentQueries(limit = 40): Promise<QueryRow[]> {
  const rows = await db
    .select(fields)
    .from(tollQueries)
    .leftJoin(users, eq(users.id, tollQueries.author))
    .orderBy(
      sql`case ${tollQueries.status} when 'running' then 0 when 'pending' then 1 else 2 end`,
      sql`case when ${tollQueries.status} = 'pending' then ${tollQueries.author} is null end`,
      sql`case when ${tollQueries.status} = 'pending' then ${tollQueries.createdAt} end`,
      desc(sql`coalesce(${tollQueries.finishedAt}, ${tollQueries.startedAt}, ${tollQueries.createdAt})`),
      tollQueries.account,
      desc(tollQueries.month),
    )
    .limit(limit)
  return rows.map(toRow)
}

export type Login = { ok: boolean; at: string; error: string | null }

/**
 * Cómo terminó el último ingreso de cada cuenta. Una consulta que falló después de entrar también
 * cuenta como ingreso logrado; la que se interrumpió (sin cobertura) no dice nada.
 */
export async function lastLogins(): Promise<Map<string, Login>> {
  const [rows, saved] = await Promise.all([
    db
      .selectDistinctOn([tollQueries.account], {
        account: tollQueries.account,
        error: tollQueries.error,
        coverage: tollQueries.coverage,
        at: tollQueries.finishedAt,
      })
      .from(tollQueries)
      .where(and(inArray(tollQueries.status, ["done", "failed"]), isNotNull(tollQueries.coverage), isNotNull(tollQueries.finishedAt)))
      .orderBy(tollQueries.account, desc(tollQueries.finishedAt)),
    credentialDates(),
  ])
  const logins = new Map<string, Login>()
  for (const row of rows) {
    // Lo que pasó con la clave anterior no dice nada de la que está guardada ahora.
    if (Date.parse(row.at!) < Date.parse(saved.get(row.account) ?? "")) continue
    logins.set(row.account, { ok: row.coverage !== NO_LOGIN, at: row.at!, error: row.error })
  }
  return logins
}

export type WorkerState = { alive: boolean; seenAt: string | null }

export async function workerState(): Promise<WorkerState> {
  const [row] = await db.select({ value: systemSettings.value }).from(systemSettings).where(eq(systemSettings.key, workerKey))
  return { alive: Boolean(row) && Date.now() - Date.parse(row!.value) < SILENT_MS, seenAt: row?.value ?? null }
}

export type QueryDetail = { row: QueryRow; steps: TollQueryStep[]; hasShot: boolean }

export async function queryDetail(id: string): Promise<QueryDetail | null> {
  const [found] = await db
    .select({ ...fields, steps: tollQueries.steps, shot: tollQueryShots.createdAt })
    .from(tollQueries)
    .leftJoin(users, eq(users.id, tollQueries.author))
    .leftJoin(tollQueryShots, eq(tollQueryShots.queryId, tollQueries.id))
    .where(eq(tollQueries.id, id))
  if (!found) return null
  return { row: toRow(found), steps: found.steps, hasShot: found.shot !== null }
}
