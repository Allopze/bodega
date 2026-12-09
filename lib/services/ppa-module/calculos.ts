import { eq, and, or, inArray, desc, ilike, gte, lte, sql } from "drizzle-orm"
import type { PgColumn } from "drizzle-orm/pg-core"
import { db } from "@/db"
import { ppaSubmissions } from "@/db/schema/ppa"
import { worksites } from "@/db/schema/worksites"
import type { PpaRow } from "./evaluaciones"

export interface PpaListFilters {
  worksiteIds: string[] | "all"
  estado?: string
  /**
   * Resultado automático del envío (`detenido` | `autorizado_auto`). Es otra
   * dimensión que el estado del flujo: un PPA detenido puede estar abierto,
   * autorizado, rechazado o cerrado, así que se combina con `estado`.
   */
  resultado?: string
  tipoTrabajo?: string
  workerId?: string
  worksiteId?: string
  search?: string
  dateFrom?: string
  dateTo?: string
}

function buildPpaConditions(filters: PpaListFilters) {
  if (filters.worksiteIds !== "all" && filters.worksiteIds.length === 0) return null
  const conditions = []
  if (filters.worksiteIds !== "all") conditions.push(inArray(ppaSubmissions.worksiteId, filters.worksiteIds))
  if (filters.estado === "pendientes") {
    conditions.push(inArray(ppaSubmissions.estado, ["detenido", "en_correccion", "pendiente_verificacion"]))
  } else if (filters.estado === "autorizado") {
    conditions.push(inArray(ppaSubmissions.estado, ["autorizado", "aprobado_auto"]))
  } else if (filters.estado === "cerrados") {
    // Un solo subconjunto para lo que ya no espera decisión: cerrado o
    // cancelado. Es la pestaña «Cerrados» de la lista (UIUX-112).
    conditions.push(inArray(ppaSubmissions.estado, ["cerrado", "cancelado"]))
  } else if (filters.estado) {
    conditions.push(eq(ppaSubmissions.estado, filters.estado))
  }
  if (filters.resultado) conditions.push(eq(ppaSubmissions.resultado, filters.resultado))
  if (filters.tipoTrabajo) conditions.push(eq(ppaSubmissions.tipoTrabajo, filters.tipoTrabajo))
  if (filters.workerId)
  conditions.push(eq(ppaSubmissions.workerId, filters.workerId))
  if (filters.worksiteId)  conditions.push(eq(ppaSubmissions.worksiteId, filters.worksiteId))
  if (filters.dateFrom)
  conditions.push(gte(ppaSubmissions.createdAt, filters.dateFrom))
  if (filters.dateTo)
  conditions.push(lte(ppaSubmissions.createdAt, filters.dateTo))
  if (filters.search) {
    const like = `%${filters.search.trim()}%`
    const term = or(ilike(ppaSubmissions.workerName, like), ilike(worksites.name, like))
    if (term) conditions.push(term)
  }
  return conditions
}

// Columns needed for the PPA list view — excludes large JSONB blobs.
const LIST_COLUMNS = {
  id: ppaSubmissions.id,
  worksiteId: ppaSubmissions.worksiteId,
  workerId: ppaSubmissions.workerId,
  workerName: ppaSubmissions.workerName,
  workerRut: ppaSubmissions.workerRut,
  workerCompany: ppaSubmissions.workerCompany,
  manualIdentificacion: ppaSubmissions.manualIdentificacion,
  tipoTrabajo: ppaSubmissions.tipoTrabajo,
  esCritica: ppaSubmissions.esCritica,
  resultado: ppaSubmissions.resultado,
  estado: ppaSubmissions.estado,
  publicTokenRevokedAt: ppaSubmissions.publicTokenRevokedAt,
  reviewedBy: ppaSubmissions.reviewedBy,
  fuiAlLugar: ppaSubmissions.fuiAlLugar,
  accionCorrectiva: ppaSubmissions.accionCorrectiva,
  decision: ppaSubmissions.decision,
  reviewNota: ppaSubmissions.reviewNota,
  reviewedAt: ppaSubmissions.reviewedAt,
  correctionDeclaredByUserId: ppaSubmissions.correctionDeclaredByUserId,
  correctionDeclaredAt: ppaSubmissions.correctionDeclaredAt,
  verifiedByUserId: ppaSubmissions.verifiedByUserId,
  verifiedAt: ppaSubmissions.verifiedAt,
  verificationComment: ppaSubmissions.verificationComment,
  authorizedByUserId: ppaSubmissions.authorizedByUserId,
  authorizedAt: ppaSubmissions.authorizedAt,
  cancelledByUserId: ppaSubmissions.cancelledByUserId,
  cancelledAt: ppaSubmissions.cancelledAt,
  cancellationReason: ppaSubmissions.cancellationReason,
  closedByUserId: ppaSubmissions.closedByUserId,
  closedAt: ppaSubmissions.closedAt,
  closeComment: ppaSubmissions.closeComment,
  version: ppaSubmissions.version,
  createdAt: ppaSubmissions.createdAt,
  filledAt: ppaSubmissions.filledAt,
  updatedAt: ppaSubmissions.updatedAt,
} satisfies Record<string, PgColumn>

export async function listPpa(
  filters: PpaListFilters,
  limit = 50,
  offset = 0,
): Promise<PpaRow[]> {
  const conditions = buildPpaConditions(filters)
  if (conditions === null) return []
  if (filters.search) {
    const rows = await db
      .select({ ...LIST_COLUMNS, worksiteName: worksites.name })
      .from(ppaSubmissions)
      .leftJoin(worksites, eq(ppaSubmissions.worksiteId, worksites.id))
      .where(conditions.length > 0 ? and(...conditions) : undefined)
      .orderBy(desc(ppaSubmissions.createdAt))
      .limit(limit)
      .offset(offset)
    return rows as unknown as PpaRow[]
  }
  const submissions = await db
    .select(LIST_COLUMNS)
    .from(ppaSubmissions)
    .where(conditions.length > 0 ? and(...conditions) : undefined)
    .orderBy(desc(ppaSubmissions.createdAt))
    .limit(limit)
    .offset(offset)
    if (submissions.length === 0) return []

  const ids = [...new Set(submissions.map((s) => s.worksiteId))]
  const wsRows = ids.length > 0
    ? await db.select({ id: worksites.id, name: worksites.name })
        .from(worksites)
        .where(inArray(worksites.id, ids))
    : []
  const wsMap = new Map(wsRows.map((w) => [w.id, w.name]))
  return submissions.map((s) => ({ ...s, worksiteName: wsMap.get(s.worksiteId) ?? null })) as unknown as PpaRow[]
}

export async function countPpa(filters: PpaListFilters): Promise<number> {
  const conditions = buildPpaConditions(filters)
  if (conditions === null) return 0
  const base = db.select({ count: sql<number>`count(*)::int` }).from(ppaSubmissions)
  const q = filters.search
    ? base.leftJoin(worksites, eq(ppaSubmissions.worksiteId, worksites.id))
    : base
    const rows = await q.where(conditions.length > 0 ? and(...conditions) : undefined)
  return rows[0]?.count ?? 0
}

export async function getPpa(id: string, worksiteIds: string[] | "all"): Promise<PpaRow | null> {
  if (worksiteIds !== "all" && worksiteIds.length === 0) return null
  const rows = await db
    .select({ submission: ppaSubmissions, worksiteName: worksites.name, adminContratoLabel: worksites.adminContratoLabel })
    .from(ppaSubmissions)
    .leftJoin(worksites, eq(ppaSubmissions.worksiteId, worksites.id))
    .where(eq(ppaSubmissions.id, id))
    .limit(1)
    if (rows.length === 0) return null
  const { submission, worksiteName, adminContratoLabel } = rows[0]!
  if (worksiteIds !== "all" && !worksiteIds.includes(submission.worksiteId)) return null
  return { ...submission, worksiteName, adminContratoLabel }
}

export interface PpaStats {
  total: number
  detenidos: number
  aprobadosAuto: number
  autorizados: number
  rechazados: number
  pendientes: number
  porcentajeDesviaciones: number
  avgResponseMinutes: number | null
  topReasons: { reason: string; count: number }[]
  topTareas: { tipoTrabajo: string; count: number }[]
  topFaenas: { worksiteName: string; count: number }[]
}

export async function getPpaStats(worksiteIds: string[] | "all"): Promise<PpaStats> {
  const empty: PpaStats = {
    total: 0, detenidos: 0, aprobadosAuto: 0, autorizados: 0, rechazados: 0,
    pendientes: 0, porcentajeDesviaciones: 0, avgResponseMinutes: null,
    topReasons: [], topTareas: [], topFaenas: [],
  }
  if (worksiteIds !== "all" && worksiteIds.length === 0) return empty
  const scopeCond = worksiteIds !== "all"
    ? inArray(ppaSubmissions.worksiteId, worksiteIds)
    : undefined
    const [totalsRows, topReasonsResult, topTareasRows, topFaenasRows] = await Promise.all([
    db.select({
        total:
        sql<number>`count(*)::int`,
        detenidos:
        sql<number>`count(*) filter (where ${ppaSubmissions.resultado} = 'detenido')::int`,
        aprobadosAuto:
        sql<number>`count(*) filter (where ${ppaSubmissions.estado} = 'aprobado_auto')::int`,
        autorizados:
        sql<number>`count(*) filter (where ${ppaSubmissions.estado} = 'autorizado')::int`,
        rechazados:
        sql<number>`count(*) filter (where ${ppaSubmissions.estado} = 'rechazado')::int`,
        pendientes:
        sql<number>`count(*) filter (where ${ppaSubmissions.estado} in ('detenido', 'en_correccion', 'pendiente_verificacion'))::int`,
        avgResponseMinutes: sql<number | null>`round(avg(extract(epoch from (${ppaSubmissions.reviewedAt} - ${ppaSubmissions.createdAt})) / 60) filter (where ${ppaSubmissions.reviewedAt} >= ${ppaSubmissions.createdAt}))`,
      })
      .from(ppaSubmissions)
      .where(scopeCond),

    db.execute(sql`
      SELECT value AS reason, count(*)::int AS count
      FROM ppa_submissions,
           jsonb_array_elements_text(ppa_submissions.triggered_reasons) AS value
      ${scopeCond ? sql`WHERE ${scopeCond}` : sql``}
      GROUP BY value
      ORDER BY count DESC
      LIMIT 5
    `),

    db.select({
      tipoTrabajo: ppaSubmissions.tipoTrabajo,
      count:
      sql<number>`count(*)::int`,
    }).from(ppaSubmissions)
      .where(scopeCond)
      .groupBy(ppaSubmissions.tipoTrabajo)
      .orderBy(sql`count(*) desc`)
      .limit(5),

    db.select({
      worksiteName: worksites.name,
      count:
      sql<number>`count(*)::int`,
    }).from(ppaSubmissions)
      .leftJoin(worksites, eq(ppaSubmissions.worksiteId, worksites.id))
      .where(and(scopeCond, eq(ppaSubmissions.resultado, "detenido")))
      .groupBy(worksites.name)
      .orderBy(sql`count(*) desc`)
      .limit(5),
  ])
  const [totals] = totalsRows
  const total     = totals?.total ?? 0
  const detenidos = totals?.detenidos ?? 0
  return {
    total,
    detenidos,
    aprobadosAuto:
    totals?.aprobadosAuto ?? 0,
    autorizados:
    totals?.autorizados ?? 0,
    rechazados:
    totals?.rechazados ?? 0,
    pendientes:
    totals?.pendientes ?? 0,
    porcentajeDesviaciones: total > 0 ? Math.round((detenidos / total) * 100) : 0,
    avgResponseMinutes:
    totals?.avgResponseMinutes ?? null,
    topReasons:
    (topReasonsResult as Record<string, unknown>[]).map((r) => ({ reason: String(r.reason), count: Number(r.count) })),
    topTareas:
    topTareasRows.map((r) => ({ tipoTrabajo: r.tipoTrabajo, count: r.count })),
    topFaenas:
    topFaenasRows.map((r) => ({ worksiteName: r.worksiteName ?? "—", count: r.count })),
  }
}

/**
 * Mes y día civiles chilenos en que se llenó el PPA.
 *
 * `LEAST(filled_at, created_at)`: `filled_at` lo manda el reloj del dispositivo
 * (un envío encolado offline llega días después y el valor probatorio depende de
 * cuándo se llenó, no de cuándo llegó), pero un reloj adelantado no puede fechar
 * un PPA en un mes que todavía no ocurrió: el servidor lo recibió, así que nada
 * se llenó después de `created_at`. `LEAST` ignora los NULL de `filled_at`, y
 * ahí cae en `created_at`.
 */
const PPA_FILLED_AT = sql`LEAST(${ppaSubmissions.filledAt}, ${ppaSubmissions.createdAt})`
const PPA_MONTH = sql`to_char(${PPA_FILLED_AT} AT TIME ZONE 'America/Santiago', 'YYYY-MM')`

function ppaWindowConditions(worksiteIds: string[] | "all", since: string) {
  return and(
    worksiteIds !== "all" ? inArray(ppaSubmissions.worksiteId, worksiteIds) : undefined,
    sql`(${PPA_FILLED_AT} AT TIME ZONE 'America/Santiago')::date >= ${since}`,
  )
}

/**
 * PPA y PPA detenidos por mes (CHART-011), agregados en SQL. Sólo sumas: la tasa
 * y la regla de «datos insuficientes» viven en `lib/ppa/detention-rate.ts`.
 * `since` (`YYYY-MM-DD`) acota la ventana en la consulta; `worksiteIds` es el
 * alcance de la sesión (una lista vacía no tiene serie).
 */
export async function getPpaMonthlySeries(
  worksiteIds: string[] | "all",
  options: { since: string },
): Promise<Array<{ month: string; total: number; detained: number }>> {
  if (worksiteIds !== "all" && worksiteIds.length === 0) return []
  return db.select({
    month: sql<string>`${PPA_MONTH}`,
    total: sql<number>`COUNT(*)::int`,
    detained: sql<number>`COUNT(*) FILTER (WHERE ${ppaSubmissions.resultado} = 'detenido')::int`,
  })
    .from(ppaSubmissions)
    .where(ppaWindowConditions(worksiteIds, options.since))
    .groupBy(PPA_MONTH)
    .orderBy(PPA_MONTH)
}

/**
 * PPA y detenidos por faena en la misma ventana (CHART-011). Trae TODAS las
 * faenas con PPA —no un top 5 por conteo— porque el ranking es por tasa y una
 * faena con pocos PPA hay que nombrarla como «datos insuficientes», no omitirla.
 */
export async function getPpaDetentionByWorksite(
  worksiteIds: string[] | "all",
  options: { since: string },
): Promise<Array<{ worksiteId: string; worksiteName: string; total: number; detained: number }>> {
  if (worksiteIds !== "all" && worksiteIds.length === 0) return []
  const rows = await db.select({
    worksiteId: ppaSubmissions.worksiteId,
    worksiteName: worksites.name,
    total: sql<number>`COUNT(*)::int`,
    detained: sql<number>`COUNT(*) FILTER (WHERE ${ppaSubmissions.resultado} = 'detenido')::int`,
  })
    .from(ppaSubmissions)
    .innerJoin(worksites, eq(ppaSubmissions.worksiteId, worksites.id))
    .where(ppaWindowConditions(worksiteIds, options.since))
    .groupBy(ppaSubmissions.worksiteId, worksites.name)
    .orderBy(worksites.name)
  return rows
}
